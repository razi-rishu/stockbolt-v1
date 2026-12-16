/**
 * phase222 — auto parts: brand SKU codes, part numbers and cross-references.
 *
 * The database refuses what breaks these rules (tg_part_rules); this is the
 * same logic for the forms, so the user sees the problem while typing. The two
 * must agree: tests/unit/part-rules.test.ts and scripts/staging-test-phase222.sql
 * use the same examples.
 */

/** Letters and digits only, in capitals: 4D0 411-327 g = 4D0411327G. Same as part_number_key(). */
export function partNumberKey(v: string | null | undefined): string {
  return (v ?? '').replace(/[^A-Za-z0-9À-￿]/g, '').toUpperCase();
}

export const BRAND_CODE_MAX = 10;
/** What a brand SKU code is stored as. Same as tg_brand_sku_code(). */
export function brandCode(v: string | null | undefined): string {
  return (v ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

const skuKey = (v: string | null | undefined) => (v ?? '').trim().toUpperCase();

/** BOS + 4D0 411 327 G → BOS4D0411327G. Empty when either part is missing. */
export function generateSku(code: string | null | undefined, number: string | null | undefined): string {
  const c = brandCode(code);
  const n = partNumberKey(number);
  return c && n ? c + n : '';
}

/** The cross-reference box as a list: as typed, each number once, never the main number again. */
export function splitNumbers(v: string | null | undefined, main?: string | null): string[] {
  const seen = new Set([partNumberKey(main), '']);
  return (v ?? '').split(/[,;\n]/).map((s) => s.trim()).filter((s) => {
    const k = partNumberKey(s);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The part fields of a product form. */
export interface PartValues {
  type: 'goods' | 'service';
  name: string;
  sku: string;
  brand_id: string | null;
  category_id: string | null;
  oe_number: string;
  replacement_numbers: string;
  country_of_origin: string;
  no_part_number: boolean;
  shared_number_ok: boolean;
}

/** One existing item check_part() found. */
export interface PartMatch {
  id: string;
  name: string;
  name_ar: string | null;
  sku: string;
  oe_number: string | null;
  country_of_origin: string | null;
  category_id: string | null;
  is_active: boolean;
  brand_name: string | null;
  unit_code: string | null;
  stock: number;
  by_sku: boolean;
  by_number: boolean;
  matched_number: string | null;
  matched_main: boolean;
}

export interface PartBrand { id: string; name: string; sku_code?: string | null }

/** What has to be looked up: only what is new compared with the saved item. */
export function partLookup(v: PartValues, original?: PartValues | null): { sku: string; brand_id: string | null; numbers: string[] } {
  const sku = original && skuKey(original.sku) === skuKey(v.sku) ? '' : v.sku.trim();
  if (v.type === 'service' || !v.brand_id) return { sku, brand_id: null, numbers: [] };
  const all = [v.oe_number.trim(), ...splitNumbers(v.replacement_numbers, v.oe_number)].filter((n) => partNumberKey(n));
  if (!original || original.brand_id !== v.brand_id || original.type !== v.type) return { sku, brand_id: v.brand_id, numbers: all };
  const saved = new Set([original.oe_number, ...splitNumbers(original.replacement_numbers)].map(partNumberKey));
  return { sku, brand_id: v.brand_id, numbers: all.filter((n) => !saved.has(partNumberKey(n))) };
}

export type PartProblem =
  | 'sku_missing' | 'sku_taken' | 'brand_missing' | 'brand_no_code' | 'number_missing' | 'number_taken' | 'same_details';

export interface PartVerdict {
  problem: PartProblem | null;
  sku_hit: PartMatch | null;
  number_hits: PartMatch[];
  /** The chosen brand, when it has no SKU code. */
  brand_without_code: PartBrand | null;
}

/** A kept-separate item must differ from the other one in name, category or make. */
export function differs(v: PartValues, m: PartMatch): boolean {
  const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  return !(same(v.name, m.name) && (v.category_id || null) === (m.category_id || null) && same(v.country_of_origin, m.country_of_origin));
}

/** What stops this item from being saved, if anything — the order is the order of the fields. */
export function judgePart(v: PartValues, matches: PartMatch[], brands: PartBrand[], original?: PartValues | null): PartVerdict {
  const look = partLookup(v, original);
  const sku_hit = look.sku ? matches.find((m) => m.by_sku) ?? null : null;
  const number_hits = look.numbers.length ? matches.filter((m) => m.by_number) : [];
  const brand = brands.find((b) => b.id === v.brand_id);
  const brandChanged = !original || original.brand_id !== v.brand_id || original.type !== v.type;
  const changed = brandChanged || !!look.sku || number_hits.length > 0
    || partNumberKey(original.oe_number) !== partNumberKey(v.oe_number) || look.numbers.length > 0
    || original.no_part_number !== v.no_part_number;
  const out: PartVerdict = {
    problem: null, sku_hit, number_hits,
    brand_without_code: v.type === 'goods' && brandChanged && brand && !brand.sku_code ? brand : null,
  };
  // An old item whose SKU, number and brand stay as they are always saves.
  if (!v.sku.trim()) out.problem = 'sku_missing';
  if (!changed) return out;

  if (v.type === 'goods') {
    if (!partNumberKey(v.oe_number) && !v.no_part_number) out.problem = 'number_missing';
    else if (!v.brand_id) out.problem = 'brand_missing';
    else if (out.brand_without_code) out.problem = 'brand_no_code';
    else if (number_hits.length && !v.shared_number_ok) out.problem = 'number_taken';
    else if (number_hits.some((m) => !differs(v, m))) out.problem = 'same_details';
  }
  if (!out.problem && sku_hit) out.problem = 'sku_taken';
  return out;
}
