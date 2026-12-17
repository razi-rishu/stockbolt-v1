/**
 * Which next step a document still offers. One place, so the list and the
 * document page cannot disagree.
 */
import { moneyEpsilon } from '@/lib/money';

/** Nothing left to pay: receipts, applied advances, discounts and TDS cover it. */
export function isSettled(total: number, applied: number): boolean {
  return total - applied <= moneyEpsilon();
}

/**
 * An order can be received, or turned straight into a bill, only while its
 * goods have not come in. Both bring in stock, so a received order must be
 * billed from its goods receipt: a second, separate bill would count the same
 * stock twice and leave 2150 GRN Accrual open (Doc 3 B2, B3).
 */
export function orderAwaitsGoods(status: string): boolean {
  return status === 'draft' || status === 'sent' || status === 'partially_received';
}
