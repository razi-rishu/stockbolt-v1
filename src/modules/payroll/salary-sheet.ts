/**
 * Salary sheet export — country queue item 10 (2026-12-09), for Saudi Arabia
 * (Mudad), Bahrain, Oman and Kuwait. Their bank / WPS upload layouts are not
 * published officially, so this is a plain workbook with everything those
 * uploads ask for (ID, bank, IBAN, pay parts, deductions, net) that HR copies
 * or maps into Mudad or the bank portal. Exact files per bank come later from
 * a real template.
 */
import type { EmployeeRow, PayrollRunRow, PayrollRunItemRow } from '@/data/adapter';
import { downloadXLSX } from '@/lib/io-export';
import { itemNet } from './wps-sif';

import { roundMoneyPlain } from '@/lib/money';
export const SALARY_SHEET_COLUMNS = ['No.', 'Employee code', 'Employee name', 'Employee name (Arabic)', 'National ID / Iqama',
  'Passport', 'Bank', 'IBAN', 'Basic salary', 'Housing allowance', 'Transport allowance', 'Other allowances',
  'Overtime', 'Bonus', 'Deductions', 'Loan recovery', 'Social insurance (employee)', 'Net salary'];

const r2 = (n: number) => roundMoneyPlain(n);

export function salarySheetRows(items: PayrollRunItemRow[], employees: EmployeeRow[]): Record<string, unknown>[] {
  const empMap = Object.fromEntries(employees.map(e => [e.id, e]));
  return items.map((it, i) => {
    const e = empMap[it.employee_id];
    return {
      'No.': i + 1, 'Employee code': e?.code ?? '', 'Employee name': e?.name ?? '', 'Employee name (Arabic)': e?.name_ar ?? '',
      'National ID / Iqama': e?.emirates_id ?? '', 'Passport': e?.passport_no ?? '', 'Bank': e?.bank_name ?? '',
      'IBAN': (e?.iban ?? '').replace(/\s+/g, ''),
      'Basic salary': r2(Number(it.basic_salary)), 'Housing allowance': r2(Number(it.housing_allowance)),
      'Transport allowance': r2(Number(it.transport_allowance)), 'Other allowances': r2(Number(it.other_allowance)),
      'Overtime': r2(Number(it.overtime)), 'Bonus': r2(Number(it.bonus)), 'Deductions': r2(Number(it.deductions)),
      'Loan recovery': r2(Number(it.loan_repayment)), 'Social insurance (employee)': r2(Number(it.social_employee ?? 0)),
      'Net salary': r2(itemNet(it)),
    };
  });
}

export async function downloadSalarySheet(run: PayrollRunRow, items: PayrollRunItemRow[], employees: EmployeeRow[]) {
  const ym = `${run.period_year}-${String(run.period_month).padStart(2, '0')}`;
  await downloadXLSX(salarySheetRows(items, employees), SALARY_SHEET_COLUMNS, `salary-sheet_${run.run_number}_${ym}.xlsx`);
}
