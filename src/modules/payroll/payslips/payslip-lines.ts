/**
 * Payslip figures for one payroll line. Every amount comes from the line
 * itself (payroll_run_items + its calc + payroll_line_components), so the
 * payslip always adds up to the line: gross = earnings, net = gross −
 * deductions − loan − social insurance (employee share), exactly as
 * confirm_payroll_run posts it (Doc 3 P1).
 */
import type { PayrollLineComponent, PayrollRunItemRow } from '@/data/adapter';

import { roundMoneyPlain } from '@/lib/money';
export interface SlipLine { key: string; label_key?: string; name?: string; name_ar?: string | null; amount: number }
export interface Slip { earnings: SlipLine[]; deductions: SlipLine[]; gross: number; total_deductions: number; net: number }

const r2 = (n: number) => roundMoneyPlain(n);

export function buildSlip(item: PayrollRunItemRow, comps: PayrollLineComponent[], nameAr: (componentId: string | null) => string | null): Slip {
  const n = (v: unknown) => Number(v) || 0;
  const compEarn = comps.filter((c) => c.kind === 'earning');
  const compDed = comps.filter((c) => c.kind === 'deduction');
  const earnComp = r2(compEarn.reduce((s, c) => s + n(c.amount), 0));
  const dedComp = r2(compDed.reduce((s, c) => s + n(c.amount), 0));
  // The builder adds component earnings into other_allowance; show them apart.
  const otherOwn = r2(n(item.other_allowance) - (item.calc ? earnComp : 0));
  const earnings: SlipLine[] = [
    { key: 'basic', label_key: 'basic', amount: n(item.basic_salary) },
    { key: 'housing', label_key: 'housing', amount: n(item.housing_allowance) },
    { key: 'transport', label_key: 'transport', amount: n(item.transport_allowance) },
    { key: 'other', label_key: 'other', amount: item.calc ? otherOwn : n(item.other_allowance) },
    ...(item.calc ? compEarn.map((c) => ({ key: c.id, name: c.name, name_ar: nameAr(c.component_id), amount: n(c.amount) })) : []),
    { key: 'overtime', label_key: 'overtime', amount: n(item.overtime) },
    { key: 'bonus', label_key: 'bonus', amount: n(item.bonus) },
  ].filter((l) => l.amount !== 0 || l.key === 'basic');
  const gross = r2(earnings.reduce((s, l) => s + l.amount, 0));

  const unpaid = item.calc ? n(item.calc.unpaid_amount) : 0;
  const partly = item.calc ? n(item.calc.partly_paid_amount) : 0;
  // phase179 (QC-1): leave salary paid in advance for leave in this month.
  const advance = item.calc ? n(item.calc.leave_salary_amount) : 0;
  const knownDed = item.calc ? r2(unpaid + partly + advance + dedComp) : 0;
  const deductions: SlipLine[] = [
    { key: 'unpaid', label_key: 'unpaid_leave', amount: unpaid },
    { key: 'partly', label_key: 'partly_paid', amount: partly },
    { key: 'ls_advance', label_key: 'leave_salary_advance', amount: advance },
    ...(item.calc ? compDed.map((c) => ({ key: c.id, name: c.name, name_ar: nameAr(c.component_id), amount: n(c.amount) })) : []),
    // Anything HR typed on top of (or instead of) the builder's figures.
    { key: 'other_ded', label_key: 'other_deductions', amount: r2(n(item.deductions) - knownDed) },
    { key: 'loan', label_key: 'loan', amount: n(item.loan_repayment) },
    // phase182: employee share of social insurance (Doc 3 P1, Cr 2370).
    { key: 'social', label_key: 'social_insurance', amount: n(item.social_employee) },
  ].filter((l) => l.amount !== 0);
  const total_deductions = r2(deductions.reduce((s, l) => s + l.amount, 0));
  return { earnings, deductions, gross, total_deductions, net: r2(gross - total_deductions) };
}
