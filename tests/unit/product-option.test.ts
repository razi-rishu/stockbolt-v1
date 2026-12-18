import { describe, expect, it } from 'vitest';
import { productOption } from '@/lib/product-option';
import { optionMatches } from '@/ui/searchable-select';

const p = productOption({
  id: '1', sku: 'BOS-001', name: 'Control arm',
  oe_number: '1K0 411 315 R', replacement_numbers: ['4D0-411-327-G'], barcode: '6291041500213',
});

describe('product picker search (part numbers)', () => {
  it('finds a product by its part number, however it is typed', () => {
    expect(optionMatches(p, '1K0411315R')).toBe(true);
    expect(optionMatches(p, '1k0 411')).toBe(true);
  });
  it('finds it by a cross-reference number and by barcode', () => {
    expect(optionMatches(p, '4D0411327G')).toBe(true);
    expect(optionMatches(p, '6291041500213')).toBe(true);
  });
  it('still finds SKU and name, and not other numbers', () => {
    expect(optionMatches(p, 'control')).toBe(true);
    expect(optionMatches(p, 'bos001')).toBe(true);
    expect(optionMatches(p, '9999999')).toBe(false);
  });
});
