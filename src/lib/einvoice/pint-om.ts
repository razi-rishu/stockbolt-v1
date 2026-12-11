/**
 * Oman PINT OM (Peppol, Fawtara) UBL 2.1 builder — invoices and credit notes
 * (pure, offline). Part O1 of the Oman e-invoicing programme, phase197.
 *
 * Built from the Peppol PINT OM Billing specification v1.0.1 (docs.peppol.eu/
 * poac/om, PDK 1.4.4, July 2026). Oman runs the five-corner Peppol model: the
 * seller's accredited service provider validates the file, delivers it to the
 * buyer and reports it to the Tax Authority, so this builds the XML only.
 *
 * What is Oman's own (vs PINT AE):
 *   BTOM-001  20-position transaction type, on the type code's name attribute
 *   BTOM-002  document UUID, version 5 (name-based) — omanDocumentUuid()
 *   BTOM-024/026  seller / buyer zone (CL-13-OM): mainland or a special zone
 *   BTOM-032  credit note reason (CL-02-OM) on the billing reference
 *   VAT categories S / E / O / Z only; E carries a VATEX-OM code, Z a VATZR-OM code
 *   HS code on goods lines; amounts in the currency's decimals (OMR: 3)
 *
 * VERIFY with the provider's validator before going live (the spec pages did
 * not show them literally): the CustomizationID value, the endpoint scheme
 * 0248, the HS listID, the line VAT element, the v5 UUID namespace, and
 * whether document totals take 2 or 3 decimals in OMR.
 *
 * Deterministic output (stable order, 2-space indent) so tests lock the format.
 * All amounts come from the canonical; no tax is recomputed.
 */
import type { CanonicalInvoice, CanonicalLine, CanonicalParty } from './canonical';
import { roundMoney, toFixedMoney } from '../money';

const NS = {
  invoice: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  credit: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
};
export const PINT_OM_CUSTOMIZATION_ID = 'urn:peppol:pint:billing-1@om-1';
export const PINT_OM_PROFILE_ID = 'urn:peppol:bis:billing';
/** CEF EAS scheme for an Oman VAT number (OM:VAT). */
export const PINT_OM_ENDPOINT_SCHEME = '0248';
const VAT = 'VAT';
const OMR = 'OMR';
/** Prior-document UUID for an invoice issued before e-invoicing went live. */
export const OM_LEGACY_UUID = '00000000-0000-0000-0000-000000000000';

// ── Code lists ───────────────────────────────────────────────────────────────
/** CL-13-OM — where a party sits: mainland Oman, a free / special zone, or other. */
export const OM_ZONE_CODES = ['MO', 'AFZ', 'SHRFZ', 'SEZAD', 'SLLFZ', 'OTH'] as const;
export type OmanZoneCode = typeof OM_ZONE_CODES[number];
const SPECIAL_ZONES = new Set<string>(['AFZ', 'SHRFZ', 'SEZAD', 'SLLFZ']);
export function isOmanZoneCode(v: unknown): v is OmanZoneCode {
  return typeof v === 'string' && (OM_ZONE_CODES as readonly string[]).includes(v);
}

const two = (n: number) => String(n).padStart(2, '0');
/** CL-05-OM — why a supply is exempt (VAT category E). */
export const OM_EXEMPTION_REASONS = Array.from({ length: 12 }, (_, i) => `VATEX-OM-${two(i + 1)}`);
/** CL-10-OM — why a supply is zero rated (VAT category Z). */
export const OM_ZERO_RATING_REASONS = Array.from({ length: 16 }, (_, i) => `VATZR-OM-${two(i + 1)}`);
/**
 * The reason codes a product or line may carry in Oman: exemption reasons
 * when it is exempt, zero-rating reasons when it is zero rated, else none.
 */
export function omanReasonCodes(treatment: string | null | undefined): string[] {
  if (treatment === 'exempt') return OM_EXEMPTION_REASONS;
  if (treatment === 'zero_rated') return OM_ZERO_RATING_REASONS;
  return [];
}
const ZR_EXPORT_SERVICE = 'VATZR-OM-09';
const ZR_EXPORT_GOODS = 'VATZR-OM-10';

/** CL-02-OM — credit / debit note reasons. */
export type OmanNoteReason = 'CAN' | 'VAT' | 'VAL' | 'QTY' | 'OTH';
/**
 * A StockBolt credit note reason (credit_notes.reason) as a CL-02-OM code:
 * a return or damaged goods cancel the supply; a rebate or price correction
 * changes its value; anything else is "other".
 */
export function omanNoteReasonCode(reason: string | null | undefined): OmanNoteReason {
  switch (reason) {
    case 'return':
    case 'damage': return 'CAN';
    case 'rebate':
    case 'price_correction': return 'VAL';
    default: return 'OTH';
  }
}

// ── Transaction type (BTOM-001, CL-03-OM) ────────────────────────────────────
export type OmanKind = 'full' | 'simplified';
const POS = { full: 1, simplified: 2, export: 7, special_zone: 14 } as const;

/** Full tax invoice when the buyer has a VAT number or is marked registered; else simplified. */
export function omanKindForBuyer(buyer: { tax_id?: string | null; buyer_type?: string | null } | null): OmanKind {
  if (!buyer) return 'simplified';
  return buyer.tax_id?.trim() || buyer.buyer_type === 'registered' ? 'full' : 'simplified';
}

/** A party is in a special zone when its CL-13-OM code is one of the four zones. */
export function isSpecialZone(code: string | null | undefined): boolean {
  return SPECIAL_ZONES.has(code ?? '');
}

/** The 20-character BTOM-001 value: full or simplified, plus export and special zone. */
export function omanTransactionType(t: { kind: OmanKind; is_export: boolean; special_zone: boolean }): string {
  const bits = Array<string>(20).fill('0');
  bits[POS[t.kind] - 1] = '1';
  if (t.is_export) bits[POS.export - 1] = '1';
  if (t.special_zone) bits[POS.special_zone - 1] = '1';
  return bits.join('');
}

// ── Version 5 UUID (BTOM-002) ────────────────────────────────────────────────
const DNS_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

function uuidBytes(u: string): Uint8Array {
  const hex = u.replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** RFC 4122 version 5 (SHA-1, name-based) UUID of `name` in `namespace`. */
export async function uuidV5(name: string, namespace: string): Promise<string> {
  const ns = uuidBytes(namespace);
  const nm = new TextEncoder().encode(name);
  const buf = new Uint8Array(ns.length + nm.length);
  buf.set(ns, 0);
  buf.set(nm, ns.length);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', buf)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/**
 * The document's BTOM-002 UUID: version 5 of its StockBolt id, in a namespace
 * that is itself the version 5 UUID of "stockbolt.online". The same document
 * always gets the same UUID, so a credit note can name its invoice's UUID.
 */
export async function omanDocumentUuid(document_id: string): Promise<string> {
  return uuidV5(document_id.toLowerCase(), await uuidV5('stockbolt.online', DNS_NAMESPACE));
}

export const UUID_V5_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-5[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;

// ── Inputs ───────────────────────────────────────────────────────────────────
export interface OmanExtras {
  kind: OmanKind;
  /** The document's version 5 UUID (omanDocumentUuid). */
  uuid: string;
  seller_zone: string | null;
  buyer_zone: string | null;
  /** Credit note: CL-02-OM reason, and the corrected invoice's UUID (OM_LEGACY_UUID if older than e-invoicing). */
  note_reason?: OmanNoteReason | null;
  preceding_uuid?: string | null;
}

/** An Oman VAT number: OM + 10 characters (same rule as the tax registration check, phase132). */
export function isOmanVatNumber(v: string | null | undefined): boolean {
  return /^OM[0-9]{9}[0-9X]$/.test((v ?? '').trim());
}

export interface OmanIssue { code: string; field: string; severity: 'error' | 'warning' }

/** What an Oman provider would reject (errors) or may query (warnings). */
export function checkPintOmInput(inv: CanonicalInvoice, x: OmanExtras): OmanIssue[] {
  const out: OmanIssue[] = [];
  const err = (code: string, field: string) => out.push({ code, field, severity: 'error' });
  const warn = (code: string, field: string) => out.push({ code, field, severity: 'warning' });
  const d = inv.document;
  const credit = d.kind === 'credit_note';

  if (d.seller_tax_registered === false) err('seller_not_registered', 'seller.vat');
  if (!inv.supplier.legal_name?.trim()) err('seller_name_missing', 'seller.name');
  if (!isOmanVatNumber(inv.supplier.tax_id)) err('seller_vat_invalid', 'seller.vat');
  if (!inv.supplier.address_line?.trim()) err('seller_street_missing', 'seller.address.street');
  if (!inv.supplier.city?.trim()) err('seller_city_missing', 'seller.address.city');
  if (!isOmanZoneCode(x.seller_zone)) err('seller_zone_missing', 'seller.zone');
  if (!UUID_V5_PATTERN.test(x.uuid)) err('uuid_invalid', 'uuid');

  if (x.kind === 'full') {
    if (!inv.buyer.legal_name?.trim()) err('buyer_name_missing', 'buyer.name');
    if (!inv.buyer.address_line?.trim()) err('buyer_street_missing', 'buyer.address.street');
    if (!inv.buyer.city?.trim()) err('buyer_city_missing', 'buyer.address.city');
    const buyerOman = (inv.buyer.country_code ?? 'OM') === 'OM';
    if (buyerOman && !d.is_export) {
      if (inv.buyer.tax_id?.trim() && !isOmanVatNumber(inv.buyer.tax_id)) err('buyer_vat_invalid', 'buyer.vat');
      // A full tax invoice names the buyer by VAT number or another ID.
      if (!inv.buyer.tax_id?.trim() && !inv.buyer.registration?.number) err('buyer_vat_missing', 'buyer.vat');
      if (!isOmanZoneCode(x.buyer_zone)) err('buyer_zone_missing', 'buyer.zone');
    }
  }
  if (d.is_export && !inv.buyer.country_code) err('buyer_country_missing', 'buyer.country');

  if (credit) {
    if (!d.preceding) err('preceding_missing', 'preceding');
    if (!x.note_reason) err('note_reason_missing', 'note_reason');
    if (!x.preceding_uuid) err('preceding_uuid_missing', 'preceding.uuid');
  }

  inv.lines.forEach((l, i) => {
    const f = `lines[${i}]`;
    const cat = omanCategory(l);
    if (cat === null) err('category_unsupported', `${f}.tax_category`);
    if (cat === 'E' && !OM_EXEMPTION_REASONS.includes(l.exemption_reason_code ?? '')) err('exemption_reason_missing', `${f}.exemption_reason`);
    if (cat === 'Z' && !zeroRatingReason(l, d.is_export)) err('zero_rating_reason_missing', `${f}.zero_rating_reason`);
    if (cat === 'S' && l.tax_rate <= 0) err('standard_rate_missing', `${f}.tax_rate`);
    if (!l.is_service) {
      const hs = (l.hsn_code ?? '').replace(/\D/g, '');
      if (!hs) warn('hs_code_missing', `${f}.hs_code`);
      else if (hs.length !== 12) warn('hs_code_length', `${f}.hs_code`);
    }
  });
  return out;
}

// ── XML ──────────────────────────────────────────────────────────────────────
interface XmlNode { tag: string; attrs?: Record<string, string>; text?: string; children?: XmlNode[] }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => esc(s).replace(/"/g, '&quot;');
function el(tag: string, children: Array<XmlNode | null>, attrs?: Record<string, string>): XmlNode {
  return { tag, attrs, children: children.filter((c): c is XmlNode => c !== null) };
}
const leaf = (tag: string, text: string, attrs?: Record<string, string>): XmlNode => ({ tag, attrs, text });
const opt = (tag: string, text: string | null | undefined, attrs?: Record<string, string>) => (text ? leaf(tag, text, attrs) : null);
function render(node: XmlNode, indent: number): string {
  const pad = '  '.repeat(indent);
  const attrs = node.attrs ? Object.entries(node.attrs).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('') : '';
  if (node.children && node.children.length) {
    return `${pad}<${node.tag}${attrs}>\n${node.children.map((c) => render(c, indent + 1)).join('\n')}\n${pad}</${node.tag}>`;
  }
  if (node.text !== undefined) return `${pad}<${node.tag}${attrs}>${esc(node.text)}</${node.tag}>`;
  return `${pad}<${node.tag}${attrs}/>`;
}

/** Oman VAT category: S / E / O / Z. Reverse charge has no Oman sales category (null). */
function omanCategory(l: CanonicalLine): 'S' | 'E' | 'O' | 'Z' | null {
  const c = l.tax_category_code;
  return c === 'S' || c === 'E' || c === 'O' || c === 'Z' ? c : null;
}

/** The line's zero-rating reason: the one chosen, else the export reason for an export. */
function zeroRatingReason(l: CanonicalLine, is_export: boolean): string | null {
  if (l.zero_rating_reason_code && OM_ZERO_RATING_REASONS.includes(l.zero_rating_reason_code)) return l.zero_rating_reason_code;
  if (is_export || l.treatment === 'export') return l.is_service ? ZR_EXPORT_SERVICE : ZR_EXPORT_GOODS;
  return null;
}

function reasonFor(l: CanonicalLine, is_export: boolean): string | null {
  const cat = omanCategory(l);
  if (cat === 'E') return l.exemption_reason_code ?? null;
  if (cat === 'Z') return zeroRatingReason(l, is_export);
  return null;
}

interface Ctx { cur: string; is_export: boolean }
/** currencyID-tagged amount at the currency's decimals (OMR: 3). */
const money = (c: Ctx, tag: string, v: number) => leaf(tag, toFixedMoney(v, c.cur), { currencyID: c.cur });
const roundC = (c: Ctx, n: number) => roundMoney(n, c.cur);
/** A VAT rate as written in the file: always two decimals ("5.00"). */
const PERCENT_DP = 2;

function categoryNode(tag: string, code: string, percent: number, reason: string | null): XmlNode {
  return el(tag, [
    leaf('cbc:ID', code),
    code === 'O' ? null : leaf('cbc:Percent', (code === 'S' ? percent : 0).toFixed(PERCENT_DP)),
    code === 'E' || code === 'Z' ? opt('cbc:TaxExemptionReasonCode', reason) : null,
    el('cac:TaxScheme', [leaf('cbc:ID', VAT)]),
  ]);
}

function partyNode(wrapper: string, p: CanonicalParty, zone: string | null, endpoint: boolean): XmlNode {
  const endpointId = p.peppol_endpoint_id || p.tax_id;
  return el(wrapper, [el('cac:Party', [
    endpoint && endpointId ? leaf('cbc:EndpointID', endpointId, { schemeID: PINT_OM_ENDPOINT_SCHEME }) : null,
    el('cac:PostalAddress', [
      opt('cbc:StreetName', p.address_line),
      opt('cbc:CityName', p.city),
      opt('cbc:PostalZone', p.pincode),
      opt('cbc:CountrySubentityCode', zone),
      el('cac:Country', [leaf('cbc:IdentificationCode', p.country_code || 'OM')]),
    ]),
    p.tax_id ? el('cac:PartyTaxScheme', [leaf('cbc:CompanyID', p.tax_id), el('cac:TaxScheme', [leaf('cbc:ID', VAT)])]) : null,
    el('cac:PartyLegalEntity', [
      leaf('cbc:RegistrationName', p.legal_name),
      opt('cbc:CompanyID', p.registration?.number ?? null),
    ]),
  ])]);
}

function taxSubtotals(inv: CanonicalInvoice, c: Ctx): XmlNode[] {
  const groups = new Map<string, { code: string; rate: number; reason: string | null; taxable: number; tax: number }>();
  for (const l of inv.lines) {
    const code = omanCategory(l) ?? 'S';
    const reason = reasonFor(l, c.is_export);
    const key = `${code}@${l.tax_rate}@${reason ?? ''}`;
    const g = groups.get(key) ?? { code, rate: l.tax_rate, reason, taxable: 0, tax: 0 };
    g.taxable += l.taxable_value;
    g.tax += l.total_tax;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => el('cac:TaxSubtotal', [
    money(c, 'cbc:TaxableAmount', roundC(c, g.taxable)),
    money(c, 'cbc:TaxAmount', g.code === 'S' ? roundC(c, g.tax) : 0),
    categoryNode('cac:TaxCategory', g.code, g.rate, g.reason),
  ]));
}

function lineNode(l: CanonicalLine, c: Ctx, credit: boolean): XmlNode {
  const code = omanCategory(l) ?? 'S';
  const qty = l.quantity || 1;
  const discountPerUnit = roundC(c, l.discount_amount / qty);
  const net = roundC(c, l.unit_price - discountPerUnit);
  const hs = (l.hsn_code ?? '').replace(/\D/g, '');
  return el(credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine', [
    leaf('cbc:ID', String(l.sl_no)),
    leaf(credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', String(l.quantity), { unitCode: l.unit ?? 'H87' }),
    money(c, 'cbc:LineExtensionAmount', l.taxable_value),
    // Line VAT (BTOM-016).
    el('cac:TaxTotal', [money(c, 'cbc:TaxAmount', code === 'S' ? l.total_tax : 0)]),
    el('cac:Item', [
      leaf('cbc:Description', l.description),
      leaf('cbc:Name', l.description),
      !l.is_service && hs ? el('cac:CommodityClassification', [leaf('cbc:ItemClassificationCode', hs, { listID: 'HS' })]) : null,
      categoryNode('cac:ClassifiedTaxCategory', code, l.tax_rate, reasonFor(l, c.is_export)),
    ]),
    el('cac:Price', [
      money(c, 'cbc:PriceAmount', net),
      leaf('cbc:BaseQuantity', '1', { unitCode: l.unit ?? 'H87' }),
      discountPerUnit > 0
        ? el('cac:AllowanceCharge', [
            leaf('cbc:ChargeIndicator', 'false'),
            money(c, 'cbc:Amount', discountPerUnit),
            money(c, 'cbc:BaseAmount', l.unit_price),
          ])
        : null,
    ]),
  ]);
}

/** PINT OM XML for a canonical invoice or credit note (`document.kind`). */
export function buildPintOmXml(inv: CanonicalInvoice, x: OmanExtras): string {
  const d = inv.document;
  const credit = d.kind === 'credit_note';
  const c: Ctx = { cur: d.currency, is_export: !!d.is_export };
  const foreign = d.currency !== OMR;
  const rate = d.exchange_rate && d.exchange_rate > 0 ? d.exchange_rate : null;
  const flags = omanTransactionType({
    kind: x.kind,
    is_export: !!d.is_export,
    special_zone: isSpecialZone(x.seller_zone) || isSpecialZone(x.buyer_zone),
  });
  const omr: Ctx = { ...c, cur: OMR };
  const lineSum = roundC(c, inv.lines.reduce((s, l) => s + l.taxable_value, 0));
  const taxInclusive = roundC(c, lineSum + inv.totals.tax_total);

  const children: Array<XmlNode | null> = [
    leaf('cbc:CustomizationID', PINT_OM_CUSTOMIZATION_ID),
    leaf('cbc:ProfileID', PINT_OM_PROFILE_ID),
    leaf('cbc:ID', d.number),
    leaf('cbc:UUID', x.uuid),
    leaf('cbc:IssueDate', d.date),
    credit ? null : opt('cbc:DueDate', d.due_date),
    leaf(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', credit ? '381' : '380', { name: flags }),
    leaf('cbc:DocumentCurrencyCode', d.currency),
    foreign ? leaf('cbc:TaxCurrencyCode', OMR) : null,
    opt('cbc:BuyerReference', d.reference),
    credit && d.preceding
      ? el('cac:BillingReference', [el('cac:InvoiceDocumentReference', [
          leaf('cbc:ID', d.preceding.number),
          opt('cbc:UUID', x.preceding_uuid ?? null),
          opt('cbc:IssueDate', d.preceding.date),
          opt('cbc:DocumentStatusCode', x.note_reason ?? null),
        ])])
      : null,
    partyNode('cac:AccountingSupplierParty', inv.supplier, x.seller_zone, true),
    partyNode('cac:AccountingCustomerParty', inv.buyer, x.buyer_zone, x.kind === 'full'),
    foreign && rate
      ? el('cac:TaxExchangeRate', [
          leaf('cbc:SourceCurrencyCode', d.currency),
          leaf('cbc:TargetCurrencyCode', OMR),
          leaf('cbc:CalculationRate', String(Number(rate.toFixed(7)))),
        ])
      : null,
    el('cac:TaxTotal', [money(c, 'cbc:TaxAmount', inv.totals.tax_total), ...taxSubtotals(inv, c)]),
    // Tax in OMR for a foreign-currency document (IBT-111, no breakdown).
    foreign && rate ? el('cac:TaxTotal', [money(omr, 'cbc:TaxAmount', roundC(omr, inv.totals.tax_total * rate))]) : null,
    el('cac:LegalMonetaryTotal', [
      money(c, 'cbc:LineExtensionAmount', lineSum),
      money(c, 'cbc:TaxExclusiveAmount', lineSum),
      money(c, 'cbc:TaxInclusiveAmount', taxInclusive),
      inv.totals.round_off ? money(c, 'cbc:PayableRoundingAmount', inv.totals.round_off) : null,
      money(c, 'cbc:PayableAmount', inv.totals.grand_total),
    ]),
    ...inv.lines.map((l) => lineNode(l, c, credit)),
  ];
  const node = el(credit ? 'CreditNote' : 'Invoice', children, {
    xmlns: credit ? NS.credit : NS.invoice, 'xmlns:cbc': NS.cbc, 'xmlns:cac': NS.cac,
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n${render(node, 0)}\n`;
}
