/**
 * The statement a customer or supplier receives (PDF, email): the same rule as
 * the screen's default "hide reversed" view.
 *
 * Left out, because each nets to zero and reads like a glitch to the reader:
 * - an entry later reversed (an edited or voided document's old posting),
 * - the reversal itself,
 * - both legs of an advance being applied (Dr 2400 / Cr 1200, or the
 *   supplier mirror) — the money was already shown when it was received.
 *
 * The running balance is rebuilt from each line's own movement, so it works
 * for both sides (customer: debit − credit, supplier: credit − debit).
 */
export interface StatementLineLike {
  balance: number;
  is_reversed?: boolean;
  is_reversal?: boolean;
  source_type?: string;
}

export function customerFacingLines<T extends StatementLineLike>(lines: T[], opening: number): T[] {
  let prev = opening;
  let run = opening;
  const out: T[] = [];
  for (const l of lines) {
    const move = l.balance - prev;
    prev = l.balance;
    if (l.is_reversed || l.is_reversal || l.source_type === 'advance_application') continue;
    run += move;
    out.push({ ...l, balance: Math.round(run * 1000) / 1000 });
  }
  return out;
}
