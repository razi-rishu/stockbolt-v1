/**
 * phase227 — the arithmetic behind the Apply credit page, kept out of React
 * so it can be tested on its own.
 *
 * Each open invoice / bill row is either not chosen, "Full amount" (as much
 * of what it owes as the credit still covers) or "Custom" (the number typed).
 * Custom amounts are counted first, because the user fixed them; Full rows
 * then share what is left, oldest document first.
 *
 * The database checks every amount again (apply_*_credits), so this is the
 * screen's guide, not the guard.
 */
import { moneyEpsilon, roundMoney } from '@/lib/money';

export type ApplyMode = 'full' | 'custom';

export interface ApplyRowState {
  selected: boolean;
  mode: ApplyMode;
  /** what the user typed for Custom */
  custom: string;
}

export interface ApplyDoc {
  id: string;
  /** what the document still owes */
  owed: number;
}

export type RowProblem = 'over_owed' | 'not_positive' | 'no_credit_left' | null;

export interface RowResult {
  amount: number;
  /** true when Full could only cover part of what is owed */
  partial: boolean;
  problem: RowProblem;
}

export interface ApplyPlan {
  rows: Record<string, RowResult>;
  total: number;
  creditLeft: number;
  overCredit: boolean;
  /** something to save and nothing wrong */
  canSave: boolean;
}

export function emptyRow(): ApplyRowState {
  return { selected: false, mode: 'full', custom: '' };
}

/**
 * Works out what each chosen row will receive.
 * @param docs   open documents, oldest first
 * @param state  the row choices, by document id
 * @param credit the credit that can be used (already capped by the ledger)
 * @example planApply([{ id: 'a', owed: 100 }], { a: { selected: true, mode: 'full', custom: '' } }, 60)
 *          // → rows.a.amount = 60, partial = true
 */
export function planApply(
  docs: ApplyDoc[], state: Record<string, ApplyRowState>, credit: number, code?: string | null,
): ApplyPlan {
  const eps = moneyEpsilon(code);
  const rows: Record<string, RowResult> = {};
  let left = roundMoney(Math.max(credit, 0), code);
  let bad = false;

  // 1. Custom amounts — the user's own numbers.
  for (const d of docs) {
    const s = state[d.id];
    if (!s?.selected || s.mode !== 'custom') continue;
    const amt = roundMoney(parseFloat(s.custom) || 0, code);
    let problem: RowProblem = null;
    if (amt <= 0) problem = 'not_positive';
    else if (amt > d.owed + eps) problem = 'over_owed';
    if (problem) bad = true;
    rows[d.id] = { amount: problem ? 0 : amt, partial: false, problem };
    if (!problem) left = roundMoney(left - amt, code);
  }

  // 2. Full amount — oldest first, from what the custom rows left.
  for (const d of docs) {
    const s = state[d.id];
    if (!s?.selected || s.mode !== 'full') continue;
    const amt = roundMoney(Math.max(Math.min(d.owed, left), 0), code);
    if (amt <= eps) {
      rows[d.id] = { amount: 0, partial: false, problem: 'no_credit_left' };
      continue;
    }
    rows[d.id] = { amount: amt, partial: amt < d.owed - eps, problem: null };
    left = roundMoney(left - amt, code);
  }

  const total = roundMoney(Object.values(rows).reduce((s, r) => s + r.amount, 0), code);
  const overCredit = total > credit + eps;
  return {
    rows,
    total,
    creditLeft: roundMoney(credit - total, code),
    overCredit,
    canSave: total > eps && !bad && !overCredit,
  };
}

/** "Fill oldest first": choose documents as Full amount until the credit runs out. */
export function fillOldestFirst(docs: ApplyDoc[], credit: number, code?: string | null): Record<string, ApplyRowState> {
  const eps = moneyEpsilon(code);
  const next: Record<string, ApplyRowState> = {};
  let left = credit;
  for (const d of docs) {
    if (left <= eps) break;
    next[d.id] = { selected: true, mode: 'full', custom: '' };
    left -= Math.min(d.owed, left);
  }
  return next;
}

/** The lines sent to the database: chosen rows with an amount, oldest first. */
export function planLines(docs: ApplyDoc[], plan: ApplyPlan): { doc_id: string; amount: number }[] {
  return docs
    .filter(d => (plan.rows[d.id]?.amount ?? 0) > 0)
    .map(d => ({ doc_id: d.id, amount: plan.rows[d.id]!.amount }));
}
