/**
 * HR overview (2026-12) — pure helpers for the company-wide HR page: who
 * works where, who is away today, what is coming up across all employees,
 * leave taken this year by type, and the recent payroll totals. Everything is
 * derived from rows the page already reads; nothing is stored.
 */
import type { EmployeeRow, LeaveCalendarRow, PayrollRunRow } from '@/data/adapter';
import { toDraft } from '../employee-360/draft';
import { upcoming, type DocKey, type UpcomingKind } from '../employee-360/insights';

export interface Slice { key: string; label: string; count: number }

/**
 * Active employees grouped by a label (branch name, department), largest
 * first. Groups past `top` are folded into one "other" slice; people with no
 * label go to `noneLabel`.
 * @example workforceBy(emps, (e) => branchName(e.branch_id), 'No branch', 'Other')
 */
export function workforceBy(
  emps: EmployeeRow[], labelOf: (e: EmployeeRow) => string | null | undefined, noneLabel: string, otherLabel: string, top = 5,
): Slice[] {
  const counts = new Map<string, number>();
  for (const e of emps) {
    if (!e.is_active) continue;
    const l = (labelOf(e) ?? '').trim() || noneLabel;
    counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  const all = [...counts.entries()].map(([label, count]) => ({ key: label, label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (all.length <= top + 1) return all;
  const rest = all.slice(top).reduce((s, x) => s + x.count, 0);
  return [...all.slice(0, top), { key: '__other', label: otherLabel, count: rest }];
}

/** Approved leave that covers `date` (yyyy-mm-dd), one row per person. */
export function awayOn(rows: LeaveCalendarRow[], date: string): LeaveCalendarRow[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (r.status !== 'approved' || r.date_from > date || r.date_to < date || seen.has(r.employee_id)) return false;
    seen.add(r.employee_id);
    return true;
  });
}

export type EventKind = UpcomingKind | 'leave';
export interface HrEvent {
  employee_id: string; name: string; kind: EventKind; date: string; days: number;
  doc?: DocKey; years?: number; leave_type?: string; color?: string | null; date_to?: string;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDiff = (date: string, today: Date) => {
  const [y, m, d] = date.split('-').map(Number);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((new Date(y!, m! - 1, d!).getTime() - t0.getTime()) / 86_400_000);
};

/**
 * What needs attention or is coming up across the company, soonest first:
 * expired / soon-expiring documents, contracts ending, probation ending,
 * service anniversaries (next 30 days) and approved leave starting within
 * `leaveDays`. Inactive people only count for document alerts, as on the
 * employee page.
 */
export function companyEvents(
  emps: EmployeeRow[], leave: LeaveCalendarRow[], o: { gcc: boolean }, today = new Date(), horizon = 60, leaveDays = 14,
): HrEvent[] {
  const out: HrEvent[] = [];
  for (const e of emps) {
    if (!e.is_active) continue;
    for (const u of upcoming(toDraft(e, undefined), o, today, horizon)) {
      if (u.kind === 'doc_later') continue;
      if (u.kind === 'anniversary' && u.days > 30) continue;
      out.push({ employee_id: e.id, name: e.name, kind: u.kind, date: u.date, days: u.days, doc: u.doc, years: u.years });
    }
  }
  const todayIso = iso(today);
  for (const r of leave) {
    if (r.status !== 'approved' || r.date_from <= todayIso) continue;
    const n = dayDiff(r.date_from, today);
    if (n > leaveDays) continue;
    out.push({ employee_id: r.employee_id, name: r.employee, kind: 'leave', date: r.date_from, date_to: r.date_to, days: n,
      leave_type: r.leave_type, color: r.color });
  }
  return out.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
}

export const isUrgent = (e: HrEvent) => e.kind === 'doc_expired' || e.kind === 'contract_ended' || e.kind === 'doc_soon';

export interface TypeDays { leave_type: string; color: string | null; days: number; people: number }

/** Approved leave days from `from` up to `to` (inclusive) by type, clipped to the window. */
export function leaveByType(rows: LeaveCalendarRow[], from: string, to: string): TypeDays[] {
  const by = new Map<string, { color: string | null; days: number; people: Set<string> }>();
  for (const r of rows) {
    if (r.status !== 'approved' || r.date_to < from || r.date_from > to) continue;
    // A request that crosses the window edge counts only its share inside it.
    const span = dayDiff(r.date_to, parse(r.date_from)) + 1;
    const a = r.date_from < from ? from : r.date_from;
    const b = r.date_to > to ? to : r.date_to;
    const inside = dayDiff(b, parse(a)) + 1;
    const days = span > 0 ? Number(r.days) * (inside / span) : Number(r.days);
    const g = by.get(r.leave_type) ?? { color: r.color, days: 0, people: new Set<string>() };
    g.days += days;
    g.people.add(r.employee_id);
    by.set(r.leave_type, g);
  }
  return [...by.entries()].map(([leave_type, g]) => ({ leave_type, color: g.color, days: Math.round(g.days * 2) / 2, people: g.people.size }))
    .sort((a, b) => b.days - a.days);
}
function parse(date: string) { const [y, m, d] = date.split('-').map(Number); return new Date(y!, m! - 1, d!); }

const COUNTED = ['confirmed', 'paid', 'posted'];

export interface PayMonth { key: string; year: number; month: number; gross: number; net: number; runs: number }

/** Confirmed/paid payroll totals for the last `n` months that have a run, oldest first. */
export function payrollMonths(runs: PayrollRunRow[], n = 6): PayMonth[] {
  const by = new Map<string, PayMonth>();
  for (const r of runs) {
    if (!COUNTED.includes(r.status)) continue;
    const key = `${r.period_year}-${String(r.period_month).padStart(2, '0')}`;
    const m = by.get(key) ?? { key, year: r.period_year, month: r.period_month, gross: 0, net: 0, runs: 0 };
    m.gross += Number(r.total_gross ?? 0);
    m.net += Number(r.total_net ?? 0);
    m.runs += 1;
    by.set(key, m);
  }
  return [...by.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-n);
}

/** Active employees who joined in the given month (yyyy-mm). */
export const joinedIn = (emps: EmployeeRow[], month: string) =>
  emps.filter((e) => e.is_active && (e.joining_date ?? '').startsWith(month)).length;
