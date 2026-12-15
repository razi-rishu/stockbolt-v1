import { describe, expect, it } from 'vitest';
import { remainingLines, type OrderLine } from './order-remaining';

const line = (product_id: string | null, quantity: number, factor: number | null = null, unit_price = 10): OrderLine =>
  ({ product_id, quantity, unit_price, product_unit_id: factor ? 'box' : null, unit_factor: factor, unit_label: factor ? 'BOX' : null });

describe('remainingLines', () => {
  it('leaves untouched lines as they are', () => {
    const l = line('a', 2.5);
    expect(remainingLines([l], {}, false)).toEqual([l]);
  });
  it('uses up the same product line by line', () => {
    expect(remainingLines([line('a', 4), line('b', 1), line('a', 6)], { a: 5 }, false).map((l) => [l.product_id, l.quantity]))
      .toEqual([['b', 1], ['a', 5]]);
  });
  it('drops finished lines, also when more was invoiced than ordered', () => {
    expect(remainingLines([line('a', 4)], { a: 9 }, false)).toEqual([]);
  });
  it('keeps packs while whole packs are left', () => {
    expect(remainingLines([line('a', 10, 12, 120)], { a: 36 }, false)[0]).toMatchObject({ quantity: 7, unit_factor: 12, unit_price: 120 });
  });
  it('goes to base units when a pack was opened', () => {
    expect(remainingLines([line('a', 2, 12, 120)], { a: 6 }, false)[0]).toMatchObject({ quantity: 18, product_unit_id: null, unit_factor: null, unit_price: 10 });
  });
  it('is exact with three decimals', () => {
    expect(remainingLines([line('a', 1.2)], { a: 0.9 }, false)[0]!.quantity).toBe(0.3);
  });
  it('keeps lines without a product only the first time', () => {
    expect(remainingLines([line(null, 1)], {}, true)).toHaveLength(1);
    expect(remainingLines([line(null, 1)], {}, false)).toHaveLength(0);
  });
});
