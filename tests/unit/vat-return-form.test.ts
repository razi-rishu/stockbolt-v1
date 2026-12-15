/**
 * B4 — Saudi / Bahrain / Oman VAT return boxes. The VAT columns must be the
 * posted GL figures; the amounts before VAT split each document's posted base
 * by supply type, so the boxes add up to what was posted.
 */
import { describe, expect, it } from 'vitest';
import { allocateDoc, buildVatForm, classifyLine, sumFacts, vatFormCountry, type TaxDoc } from '@/lib/vat-return-form';

const line = (net: number, tax: number, tax_category = 'standard', tax_treatment: string | null = null) =>
  ({ line_total: net + tax, tax_amount: tax, tax_category, tax_treatment });

describe('vat return form', () => {
  it('only Saudi Arabia, Bahrain and Oman get their own form', () => {
    expect(vatFormCountry('sa')).toBe('SA');
    expect(vatFormCountry('BH')).toBe('BH');
    expect(vatFormCountry('OM')).toBe('OM');
    for (const c of ['AE', 'IN', 'KW', 'QA', null]) expect(vatFormCountry(c)).toBeNull();
  });

  it('classifies a line: treatment beats category, export invoice beats both', () => {
    expect(classifyLine(line(10, 0, 'zero_rated'), false)).toBe('zero_rated');
    expect(classifyLine(line(10, 0, 'standard', 'exempt'), false)).toBe('exempt');
    expect(classifyLine(line(10, 0, 'exempt'), true)).toBe('export');
    expect(classifyLine(line(10, 0, 'standard', 'export'), false)).toBe('export');
    expect(classifyLine(line(10, 0, 'standard', 'out_of_scope'), false)).toBe('excluded');
  });

  it('shares the posted base, so a header discount is spread across supply types', () => {
    // Lines 1,000 standard + 500 zero-rated; a 150 header discount → base 1,350.
    const doc: TaxDoc = { sign: 1, total_amount: 1485, tax_amount: 135, round_off_amount: 0, lines: [line(1000, 150), line(500, 0, 'zero_rated')] };
    const a = allocateDoc(doc);
    expect(a.standard).toBeCloseTo(900, 6);
    expect(a.zero_rated).toBeCloseTo(450, 6);
  });

  it('a standard line with no VAT is not standard-rated: it follows its product, else no box', () => {
    const l = line(10, 0);
    expect(classifyLine(l, false)).toBe('untaxed');
    expect(classifyLine({ ...l, products: { tax_category: 'standard' } }, false)).toBe('untaxed');
    expect(classifyLine({ ...l, products: { tax_category: 'zero_rated' } }, false)).toBe('zero_rated');
    expect(classifyLine({ ...l, products: { tax_category: 'standard', default_tax_treatment: 'exempt' } }, false)).toBe('exempt');
    // VAT rounded away on a tiny line, or a product changed later: the line's own VAT wins.
    expect(classifyLine({ ...l, tax_rate: 5 }, false)).toBe('standard');
    expect(classifyLine({ ...line(10, 0.5), products: { tax_category: 'exempt' } }, false)).toBe('standard');
  });

  it('untaxed sales are in no box and not in the total; VAT only on the header stays standard', () => {
    const f = sumFacts([
      { sign: 1, total_amount: 1150, tax_amount: 150, lines: [line(1000, 150)] },
      { sign: 1, total_amount: 6000, tax_amount: 0, lines: [line(6000, 0)] },
    ], [], 150, 0);
    expect(f.sales).toMatchObject({ standard: 1000, untaxed: 6000 });
    expect(buildVatForm('SA', f).find((x) => x.box === '6')!.amount).toBe(1000);
    expect(allocateDoc({ sign: 1, total_amount: 105, tax_amount: 5, lines: [line(100, 0)] }).standard).toBe(100);
  });

  it('credit and debit notes reduce their boxes; round-off is not a supply', () => {
    const inv: TaxDoc = { sign: 1, total_amount: 1150.5, tax_amount: 150, round_off_amount: 0.5, lines: [line(1000, 150)] };
    const cn: TaxDoc = { sign: -1, total_amount: 115, tax_amount: 15, lines: [line(100, 15)] };
    const f = sumFacts([inv, cn], [], 135, 0);
    expect(f.sales.standard).toBe(900);
  });

  it('Saudi form: VAT from the ledger, totals and net add up, untracked boxes stay empty', () => {
    const sales: TaxDoc[] = [
      { sign: 1, total_amount: 1150, tax_amount: 150, lines: [line(1000, 150)] },
      { sign: 1, total_amount: 300, tax_amount: 0, is_export: true, lines: [line(300, 0)] },
      { sign: 1, total_amount: 200, tax_amount: 0, lines: [line(200, 0, 'exempt')] },
    ];
    const buys: TaxDoc[] = [{ sign: 1, total_amount: 460, tax_amount: 60, lines: [line(400, 60)] }];
    const form = buildVatForm('SA', sumFacts(sales, buys, 150, 60));
    const box = (b: string) => form.find((l) => l.box === b)!;
    expect(form).toHaveLength(16);
    expect(box('1')).toMatchObject({ amount: 1000, vat: 150 });
    expect(box('4').amount).toBe(300);
    expect(box('5').amount).toBe(200);
    expect(box('6')).toMatchObject({ amount: 1500, vat: 150 });
    expect(box('7')).toMatchObject({ amount: 400, vat: 60 });
    expect(box('13').vat).toBe(90);
    expect(box('16').vat).toBe(90);
    for (const b of ['2', '8', '9', '14', '15']) expect(box(b)).toMatchObject({ kind: 'manual', amount: null, vat: null });
  });

  it('Bahrain puts zero-rated and exempt purchases together in box 12; Oman nets in box 7', () => {
    const buys: TaxDoc[] = [
      { sign: 1, total_amount: 100, tax_amount: 0, lines: [line(100, 0, 'zero_rated')] },
      { sign: 1, total_amount: 50, tax_amount: 0, lines: [line(50, 0, 'exempt')] },
    ];
    const f = sumFacts([], buys, 40, 10);
    const bh = buildVatForm('BH', f);
    expect(bh).toHaveLength(17);
    expect(bh.find((l) => l.box === '12')!.amount).toBe(150);
    expect(bh.find((l) => l.box === '17')!.vat).toBe(30);
    const om = buildVatForm('OM', f);
    expect(om.find((l) => l.box === '7')!.vat).toBe(30);
    expect(om.find((l) => l.box === '6(e)')!.vat).toBe(10);
  });
});
