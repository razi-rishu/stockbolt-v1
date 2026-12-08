/**
 * HRMS H3.4 — a payslip must add up to its payroll line, exactly as
 * confirm_payroll_run posts it (Doc 3 P1): net = gross − deductions − loan.
 */
import { describe, expect, it } from 'vitest';
import { buildSlip } from '@/modules/payroll/payslips/payslip-lines';
import type { PayrollLineComponent, PayrollRunItemRow } from '@/data/adapter';

const base = {
  id: 'i1', run_id: 'r1', company_id: 'c1', employee_id: 'e1', created_at: '', notes: null,
  basic_salary: 4000, housing_allowance: 1000, transport_allowance: 500, other_allowance: 550,
  overtime: 120, bonus: 0, deductions: 0, loan_repayment: 0,
} as unknown as PayrollRunItemRow;
const lineNet = (i: PayrollRunItemRow) =>
  +i.basic_salary + +i.housing_allowance + +i.transport_allowance + +i.other_allowance + +i.overtime + +i.bonus - +i.deductions - +i.loan_repayment;
const comp = (kind: 'earning' | 'deduction', amount: number, id: string = kind): PayrollLineComponent =>
  ({ id, run_item_id: 'i1', component_id: `c-${id}`, code: id, name: id, kind, amount });

describe('payslip lines', () => {
  it('hand-typed line (no breakdown): net equals the line', () => {
    const i = { ...base, deductions: 75, loan_repayment: 400 } as PayrollRunItemRow;
    const s = buildSlip(i, [], () => null);
    expect(s.net).toBe(lineNet(i));
    expect(s.deductions.map((d) => d.key)).toEqual(['other_ded', 'loan']);
  });

  it('built line: component earnings shown apart from other allowance, leave and component deductions itemised', () => {
    const i = {
      ...base, other_allowance: 550, deductions: 266.67 + 50 + 30, loan_repayment: 300,
      calc: { basis: 'thirty', unpaid_base: 'gross', paid_from: '2026-11-01', paid_to: '2026-11-30', full_month: true,
        daily_rate: 183.33, unpaid_days: 1, unpaid_amount: 266.67, partly_paid_days: 0, partly_paid_amount: 0,
        leave: [], component_earnings: 250, component_deductions: 50 },
    } as unknown as PayrollRunItemRow;
    const s = buildSlip(i, [comp('earning', 250, 'food'), comp('deduction', 50, 'fine')], (id) => (id === 'c-food' ? 'بدل طعام' : null));
    expect(s.earnings.find((l) => l.key === 'other')?.amount).toBe(300);
    expect(s.earnings.find((l) => l.name === 'food')?.name_ar).toBe('بدل طعام');
    expect(s.deductions.find((l) => l.key === 'unpaid')?.amount).toBe(266.67);
    expect(s.deductions.find((l) => l.key === 'other_ded')?.amount).toBe(30);   // typed by HR on top
    expect(s.gross).toBe(6170);
    expect(s.net).toBe(Math.round(lineNet(i) * 100) / 100);
  });

  it('zero lines are hidden but basic always shows', () => {
    const i = { ...base, housing_allowance: 0, transport_allowance: 0, other_allowance: 0, overtime: 0, basic_salary: 0 } as PayrollRunItemRow;
    const s = buildSlip(i, [], () => null);
    expect(s.earnings.map((l) => l.key)).toEqual(['basic']);
    expect(s.deductions).toEqual([]);
    expect(s.net).toBe(0);
  });

  it('phase179 (QC-1): leave salary paid in advance is its own deduction, not "other"', () => {
    const i = {
      ...base, overtime: 0, other_allowance: 1400, deductions: 2300, loan_repayment: 0,
      calc: { basis: 'thirty', unpaid_base: 'gross', paid_from: '2028-02-01', paid_to: '2028-02-29', full_month: true,
        daily_rate: 230, unpaid_days: 0, unpaid_amount: 0, partly_paid_days: 0, partly_paid_amount: 0,
        leave: [], component_earnings: 0, component_deductions: 0, leave_salary_days: 10, leave_salary_amount: 2300 },
    } as unknown as PayrollRunItemRow;
    const s = buildSlip(i, [], () => null);
    expect(s.deductions.map((d) => d.key)).toEqual(['ls_advance']);
    expect(s.deductions[0]?.amount).toBe(2300);
    expect(s.gross).toBe(6900);
    expect(s.net).toBe(4600);                 // + the 2,300 paid before the leave = one month's salary
  });
});
