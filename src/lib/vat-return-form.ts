import { moneyEpsilon, roundMoney } from '@/lib/money';
/**
 * B4 (country audit 2026-12) — the VAT return laid out box by box as each
 * authority's form asks: Saudi Arabia (ZATCA, 16 boxes), Bahrain (NBR, 17
 * boxes) and Oman (OTA, sections 1–7). Pure logic, no data access.
 *
 * Nothing here recomputes tax. The VAT figures are the posted GL movement on
 * the output (2200) and input (1500) accounts, exactly as the return summary
 * already shows; the taxable amounts are split from the confirmed documents by
 * each line's supply type (standard / zero-rated / exempt / export).
 *
 * Boxes StockBolt has no data for (imports through customs or reverse charge,
 * GCC and domestic reverse charge, Saudi private health and education sales to
 * citizens, corrections, credit carried forward) are marked `manual`: the
 * screen shows "—" and says to fill them in on the authority's portal. They
 * are never guessed.
 *
 * Box lists from the published form guides (Zoho Books KSA/BH, Tally BH,
 * Microsoft Dynamics OM), checked 2026-12-09. Oman 5(a), 6(e) and 7 are
 * described from the form's structure; verify their wording on the OTA portal.
 */
export type VatFormCountry = 'SA' | 'BH' | 'OM';

/** The countries with their own return layout here. UAE and India keep theirs. */
export function vatFormCountry(country_code: string | null | undefined): VatFormCountry | null {
  const c = (country_code ?? '').toUpperCase();
  return c === 'SA' || c === 'BH' || c === 'OM' ? c : null;
}

/** 'untaxed': no VAT charged and nothing says zero-rated or exempt. Such a line
 *  belongs in no box; the screens show the amount so the user can check it. */
export type SupplyClass = 'standard' | 'zero_rated' | 'exempt' | 'export' | 'excluded' | 'untaxed';

export interface TaxDocLine {
  line_total: number | null;
  tax_amount: number | null;
  tax_category?: string | null;
  tax_treatment?: string | null;
  tax_rate?: number | null;
  /** The product's own tax settings, used when the line says nothing. */
  products?: { tax_category?: string | null; default_tax_treatment?: string | null } | null;
}

/** A confirmed document: invoice / credit note (sales) or bill / debit note /
 *  expense (purchases). sign −1 for credit and debit notes. */
export interface TaxDoc {
  sign: 1 | -1;
  total_amount: number | null;
  tax_amount: number | null;
  round_off_amount?: number | null;
  is_export?: boolean | null;
  lines: TaxDocLine[];
}

const r2 = (n: number) => roundMoney(n);
const num = (n: unknown) => Number(n ?? 0) || 0;

/** A line's supply type. The line's own treatment (e-invoicing, phase58) wins
 *  over its category; an export invoice makes every line an export.
 *  Reverse-charge and out-of-scope lines are left out of these boxes.
 *  The editors save every line as 'standard', so a 'standard' line with no VAT
 *  follows its product's tax setting, and is 'untaxed' when that says nothing. */
export function classifyLine(l: TaxDocLine, isExport: boolean): SupplyClass {
  const tr = l.tax_treatment ?? null;
  if (tr === 'reverse_charge' || tr === 'out_of_scope') return 'excluded';
  if (isExport || tr === 'export') return 'export';
  if (tr === 'zero_rated' || tr === 'exempt') return tr;
  const cat = l.tax_category ?? 'standard';
  if (cat === 'zero_rated' || cat === 'exempt') return cat;
  if (num(l.tax_amount) !== 0 || num(l.tax_rate) !== 0) return 'standard';
  const p = l.products?.default_tax_treatment || l.products?.tax_category;
  if (p === 'zero_rated' || p === 'exempt' || p === 'export') return p;
  if (p === 'reverse_charge' || p === 'out_of_scope') return 'excluded';
  return 'untaxed';
}

type Split = Record<SupplyClass, number>;
const emptySplit = (): Split => ({ standard: 0, zero_rated: 0, exempt: 0, export: 0, excluded: 0, untaxed: 0 });

/**
 * The document's amount before VAT (total − VAT − round-off, the same base the
 * posting uses), shared across supply types in proportion to each line's own
 * amount before VAT. Sharing the header figure keeps header discounts and
 * tax-inclusive prices right: the boxes add up to what was posted.
 */
export function allocateDoc(doc: TaxDoc): Split {
  const out = emptySplit();
  const base = num(doc.total_amount) - num(doc.tax_amount) - num(doc.round_off_amount);
  const w = emptySplit();
  // VAT on the document but on none of its lines: the lines are standard-rated.
  const headerTaxOnly = num(doc.tax_amount) !== 0 && doc.lines.every((l) => num(l.tax_amount) === 0);
  const classOf = (l: TaxDocLine): SupplyClass => {
    const k = classifyLine(l, !!doc.is_export);
    return k === 'untaxed' && headerTaxOnly ? 'standard' : k;
  };
  for (const l of doc.lines) w[classOf(l)] += num(l.line_total) - num(l.tax_amount);
  const wSum = Object.values(w).reduce((s, v) => s + v, 0);
  if (Math.abs(wSum) < moneyEpsilon()) {
    // No usable lines: the whole document follows its first line (or standard).
    const k = doc.lines[0] ? classOf(doc.lines[0]) : (doc.is_export ? 'export' : 'standard');
    out[k] = doc.sign * base;
    return out;
  }
  for (const k of Object.keys(w) as SupplyClass[]) out[k] = doc.sign * base * (w[k] / wSum);
  return out;
}

export interface VatFacts {
  sales: Split;
  purchases: Split;
  /** Posted GL movement, output VAT (2200) and input VAT (1500). */
  output_tax: number;
  input_tax: number;
}

export function sumFacts(salesDocs: TaxDoc[], purchaseDocs: TaxDoc[], output_tax: number, input_tax: number): VatFacts {
  const add = (docs: TaxDoc[]) => {
    const s = emptySplit();
    for (const d of docs) {
      const a = allocateDoc(d);
      for (const k of Object.keys(s) as SupplyClass[]) s[k] += a[k];
    }
    for (const k of Object.keys(s) as SupplyClass[]) s[k] = r2(s[k]);
    return s;
  };
  return { sales: add(salesDocs), purchases: add(purchaseDocs), output_tax: r2(output_tax), input_tax: r2(input_tax) };
}

export type VatFormKind = 'data' | 'manual' | 'total';
export interface VatFormLine {
  /** The box number as printed on the form (e.g. "1", "1(a)"). */
  box: string;
  /** i18n key under vatForm. */
  key: string;
  section: 'sales' | 'purchases' | 'summary';
  /** Amount before VAT; null when the box has no amount column or no data. */
  amount: number | null;
  vat: number | null;
  kind: VatFormKind;
}

type Spec = [box: string, key: string, section: VatFormLine['section'], kind: VatFormKind, fill?: (f: VatFacts) => { amount?: number | null; vat?: number | null }];

const S = (f: VatFacts) => f.sales;
const P = (f: VatFacts) => f.purchases;
const salesTotal = (f: VatFacts) => S(f).standard + S(f).zero_rated + S(f).exempt + S(f).export;
const net = (f: VatFacts) => f.output_tax - f.input_tax;

const SPECS: Record<VatFormCountry, Spec[]> = {
  SA: [
    ['1', 'sa_1', 'sales', 'data', (f) => ({ amount: S(f).standard, vat: f.output_tax })],
    ['2', 'sa_2', 'sales', 'manual'],
    ['3', 'sa_3', 'sales', 'data', (f) => ({ amount: S(f).zero_rated })],
    ['4', 'sa_4', 'sales', 'data', (f) => ({ amount: S(f).export })],
    ['5', 'sa_5', 'sales', 'data', (f) => ({ amount: S(f).exempt })],
    ['6', 'sa_6', 'sales', 'total', (f) => ({ amount: salesTotal(f), vat: f.output_tax })],
    ['7', 'sa_7', 'purchases', 'data', (f) => ({ amount: P(f).standard, vat: f.input_tax })],
    ['8', 'sa_8', 'purchases', 'manual'],
    ['9', 'sa_9', 'purchases', 'manual'],
    ['10', 'sa_10', 'purchases', 'data', (f) => ({ amount: P(f).zero_rated })],
    ['11', 'sa_11', 'purchases', 'data', (f) => ({ amount: P(f).exempt })],
    ['12', 'sa_12', 'purchases', 'total', (f) => ({ amount: P(f).standard + P(f).zero_rated + P(f).exempt, vat: f.input_tax })],
    ['13', 'sa_13', 'summary', 'total', (f) => ({ vat: net(f) })],
    ['14', 'sa_14', 'summary', 'manual'],
    ['15', 'sa_15', 'summary', 'manual'],
    ['16', 'sa_16', 'summary', 'total', (f) => ({ vat: net(f) })],
  ],
  BH: [
    ['1', 'bh_1', 'sales', 'data', (f) => ({ amount: S(f).standard, vat: f.output_tax })],
    ['2', 'bh_2', 'sales', 'manual'],
    ['3', 'bh_3', 'sales', 'manual'],
    ['4', 'bh_4', 'sales', 'data', (f) => ({ amount: S(f).zero_rated })],
    ['5', 'bh_5', 'sales', 'data', (f) => ({ amount: S(f).export })],
    ['6', 'bh_6', 'sales', 'data', (f) => ({ amount: S(f).exempt })],
    ['7', 'bh_7', 'sales', 'total', (f) => ({ amount: salesTotal(f), vat: f.output_tax })],
    ['8', 'bh_8', 'purchases', 'data', (f) => ({ amount: P(f).standard, vat: f.input_tax })],
    ['9', 'bh_9', 'purchases', 'manual'],
    ['10', 'bh_10', 'purchases', 'manual'],
    ['11', 'bh_11', 'purchases', 'manual'],
    ['12', 'bh_12', 'purchases', 'data', (f) => ({ amount: P(f).zero_rated + P(f).exempt })],
    ['13', 'bh_13', 'purchases', 'total', (f) => ({ amount: P(f).standard + P(f).zero_rated + P(f).exempt, vat: f.input_tax })],
    ['14', 'bh_14', 'summary', 'total', (f) => ({ vat: net(f) })],
    ['15', 'bh_15', 'summary', 'manual'],
    ['16', 'bh_16', 'summary', 'manual'],
    ['17', 'bh_17', 'summary', 'total', (f) => ({ vat: net(f) })],
  ],
  OM: [
    ['1(a)', 'om_1a', 'sales', 'data', (f) => ({ amount: S(f).standard, vat: f.output_tax })],
    ['1(b)', 'om_1b', 'sales', 'data', (f) => ({ amount: S(f).zero_rated })],
    ['1(c)', 'om_1c', 'sales', 'data', (f) => ({ amount: S(f).exempt })],
    ['1(d)', 'om_1d', 'sales', 'manual'],
    ['1(e)', 'om_1e', 'sales', 'manual'],
    ['2(a)', 'om_2a', 'purchases', 'manual'],
    ['2(b)', 'om_2b', 'purchases', 'manual'],
    ['3(a)', 'om_3a', 'sales', 'data', (f) => ({ amount: S(f).export })],
    ['4(a)', 'om_4a', 'purchases', 'manual'],
    ['4(b)', 'om_4b', 'purchases', 'manual'],
    ['5(a)', 'om_5a', 'summary', 'total', (f) => ({ vat: f.output_tax })],
    ['5(b)', 'om_5b', 'summary', 'manual'],
    ['6(a)', 'om_6a', 'purchases', 'data', (f) => ({ amount: P(f).standard, vat: f.input_tax })],
    ['6(b)', 'om_6b', 'purchases', 'manual'],
    ['6(c)', 'om_6c', 'purchases', 'manual'],
    ['6(d)', 'om_6d', 'purchases', 'manual'],
    ['6(e)', 'om_6e', 'summary', 'total', (f) => ({ vat: f.input_tax })],
    ['7', 'om_7', 'summary', 'total', (f) => ({ vat: net(f) })],
  ],
};

/** The return form for a country, filled from the facts. */
export function buildVatForm(country: VatFormCountry, facts: VatFacts): VatFormLine[] {
  return SPECS[country].map(([box, key, section, kind, fill]) => {
    const v = fill ? fill(facts) : {};
    return {
      box, key, section, kind,
      amount: v.amount == null ? null : r2(v.amount),
      vat: v.vat == null ? null : r2(v.vat),
    };
  });
}
