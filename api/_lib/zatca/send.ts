/**
 * ZATCA phase 2, part Z4 — send one confirmed invoice or credit note
 * (server only; service-role client).
 *
 *   build:  rows → canonical (the UAE/India mapper) → ZATCA XML → sign →
 *           zatca_record_document (joins the chain, status 'sending', which
 *           locks the document) → send
 *   resend: the stored signed copy is sent again — never rebuilt, because the
 *           chain already holds its hash.
 *   send:   standard → clearance (ZATCA returns the stamped copy),
 *           simplified → reporting. zatca_record_result keeps the answer.
 *
 * The caller has already run zatca_queue_document as the user (rights,
 * connection, confirmed, dated from the connection day).
 */
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ZatcaApi, ZatcaApiError, type ZatcaInvoiceResult } from './api.js';
import { signZatcaXml } from './sign.js';
import type { ZatcaEnvironment } from './csr.js';
import { buildCanonicalInvoice } from '../../../src/lib/einvoice/canonical.js';
import { assembleCanonicalFromCreditNote, assembleCanonicalFromInvoice, type AssembleInput } from '../../../src/lib/einvoice/from-invoice.js';
import {
  buildZatcaXml, checkZatcaInput, zatcaKindForBuyer, type ZatcaAddress, type ZatcaExtras, type ZatcaIssue,
} from '../../../src/lib/einvoice/zatca.js';

export type ZatcaDocKind = 'invoice' | 'credit_note';

export interface ZatcaSendResult {
  status: 'cleared' | 'reported' | 'rejected' | 'waiting' | 'already_done' | 'invalid';
  zatca_status?: string | null;
  errors?: string[];
  warnings?: string[];
  issues?: ZatcaIssue[];
  document_id?: string;
}

interface Material {
  environment: ZatcaEnvironment; private_key: string; token: string; secret: string;
  certificate: string; invoice_counter: number; last_invoice_hash: string;
}

const MAX_CHAIN_RETRIES = 4;

/** Riyadh time of day, HH:mm:ss (UTC+3, no daylight saving). */
export function riyadhTime(now: Date): string {
  return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(11, 19);
}

async function one<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(`${what}: ${error.message}`);
  if (data == null) throw new Error(`${what}: not found`);
  return data;
}

function address(row: Record<string, unknown> | null, kind: 'company' | 'contact'): ZatcaAddress | null {
  if (!row) return null;
  const s = (k: string) => (typeof row[k] === 'string' && (row[k] as string).trim() ? (row[k] as string).trim() : null);
  return {
    street: s('address_street'),
    building_number: s('address_building_number'),
    district: s('address_district'),
    city: kind === 'company' ? s('city') : s('address_city'),
    postal_code: s('address_postal'),
    country_code: (kind === 'company' ? 'SA' : (s('country_code') ?? 'SA')),
  };
}

/** Reads the rows and builds the unsigned XML for the next place in the chain. */
export async function buildDocument(supa: SupabaseClient, companyId: string, kind: ZatcaDocKind, id: string, m: Material, now: Date) {
  const company = await one(supa.from('companies').select('*').eq('id', companyId).single(), 'company') as Record<string, unknown>;
  const head = await one(
    supa.from(kind === 'invoice' ? 'invoices' : 'credit_notes').select('*').eq('id', id).eq('company_id', companyId).single(),
    kind) as Record<string, unknown>;
  const items = await one(
    supa.from(kind === 'invoice' ? 'invoice_items' : 'credit_note_items').select('*').eq(kind === 'invoice' ? 'invoice_id' : 'credit_note_id', id).order('sort_order'),
    'lines') as AssembleInput['items'];
  const contact = head.contact_id
    ? await one(supa.from('contacts').select('*').eq('id', head.contact_id as string).single(), 'customer') as Record<string, unknown>
    : null;
  const productIds = [...new Set(items.map((i) => i.product_id).filter((p): p is string => !!p))];
  const products = productIds.length
    ? await one(supa.from('products').select('id, name, hsn_code, default_tax_treatment, type, default_exemption_reason_code').in('id', productIds), 'products') as AssembleInput['products']
    : [];

  const customer = contact ? {
    name: String(contact.name ?? ''), tax_id: (contact.tax_id as string | null) ?? null, buyer_type: (contact.buyer_type as string | null) ?? null,
    country_code: (contact.country_code as string | null) ?? null, place_of_supply_code: null,
    address_street: (contact.address_street as string | null) ?? null, address_city: (contact.address_city as string | null) ?? null,
    address_postal: (contact.address_postal as string | null) ?? null,
  } : null;
  const base = { company: company as unknown as AssembleInput['company'], customer, items, products };

  let original: Record<string, unknown> | null = null;
  if (kind === 'credit_note' && head.linked_invoice_id) {
    original = await one(supa.from('invoices').select('invoice_number, date, is_export, transaction_flags').eq('id', head.linked_invoice_id as string).single(), 'original invoice') as Record<string, unknown>;
  }
  const input = kind === 'invoice'
    ? assembleCanonicalFromInvoice({ ...base, invoice: head as unknown as AssembleInput['invoice'] })
    : assembleCanonicalFromCreditNote({
        ...base,
        credit_note: head as unknown as Parameters<typeof assembleCanonicalFromCreditNote>[0]['credit_note'],
        original: original as Parameters<typeof assembleCanonicalFromCreditNote>[0]['original'],
      });
  const inv = buildCanonicalInvoice(input);

  const zkind = zatcaKindForBuyer(customer);
  const due = head.due_date as string | null | undefined;
  const x: ZatcaExtras = {
    kind: zkind,
    doc_type: kind === 'invoice' ? 'invoice' : 'credit_note',
    icv: m.invoice_counter + 1,
    pih: m.last_invoice_hash,
    uuid: randomUUID(),
    issue_time: riyadhTime(now),
    // Credit sale when there is a later due date; cash otherwise (BT-81).
    payment_means: kind === 'invoice' && due && due > String(head.date) ? '30' : '10',
    seller: {
      address: address(company, 'company')!,
      id: company.registration_number ? { scheme: 'CRN', value: String(company.registration_number).trim() } : null,
    },
    buyer: zkind === 'standard' ? { address: address(contact, 'contact'), id: null } : null,
    ...(kind === 'credit_note' ? {
      billing_reference: (original?.invoice_number as string | undefined) ?? null,
      note_reason: (head.reason as string | null)?.trim() || 'Return of goods',
    } : {}),
  } as ZatcaExtras;

  const issues = checkZatcaInput(inv, x);
  return { xml: issues.length ? null : buildZatcaXml(inv, x), uuid: x.uuid, kind: zkind, issues };
}

/** The stamped QR of a cleared invoice (ZATCA adds its own). */
function qrFromXml(xml: string): string | null {
  const m = /<cbc:ID>QR<\/cbc:ID>\s*<cac:Attachment>\s*<cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)</.exec(xml);
  return m ? m[1] : null;
}

function accepted(r: ZatcaInvoiceResult): boolean {
  return r.errors.length === 0 && r.http_status < 400 && (r.status === 'CLEARED' || r.status === 'REPORTED');
}

/** Sends a document already in the chain and records ZATCA's answer. */
export async function sendRecorded(supa: SupabaseClient, api: ZatcaApi, m: Material, documentId: string): Promise<ZatcaSendResult> {
  const doc = await one(supa.from('e_invoice_documents').select('id, status, payload, zatca_kind, zatca_invoice_hash, zatca_uuid').eq('id', documentId).single(), 'document') as {
    id: string; status: string; payload: string; zatca_kind: 'standard' | 'simplified'; zatca_invoice_hash: string; zatca_uuid: string;
  };
  if (doc.status === 'submitted') return { status: 'already_done', document_id: doc.id };
  const creds = { token: m.token, secret: m.secret };
  const msg = (x: { code?: string; message?: string }) => `${x.code ?? ''}: ${x.message ?? ''}`.trim();

  let r: ZatcaInvoiceResult;
  try {
    r = doc.zatca_kind === 'standard'
      ? await api.clear(creds, doc.payload, doc.zatca_invoice_hash, doc.zatca_uuid)
      : await api.report(creds, doc.payload, doc.zatca_invoice_hash, doc.zatca_uuid);
  } catch (e) {
    // No answer, ZATCA down, or an auth problem: the document stays in flight.
    const error = e instanceof ZatcaApiError ? `ZATCA ${e.http_status}` : (e instanceof Error ? e.message : String(e));
    await supa.rpc('zatca_record_result', { p_document_id: doc.id, p_outcome: 'error', p_status: null, p_cleared_xml: null,
      p_cleared_qr: null, p_error: error, p_response: e instanceof ZatcaApiError ? { http_status: e.http_status, body: e.body } : null });
    return { status: 'waiting', errors: [error], document_id: doc.id };
  }

  const o = { ok: accepted(r) };
  const cleared = r.cleared_invoice ? Buffer.from(r.cleared_invoice, 'base64').toString('utf8') : null;
  const { error } = await supa.rpc('zatca_record_result', {
    p_document_id: doc.id, p_outcome: o.ok ? 'accepted' : 'rejected', p_status: r.status,
    p_cleared_xml: cleared, p_cleared_qr: cleared ? qrFromXml(cleared) : null,
    p_error: o.ok ? null : (r.errors.map(msg).join('\n') || `ZATCA: ${r.status ?? r.http_status}`),
    p_response: r.raw as never,
  });
  if (error) throw new Error(`recording ZATCA's answer failed: ${error.message}`);
  return {
    status: o.ok ? (doc.zatca_kind === 'standard' ? 'cleared' : 'reported') : 'rejected',
    zatca_status: r.status, errors: r.errors.map(msg), warnings: r.warnings.map(msg), document_id: doc.id,
  };
}

/** Builds, signs and chains a new document, then sends it. */
export async function buildAndSend(supa: SupabaseClient, companyId: string, kind: ZatcaDocKind, id: string, now = new Date()): Promise<ZatcaSendResult> {
  for (let attempt = 0; attempt < MAX_CHAIN_RETRIES; attempt++) {
    const m = await one(supa.rpc('zatca_signing_material', { p_company_id: companyId }), 'signing material') as Material;
    const built = await buildDocument(supa, companyId, kind, id, m, now);
    if (!built.xml) return { status: 'invalid', issues: built.issues };
    const signed = await signZatcaXml(built.xml, { private_key_pem: m.private_key, certificate: m.certificate }, now);
    const { data: docId, error } = await supa.rpc('zatca_record_document', {
      p_company_id: companyId, p_invoice_id: kind === 'invoice' ? id : null, p_credit_note_id: kind === 'credit_note' ? id : null,
      p_kind: built.kind, p_icv: m.invoice_counter + 1, p_pih: m.last_invoice_hash, p_invoice_hash: signed.invoice_hash,
      p_uuid: built.uuid, p_payload: signed.xml, p_qr: signed.qr,
    });
    if (error) {
      // Another document took this place in the chain: rebuild on the new one.
      if (/chain moved/.test(error.message)) continue;
      throw new Error(`recording the document failed: ${error.message}`);
    }
    return sendRecorded(supa, new ZatcaApi(m.environment), m, docId as string);
  }
  return { status: 'waiting', errors: ['Busy: other documents were being sent. Try again.'] };
}

/** Resend the stored copy of a document in flight. */
export async function resend(supa: SupabaseClient, companyId: string, documentId: string): Promise<ZatcaSendResult> {
  const m = await one(supa.rpc('zatca_signing_material', { p_company_id: companyId }), 'signing material') as Material;
  return sendRecorded(supa, new ZatcaApi(m.environment), m, documentId);
}
