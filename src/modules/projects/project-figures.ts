/**
 * Small, pure helpers for the project page (2026-12). No money is computed
 * here — revenue and cost arrive from the ledger RPC; these only turn dates
 * and two numbers into what the page shows.
 */
import type { ProjectStatus } from '@/data/adapter';

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export type Timeline =
  | { kind: 'no_dates'; days: null; pct: null; overdue: false }
  | { kind: 'closed'; days: null; pct: null; overdue: false }
  | { kind: 'not_started'; days: number; pct: number | null; overdue: false }
  | { kind: 'running'; days: number | null; pct: number | null; overdue: false }
  | { kind: 'overdue'; days: number; pct: number; overdue: true };

/**
 * Where a project stands in time. "Overdue" means still planned or active
 * after its end date — a completed or cancelled job is never overdue.
 *
 * @example projectTimeline('2026-01-01', '2026-01-31', 'active', '2026-01-16')
 *   // { kind: 'running', days: 15, pct: 50, overdue: false }
 */
export function projectTimeline(
  start: string | null, end: string | null, status: ProjectStatus, today: string,
): Timeline {
  if (status === 'completed' || status === 'cancelled') return { kind: 'closed', days: null, pct: null, overdue: false };
  if (!start && !end) return { kind: 'no_dates', days: null, pct: null, overdue: false };
  if (end && today > end) return { kind: 'overdue', days: daysBetween(end, today), pct: 100, overdue: true };
  const span = start && end ? daysBetween(start, end) : null;
  const pctAt = (d: number) => (span && span > 0 ? Math.min(100, Math.max(0, Math.round((d / span) * 100))) : null);
  if (start && today < start) return { kind: 'not_started', days: daysBetween(today, start), pct: pctAt(0), overdue: false };
  return {
    kind: 'running',
    days: end ? daysBetween(today, end) : null,
    pct: start ? pctAt(daysBetween(start, today)) : null,
    overdue: false,
  };
}

/** Cost so far as a whole percent of the estimated cost; null with no budget. */
export function budgetUsedPct(cost: number, estimatedCost: number): number | null {
  if (!(estimatedCost > 0)) return null;
  return Math.round((cost / estimatedCost) * 100);
}
