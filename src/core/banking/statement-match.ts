/**
 * Pairs bank statement lines with ledger lines (plan item 6.2). The amount
 * must be the same to the last decimal; then the reference, then the date
 * decide. Each ledger line is used once. It only suggests: the person ticks.
 */
import type { StatementLine } from './bank-statement';

export interface LedgerLine {
  id: string;
  date: string;
  debit: number;
  credit: number;
  je_number: string;
  description?: string | null;
  details?: string | null;
  /** Part of a reversal pair: the two cancel out, neither is on a statement. */
  reversed?: boolean;
}

export interface MatchResult<L extends LedgerLine> {
  matched: { line: StatementLine; ledger: L }[];
  unmatched: StatementLine[];
}

/** A cheque can wait weeks at the bank; the bank is seldom ahead of the books. */
const DAYS_AFTER_BOOKS = 45;
const DAYS_BEFORE_BOOKS = 5;

const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);
/** Numbers that name a document or cheque: INV-1001 → 1001, 000482 → 482. Not years. */
function references(text: string): Set<string> {
  return new Set((text.match(/\d{3,}/g) ?? []).map((n) => n.replace(/^0+/, '')).filter((n) => n.length >= 3 && !/^20\d\d$/.test(n)));
}

export function matchStatement<L extends LedgerLine>(lines: StatementLine[], ledger: L[], epsilon = 0.0005): MatchResult<L> {
  const free = new Map(ledger.filter((l) => !l.reversed).map((l) => [l.id, { l, refs: references(`${l.je_number} ${l.description ?? ''} ${l.details ?? ''}`) }]));
  const found = new Map<number, L>();
  // Best pairs first over the whole statement, so one line cannot take the
  // entry that fits another line better.
  const pairs: { i: number; id: string; rank: number }[] = [];
  lines.forEach((line, i) => {
    const refs = references(line.description);
    for (const [id, { l, refs: own }] of free) {
      if (Math.abs(l.debit - l.credit - line.amount) >= epsilon) continue;
      const gap = days(line.date, l.date);
      const same_reference = [...refs].some((r) => own.has(r));
      if (!same_reference && (gap > DAYS_AFTER_BOOKS || gap < -DAYS_BEFORE_BOOKS)) continue;
      pairs.push({ i, id, rank: (same_reference ? 0 : 1000) + Math.abs(gap) });
    }
  });
  pairs.sort((a, b) => a.rank - b.rank || a.i - b.i);
  for (const p of pairs) {
    const hit = free.get(p.id);
    if (!hit || found.has(p.i)) continue;
    found.set(p.i, hit.l);
    free.delete(p.id);
  }
  return {
    matched: lines.flatMap((line, i) => { const l = found.get(i); return l ? [{ line, ledger: l }] : []; }),
    unmatched: lines.filter((_, i) => !found.has(i)),
  };
}
