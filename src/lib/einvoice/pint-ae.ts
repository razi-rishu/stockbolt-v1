/**
 * UAE PINT AE (Peppol) UBL 2.1 formatter — invoices and credit notes (pure,
 * offline). AC-4B, extended in phase172 (E1) to the PINT AE 1.0.4 mandatory
 * terms: Peppol endpoints (scheme 0235), emirate, BTAE-02 transaction flags,
 * BTAE-07 uuid, type 480 for a seller outside VAT, gross/net price, exemption
 * reasons, AED tax total for foreign-currency documents, and the credit note
 * (type 381, preceding invoice, reason).
 *
 * This builds the XML only. Transmission, signing and validation against the
 * official schematron happen at the Accredited Service Provider (step E3/E6).
 * Points marked VERIFY in docs/E1_UAE_EINVOICE_FIELD_MAP_2026-12-04.md §5
 * (credit-note type code, the element carrying BTAE-03) are confirmed in the
 * provider's sandbox.
 *
 * Deterministic output (stable ordering + 2-space indent) so golden fixtures
 * lock the format. All amounts come from the canonical; no tax is recomputed.
 */
import type { CanonicalInvoice, CanonicalLine, CanonicalParty } from './canonical';
import { effectiveFlags } from '../uae-einvoice';

const NS = {
  invoice: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  credit: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
};
// PINT AE customization / profile identifiers (IBT-024 / IBT-023).
const CUSTOMIZATION_ID = 'urn:peppol:pint:billing-1@ae-1';
const PROFILE_ID = 'urn:peppol:bis:billing';
const VAT_SCHEME = 'VAT';
/** CEF EAS scheme for a UAE participant: "UAE Tax Identification Number (TIN)". */
const ENDPOINT_SCHEME = '0235';
const TYPE_TAX_INVOICE = '380';
const TYPE_OUT_OF_SCOPE = '480';
const TYPE_CREDIT_NOTE = '381';
const AED = 'AED';

// ── Minimal deterministic XML builder ────────────────────────────────────────
interface XmlNode { tag: string; attrs?: Record<string, string>; text?: string; children?: XmlNode[] }

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s: string): string {
  return esc(s).replace(/"/g, '&quot;');
}
function el(tag: string, children: Array<XmlNode | null>, attrs?: Record<string, string>): XmlNode {
  return { tag, attrs, children: children.filter((c): c is XmlNode => c !== null) };
}
function leaf(tag: string, text: string, attrs?: Record<string, string>): XmlNode {
  return { tag, attrs, text };
}
/** A leaf only when there is a value. */
function opt(tag: string, text: string | null | undefined, attrs?: Record<string, string>): XmlNode | null {
  return text ? leaf(tag, text, attrs) : null;
}
/** currencyID-tagged amount, always 2 decimals. */
function amount(tag: string, value: number, currency: string): XmlNode {
  return leaf(tag, value.toFixed(2), { currencyID: currency });
}
function renderNode(node: XmlNode, indent: number): string {
  const pad = '  '.repeat(indent);
  const attrs = node.attrs
    ? Object.entries(node.attrs).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('')
    : '';
  if (node.children && node.children.length) {
    const inner = node.children.map((c) => renderNode(c, indent + 1)).join('\n');
    return `${pad}<${node.tag}${attrs}>\n${inner}\n${pad}</${node.tag}>`;
  }
  if (node.text !== undefined) {
    return `${pad}<${node.tag}${attrs}>${esc(node.text)}</${node.tag}>`;
  }
  return `${pad}<${node.tag}${attrs}/>`;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ── Parties ──────────────────────────────────────────────────────────────────
function partyNode(wrapperTag: string, p: CanonicalParty, withTax: boolean): XmlNode {
  const address = el('cac:PostalAddress', [
    opt('cbc:StreetName', p.address_line),
    opt('cbc:CityName', p.city),
    opt('cbc:CountrySubentity', p.emirate_code),
    el('cac:Country', [leaf('cbc:IdentificationCode', p.country_code ?? '')]),
  ]);
  const taxScheme = withTax && p.tax_id
    ? el('cac:PartyTaxScheme', [leaf('cbc:CompanyID', p.tax_id), el('cac:TaxScheme', [leaf('cbc:ID', VAT_SCHEME)])])
    : null;
  const legal = el('cac:PartyLegalEntity', [
    leaf('cbc:RegistrationName', p.legal_name),
    opt('cbc:CompanyID', p.registration?.number ?? null),
  ]);
  return el(wrapperTag, [el('cac:Party', [
    p.peppol_endpoint_id ? leaf('cbc:EndpointID', p.peppol_endpoint_id, { schemeID: ENDPOINT_SCHEME }) : null,
    address,
    taxScheme,
    legal,
  ])]);
}

// ── Tax ──────────────────────────────────────────────────────────────────────
/** Category, rate (not for out-of-scope) and the exemption reason for E. */
function taxCategoryNode(tag: string, code: string, percent: number, exemption: string | null): XmlNode {
  return el(tag, [
    leaf('cbc:ID', code),
    code === 'O' ? null : leaf('cbc:Percent', percent.toFixed(2)),
    code === 'E' ? opt('cbc:TaxExemptionReasonCode', exemption) : null,
    el('cac:TaxScheme', [leaf('cbc:ID', VAT_SCHEME)]),
  ]);
}

/** Group lines by (category, rate, exemption reason) for the VAT breakdown. */
function taxSubtotals(inv: CanonicalInvoice): XmlNode[] {
  const groups = new Map<string, { code: string; rate: number; exemption: string | null; taxable: number; tax: number }>();
  for (const l of inv.lines) {
    const key = `${l.tax_category_code}@${l.tax_rate}@${l.exemption_reason_code ?? ''}`;
    const g = groups.get(key) ?? { code: l.tax_category_code, rate: l.tax_rate, exemption: l.exemption_reason_code, taxable: 0, tax: 0 };
    g.taxable += l.taxable_value;
    g.tax += l.total_tax;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) =>
    el('cac:TaxSubtotal', [
      amount('cbc:TaxableAmount', round2(g.taxable), inv.document.currency),
      amount('cbc:TaxAmount', round2(g.tax), inv.document.currency),
      taxCategoryNode('cac:TaxCategory', g.code, g.rate, g.exemption),
    ]),
  );
}

// ── Lines ────────────────────────────────────────────────────────────────────
/** Net price per unit after the line discount; gross price kept as BaseAmount. */
function priceNode(l: CanonicalLine, currency: string): XmlNode {
  const qty = l.quantity || 1;
  const discountPerUnit = round2(l.discount_amount / qty);
  const net = round2(l.unit_price - discountPerUnit);
  return el('cac:Price', [
    amount('cbc:PriceAmount', net, currency),
    leaf('cbc:BaseQuantity', '1', { unitCode: l.unit ?? 'EA' }),
    discountPerUnit > 0
      ? el('cac:AllowanceCharge', [
          leaf('cbc:ChargeIndicator', 'false'),
          amount('cbc:Amount', discountPerUnit, currency),
          amount('cbc:BaseAmount', l.unit_price, currency),
        ])
      : null,
  ]);
}

function lineNode(l: CanonicalLine, currency: string, credit: boolean): XmlNode {
  return el(credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine', [
    leaf('cbc:ID', String(l.sl_no)),
    leaf(credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', String(l.quantity), { unitCode: l.unit ?? 'EA' }),
    amount('cbc:LineExtensionAmount', l.taxable_value, currency),
    el('cac:Item', [
      leaf('cbc:Description', l.description),
      leaf('cbc:Name', l.description),
      taxCategoryNode('cac:ClassifiedTaxCategory', l.tax_category_code, l.tax_rate, null),
    ]),
    priceNode(l, currency),
  ]);
}

// ── Document ─────────────────────────────────────────────────────────────────
function documentNodes(inv: CanonicalInvoice): { root: string; children: Array<XmlNode | null>; ns: string } {
  const d = inv.document;
  const cur = d.currency;
  const credit = d.kind === 'credit_note';
  const inScope = d.seller_tax_registered !== false;
  const flags = effectiveFlags(d.transaction_flags, d.is_export);
  const typeCode = credit ? TYPE_CREDIT_NOTE : (inScope ? TYPE_TAX_INVOICE : TYPE_OUT_OF_SCOPE);
  const foreign = cur !== AED && !!d.exchange_rate && d.exchange_rate > 0;

  const children: Array<XmlNode | null> = [
    leaf('cbc:CustomizationID', CUSTOMIZATION_ID),
    leaf('cbc:ProfileID', PROFILE_ID),
    leaf('cbc:ID', d.number),
    opt('cbc:UUID', d.uuid),
    leaf('cbc:IssueDate', d.date),
    credit ? null : opt('cbc:DueDate', d.due_date),
    // BTAE-02 travels as the name attribute of the type code.
    leaf(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', typeCode, { name: flags }),
    leaf('cbc:DocumentCurrencyCode', cur),
    foreign ? leaf('cbc:TaxCurrencyCode', AED) : null,
    opt('cbc:BuyerReference', d.reference),
    // Credit note: the reason (BTAE-03) and the invoice it corrects (IBT-025/026).
    credit && d.credit_reason ? el('cac:DiscrepancyResponse', [leaf('cbc:ResponseCode', d.credit_reason)]) : null,
    credit && d.preceding
      ? el('cac:BillingReference', [el('cac:InvoiceDocumentReference', [
          leaf('cbc:ID', d.preceding.number),
          opt('cbc:IssueDate', d.preceding.date),
        ])])
      : null,
    partyNode('cac:AccountingSupplierParty', inv.supplier, inScope),
    partyNode('cac:AccountingCustomerParty', inv.buyer, true),
    el('cac:TaxTotal', [amount('cbc:TaxAmount', inv.totals.tax_total, cur), ...taxSubtotals(inv)]),
    // Tax in AED for a foreign-currency document (IBT-111, no breakdown).
    foreign ? el('cac:TaxTotal', [amount('cbc:TaxAmount', round2(inv.totals.tax_total * (d.exchange_rate as number)), AED)]) : null,
    el('cac:LegalMonetaryTotal', [
      amount('cbc:LineExtensionAmount', inv.totals.assessable, cur),
      amount('cbc:TaxExclusiveAmount', inv.totals.assessable, cur),
      amount('cbc:TaxInclusiveAmount', round2(inv.totals.assessable + inv.totals.tax_total), cur),
      inv.totals.round_off ? amount('cbc:PayableRoundingAmount', inv.totals.round_off, cur) : null,
      amount('cbc:PayableAmount', inv.totals.grand_total, cur),
    ]),
    ...inv.lines.map((l) => lineNode(l, cur, credit)),
  ];
  return { root: credit ? 'CreditNote' : 'Invoice', children, ns: credit ? NS.credit : NS.invoice };
}

/** PINT AE XML for a canonical invoice or credit note (`document.kind`). */
export function toPintAeUbl(inv: CanonicalInvoice): string {
  const { root, children, ns } = documentNodes(inv);
  const node = el(root, children, { xmlns: ns, 'xmlns:cbc': NS.cbc, 'xmlns:cac': NS.cac });
  return `<?xml version="1.0" encoding="UTF-8"?>\n${renderNode(node, 0)}\n`;
}
