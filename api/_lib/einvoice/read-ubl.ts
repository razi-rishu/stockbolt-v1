/**
 * Read a supplier's PINT AE / Peppol UBL e-invoice (UAE E4, phase175).
 *
 * The provider hands us the supplier's XML exactly as sent. We keep that XML
 * unchanged (it is the legal document) and read from it only what the inbox
 * and the draft bill need. Senders use different namespace prefixes (cbc:,
 * ns2:, a default namespace…), so prefixes are ignored and elements are found
 * by their local names.
 *
 * Deliberately tolerant: a missing field becomes null rather than an error,
 * so a document is never lost because one value could not be read. Totals are
 * taken from the document, never recomputed.
 */

export interface InboundLine {
  description: string;
  quantity: number;
  unit: string | null;
  /** Net price per unit, after line discounts (PriceAmount / BaseQuantity). */
  unit_price: number;
  line_extension: number;
  tax_category: string | null;
  tax_rate: number;
  seller_item_id: string | null;
}

export interface InboundDocument {
  kind: 'invoice' | 'credit_note';
  number: string | null;
  issue_date: string | null;
  due_date: string | null;
  type_code: string | null;
  currency: string | null;
  supplier_name: string | null;
  supplier_tax_id: string | null;
  supplier_endpoint: string | null;
  buyer_name: string | null;
  buyer_tax_id: string | null;
  buyer_endpoint: string | null;
  preceding_number: string | null;
  tax_total: number | null;
  tax_exclusive: number | null;
  allowance_total: number | null;
  charge_total: number | null;
  payable: number | null;
  lines: InboundLine[];
}

// ── A very small XML tree (enough for UBL; no DTDs, no entities beyond the five) ──
interface Node { name: string; attrs: Record<string, string>; children: Node[]; text: string }

const local = (qname: string) => qname.slice(qname.indexOf(':') + 1);

function decode(s: string): string {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

export function parseXml(xml: string): Node {
  const root: Node = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: Node[] = [root];
  const src = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (m[6] !== undefined) { top.text += decode(m[6]); continue; }
    const [, , closing, qname, attrSrc, selfClose] = m;
    if (closing) {
      if (stack.length > 1 && stack[stack.length - 1].name === local(qname)) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (attrSrc ?? '').matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attrs[local(a[1])] = decode(a[2] ?? a[3] ?? '');
    }
    const node: Node = { name: local(qname), attrs, children: [], text: '' };
    top.children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

const kids = (n: Node | null | undefined, name: string): Node[] => (n ? n.children.filter((c) => c.name === name) : []);
function child(n: Node | null | undefined, ...path: string[]): Node | null {
  let cur: Node | null = n ?? null;
  for (const p of path) cur = kids(cur, p)[0] ?? null;
  return cur;
}
function txt(n: Node | null | undefined, ...path: string[]): string | null {
  const v = child(n, ...path)?.text.trim();
  return v ? v : null;
}
function num(n: Node | null | undefined, ...path: string[]): number | null {
  const v = txt(n, ...path);
  if (v === null) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}
const isDate = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

function partyOf(doc: Node, wrapper: string) {
  const p = child(doc, wrapper, 'Party');
  const legal = txt(p, 'PartyLegalEntity', 'RegistrationName');
  const name = legal ?? txt(p, 'PartyName', 'Name');
  // The VAT number sits in PartyTaxScheme whose TaxScheme ID is VAT.
  const vat = kids(p, 'PartyTaxScheme').find((s) => (txt(s, 'TaxScheme', 'ID') ?? 'VAT').toUpperCase() === 'VAT');
  return {
    name,
    tax_id: txt(vat, 'CompanyID'),
    endpoint: txt(p, 'EndpointID'),
  };
}

function lineOf(l: Node, credit: boolean): InboundLine {
  const qtyNode = child(l, credit ? 'CreditedQuantity' : 'InvoicedQuantity') ?? child(l, 'InvoicedQuantity') ?? child(l, 'CreditedQuantity');
  const quantity = qtyNode ? Number(qtyNode.text.trim()) || 0 : 0;
  const ext = num(l, 'LineExtensionAmount') ?? 0;
  const price = num(l, 'Price', 'PriceAmount');
  const base = num(l, 'Price', 'BaseQuantity') || 1;
  let unit_price = price !== null ? price / base : (quantity ? ext / quantity : ext);
  // When the stated price does not explain the line amount (line-level
  // allowances), the line amount wins: it is what the totals are built from.
  if (quantity && Math.abs(unit_price * quantity - ext) > 0.01) unit_price = ext / quantity;
  const item = child(l, 'Item');
  const cat = child(item, 'ClassifiedTaxCategory');
  return {
    description: txt(item, 'Name') ?? txt(item, 'Description') ?? '',
    quantity,
    unit: qtyNode?.attrs.unitCode ?? null,
    unit_price: Math.round(unit_price * 10000) / 10000,
    line_extension: ext,
    tax_category: txt(cat, 'ID'),
    tax_rate: num(cat, 'Percent') ?? 0,
    seller_item_id: txt(item, 'SellersItemIdentification', 'ID'),
  };
}

/** Read a UBL Invoice or CreditNote. Throws only when it is neither. */
export function readInboundUbl(xml: string): InboundDocument {
  const root = parseXml(xml);
  const doc = root.children.find((c) => c.name === 'Invoice' || c.name === 'CreditNote');
  if (!doc) throw new Error('Not a UBL Invoice or CreditNote document.');
  const credit = doc.name === 'CreditNote';
  const currency = txt(doc, 'DocumentCurrencyCode');

  // Tax total in the document currency (a second TaxTotal may carry AED).
  const taxTotals = kids(doc, 'TaxTotal');
  const taxNode = taxTotals.find((t) => !currency || child(t, 'TaxAmount')?.attrs.currencyID === currency) ?? taxTotals[0];
  const totals = child(doc, 'LegalMonetaryTotal');
  const supplier = partyOf(doc, 'AccountingSupplierParty');
  const buyer = partyOf(doc, 'AccountingCustomerParty');

  return {
    kind: credit ? 'credit_note' : 'invoice',
    number: txt(doc, 'ID'),
    issue_date: isDate(txt(doc, 'IssueDate')),
    due_date: isDate(txt(doc, 'DueDate')) ?? isDate(txt(doc, 'PaymentMeans', 'PaymentDueDate')),
    type_code: txt(doc, credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'),
    currency,
    supplier_name: supplier.name,
    supplier_tax_id: supplier.tax_id,
    supplier_endpoint: supplier.endpoint,
    buyer_name: buyer.name,
    buyer_tax_id: buyer.tax_id,
    buyer_endpoint: buyer.endpoint,
    preceding_number: txt(doc, 'BillingReference', 'InvoiceDocumentReference', 'ID'),
    tax_total: num(taxNode, 'TaxAmount'),
    tax_exclusive: num(totals, 'TaxExclusiveAmount'),
    allowance_total: num(totals, 'AllowanceTotalAmount'),
    charge_total: num(totals, 'ChargeTotalAmount'),
    payable: num(totals, 'PayableAmount'),
    lines: kids(doc, credit ? 'CreditNoteLine' : 'InvoiceLine').map((l) => lineOf(l, credit)),
  };
}
