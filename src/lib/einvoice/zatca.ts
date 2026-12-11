/**
 * ZATCA (Saudi Arabia) phase 2 — UBL 2.1 e-invoice builder, part Z1 (pure, offline).
 *
 * Builds the XML for a standard (B2B, type name 0100000) or simplified (B2C /
 * POS, 0200000) tax invoice, credit note (381) or debit note (383); works out
 * its invoice hash; and checks the inputs ZATCA rejects most often (address,
 * VAT number, identifiers). Signing (the UBLExtensions block and the phase 2
 * QR code) is Z2; sending to ZATCA is Z4. Nothing here changes a tax amount:
 * every figure comes from the canonical invoice, which takes them from the
 * posted document.
 *
 * Layout: the XML is written in canonical form (C14N) with no whitespace
 * between elements and no self-closed tags. Canonicalizing it again changes
 * nothing, so the hash ZATCA computes over the received file is the hash of
 * this exact text, minus the parts ZATCA leaves out (the XML declaration,
 * ext:UBLExtensions, cac:Signature and the QR reference).
 *
 * Checked against ZATCA's developer sandbox on 2026-12-11 (made-up company;
 * the run is recorded in docs/country-compliance-audit-2026-12.md, item 11):
 * standard + simplified invoices, credit and debit notes, odd unit prices
 * with discounts, cash rounding and a zero-rated export all passed with no
 * errors or warnings. Still to see in the simulation environment: the PIH
 * chain (the sandbox does not check it) and out-of-scope (VATEX-SA-OOS) lines.
 */
import type { CanonicalInvoice, CanonicalLine } from './canonical';

export const ZATCA_PROFILE_ID = 'reporting:1.0';
/** PIH of the first document of a chain: base64 of the hex SHA-256 of "0". */
export const ZATCA_FIRST_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';

const NS_INVOICE = 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
const NS_CAC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
const NS_CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
const NS_EXT = 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2';
const SAR = 'SAR';

export type ZatcaKind = 'standard' | 'simplified';
export type ZatcaDocType = 'invoice' | 'credit_note' | 'debit_note';
/** UNTDID 4461 subset ZATCA accepts: cash, credit, bank transfer, card. */
export type ZatcaPaymentMeans = '10' | '30' | '42' | '48';

/** Saudi national address. */
export interface ZatcaAddress {
  street: string | null;
  additional_street?: string | null;
  building_number: string | null;
  plot?: string | null;
  district: string | null;
  city: string | null;
  postal_code: string | null;
  country_code: string | null;
}

/** Party identification scheme (BR-KSA-08 seller / BR-KSA-14 buyer). */
export interface ZatcaPartyId { scheme: string; value: string }

export interface ZatcaExtras {
  kind: ZatcaKind;
  doc_type: ZatcaDocType;
  /** Invoice counter value (ICV) — the device counter + 1. */
  icv: number;
  /** Previous invoice hash (PIH) — the device's last hash, or ZATCA_FIRST_PIH. */
  pih: string;
  /** The document's own UUID (cbc:UUID), fixed once it joins the chain. */
  uuid: string;
  /** Issue time, HH:mm:ss (Riyadh time). */
  issue_time: string;
  /** Supply date (KSA-5). Defaults to the document date. */
  supply_date?: string | null;
  payment_means: ZatcaPaymentMeans;
  /** Credit / debit note: the reason (KSA-10) and the invoice it corrects. */
  note_reason?: string | null;
  billing_reference?: string | null;
  seller: { address: ZatcaAddress; id: ZatcaPartyId | null };
  buyer: { address: ZatcaAddress | null; id: ZatcaPartyId | null } | null;
}

/** Parts added at signing (Z2). Absent in Z1, and never part of the hash. */
export interface ZatcaSignedParts {
  ubl_extensions?: string | null;   // inner XML of ext:UBLExtensions
  qr?: string | null;               // base64 TLV
}

// ── Checks ───────────────────────────────────────────────────────────────────
export interface ZatcaIssue { code: string; field: string }

const SELLER_ID_SCHEMES = new Set(['CRN', 'MOM', 'MLS', '700', 'SAG', 'OTH']);
const BUYER_ID_SCHEMES = new Set(['TIN', 'CRN', 'MOM', 'MLS', '700', 'SAG', 'NAT', 'GCC', 'IQA', 'PAS', 'OTH']);

/** A Saudi VAT number: 15 digits, first and last digit 3 (BR-KSA-39/40). */
export function isSaudiVatNumber(v: string | null | undefined): boolean {
  return /^3\d{13}3$/.test((v ?? '').trim());
}

function checkAddress(a: ZatcaAddress | null, who: 'seller' | 'buyer', out: ZatcaIssue[]) {
  if (!a) { out.push({ code: 'address_missing', field: `${who}.address` }); return; }
  const saudi = (a.country_code ?? 'SA') === 'SA';
  if (!a.street?.trim()) out.push({ code: 'street_missing', field: `${who}.address.street` });
  if (!a.city?.trim()) out.push({ code: 'city_missing', field: `${who}.address.city` });
  if (saudi) {
    if (!/^\d{4}$/.test(a.building_number?.trim() ?? '')) out.push({ code: 'building_number_invalid', field: `${who}.address.building_number` });
    if (!/^\d{5}$/.test(a.postal_code?.trim() ?? '')) out.push({ code: 'postal_code_invalid', field: `${who}.address.postal_code` });
    if (!a.district?.trim()) out.push({ code: 'district_missing', field: `${who}.address.district` });
  }
}

/** Everything ZATCA would reject about the inputs. Empty = ready to build. */
export function checkZatcaInput(inv: CanonicalInvoice, x: ZatcaExtras): ZatcaIssue[] {
  const out: ZatcaIssue[] = [];
  if (inv.document.currency !== SAR) out.push({ code: 'currency_not_sar', field: 'document.currency' });
  if (!inv.supplier.legal_name?.trim()) out.push({ code: 'seller_name_missing', field: 'seller.name' });
  if (!isSaudiVatNumber(inv.supplier.tax_id)) out.push({ code: 'seller_vat_invalid', field: 'seller.vat' });
  if (!x.seller.id || !SELLER_ID_SCHEMES.has(x.seller.id.scheme) || !/^[A-Za-z0-9]+$/.test(x.seller.id.value))
    out.push({ code: 'seller_id_missing', field: 'seller.id' });
  checkAddress(x.seller.address, 'seller', out);
  if (!/^\d{2}:\d{2}:\d{2}$/.test(x.issue_time)) out.push({ code: 'issue_time_invalid', field: 'issue_time' });
  if (!Number.isInteger(x.icv) || x.icv < 1) out.push({ code: 'icv_invalid', field: 'icv' });
  if (!x.pih) out.push({ code: 'pih_missing', field: 'pih' });

  if (x.kind === 'standard') {
    if (!inv.buyer.legal_name?.trim()) out.push({ code: 'buyer_name_missing', field: 'buyer.name' });
    checkAddress(x.buyer?.address ?? null, 'buyer', out);
    const buyerVat = inv.buyer.tax_id?.trim();
    const buyerSaudi = (x.buyer?.address?.country_code ?? 'SA') === 'SA';
    if (buyerVat) {
      if (buyerSaudi && !isSaudiVatNumber(buyerVat)) out.push({ code: 'buyer_vat_invalid', field: 'buyer.vat' });
    } else if (!x.buyer?.id || !BUYER_ID_SCHEMES.has(x.buyer.id.scheme)) {
      out.push({ code: 'buyer_id_missing', field: 'buyer.id' });
    }
  }
  if (x.doc_type !== 'invoice') {
    if (!x.billing_reference?.trim()) out.push({ code: 'billing_reference_missing', field: 'billing_reference' });
    if (!x.note_reason?.trim()) out.push({ code: 'note_reason_missing', field: 'note_reason' });
  }

  if (inv.lines.length === 0) out.push({ code: 'no_lines', field: 'lines' });
  // The lines must add up to the document: a header-level discount that is
  // not on the lines would make ZATCA's totals differ from the posted ones.
  const lineSum = round2(inv.lines.reduce((s, l) => s + round2(l.taxable_value) + round2(l.total_tax), 0));
  if (Math.abs(round2(lineSum + inv.totals.round_off) - round2(inv.totals.grand_total)) > 0.01)
    out.push({ code: 'totals_mismatch', field: 'totals' });
  inv.lines.forEach((l, i) => {
    const cat = zatcaCategory(l);
    if (cat === null) out.push({ code: 'line_category_unsupported', field: `lines[${i}]` });
    else if (cat === 'S' && !(l.tax_rate > 0)) out.push({ code: 'line_standard_rate_zero', field: `lines[${i}]` });
    else if (cat !== 'S' && zatcaExemption(l) === null) out.push({ code: 'line_exemption_reason_missing', field: `lines[${i}]` });
    if (!(l.quantity > 0)) out.push({ code: 'line_quantity_invalid', field: `lines[${i}]` });
  });
  return out;
}

// ── Tax categories ───────────────────────────────────────────────────────────
type ZatcaCategory = 'S' | 'Z' | 'E' | 'O';

function zatcaCategory(l: CanonicalLine): ZatcaCategory | null {
  switch (l.tax_category_code) {
    case 'S': case 'Z': case 'E': case 'O': return l.tax_category_code;
    default: return null;   // reverse charge (AE) is not an outbound Saudi category
  }
}

/** VATEX-SA reason for a non-standard line, or null when none can be given. */
function zatcaExemption(l: CanonicalLine): { code: string; text: string } | null {
  const own = l.exemption_reason_code?.trim();
  if (own && /^VATEX-SA-/.test(own)) return { code: own, text: own };
  if (l.treatment === 'export') return l.is_service
    ? { code: 'VATEX-SA-33', text: 'Export of services' }
    : { code: 'VATEX-SA-32', text: 'Export of goods' };
  if (l.treatment === 'out_of_scope') return { code: 'VATEX-SA-OOS', text: 'Not subject to VAT' };
  return null;
}

// ── Canonical XML writer ─────────────────────────────────────────────────────
// C14N text escaping: & < > and CR; attribute escaping: & < " TAB LF CR.
function text(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
}
function attr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');
}
/** An element. Attributes are given already in canonical order. */
function e(tag: string, inner: string | Array<string | null | false>, attrs?: Array<[string, string]>): string {
  const a = (attrs ?? []).map(([k, v]) => ` ${k}="${attr(v)}"`).join('');
  const body = Array.isArray(inner) ? inner.filter((x): x is string => typeof x === 'string').join('') : text(inner);
  return `<${tag}${a}>${body}</${tag}>`;
}
function opt(tag: string, v: string | null | undefined): string | null {
  return v && v.trim() ? e(tag, v.trim()) : null;
}
function round2(n: number): number { return Math.round((n + Number.EPSILON) * 100) / 100; }
function money(tag: string, v: number): string {
  return e(tag, round2(v).toFixed(2), [['currencyID', SAR]]);
}
/** Up to 6 decimals, at least 2, no trailing zeros beyond that. */
function decimal(v: number, min = 2, max = 6): string {
  const s = v.toFixed(max).replace(/0+$/, '');
  const [i, f = ''] = s.split('.');
  return `${i}.${f.padEnd(min, '0')}`;
}
function qty(v: number): string {
  return v.toFixed(6).replace(/\.?0+$/, '') || '0';
}

function address(a: ZatcaAddress): string {
  return e('cac:PostalAddress', [
    opt('cbc:StreetName', a.street),
    opt('cbc:AdditionalStreetName', a.additional_street),
    opt('cbc:BuildingNumber', a.building_number),
    opt('cbc:PlotIdentification', a.plot),
    opt('cbc:CitySubdivisionName', a.district),
    opt('cbc:CityName', a.city),
    opt('cbc:PostalZone', a.postal_code),
    e('cac:Country', [e('cbc:IdentificationCode', a.country_code || 'SA')]),
  ]);
}

function party(name: string, vat: string | null, id: ZatcaPartyId | null, addr: ZatcaAddress | null): string {
  return e('cac:Party', [
    id ? e('cac:PartyIdentification', [e('cbc:ID', id.value, [['schemeID', id.scheme]])]) : null,
    addr ? address(addr) : null,
    vat ? e('cac:PartyTaxScheme', [e('cbc:CompanyID', vat), e('cac:TaxScheme', [e('cbc:ID', 'VAT')])])
        : e('cac:PartyTaxScheme', [e('cac:TaxScheme', [e('cbc:ID', 'VAT')])]),
    name.trim() ? e('cac:PartyLegalEntity', [e('cbc:RegistrationName', name.trim())]) : null,
  ]);
}

function typeCode(t: ZatcaDocType): string {
  return t === 'credit_note' ? '381' : t === 'debit_note' ? '383' : '388';
}

interface TaxGroup { cat: ZatcaCategory; rate: number; taxable: number; tax: number; reason: { code: string; text: string } | null }

function taxGroups(lines: CanonicalLine[]): TaxGroup[] {
  const map = new Map<string, TaxGroup>();
  for (const l of lines) {
    const cat = zatcaCategory(l) ?? 'S';
    const rate = cat === 'S' ? l.tax_rate : 0;
    const reason = cat === 'S' ? null : zatcaExemption(l);
    const key = `${cat}|${rate}|${reason?.code ?? ''}`;
    const g = map.get(key) ?? { cat, rate, taxable: 0, tax: 0, reason };
    g.taxable = round2(g.taxable + l.taxable_value);
    g.tax = round2(g.tax + l.total_tax);
    map.set(key, g);
  }
  return [...map.values()];
}

function taxCategory(tag: 'cac:TaxCategory' | 'cac:ClassifiedTaxCategory', cat: ZatcaCategory, rate: number,
  reason: { code: string; text: string } | null): string {
  return e(tag, [
    e('cbc:ID', cat, [['schemeAgencyID', '6'], ['schemeID', 'UN/ECE 5305']]),
    e('cbc:Percent', rate.toFixed(2)),
    reason && tag === 'cac:TaxCategory' ? e('cbc:TaxExemptionReasonCode', reason.code) : null,
    reason && tag === 'cac:TaxCategory' ? e('cbc:TaxExemptionReason', reason.text) : null,
    e('cac:TaxScheme', [e('cbc:ID', 'VAT', [['schemeAgencyID', '6'], ['schemeID', 'UN/ECE 5153']])]),
  ]);
}

function invoiceLine(l: CanonicalLine): string {
  const cat = zatcaCategory(l) ?? 'S';
  const rate = cat === 'S' ? l.tax_rate : 0;
  const net = round2(l.taxable_value);
  const tax = round2(l.total_tax);
  return e('cac:InvoiceLine', [
    e('cbc:ID', String(l.sl_no)),
    e('cbc:InvoicedQuantity', qty(l.quantity), [['unitCode', l.unit || 'PCE']]),
    money('cbc:LineExtensionAmount', net),
    e('cac:TaxTotal', [money('cbc:TaxAmount', tax), money('cbc:RoundingAmount', net + tax)]),
    e('cac:Item', [e('cbc:Name', l.description || '-'), taxCategory('cac:ClassifiedTaxCategory', cat, rate, null)]),
    // Discounts are folded into the net unit price (passed ZATCA's sandbox).
    e('cac:Price', [e('cbc:PriceAmount', decimal(net / l.quantity), [['currencyID', SAR]])]),
  ]);
}

/**
 * The ZATCA XML for a document. `inv` comes from buildCanonicalInvoice; the
 * chain values (ICV, PIH, UUID) and Saudi address come in `x`. Call
 * checkZatcaInput first: this does not refuse bad input, it writes it.
 */
export function buildZatcaXml(inv: CanonicalInvoice, x: ZatcaExtras, signed: ZatcaSignedParts = {}): string {
  const groups = taxGroups(inv.lines);
  const lineExt = round2(inv.lines.reduce((s, l) => s + round2(l.taxable_value), 0));
  const taxTotal = round2(groups.reduce((s, g) => s + g.tax, 0));
  const inclusive = round2(lineExt + taxTotal);
  const rounding = round2(inv.totals.round_off);
  const isNote = x.doc_type !== 'invoice';
  const buyerAddress = x.buyer?.address ?? null;
  const showBuyer = x.kind === 'standard' || !!inv.buyer.legal_name?.trim() || !!buyerAddress;

  const root = e('Invoice', [
    signed.ubl_extensions ? `<ext:UBLExtensions>${signed.ubl_extensions}</ext:UBLExtensions>` : null,
    e('cbc:ProfileID', ZATCA_PROFILE_ID),
    e('cbc:ID', inv.document.number),
    e('cbc:UUID', x.uuid),
    e('cbc:IssueDate', inv.document.date),
    e('cbc:IssueTime', x.issue_time),
    e('cbc:InvoiceTypeCode', typeCode(x.doc_type), [['name', x.kind === 'standard' ? '0100000' : '0200000']]),
    e('cbc:DocumentCurrencyCode', SAR),
    e('cbc:TaxCurrencyCode', SAR),
    isNote ? e('cac:BillingReference', [e('cac:InvoiceDocumentReference', [e('cbc:ID', x.billing_reference ?? '')])]) : null,
    e('cac:AdditionalDocumentReference', [e('cbc:ID', 'ICV'), e('cbc:UUID', String(x.icv))]),
    e('cac:AdditionalDocumentReference', [e('cbc:ID', 'PIH'),
      e('cac:Attachment', [e('cbc:EmbeddedDocumentBinaryObject', x.pih, [['mimeCode', 'text/plain']])])]),
    signed.qr ? e('cac:AdditionalDocumentReference', [e('cbc:ID', 'QR'),
      e('cac:Attachment', [e('cbc:EmbeddedDocumentBinaryObject', signed.qr, [['mimeCode', 'text/plain']])])]) : null,
    e('cac:Signature', [
      e('cbc:ID', 'urn:oasis:names:specification:ubl:signature:Invoice'),
      e('cbc:SignatureMethod', 'urn:oasis:names:specification:ubl:dsig:enveloped:xades'),
    ]),
    e('cac:AccountingSupplierParty', [party(inv.supplier.legal_name, inv.supplier.tax_id, x.seller.id, x.seller.address)]),
    e('cac:AccountingCustomerParty', showBuyer
      ? [party(inv.buyer.legal_name ?? '', inv.buyer.tax_id?.trim() || null, inv.buyer.tax_id?.trim() ? null : (x.buyer?.id ?? null), buyerAddress)]
      : []),
    e('cac:Delivery', [e('cbc:ActualDeliveryDate', x.supply_date || inv.document.date)]),
    e('cac:PaymentMeans', [e('cbc:PaymentMeansCode', x.payment_means), isNote ? opt('cbc:InstructionNote', x.note_reason) : null]),
    e('cac:TaxTotal', [money('cbc:TaxAmount', taxTotal)]),
    e('cac:TaxTotal', [
      money('cbc:TaxAmount', taxTotal),
      ...groups.map((g) => e('cac:TaxSubtotal', [
        money('cbc:TaxableAmount', g.taxable),
        money('cbc:TaxAmount', g.tax),
        taxCategory('cac:TaxCategory', g.cat, g.rate, g.reason),
      ])),
    ]),
    e('cac:LegalMonetaryTotal', [
      money('cbc:LineExtensionAmount', lineExt),
      money('cbc:TaxExclusiveAmount', lineExt),
      money('cbc:TaxInclusiveAmount', inclusive),
      money('cbc:AllowanceTotalAmount', 0),
      money('cbc:PrepaidAmount', 0),
      rounding !== 0 ? money('cbc:PayableRoundingAmount', rounding) : null,
      money('cbc:PayableAmount', inclusive + rounding),
    ]),
    ...inv.lines.map(invoiceLine),
  ], [['xmlns', NS_INVOICE], ['xmlns:cac', NS_CAC], ['xmlns:cbc', NS_CBC], ['xmlns:ext', NS_EXT]]);

  return `<?xml version="1.0" encoding="UTF-8"?>\n${root}`;
}

// ── Hash ─────────────────────────────────────────────────────────────────────
/**
 * The text ZATCA hashes: the document without the XML declaration,
 * ext:UBLExtensions, cac:Signature and the QR reference. Works on the output
 * of buildZatcaXml (canonical, no whitespace between elements).
 */
export function zatcaHashText(xml: string): string {
  return xml
    .replace(/^<\?xml[^>]*\?>\n?/, '')
    .replace(/<ext:UBLExtensions>[\s\S]*?<\/ext:UBLExtensions>/, '')
    .replace(/<cac:Signature><cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice<\/cbc:ID>[\s\S]*?<\/cac:Signature>/, '')
    .replace(/<cac:AdditionalDocumentReference><cbc:ID>QR<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, '');
}

/** Invoice hash: base64 of the binary SHA-256 of zatcaHashText(xml). */
export async function zatcaInvoiceHash(xml: string): Promise<string> {
  const bytes = new TextEncoder().encode(zatcaHashText(xml));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let bin = '';
  for (const b of digest) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Standard (B2B) when the buyer has a VAT number or is marked registered; else simplified (B2C). */
export function zatcaKindForBuyer(buyer: { tax_id?: string | null; buyer_type?: string | null } | null): ZatcaKind {
  if (!buyer) return 'simplified';
  return buyer.tax_id?.trim() || buyer.buyer_type === 'registered' ? 'standard' : 'simplified';
}
