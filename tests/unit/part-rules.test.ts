/** phase222 — part numbers, brand SKU codes and duplicate parts, as the forms judge them. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  brandCode, differs, generateSku, judgePart, partLookup, partNumberKey, splitNumbers, type PartMatch, type PartValues,
} from '@/lib/part-rules';
import { productsAdapter } from '@/modules/settings/import-export/_adapters/products';
import { brandsAdapter } from '@/modules/settings/import-export/_adapters/simple-masters';

const brands = [{ id: 'b1', name: 'Bosch', sku_code: 'BOS' }, { id: 'b2', name: 'Denso', sku_code: 'DEN' }, { id: 'b3', name: 'Febi', sku_code: null }];
const part = (over: Partial<PartValues> = {}): PartValues => ({
  type: 'goods', name: 'Control arm', sku: 'S1', brand_id: 'b1', category_id: null, oe_number: '4D0411327G', replacement_numbers: '',
  country_of_origin: '', no_part_number: false, shared_number_ok: false, ...over,
});
const match = (over: Partial<PartMatch> = {}): PartMatch => ({
  id: 'p1', name: 'Control arm', name_ar: null, sku: 'BOS4D0411327G', oe_number: '4D0411327G', country_of_origin: null, category_id: null,
  is_active: true, brand_name: 'Bosch', unit_code: 'PCS', stock: 4, by_sku: false, by_number: true, matched_number: '4D0411327G', matched_main: true, ...over,
});

describe('part numbers', () => {
  it('reads the four ways of typing one number as the same number', () => {
    for (const typed of ['4D0411327G', '4d0411327g', '4D0 411 327 G', '4D0-411-327-G']) expect(partNumberKey(typed)).toBe('4D0411327G');
    expect(partNumberKey('4D0411327D')).not.toBe('4D0411327G');
    expect(partNumberKey(' - ')).toBe('');
  });
  it('uses the same characters as the database', () => {
    const sql = readFileSync('supabase/migrations/20270102000018_phase222_part_numbers_and_sku_codes.sql', 'utf8');
    expect(sql).toContain(String.raw`[^A-Za-z0-9À-￿]`);
    expect(partNumberKey.toString()).toContain('A-Za-z0-9');
  });
  it('splits cross-references, each once and never the main number', () => {
    expect(splitNumbers('4D0411327D, 4d0 411 327 d,, 4D0411327-G', '4D0411327G')).toEqual(['4D0411327D']);
  });
});

describe('generated SKU', () => {
  it('is the brand code and the clean number', () => {
    expect(generateSku('BOS', '4D0 411-327 g')).toBe('BOS4D0411327G');
    expect(brandCode(' b-o s ')).toBe('BOS');
  });
  it('is not offered without a brand code or a number', () => {
    expect(generateSku(null, '4D0411327G')).toBe('');
    expect(generateSku('BOS', '')).toBe('');
  });
});

describe('what stops a save', () => {
  const problem = (v: PartValues, m: PartMatch[] = [], o?: PartValues) => judgePart(v, m, brands, o).problem;
  it('asks for number, brand, brand code and SKU', () => {
    expect(problem(part({ oe_number: '' }))).toBe('number_missing');
    expect(problem(part({ oe_number: '', no_part_number: true }))).toBeNull();
    expect(problem(part({ brand_id: null }))).toBe('brand_missing');
    expect(problem(part({ brand_id: 'b3' }))).toBe('brand_no_code');
    expect(problem(part({ sku: ' ' }))).toBe('sku_missing');
    expect(problem(part())).toBeNull();
  });
  it('blocks the same number on the same brand until it is kept separate and differs', () => {
    expect(problem(part(), [match()])).toBe('number_taken');
    expect(problem(part({ shared_number_ok: true }), [match()])).toBe('same_details');
    expect(problem(part({ shared_number_ok: true, name: 'Arm bush' }), [match()])).toBeNull();
    expect(problem(part({ shared_number_ok: true, name: 'Arm bush' }), [match({ by_sku: true })])).toBe('sku_taken');
    expect(differs(part({ country_of_origin: 'China' }), match())).toBe(true);
  });
  it('asks a service only for its SKU', () => {
    expect(problem(part({ type: 'service', brand_id: null, oe_number: '' }))).toBeNull();
  });
  it('lets an old item save while its SKU, number and brand stay', () => {
    const old = part({ brand_id: null, oe_number: '' });
    expect(problem({ ...old, name: 'New name' }, [], old)).toBeNull();
    expect(problem({ ...old, sku: 'S2' }, [], old)).toBe('number_missing');
  });
  it('looks up only what is new on an edit', () => {
    const old = part({ replacement_numbers: '111' });
    expect(partLookup(old, old)).toEqual({ sku: '', brand_id: 'b1', numbers: [] });
    expect(partLookup({ ...old, replacement_numbers: '1-1-1, 222' }, old).numbers).toEqual(['222']);
    expect(partLookup({ ...old, brand_id: 'b2' }, old).numbers).toEqual(['4D0411327G', '111']);
  });
});

describe('Excel import', () => {
  const ctx = { company_id: 'c', existing: new Map(), lookups: { brandsByName: new Map(), categoriesByName: new Map(), unitsByCode: new Map() } } as never;
  const row = (raw: Record<string, string>) => { const r = productsAdapter.validate({ sku: 'A', name: 'B', ...raw }, ctx); if (!r.ok) throw new Error(r.errors.join()); return r.row; };
  it('reads the new columns, and leaves them alone when the file has none', () => {
    expect(row({ oe_number: '1', replacement_numbers: '2, 3', country_of_origin: 'Japan' })).toMatchObject({ replacement_numbers: ['2', '3'], country_of_origin: 'Japan' });
    const old = row({ oe_number: '1' });
    expect('replacement_numbers' in old || 'country_of_origin' in old || 'no_part_number' in old).toBe(false);
    expect(row({ no_part_number: 'yes' })).toMatchObject({ no_part_number: true });
  });
  it('reads a brand code and never clears one', () => {
    const b = (raw: Record<string, string>) => { const r = brandsAdapter.validate({ name: 'Bosch', ...raw }, ctx); return r.ok ? r.row : null; };
    expect(b({ sku_code: 'bos' })).toMatchObject({ sku_code: 'BOS' });
    expect('sku_code' in b({ sku_code: '' })!).toBe(false);
  });
});
