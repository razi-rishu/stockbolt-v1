import { describe, expect, it } from 'vitest';
import type { EmployeeRow, LeaveCalendarRow, PayrollRunRow } from '@/data/adapter';
import { awayOn, companyEvents, joinedIn, leaveByType, payrollMonths, workforceBy } from '@/modules/payroll/hr-overview/overview-data';

const today = new Date(2026, 11, 8); // 2026-12-08

const emp = (o: Partial<EmployeeRow>): EmployeeRow => ({
  id: 'e', name: 'X', is_active: true, branch_id: null, department: null, joining_date: null,
  passport_expiry: null, emirates_id_expiry: null, visa_expiry: null, labour_card_expiry: null,
  probation_end: null, contract_end: null, basic_salary: 0, housing_allowance: 0, transport_allowance: 0, other_allowance: 0,
  ...o,
} as EmployeeRow);

const leave = (o: Partial<LeaveCalendarRow>): LeaveCalendarRow => ({
  id: 'l', employee_id: 'e1', employee: 'Anwar', code: null, branch_id: null, branch: null, department: null,
  leave_type: 'Annual leave', color: '#0f0', date_from: '2026-12-08', date_to: '2026-12-08', half_day: 'none' as LeaveCalendarRow['half_day'],
  days: 1, status: 'approved', ...o,
});

describe('HR overview data', () => {
  it('groups active staff, folds the tail into Other, labels the unassigned', () => {
    const emps = [
      ...['A', 'A', 'A', 'B', 'B', 'C', 'D', 'E', 'F', 'G'].map((d, i) => emp({ id: `e${i}`, department: d })),
      emp({ id: 'n', department: null }),
      emp({ id: 'x', department: 'A', is_active: false }),
    ];
    const s = workforceBy(emps, (e) => e.department, 'None', 'Other', 3);
    expect(s.map((x) => [x.label, x.count])).toEqual([['A', 3], ['B', 2], ['C', 1], ['Other', 5]]);
    expect(workforceBy([emp({ department: ' ' })], (e) => e.department, 'None', 'Other')).toEqual([{ key: 'None', label: 'None', count: 1 }]);
  });

  it('away today: approved leave covering the date, one row per person', () => {
    const rows = [
      leave({ id: '1', date_from: '2026-12-07', date_to: '2026-12-09' }),
      leave({ id: '2', date_from: '2026-12-08', date_to: '2026-12-08' }),          // same person twice
      leave({ id: '3', employee_id: 'e2', status: 'pending' }),
      leave({ id: '4', employee_id: 'e3', date_from: '2026-12-09', date_to: '2026-12-10' }),
    ];
    expect(awayOn(rows, '2026-12-08').map((r) => r.id)).toEqual(['1']);
  });

  it('company events: urgent documents first, leave starting soon, skips far and inactive', () => {
    const emps = [
      emp({ id: 'a', name: 'Anwar', passport_expiry: '2026-12-01' }),                 // expired 7 days ago
      emp({ id: 'b', name: 'Bilal', visa_expiry: '2027-01-02' }),                     // soon (25 d)
      emp({ id: 'c', name: 'Cyril', visa_expiry: '2027-05-01' }),                     // later: skipped
      emp({ id: 'd', name: 'Dana', contract_end: '2027-01-20' }),                     // 43 d
      emp({ id: 'i', name: 'Idle', passport_expiry: '2026-11-01', is_active: false }), // inactive: skipped
      emp({ id: 'j', name: 'Jo', joining_date: '2020-03-01' }),                       // anniversary > 30 d: skipped
    ];
    const rows = [leave({ employee_id: 'b', employee: 'Bilal', date_from: '2026-12-12', date_to: '2026-12-15' }),
      leave({ id: 'far', date_from: '2027-01-30', date_to: '2027-01-31' })];
    const ev = companyEvents(emps, rows, { gcc: true }, today);
    expect(ev.map((e) => [e.name, e.kind, e.days])).toEqual([
      ['Anwar', 'doc_expired', -7], ['Bilal', 'leave', 4], ['Bilal', 'doc_soon', 25], ['Dana', 'contract_end', 43],
    ]);
  });

  it('leave by type counts approved days inside the window only', () => {
    const rows = [
      leave({ id: '1', date_from: '2025-12-30', date_to: '2026-01-02', days: 4 }),   // 2 of 4 days in 2026
      leave({ id: '2', employee_id: 'e2', date_from: '2026-03-01', date_to: '2026-03-03', days: 3 }),
      leave({ id: '3', leave_type: 'Sick leave', color: null, date_from: '2026-05-01', date_to: '2026-05-01', days: 1 }),
      leave({ id: '4', status: 'pending', date_from: '2026-06-01', date_to: '2026-06-05', days: 5 }),
    ];
    expect(leaveByType(rows, '2026-01-01', '2026-12-08')).toEqual([
      { leave_type: 'Annual leave', color: '#0f0', days: 5, people: 2 },
      { leave_type: 'Sick leave', color: null, days: 1, people: 1 },
    ]);
  });

  it('payroll months: confirmed and paid runs summed per period, last n, oldest first', () => {
    const run = (y: number, m: number, net: number, status = 'paid') =>
      ({ period_year: y, period_month: m, total_net: net, total_gross: net + 100, status } as PayrollRunRow);
    const out = payrollMonths([run(2026, 11, 500), run(2026, 11, 250, 'confirmed'), run(2026, 10, 400), run(2026, 12, 900, 'draft'), run(2026, 9, 100)], 2);
    expect(out.map((m) => [m.key, m.net, m.gross, m.runs])).toEqual([['2026-10', 400, 500, 1], ['2026-11', 750, 950, 2]]);
  });

  it('joined this month counts active people only', () => {
    expect(joinedIn([emp({ joining_date: '2026-12-01' }), emp({ joining_date: '2026-12-03', is_active: false }), emp({ joining_date: '2026-11-30' })], '2026-12')).toBe(1);
  });
});
