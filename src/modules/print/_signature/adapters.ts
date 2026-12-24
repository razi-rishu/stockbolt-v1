/**
 * Saved-document → Signature DocumentData adapters — Phase 14.03.
 *
 * Lets the in-app view-mode renderers feed the Signature template with
 * data already loaded by the editor pages, without an extra round trip
 * to the DB. Each adapter is pure (records in → DocumentData out) so
 * it can also be reused by the /print/invoice/:id static print routes
 * once we wire those.
 *
 * NB: we deliberately tolerate sparse fields here — the editors only
 * fetch the rows they need, so we accept what we get and fall back to
 * sensible blanks. The Signature components themselves render every
 * optional slot only when content exists.
 */
import { packLabel } from '@/lib/packs';
import type {
  InvoiceRow, InvoiceItemRow, VendorBillRow, VendorBillItemRow,
  ContactRow, ProductRow, Company,
  DeliveryNoteRow, DeliveryNoteItemRow, SalesOrderRow, SalesOrderItemRow,
  SalesQuoteRow, SalesQuoteItemRow,
  PurchaseOrderRow, PurchaseOrderItemRow,
  CreditNoteRow, CreditNoteItemRow,
  DebitNoteRow, DebitNoteItemRow,
  SalesReturnRow, SalesReturnItemRow,
  PaymentRow, PaymentAllocationRow,
  BankAccountRow, PaymentMethodRow,
  ExpenseRow, ExpenseItemRow, CoaRow,
  GoodsReceiptRow, GoodsReceiptItemRow, DocumentPaymentLine,
} from '@/data/adapter';

// Local alias so the file reads consistently with *Row naming elsewhere.
type CompanyRow = Company;
import type {
  DocumentData, DocumentStatus, LineItem, CompanyInfo, PartyInfo, PaymentDetailRow,
} from './types';
// P1 — one formula for a return line, shared by the editor grid, this
// printout and (by construction) the posting engines. See return-line-math.
import { computeReturnLine, sumReturnLines } from '@/lib/return-line-math';
import { vatApplies } from '@/core/global-config/country-packs';
import { zatcaQrPayload, zatcaTimestamp } from '@/lib/zatca-qr';
import type { ZatcaDocumentState } from '@/data/adapter';

/**
 * ZATCA phase 2 (Z5): the saved record's QR, when the document may be shared
 * with it — accepted by ZATCA (cleared or reported), or a simplified (B2C)
 * one still on its way (those may be handed over before reporting). A tax
 * invoice not yet cleared, a refused one, or none at all: null, and the
 * print keeps the phase 1 QR.
 */
export function zatcaPrintQr(doc: Pick<ZatcaDocumentState, 'status' | 'zatca_kind' | 'qr_data'> | null | undefined): string | null {
  if (!doc?.qr_data) return null;
  if (doc.status === 'submitted') return doc.qr_data;
  if (doc.status === 'sending' && doc.zatca_kind === 'simplified') return doc.qr_data;
  return null;
}

import { roundMoneyPlain } from '@/lib/money';
/**
 * B3 — Saudi invoices and credit notes (ZATCA phase 1). A VAT-registered
 * Saudi company prints a bilingual title — "Tax Invoice" when the buyer has
 * a VAT number, "Simplified Tax Invoice" (B2C, POS) otherwise — and the QR
 * code. Every other country is unchanged (null = keep the default).
 */
function saudiCompliance(
  company: CompanyRow | null | undefined, contact: ContactRow | null | undefined,
  kind: 'invoice' | 'credit_note',
  doc: { created_at?: string | null; date: string; total: number; tax: number },
  zatca?: Pick<ZatcaDocumentState, 'status' | 'zatca_kind' | 'qr_data'> | null,
): { title: string; qr_payload: string | null } | null {
  if ((company?.country_code ?? '').toUpperCase() !== 'SA') return null;
  const registered = !!company?.is_tax_registered && !!company?.tax_id;
  if (!registered) return { title: kind === 'invoice' ? 'Invoice · فاتورة' : 'Credit Note · إشعار دائن', qr_payload: null };
  // Once ZATCA has the document, its class decides the title.
  const sent = zatca && zatca.zatca_kind && zatca.status !== 'superseded' && zatca.status !== 'cancelled';
  const b2b = sent ? zatca!.zatca_kind === 'standard' : !!contact?.tax_id;
  const title = kind === 'invoice'
    ? (b2b ? 'Tax Invoice · فاتورة ضريبية' : 'Simplified Tax Invoice · فاتورة ضريبية مبسطة')
    : (b2b ? 'Credit Note · إشعار دائن' : 'Simplified Credit Note · إشعار دائن مبسط');
  return {
    title,
    qr_payload: zatcaPrintQr(zatca) ?? zatcaQrPayload({
      seller_name: company!.name, vat_number: company!.tax_id!,
      timestamp: zatcaTimestamp(doc.created_at, doc.date), total_with_vat: doc.total, vat_total: doc.tax,
    }),
  };
}

/**
 * Kuwait and Qatar have no VAT: their invoices print "Invoice", never "Tax
 * Invoice". A document that does carry tax (an older record) keeps the usual
 * title. VAT countries are unchanged (null = keep the default).
 */
function noVatInvoiceTitle(company: CompanyRow | null | undefined, tax: number): string | null {
  return !vatApplies(company?.country_code) && !(tax > 0) ? 'Invoice' : null;
}

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

function companyToInfo(c: CompanyRow | null | undefined): CompanyInfo {
  // Company.tax_id holds the UAE TRN. Country comes from country_code (the
  // schema doesn't store a free-text country name). Website isn't on the
  // companies table today — we leave it blank rather than invent a slot.
  return {
    name:      c?.name ?? 'Your Company',
    name_ar:   c?.name_ar ?? undefined,
    trn:       c?.tax_id ?? null,
    address:   c?.address ?? null,
    city:      c?.city ?? null,
    country:   c?.country_code ?? null,
    phone:     c?.phone ?? null,
    email:     c?.email ?? null,
    website:   null,
    logo_url:  c?.logo_url ?? null,
  };
}

/** Links to the documents this one came from; empty ids are left out. */
function related(...refs: Array<[string, string | null | undefined, (string | null)?]>): DocumentData['related'] {
  return refs.filter(([, id]) => !!id).map(([type, id, number]) => ({ type, id: id!, number: number ?? null }));
}

function contactToParty(c: ContactRow | null | undefined, kind: 'customer' | 'supplier' = 'customer'): PartyInfo {
  return {
    link:    c?.id ? { type: kind, id: c.id } : null,
    name:    c?.name ?? '—',
    name_ar: c?.name_ar ?? undefined,
    trn:     c?.tax_id ?? null,
    phone:   c?.phone ?? c?.mobile ?? null,
    email:   c?.email ?? null,
    address: c?.address_street ?? null,
    city:    c?.address_city ?? null,
    country: c?.address_country ?? null,
    contact: c?.contact_person_name ?? null,
  };
}

/** Group items by tax_rate for the VAT breakdown table. Skips rows where
 *  the rate is zero AND no tax was charged (saves space on the printout
 *  for zero-rated or exempt entries that would just say 0 / 0 / 0). */
function buildVatBreakdown(
  items: Array<{ tax_rate?: number | null; line_subtotal: number; tax_amount: number }>
): DocumentData['vat_breakdown'] {
  const map = new Map<number, { taxable: number; tax: number }>();
  for (const it of items) {
    const rate = Number(it.tax_rate ?? 0);
    const cur = map.get(rate) ?? { taxable: 0, tax: 0 };
    cur.taxable += Number(it.line_subtotal ?? 0);
    cur.tax     += Number(it.tax_amount ?? 0);
    map.set(rate, cur);
  }
  return Array.from(map.entries())
    .filter(([rate, v]) => rate > 0 || v.tax > 0)
    .map(([rate, v]) => ({ rate, taxable: v.taxable, tax: v.tax }))
    .sort((a, b) => a.rate - b.rate);
}

const INVOICE_STATUS_MAP: Record<string, DocumentStatus> = {
  draft:     'draft',
  confirmed: 'confirmed',
  void:      'void',
  paid:      'paid',
  partially_paid: 'partially_paid',
  overdue:   'overdue',
};

// ────────────────────────────────────────────────────────────────────────────
// Invoice → DocumentData
// ────────────────────────────────────────────────────────────────────────────

export interface InvoiceToDocInput {
  invoice:   InvoiceRow;
  items:     InvoiceItemRow[];
  contact:   ContactRow | null;
  company:   CompanyRow | null;
  /** Optional product lookup to enrich line descriptions with SKU. */
  products?: ProductRow[];
  /** Optional paid amount (from payment_allocations sum). */
  paidAmount?: number;
  /** Optional names for the template's Warehouse / Salesperson toggles. */
  warehouseName?:   string | null;
  salespersonName?: string | null;
  /** Saudi only: the ZATCA record (phase 2 QR and B2B/B2C class). */
  zatca?: Pick<ZatcaDocumentState, 'status' | 'zatca_kind' | 'qr_data'> | null;
}

/** phase155 — the pack a line was written in (2 BOX). Lines without one print as before. */
const unitOf = (it: unknown): string | null => {
  const label = (it as { unit_label?: string | null }).unit_label;
  return label ? packLabel(label) : null;
};

export function invoiceToDocumentData({
  invoice, items, contact, company, products, paidAmount, warehouseName, salespersonName, zatca,
}: InvoiceToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:        i + 1,
      sku:          prod?.sku ?? null,
      brand:        prod?.brand_name ?? null,
      description:  it.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:     Number(it.quantity ?? 0),
      unit_code:    unitOf(it),
      unit_price:   Number(it.unit_price ?? 0),
      discount_percent: Number(it.discount_percent ?? 0),
      discount_amount:  Number(it.discount_amount ?? 0),
      tax_rate:     Number(it.tax_rate ?? 0),
      tax_amount:   Number(it.tax_amount ?? 0),
      line_total:   Number(it.line_total ?? 0),
    };
  });

  const subtotal = Number(invoice.subtotal ?? 0);
  const tax      = Number(invoice.tax_amount ?? 0);
  const total    = Number(invoice.total_amount ?? 0);
  const paid     = paidAmount ?? 0;

  // Bank details are typed in Print Settings: the company has none of its own,
  // so the template fills them in when this is null.
  const banking = null;

  const sa = saudiCompliance(company, contact, 'invoice',
    { created_at: (invoice as { created_at?: string | null }).created_at, date: invoice.date as unknown as string, total, tax }, zatca);
  return {
    type:   'tax_invoice',
    number: invoice.invoice_number,
    status: INVOICE_STATUS_MAP[invoice.status] ?? 'draft',
    date:   invoice.date as unknown as string,
    due_date: (invoice.due_date as unknown as string) ?? null,
    reference: invoice.reference ?? null,
    related: related(['quote', invoice.source_quote_id], ['sales_order', invoice.source_order_id]),
    currency: invoice.currency ?? 'AED',
    warehouse_name:   warehouseName ?? null,
    salesperson_name: salespersonName ?? null,

    company: companyToInfo(company),
    bill_to: contactToParty(contact),
    ship_to: null,                              // separate ship_to lookup deferred

    items: lines,

    subtotal,
    discount_total: Number(invoice.discount_amount ?? 0),
    tax_total:      tax,
    round_off:      Number((invoice as { round_off_amount?: number }).round_off_amount ?? 0),
    shipping_total: 0,
    grand_total:    total,
    paid_amount:    paid,
    balance_due:    Math.max(total - paid, 0),

    vat_breakdown: buildVatBreakdown(items.map(it => ({
      tax_rate: Number(it.tax_rate ?? 0),
      line_subtotal: Number(it.line_subtotal ?? 0),
      tax_amount: Number(it.tax_amount ?? 0),
    }))),

    qr_payload: sa?.qr_payload ?? null,         // B3 — ZATCA phase 1 (Saudi only)
    ...(sa ? { title: sa.title } : noVatInvoiceTitle(company, tax) ? { title: noVatInvoiceTitle(company, tax)! } : {}),
    banking,
    notes: invoice.notes ?? null,
    terms: invoice.terms ?? null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Vendor Bill → DocumentData
// ────────────────────────────────────────────────────────────────────────────

const BILL_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', confirmed: 'confirmed', void: 'void',
};

export interface BillToDocInput {
  bill:      VendorBillRow;
  items:     VendorBillItemRow[];
  supplier:  ContactRow | null;
  company:   CompanyRow | null;
  products?: ProductRow[];
  /** Optional name for the template's Warehouse toggle. */
  warehouseName?: string | null;
  /** Optional vendor payments applied (drives Paid / Balance due on the doc). */
  paidAmount?: number;
}

/**
 * A vendor bill is a supplier's invoice to us. The Signature template
 * renders our internal "received bill" view — our company in the
 * header, the supplier in the "Bill From" slot. Conceptually it's
 * still a tax-invoice-shaped document, but with the party direction
 * flipped (we receive, supplier issued). The template prop
 * `partyLabel` defaults to "Bill to"; we override to "Bill from" so
 * the printout makes sense.
 */
export function vendorBillToDocumentData({
  bill, items, supplier, company, products, warehouseName, paidAmount,
}: BillToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:        i + 1,
      sku:          prod?.sku ?? null,
      brand:        prod?.brand_name ?? null,
      description:  it.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:     Number(it.quantity ?? 0),
      unit_code:    unitOf(it),
      unit_price:   Number(it.unit_cost ?? 0),
      discount_percent: Number(it.discount_percent ?? 0),
      discount_amount:  Number(it.discount_amount ?? 0),
      tax_rate:     Number(it.tax_rate ?? 0),
      tax_amount:   Number(it.tax_amount ?? 0),
      line_total:   Number(it.line_total ?? 0),
    };
  });

  const subtotal = Number(bill.subtotal ?? 0);
  const tax      = Number(bill.tax_amount ?? 0);
  const total    = Number(bill.total_amount ?? 0);

  return {
    type:   'tax_invoice',                      // template shape; label below
    title:  'Vendor Bill',                      // overrides stamp title
    number: bill.bill_number,
    status: BILL_STATUS_MAP[bill.status] ?? 'draft',
    date:   bill.date as unknown as string,
    due_date: (bill.due_date as unknown as string) ?? null,
    reference: bill.supplier_bill_number ?? bill.reference ?? null,
    related: related(['goods_receipt', bill.linked_grn_id]),
    currency: bill.currency ?? 'AED',
    warehouse_name: warehouseName ?? null,

    company: companyToInfo(company),
    bill_to: contactToParty(supplier, 'supplier'),          // shown in the From-labelled slot
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: Number(bill.discount_amount ?? 0),
    tax_total:      tax,
    round_off:      Number((bill as { round_off_amount?: number }).round_off_amount ?? 0),
    shipping_total: 0,
    grand_total:    total,
    paid_amount:    paidAmount ?? 0,
    balance_due:    Math.max(total - (paidAmount ?? 0), 0),

    vat_breakdown: buildVatBreakdown(items.map(it => ({
      tax_rate: Number(it.tax_rate ?? 0),
      line_subtotal: Number(it.line_subtotal ?? 0),
      tax_amount: Number(it.tax_amount ?? 0),
    }))),

    qr_payload: null,
    banking: null,                              // banking is THEIRS not ours; omit
    notes: bill.notes ?? null,
    terms: null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Phase 14.04 — Quote / PO / Credit Note / Debit Note / Sales Return adapters.
//
// All five reuse the Tax Invoice template shape; the difference between them
// is mostly cosmetic (title, no VAT-compliance language, valid-until vs.
// due-date, etc.). The template honours `data.title` so we can render every
// one of these through the same component until they earn dedicated variants
// in a later phase.
// ────────────────────────────────────────────────────────────────────────────

const QUOTE_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', sent: 'sent', accepted: 'accepted', confirmed: 'confirmed',
  closed: 'confirmed', void: 'void',
};

export interface QuoteToDocInput {
  quote:    SalesQuoteRow;
  items:    SalesQuoteItemRow[];
  contact:  ContactRow | null;
  company:  Company | null;
  products?: ProductRow[];
  /** Optional name for the template's Salesperson toggle. */
  salespersonName?: string | null;
}

/** Sales Quote → DocumentData. Renders with title "Quotation" and
 *  swaps the "Due date" stamp slot for an "Expires" date. */
export function quoteToDocumentData({
  quote, items, contact, company, products, salespersonName,
}: QuoteToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:       i + 1,
      sku:         prod?.sku ?? null,
      brand:       prod?.brand_name ?? null,
      description: it.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:    Number(it.quantity ?? 0),
      unit_code:   unitOf(it),
      unit_price:  Number(it.unit_price ?? 0),
      discount_percent: Number(it.discount_percent ?? 0),
      discount_amount:  Number(it.discount_amount ?? 0),
      tax_rate:    Number(it.tax_rate ?? 0),
      tax_amount:  Number(it.tax_amount ?? 0),
      line_total:  Number(it.line_total ?? 0),
    };
  });

  const subtotal = Number(quote.subtotal ?? 0);
  const tax      = Number(quote.tax_amount ?? 0);
  const total    = Number(quote.total_amount ?? 0);

  return {
    type:   'quotation',
    title:  'Quotation',
    number: quote.quote_number,
    status: QUOTE_STATUS_MAP[quote.status] ?? 'draft',
    date:   quote.date as unknown as string,
    // The stamp card reads `due_date` as the secondary date slot; for quotes
    // we surface the expiry there so the customer sees a hard validity edge.
    due_date:    (quote.expiry_date as unknown as string) ?? null,
    valid_until: (quote.expiry_date as unknown as string) ?? null,
    reference:   quote.reference ?? null,
    currency:    quote.currency ?? 'AED',
    salesperson_name: salespersonName ?? null,

    company: companyToInfo(company),
    bill_to: contactToParty(contact),
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: Number(quote.discount_amount ?? 0),
    tax_total:      tax,
    round_off:      Number((quote as { round_off_amount?: number }).round_off_amount ?? 0),
    shipping_total: 0,
    grand_total:    total,
    paid_amount:    0,
    balance_due:    total,

    vat_breakdown: buildVatBreakdown(items.map(it => ({
      tax_rate: Number(it.tax_rate ?? 0),
      line_subtotal: Number(it.line_subtotal ?? 0),
      tax_amount: Number(it.tax_amount ?? 0),
    }))),

    qr_payload: null,
    banking: null,                              // quotes don't need bank details
    notes: quote.notes ?? null,
    terms: quote.terms ?? null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Purchase Order → DocumentData
// ────────────────────────────────────────────────────────────────────────────

const PO_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', sent: 'sent', confirmed: 'confirmed',
  partially_received: 'partially_paid', received: 'paid', void: 'void',
};

export interface POToDocInput {
  po:       PurchaseOrderRow;
  items:    PurchaseOrderItemRow[];
  supplier: ContactRow | null;
  company:  Company | null;
  products?: ProductRow[];
}

export function purchaseOrderToDocumentData({
  po, items, supplier, company, products,
}: POToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:       i + 1,
      sku:         prod?.sku ?? null,
      brand:       prod?.brand_name ?? null,
      description: it.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:    Number(it.quantity ?? 0),
      unit_code:   unitOf(it),
      unit_price:  Number(it.unit_cost ?? 0),
      discount_percent: Number(it.discount_percent ?? 0),
      discount_amount:  Number(it.discount_amount ?? 0),
      tax_rate:    Number(it.tax_rate ?? 0),
      tax_amount:  Number(it.tax_amount ?? 0),
      line_total:  Number(it.line_total ?? 0),
    };
  });

  const subtotal = Number(po.subtotal ?? 0);
  const tax      = Number(po.tax_amount ?? 0);
  const total    = Number(po.total_amount ?? 0);

  return {
    type:   'purchase_order',
    title:  'Purchase Order',
    number: po.po_number,
    status: PO_STATUS_MAP[po.status] ?? 'draft',
    date:   po.date as unknown as string,
    // PO's secondary stamp date is expected delivery, not a due-date.
    due_date:  (po.expected_delivery_date as unknown as string) ?? null,
    reference: po.reference ?? null,
    currency:  po.currency ?? 'AED',

    company: companyToInfo(company),
    bill_to: contactToParty(supplier, 'supplier'),          // supplier — rendered as "Bill to"
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: Number(po.discount_amount ?? 0),
    tax_total:      tax,
    shipping_total: 0,
    grand_total:    total,
    paid_amount:    0,
    balance_due:    total,

    vat_breakdown: buildVatBreakdown(items.map(it => ({
      tax_rate: Number(it.tax_rate ?? 0),
      line_subtotal: Number(it.line_subtotal ?? 0),
      tax_amount: Number(it.tax_amount ?? 0),
    }))),

    qr_payload: null,
    banking: null,
    notes: po.notes ?? null,
    terms: po.terms ?? null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Credit Note → DocumentData
// ────────────────────────────────────────────────────────────────────────────

const CN_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', confirmed: 'confirmed', void: 'void',
};

export interface CreditNoteToDocInput {
  creditNote: CreditNoteRow;
  items:      CreditNoteItemRow[];
  contact:    ContactRow | null;
  company:    Company | null;
  products?:  ProductRow[];
  /** Optional linked invoice number for the reference line. */
  linkedInvoiceNumber?: string | null;
  /** Saudi only: the ZATCA record (phase 2 QR and B2B/B2C class). */
  zatca?: Pick<ZatcaDocumentState, 'status' | 'zatca_kind' | 'qr_data'> | null;
}

export function creditNoteToDocumentData({
  creditNote, items, contact, company, products, linkedInvoiceNumber, zatca,
}: CreditNoteToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:       i + 1,
      sku:         prod?.sku ?? null,
      brand:       prod?.brand_name ?? null,
      description: it.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:    Number(it.quantity ?? 0),
      unit_code:   unitOf(it),
      unit_price:  Number(it.unit_price ?? 0),
      discount_percent: Number(it.discount_percent ?? 0),
      discount_amount:  Number(it.discount_amount ?? 0),
      tax_rate:    Number(it.tax_rate ?? 0),
      tax_amount:  Number(it.tax_amount ?? 0),
      line_total:  Number(it.line_total ?? 0),
    };
  });

  const subtotal = Number(creditNote.subtotal ?? 0);
  const tax      = Number(creditNote.tax_amount ?? 0);
  const total    = Number(creditNote.total_amount ?? 0);

  // Build a single reference line that calls out the original invoice and
  // (if present) the reason — the customer needs both to recognise the
  // refund quickly.
  const refBits: string[] = [];
  if (linkedInvoiceNumber) refBits.push(`Ref invoice: ${linkedInvoiceNumber}`);
  if (creditNote.reason)   refBits.push(`Reason: ${creditNote.reason}`);

  const sa = saudiCompliance(company, contact, 'credit_note',
    { created_at: (creditNote as { created_at?: string | null }).created_at, date: creditNote.date as unknown as string, total, tax }, zatca);
  return {
    type:   'credit_note',
    title:  sa?.title ?? 'Credit Note',
    number: creditNote.credit_note_number,
    status: CN_STATUS_MAP[creditNote.status] ?? 'draft',
    date:   creditNote.date as unknown as string,
    due_date: null,
    reference: refBits.join(' · ') || null,
    reference_doc: linkedInvoiceNumber ?? null,
    related: related(['invoice', creditNote.linked_invoice_id, linkedInvoiceNumber]),
    currency: creditNote.currency ?? 'AED',

    company: companyToInfo(company),
    bill_to: contactToParty(contact),
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: Number(creditNote.discount_amount ?? 0),
    tax_total:      tax,
    round_off:      Number((creditNote as { round_off_amount?: number }).round_off_amount ?? 0),
    shipping_total: 0,
    grand_total:    total,
    paid_amount:    0,
    balance_due:    total,

    vat_breakdown: buildVatBreakdown(items.map(it => ({
      tax_rate: Number(it.tax_rate ?? 0),
      line_subtotal: Number(it.line_subtotal ?? 0),
      tax_amount: Number(it.tax_amount ?? 0),
    }))),

    qr_payload: sa?.qr_payload ?? null,
    banking: null,
    notes: creditNote.notes ?? null,
    terms: null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Debit Note → DocumentData
// ────────────────────────────────────────────────────────────────────────────

const DN_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', confirmed: 'confirmed', void: 'void',
};

export interface DebitNoteToDocInput {
  debitNote: DebitNoteRow;
  items:     DebitNoteItemRow[];
  supplier:  ContactRow | null;
  company:   Company | null;
  products?: ProductRow[];
  /** Optional linked vendor bill number for the reference line. */
  linkedBillNumber?: string | null;
}

export function debitNoteToDocumentData({
  debitNote, items, supplier, company, products, linkedBillNumber,
}: DebitNoteToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:       i + 1,
      sku:         prod?.sku ?? null,
      brand:       prod?.brand_name ?? null,
      description: it.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:    Number(it.quantity ?? 0),
      unit_code:   unitOf(it),
      unit_price:  Number(it.unit_cost ?? 0),
      discount_percent: Number(it.discount_percent ?? 0),
      discount_amount:  Number(it.discount_amount ?? 0),
      tax_rate:    Number(it.tax_rate ?? 0),
      tax_amount:  Number(it.tax_amount ?? 0),
      line_total:  Number(it.line_total ?? 0),
    };
  });

  const subtotal = Number(debitNote.subtotal ?? 0);
  const tax      = Number(debitNote.tax_amount ?? 0);
  const total    = Number(debitNote.total_amount ?? 0);

  const refBits: string[] = [];
  if (linkedBillNumber) refBits.push(`Ref bill: ${linkedBillNumber}`);
  if (debitNote.reason) refBits.push(`Reason: ${debitNote.reason}`);

  return {
    type:   'credit_note',                      // shape reuse
    title:  'Debit Note',
    number: debitNote.debit_note_number,
    status: DN_STATUS_MAP[debitNote.status] ?? 'draft',
    date:   debitNote.date as unknown as string,
    due_date: null,
    reference: refBits.join(' · ') || null,
    reference_doc: linkedBillNumber ?? null,
    related: related(['vendor_bill', debitNote.linked_bill_id, linkedBillNumber]),
    currency: debitNote.currency ?? 'AED',

    company: companyToInfo(company),
    bill_to: contactToParty(supplier, 'supplier'),
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: Number(debitNote.discount_amount ?? 0),
    tax_total:      tax,
    round_off:      Number((debitNote as { round_off_amount?: number }).round_off_amount ?? 0),
    shipping_total: 0,
    grand_total:    total,
    paid_amount:    0,
    balance_due:    total,

    vat_breakdown: buildVatBreakdown(items.map(it => ({
      tax_rate: Number(it.tax_rate ?? 0),
      line_subtotal: Number(it.line_subtotal ?? 0),
      tax_amount: Number(it.tax_amount ?? 0),
    }))),

    qr_payload: null,
    banking: null,
    notes: debitNote.notes ?? null,
    terms: null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Sales Return → DocumentData
//
// A return line holds quantity, condition and COST. Price, discount and tax
// belong to the INVOICE line it came from — the same place
// confirm_sales_return reads them — so the document is priced against the
// invoice, exactly as the editor grid is (P1).
//
// It used to print `unit_cost` as the unit price with discount and tax forced
// to zero, which failed twice over: a DRAFT has no cost yet, so every figure
// showed 0.00, and a CONFIRMED one showed what we PAID for the goods on a
// document that goes to the customer. Neither was the credit they receive.
//
// REGIONS: nothing here branches by country. One `tax_rate` per line carries
// UAE VAT 5 and Indian GST 18 alike — the CGST/SGST split is a reporting
// concern (place of supply), never a line-level one.
// ────────────────────────────────────────────────────────────────────────────

const SR_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', confirmed: 'confirmed', void: 'void',
};

export interface SalesReturnToDocInput {
  salesReturn:    SalesReturnRow;
  items:          SalesReturnItemRow[];
  contact:        ContactRow | null;
  company:        Company | null;
  products?:      ProductRow[];
  /** The invoice this return is against. */
  linkedInvoiceNumber?: string | null;
  /** The invoice's own lines, where price, discount and tax live. Omit them
   *  and the document prices at zero, which is what it used to do always. */
  invoiceItems?:  InvoiceItemRow[];
  /** The credit follows the invoice's currency; the company's base currency
   *  is the fallback. A hardcoded 'AED' printed dirhams on an Indian return. */
  currency?:      string | null;
}

export function salesReturnToDocumentData({
  salesReturn, items, contact, company, products, linkedInvoiceNumber,
  invoiceItems, currency,
}: SalesReturnToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;
  const invItemById = new Map((invoiceItems ?? []).map(it => [it.id, it]));

  // Built once and reused for the lines, the totals and the VAT breakdown, so
  // the three cannot disagree.
  const sourced = items.map(it => {
    const src = it.invoice_item_id ? invItemById.get(it.invoice_item_id) : undefined;
    return {
      it, src,
      input: {
        unit_value:       Number(src?.unit_price ?? 0),
        quantity:         Number(it.qty_returned ?? 0),
        discount_percent: Number(src?.discount_percent ?? 0),
        tax_rate:         Number(src?.tax_rate ?? 0),
      },
    };
  });

  const lines: LineItem[] = sourced.map(({ it, src, input }, i) => {
    const prod = it.product_id ? productById[it.product_id] : null;
    const v    = computeReturnLine(input);
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:       i + 1,
      sku:         prod?.sku ?? null,
      brand:       prod?.brand_name ?? null,
      // What the customer saw on the invoice, not today's product name — a
      // renamed product must not change what an issued credit says.
      description: src?.description ?? prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:    input.quantity,
      unit_code:   null,
      unit_price:  input.unit_value,
      discount_percent: input.discount_percent,
      discount_amount:  v.discount_amount,
      tax_rate:    input.tax_rate,
      tax_amount:  v.tax_amount,
      line_total:  v.line_total,
    };
  });

  // The sum of the per-line figures, never a re-derivation — the same rule
  // the posting engine follows, so the printout ties to the credit note to
  // the fils.
  const totals = sumReturnLines(sourced.map(s => s.input));

  const refBits: string[] = [];
  if (linkedInvoiceNumber) refBits.push(`Against invoice: ${linkedInvoiceNumber}`);
  if (salesReturn.reason)  refBits.push(`Reason: ${salesReturn.reason}`);

  return {
    type:   'delivery_note',                    // closest semantic shape
    title:  'Sales Return',
    number: salesReturn.return_number,
    status: SR_STATUS_MAP[salesReturn.status] ?? 'draft',
    date:   salesReturn.date as unknown as string,
    due_date: null,
    reference: refBits.join(' · ') || null,
    reference_doc: linkedInvoiceNumber ?? null,
    related: related(['invoice', salesReturn.invoice_id, linkedInvoiceNumber], ['credit_note', salesReturn.credit_note_id]),
    currency: currency ?? company?.base_currency ?? 'AED',

    company: companyToInfo(company),
    bill_to: contactToParty(contact),
    ship_to: null,

    items: lines,

    subtotal:       totals.line_subtotal,
    discount_total: totals.discount_amount,
    tax_total:      totals.tax_amount,
    shipping_total: 0,
    grand_total:    totals.line_total,
    paid_amount:    0,
    balance_due:    totals.line_total,

    vat_breakdown: buildVatBreakdown(sourced.map(({ input }) => {
      const v = computeReturnLine(input);
      return { tax_rate: input.tax_rate, line_subtotal: v.line_subtotal, tax_amount: v.tax_amount };
    })),

    qr_payload: null,
    banking: null,
    notes: salesReturn.notes ?? null,
    terms: null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Phase 14.05 — Customer Payment / Vendor Payment adapters.
//
// Payments share a single `payments` table (sales-side and purchase-side
// are distinguished by `type`). The PaymentReceiptTemplate uses these
// adapters — the only render-time difference is the `paidTo` flag the
// template takes, which we set based on which adapter ran.
// ────────────────────────────────────────────────────────────────────────────

const PAYMENT_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', confirmed: 'confirmed', void: 'void',
};

export interface PaymentToDocInput {
  payment:      PaymentRow;
  allocations:  PaymentAllocationRow[];
  contact:      ContactRow | null;
  company:      Company | null;
  /** Bank accounts list, used to label the bank slot. */
  bankAccounts?: BankAccountRow[];
  /** Payment methods list, used to label the method slot. */
  paymentMethods?: PaymentMethodRow[];
  /** Optional invoice/bill lookup so allocation rows show document numbers
   *  rather than UUIDs. The caller can pass either invoice rows OR vendor
   *  bill rows — we pick the matching one based on doc_id. */
  invoices?:    Array<{ id: string; invoice_number?: string; bill_number?: string; date?: string; total_amount?: number }>;
}

function buildAllocationsForReceipt(
  allocations: PaymentAllocationRow[],
  docs: PaymentToDocInput['invoices'],
  docType: 'invoice' | 'vendor_bill',
): DocumentData['allocations'] {
  return allocations.map(a => {
    const ref = docs?.find(d => d.id === a.doc_id);
    return {
      doc_number:      ref?.invoice_number ?? ref?.bill_number ?? a.doc_id.slice(0, 8),
      doc_date:        ref?.date ?? null,
      original_amount: ref?.total_amount ?? undefined,
      applied_amount:  Number(a.amount_applied ?? 0),
      discount_amount: Number(a.discount_amount ?? 0),
      link:            a.doc_id ? { type: docType, id: a.doc_id } : null,
    };
  });
}

export function paymentToDocumentData({
  payment, allocations, contact, company,
  bankAccounts, paymentMethods, invoices,
}: PaymentToDocInput): DocumentData {
  const bank   = bankAccounts?.find(b => b.id === payment.bank_account_id);
  const method = paymentMethods?.find(m => m.id === payment.payment_method_id);
  const amount = Number(payment.amount ?? 0);

  return {
    type:   'payment_receipt',
    title:  'Payment Receipt',
    number: payment.payment_number,
    status: PAYMENT_STATUS_MAP[payment.status] ?? 'draft',
    date:   payment.date as unknown as string,
    due_date: null,
    reference: payment.reference ?? null,
    currency: payment.currency ?? 'AED',

    company: companyToInfo(company),
    bill_to: contactToParty(contact),
    ship_to: null,

    items: [],                                  // not used by this template

    subtotal:    amount,
    tax_total:   0,
    grand_total: amount,
    paid_amount: amount,
    balance_due: 0,

    payment_method: method?.name ?? null,
    bank_account:   bank
      ? `${bank.name}${bank.account_number ? ` · ${bank.account_number}` : ''}`
      : null,

    allocations: buildAllocationsForReceipt(allocations, invoices, 'invoice'),

    qr_payload: null,
    banking: null,
    notes: payment.notes ?? null,
    terms: null,
  };
}

/** Same shape as customer payment, but the template is invoked with
 *  `paidTo: true` so the party label reads "Paid to" and the title
 *  defaults to "Vendor Payment". */
export function vendorPaymentToDocumentData(input: PaymentToDocInput): DocumentData {
  const doc = paymentToDocumentData(input);
  doc.title = 'Vendor Payment';
  // Paid to a supplier, against bills.
  if (doc.bill_to.link) doc.bill_to.link = { ...doc.bill_to.link, type: 'supplier' };
  doc.allocations = doc.allocations?.map(a => (a.link ? { ...a, link: { ...a.link, type: 'vendor_bill' } } : a));
  return doc;
}

// ────────────────────────────────────────────────────────────────────────────
// Phase 14.06 — Expense / GRN adapters.
//
// Both reuse the TaxInvoiceTemplate via title override. Expense lines are
// keyed off the expense_account_id (so the description becomes the account
// name); GRN lines are qty + cost only (no tax, no discount). This works
// because the template renders missing/zero columns gracefully.
// ────────────────────────────────────────────────────────────────────────────

const EXPENSE_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', confirmed: 'confirmed', void: 'void',
};

export interface ExpenseToDocInput {
  expense:  ExpenseRow;
  /** Multi-line items from expense_items. Empty array means single-line
   *  legacy mode — we fall back to the header expense_account_id. */
  items:    ExpenseItemRow[];
  supplier: ContactRow | null;
  company:  Company | null;
  /** Chart of accounts — used to resolve expense account names. */
  coa?:     CoaRow[];
  /** No longer read: the paid-from account comes from the posted ledger line
   *  (withPaymentDetails). Kept so existing callers still compile. */
  bankAccounts?: BankAccountRow[];
}

export function expenseToDocumentData({
  expense, items, supplier, company, coa,
}: ExpenseToDocInput): DocumentData {
  const coaById: Record<string, CoaRow> = {};
  for (const a of coa ?? []) coaById[a.id] = a;

  // Multi-line case — render each line as its own row with the expense
  // account name as the description. Single-line case — synthesise one
  // line from the expense header so the printout still has something to
  // show.
  const lines: LineItem[] = items.length > 0
    ? items.map((it, i) => {
        const acct = coaById[it.expense_account_id];
        return {
          index:       i + 1,
          sku:         acct?.code ?? null,
          description: it.description || acct?.name || 'Expense',
          quantity:    Number(it.quantity ?? 1),
          unit_code:   null,
          unit_price:  Number(it.unit_amount ?? 0),
          discount_percent: 0,
          discount_amount:  0,
          tax_rate:    Number(it.tax_rate ?? 0),
          tax_amount:  Number(it.tax_amount ?? 0),
          line_total:  Number(it.line_total ?? 0),
        };
      })
    : (() => {
        const acct = coaById[expense.expense_account_id];
        const amount = Number(expense.amount ?? 0);
        const tax    = Number(expense.tax_amount ?? 0);
        return [{
          index: 1,
          sku:   acct?.code ?? null,
          description: expense.description || acct?.name || 'Expense',
          quantity:    1,
          unit_code:   null,
          unit_price:  amount,
          discount_percent: 0,
          discount_amount:  0,
          tax_rate:    amount > 0 ? +(tax / amount * 100).toFixed(2) : 0,
          tax_amount:  tax,
          line_total:  amount + tax,
        }];
      })();

  const subtotal = lines.reduce((s, l) => s + (l.line_total - (l.tax_amount ?? 0)), 0);
  const taxTotal = Number(expense.tax_amount ?? 0);
  const total    = Number(expense.total_amount ?? subtotal + taxTotal);

  // The paid-from account now has its own "Payment details" section
  // (withPaymentDetails); the reference line carries only the reference.
  const refBits: string[] = [];
  if (expense.reference) refBits.push(expense.reference);

  return {
    type:   'standard_invoice',                 // template shape
    title:  'Expense Voucher',
    number: expense.expense_number,
    status: EXPENSE_STATUS_MAP[expense.status] ?? 'draft',
    date:   expense.date as unknown as string,
    due_date: null,
    reference: refBits.join(' · ') || null,
    // No currency column on expenses — the company's base currency is what
    // an expense is recorded in. A literal 'AED' printed dirhams on an
    // Indian company's voucher.
    currency: company?.base_currency ?? 'AED',

    company: companyToInfo(company),
    // No supplier picked = the payee was never recorded; say so rather than "—".
    bill_to: supplier ? contactToParty(supplier, 'supplier') : { ...contactToParty(null), name: 'Not recorded' },
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: 0,
    tax_total:      taxTotal,
    shipping_total: 0,
    grand_total:    total,
    // Not assumed: withPaymentDetails() sets paid / due from the posted
    // bank-cash ledger line. Until that is loaded nothing is shown as paid.
    paid_amount:    0,
    balance_due:    total,
    party_label:    'Paid To',

    vat_breakdown: [],

    qr_payload: null,
    banking: null,
    notes: null,
    terms: null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Goods Receipt Note → DocumentData
// ────────────────────────────────────────────────────────────────────────────

const GRN_STATUS_MAP: Record<string, DocumentStatus> = {
  draft: 'draft', received: 'confirmed', confirmed: 'confirmed', void: 'void',
};

export interface GRNToDocInput {
  grn:       GoodsReceiptRow;
  items:     GoodsReceiptItemRow[];
  supplier:  ContactRow | null;
  company:   Company | null;
  products?: ProductRow[];
  /** Optional linked PO number for the reference line. */
  linkedPoNumber?: string | null;
}

export function grnToDocumentData({
  grn, items, supplier, company, products, linkedPoNumber,
}: GRNToDocInput): DocumentData {
  const productById: Record<string, ProductRow> = {};
  for (const p of products ?? []) productById[p.id] = p;

  const lines: LineItem[] = items.map((it, i) => {
    const prod = productById[it.product_id];
    const qty  = Number(it.qty_received ?? 0);
    const cost = Number(it.unit_cost ?? 0);
    return {
      link:        it.product_id ? { type: 'product', id: it.product_id } : null,
      index:       i + 1,
      sku:         prod?.sku ?? null,
      brand:       prod?.brand_name ?? null,
      description: prod?.name ?? '—',
      description_ar: prod?.name_ar ?? null,
      quantity:    qty,
      unit_code:   unitOf(it),
      unit_price:  cost,
      discount_percent: 0,
      discount_amount:  0,
      tax_rate:    0,
      tax_amount:  0,
      line_total:  qty * cost,
    };
  });

  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);

  return {
    type:   'delivery_note',                    // shape: qty-focused
    title:  'Goods Receipt Note',
    number: grn.grn_number,
    status: GRN_STATUS_MAP[grn.status] ?? 'draft',
    date:   grn.date as unknown as string,
    due_date: null,
    reference: linkedPoNumber ? `Against PO: ${linkedPoNumber}` : null,
    reference_doc: linkedPoNumber ?? null,
    related: related(['purchase_order', grn.purchase_order_id, linkedPoNumber]),
    // As above: no currency column on goods_receipts, so the company's
    // base currency rather than a hardcoded dirham.
    currency: company?.base_currency ?? 'AED',

    company: companyToInfo(company),
    bill_to: contactToParty(supplier, 'supplier'),
    ship_to: null,

    items: lines,

    subtotal,
    discount_total: 0,
    tax_total:      0,
    shipping_total: 0,
    grand_total:    subtotal,
    paid_amount:    0,
    balance_due:    subtotal,

    vat_breakdown: [],

    qr_payload: null,
    banking: null,
    notes: grn.notes ?? null,
    terms: null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Payment details — the verified money movements behind a document
// ────────────────────────────────────────────────────────────────────────────

export type PaymentTraceKind = 'invoice' | 'vendor_bill' | 'expense' | 'credit_note' | 'debit_note';

function accountLabel(l: DocumentPaymentLine): string | null {
  if (!l.account_name) return null;
  const type = l.account_type === 'cash' ? 'Cash' : l.account_type === 'bank' ? 'Bank' : (l.account_type ?? '');
  const digits = (l.account_number ?? '').replace(/\s+/g, '');
  const masked = digits.length > 4 ? `••${digits.slice(-4)}` : digits;
  return [l.account_name, type && `(${type})`, masked && `· ${masked}`].filter(Boolean).join(' ');
}

const STATUS_LABEL: Record<string, string> = { void: 'Void', reversed: 'Reversed', reversal: 'Reversal' };

/** Maps verified payment lines to printable rows. Exported for tests. */
export function toPaymentDetailRows(kind: PaymentTraceKind, lines: DocumentPaymentLine[]): PaymentDetailRow[] {
  const inbound = kind === 'invoice' || kind === 'debit_note';
  return lines.map(l => ({
    kind: l.kind === 'refund' ? 'Refund' : l.kind === 'ledger' ? 'Paid' : inbound ? 'Receipt' : 'Payment',
    date: l.date,
    number: l.number,
    account: accountLabel(l),
    method: l.method,
    reference: l.reference,
    amount: l.amount + (l.kind === 'payment' ? l.discount : 0),
    status: STATUS_LABEL[l.status] ?? '',
    // Only receipts on an invoice and payments on a bill are documents with a page.
    link: l.kind === 'payment' && (kind === 'invoice' || kind === 'vendor_bill')
      ? { type: kind === 'invoice' ? 'customer_payment' : 'vendor_payment', id: l.id } : null,
  }));
}

/**
 * Adds the "Payment details" section to a document, from the records that
 * actually settle it. `lines` undefined = not loaded yet: the document is
 * returned unchanged. For an expense the paid / due figures themselves come
 * from the posted bank-cash line (credit − debit of the active entries), so a
 * voided or never-posted expense is never shown as PAID.
 */
export function withPaymentDetails(doc: DocumentData, kind: PaymentTraceKind, lines: DocumentPaymentLine[] | undefined): DocumentData {
  if (!lines) return doc;
  const rows = toPaymentDetailRows(kind, lines)
    // An expense's own reference (the supplier receipt no.) is the payment's reference.
    .map(r => (kind === 'expense' && !r.reference && doc.reference ? { ...r, reference: doc.reference } : r));
  const out: DocumentData = { ...doc, payment_details: rows };
  if (kind === 'expense') {
    const paid = roundMoneyPlain(lines.filter(l => l.kind === 'ledger' && l.status === 'posted')
      .reduce((s, l) => s + l.amount, 0));
    out.paid_amount = paid;
    out.balance_due = Math.max(roundMoneyPlain((doc.grand_total - paid)), 0);
    if (rows.length === 0) {
      out.payment_details_note = doc.status === 'draft'
        ? 'Not paid yet — a draft expense is paid when it is posted.'
        : 'No posted bank or cash entry was found for this expense.';
    }
  } else if (rows.length === 0 && doc.status !== 'draft') {
    out.payment_details_note = kind === 'credit_note' || kind === 'debit_note'
      ? 'No refunds or applications recorded.'
      : 'No payments recorded.';
  }
  return out;
}

// ── phase219 — Sales order and delivery note ────────────────────────────────

/** A sales order prints like a quotation: the same lines, taxes and totals. */
export function salesOrderToDocumentData({ order, items, warehouseName, ...rest }: {
  order: SalesOrderRow; items: SalesOrderItemRow[]; warehouseName?: string | null;
} & Omit<QuoteToDocInput, 'quote' | 'items'>): DocumentData {
  const doc = quoteToDocumentData({
    ...rest,
    quote: { ...order, quote_number: order.order_number, expiry_date: null } as unknown as SalesQuoteRow,
    items: items as unknown as SalesQuoteItemRow[],
  });
  return {
    ...doc, type: 'tax_invoice', title: 'Sales Order',
    due_date: order.expected_delivery_date, valid_until: null, warehouse_name: warehouseName ?? null,
    related: related(['quote', order.source_quote_id]),
  };
}

/**
 * A delivery note printed straight from an invoice: its goods, no prices, and a
 * line to sign. Only paper: it has the invoice's number and stores nothing
 * (stock left at the invoice, Doc 3 A1). Null when only services were sold.
 */
export function deliveryFromInvoice(input: InvoiceToDocInput): DocumentData | null {
  const services = new Set((input.products ?? []).filter((p) => p.type === 'service').map((p) => p.id));
  const goods = input.items.filter((i) => !i.product_id || !services.has(i.product_id));
  if (!goods.length) return null;
  const doc = invoiceToDocumentData({ ...input, items: goods });
  return {
    type: 'delivery_note', title: 'Delivery Note', hide_amounts: true,
    number: doc.number, date: doc.date, due_date: null, status: doc.status,
    reference: doc.reference, currency: doc.currency,
    warehouse_name: doc.warehouse_name, salesperson_name: doc.salesperson_name,
    party_label: 'Deliver To', company: doc.company, bill_to: doc.bill_to, ship_to: null,
    items: doc.items.map((l) => ({
      index: l.index, link: l.link, sku: l.sku, brand: l.brand, description: l.description, description_ar: l.description_ar,
      quantity: l.quantity, unit_code: l.unit_code, unit_price: 0, line_total: 0,
    })),
    subtotal: 0, tax_total: 0, shipping_total: 0, grand_total: 0, paid_amount: 0, balance_due: 0, vat_breakdown: [],
    qr_payload: null, banking: null, terms: null, signed_by: 'Received by (name and signature)', notes: null,
  };
}

/** What was handed over: quantities only, no prices, and a line to sign for it. */
export function deliveryNoteToDocumentData({ note, items, contact, company, products, orderNumber, warehouseName }: {
  note: DeliveryNoteRow; items: DeliveryNoteItemRow[]; contact: ContactRow | null; company: Company | null;
  products: ProductRow[]; orderNumber: string | null; warehouseName: string | null;
}): DocumentData {
  const byId = new Map(products.map((p) => [p.id, p]));
  // "Label: value" lines are printed as details by the templates.
  const people = [note.delivered_by && `Delivered by: ${note.delivered_by}`, note.received_by && `Received by: ${note.received_by}`].filter(Boolean);
  return {
    type: 'delivery_note', title: 'Delivery Note', hide_amounts: true,
    number: note.delivery_number, date: note.date, due_date: null,
    status: note.status === 'void' ? 'void' : note.status === 'delivered' ? 'confirmed' : 'draft',
    reference: orderNumber, reference_doc: orderNumber, related: related(['sales_order', note.sales_order_id, orderNumber]), currency: company?.base_currency ?? '',
    warehouse_name: warehouseName,
    party_label: 'Deliver To', company: companyToInfo(company), bill_to: contactToParty(contact), ship_to: null,
    items: items.map((it, i) => {
      const p = byId.get(it.product_id);
      return { index: i + 1, link: it.product_id ? { type: 'product', id: it.product_id } : null, sku: p?.sku ?? null, brand: p?.brand_name ?? null, description: it.description || p?.name || '—', description_ar: p?.name_ar ?? null,
               quantity: Number(it.quantity), unit_code: unitOf(it), unit_price: 0, line_total: 0 };
    }),
    subtotal: 0, tax_total: 0, shipping_total: 0, grand_total: 0, paid_amount: 0, balance_due: 0, vat_breakdown: [],
    qr_payload: null, banking: null, terms: null, signed_by: 'Received by (name and signature)',
    notes: [...people, note.notes].filter(Boolean).join('\n') || null,
  };
}
