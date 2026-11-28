/**
 * Leave (HRMS H2) — small pure helpers shared by the leave screens.
 * Unit-tested in tests/unit/leave-helpers.test.ts.
 */
import type { LeaveCalendarRow, LeaveStatus } from '@/data/adapter';

export const fmtDays = (n: number) => {
  const v = Math.round(Number(n) * 100) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(v * 10 % 1 === 0 ? 1 : 2);
};

export const statusPill = (s: LeaveStatus): string =>
  s === 'approved' ? 'sb-pill-good' : s === 'pending' ? 'sb-pill-warn' : s === 'returned' ? 'sb-pill-warn' : 'sb-pill-muted';

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const monthStart = (y: number, m: number) => iso(new Date(y, m, 1));
export const monthEnd = (y: number, m: number) => iso(new Date(y, m + 1, 0));

/** Days of a month as ISO dates, with weekday (0 Sunday … 6 Saturday). */
export function monthDays(y: number, m: number): { date: string; day: number; dow: number }[] {
  const n = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(y, m, i + 1);
    return { date: iso(d), day: i + 1, dow: d.getDay() };
  });
}

export interface CalendarLine { employee_id: string; employee: string; code: string | null; branch: string | null; department: string | null;
  cells: Record<string, { status: LeaveStatus; leave_type: string; half: boolean }> }

/** One line per employee with leave in the month; cells keyed by ISO date. */
export function calendarLines(rows: LeaveCalendarRow[], days: { date: string }[]): CalendarLine[] {
  const by = new Map<string, CalendarLine>();
  const inMonth = new Set(days.map((d) => d.date));
  for (const r of rows) {
    let line = by.get(r.employee_id);
    if (!line) {
      line = { employee_id: r.employee_id, employee: r.employee, code: r.code, branch: r.branch, department: r.department, cells: {} };
      by.set(r.employee_id, line);
    }
    for (const d of days) {
      if (d.date >= r.date_from && d.date <= r.date_to && inMonth.has(d.date)) {
        // An approved day wins over a pending one on the same date.
        const prev = line.cells[d.date];
        if (!prev || (prev.status !== 'approved' && r.status === 'approved')) {
          line.cells[d.date] = { status: r.status, leave_type: r.leave_type, half: r.half_day !== 'none' };
        }
      }
    }
  }
  return [...by.values()].sort((a, b) => a.employee.localeCompare(b.employee));
}

/** People away per day (approved, half days count as one person). */
export function awayPerDay(lines: CalendarLine[], days: { date: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of days) out[d.date] = lines.filter((l) => l.cells[d.date]?.status === 'approved').length;
  return out;
}
