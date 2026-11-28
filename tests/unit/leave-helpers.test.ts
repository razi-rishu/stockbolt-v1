// phase166 (HRMS H2) — leave calendar helpers.
import { describe, expect, it } from 'vitest';
import { awayPerDay, calendarLines, fmtDays, monthDays, monthEnd, monthStart } from '@/modules/leave/leave-helpers';
import type { LeaveCalendarRow } from '@/data/adapter';

const row = (o: Partial<LeaveCalendarRow>): LeaveCalendarRow => ({
  id: 'r', employee_id: 'e1', employee: 'Ravi', code: 'HS1', branch_id: null, branch: 'A', department: 'Sales',
  leave_type: 'Annual', color: null, date_from: '2026-12-07', date_to: '2026-12-09', half_day: 'none', days: 3, status: 'approved', ...o,
});

describe('month helpers', () => {
  it('month bounds and days with weekday', () => {
    expect(monthStart(2026, 11)).toBe('2026-12-01');
    expect(monthEnd(2026, 11)).toBe('2026-12-31');
    expect(monthEnd(2028, 1)).toBe('2028-02-29');
    const d = monthDays(2026, 11);
    expect(d).toHaveLength(31);
    expect(d[0]).toEqual({ date: '2026-12-01', day: 1, dow: 2 });   // Tuesday
  });
  it('fmtDays', () => { expect(fmtDays(4)).toBe('4'); expect(fmtDays(0.5)).toBe('0.5'); expect(fmtDays(2.25)).toBe('2.25'); });
});

describe('calendar lines', () => {
  const days = monthDays(2026, 11);
  it('one line per person; leave crossing the month edge is clipped; approved wins over pending', () => {
    const lines = calendarLines([
      row({}),
      row({ id: 'r2', status: 'pending', date_from: '2026-12-09', date_to: '2026-12-10' }),
      row({ id: 'r3', employee_id: 'e2', employee: 'Aisha', date_from: '2026-11-28', date_to: '2026-12-02' }),
    ], days);
    expect(lines.map((l) => l.employee)).toEqual(['Aisha', 'Ravi']);
    const ravi = lines[1];
    expect(Object.keys(ravi.cells).sort()).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
    expect(ravi.cells['2026-12-09'].status).toBe('approved');
    expect(ravi.cells['2026-12-10'].status).toBe('pending');
    expect(Object.keys(lines[0].cells)).toEqual(['2026-12-01', '2026-12-02']);
  });
  it('away per day counts approved people only', () => {
    const lines = calendarLines([row({}), row({ id: 'x', employee_id: 'e2', employee: 'B', date_from: '2026-12-08', date_to: '2026-12-08' }),
      row({ id: 'y', employee_id: 'e3', employee: 'C', status: 'pending', date_from: '2026-12-08', date_to: '2026-12-08' })], days);
    const a = awayPerDay(lines, days);
    expect(a['2026-12-08']).toBe(2);
    expect(a['2026-12-07']).toBe(1);
    expect(a['2026-12-20']).toBe(0);
  });
});
