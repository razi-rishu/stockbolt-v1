import type { LinePack } from '@/lib/packs';
import { lineFactor, NO_PACK } from '@/lib/packs';

/** The parts of an order line that decide what is left of it. */
export interface OrderLine extends LinePack {
  product_id: string | null;
  quantity: number;
  unit_price: number;
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/**
 * What is left of each order line after `done` (base units per product) was
 * delivered or invoiced. The done quantity is used up line by line, top down,
 * and finished lines are left out.
 *
 * A line in packs stays in packs while whole packs are left. When part of a
 * pack is left (10 boxes of 12 ordered, 6 pieces sent) the rest is given in
 * base units at the price of one base unit, so nothing is rounded away.
 *
 * Lines without a product can't be followed: they are kept only when
 * `keep_text` says nothing was invoiced yet.
 *
 * @example remainingLines([{ product_id: 'a', quantity: 10, … }], { a: 4 }, false) → quantity 6
 */
export function remainingLines<T extends OrderLine>(lines: T[], done: Record<string, number>, keep_text: boolean): T[] {
  const left = { ...done };
  const out: T[] = [];
  for (const line of lines) {
    if (!line.product_id) {
      if (keep_text) out.push(line);
      continue;
    }
    const factor = lineFactor(line);
    const ordered = round3(line.quantity * factor);
    const used = Math.min(ordered, Math.max(left[line.product_id] ?? 0, 0));
    left[line.product_id] = round3((left[line.product_id] ?? 0) - used);
    const rest = round3(ordered - used);
    if (rest <= 0) continue;
    if (used === 0) { out.push(line); continue; }
    const packs = rest / factor;
    out.push(Number.isInteger(round3(packs)) && Math.abs(packs - round3(packs)) < 1e-9
      ? { ...line, quantity: round3(packs) }
      : factor === 1 ? { ...line, quantity: rest }
      : { ...line, ...NO_PACK, quantity: rest, unit_price: line.unit_price / factor });
  }
  return out;
}
