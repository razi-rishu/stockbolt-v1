/**
 * Qatar WPS Salary Information File (SIF) — country queue item 10 (2026-12-09).
 *
 * Layout from the QCB WPS format as banks publish it (Commercial Bank of Qatar
 * SIF guidelines with a sample file; QCB Circular 2020/7 "V1" fields from the
 * HSBC Qatar notice, April 2021). CSV only, four rows of blocks:
 *
 *   row 1  header titles   Employer EID, File Creation Date, File Creation Time,
 *                          Payer EID, Payer QID, Payer Bank Short Name, Payer IBAN,
 *                          Salary Year and Month, Total Salaries, Total Records,
 *                          SIF Version
 *   row 2  header values   EID, YYYYMMDD, HHMM, EID, (blank), bank, IBAN, YYYYMM,
 *                          total, count, 01
 *   row 3  record titles   Record Sequence, Employee QID, Employee Visa ID,
 *                          Employee Name, Employee Bank Short Name, Employee Account,
 *                          Salary Frequency, Number of Working days, Net Salary,
 *                          Basic Salary, Extra hours, Extra income, Deductions,
 *                          Payment Type, Notes / Comments, Housing Allowance,
 *                          Food Allowance, Transportation Allowance,
 *                          Overtime Allowance, Deduction Reason Code
 *   row 4+ one line per employee
 *
 * Rules (CBQ guide): file name SIF_<EID>_<bank>_<YYYYMMDD>_<HHMM>.csv with the
 * same date/time as inside; QID or Visa ID, never both; Payer QID blank for a
 * company account; an employee on unpaid vacation stays in the file with net 0
 * and 0 working days. Extra income = every earning except basic (the
 * allowance columns repeat its parts); deductions include loan recoveries and
 * the employee's pension share. Reason code: 04 advance (loan), 01 working
 * hours (leave / other deductions), 99 other with a note.
 *
 * Each bank validates on upload; the bank's own SIF checker is the final word.
 */
import type { EmployeeRow, PayrollRunRow, PayrollRunItemRow } from '@/data/adapter';
import { downloadBlob } from '@/lib/io-export';
import { itemGross, itemNet } from './wps-sif';

export interface QatarSifEmployer { establishmentId: string; bankShortName: string; payerIban: string }
export interface QatarSifResult {
  fileName: string; content: string; count: number; total: number;
  skipped: Array<{ name: string; missing: string[] }>;
}

const two = (n: number) => String(n).padStart(2, '0');
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
// CSV-safe: the format has no quoting, so commas and line breaks are removed.
const clean = (s: string | null | undefined) => (s ?? '').replace(/[,\r\n]+/g, ' ').trim();

export const QATAR_HEADER = ['Employer EID', 'File Creation Date', 'File Creation Time', 'Payer EID', 'Payer QID',
  'Payer Bank Short Name', 'Payer IBAN', 'Salary Year and Month', 'Total Salaries', 'Total Records', 'SIF Version'];
export const QATAR_RECORD = ['Record Sequence', 'Employee QID', 'Employee Visa ID', 'Employee Name', 'Employee Bank Short Name',
  'Employee Account', 'Salary Frequency', 'Number of Working days', 'Net Salary', 'Basic Salary', 'Extra hours',
  'Extra income', 'Deductions', 'Payment Type', 'Notes / Comments', 'Housing Allowance', 'Food Allowance',
  'Transportation Allowance', 'Overtime Allowance', 'Deduction Reason Code'];

/** Paid days of a line: the builder's paid period, else the whole month. */
function paidDays(it: PayrollRunItemRow, y: number, m: number): number {
  const c = it.calc;
  if (c?.paid_from && c?.paid_to) {
    const d = (Date.parse(c.paid_to) - Date.parse(c.paid_from)) / 86400000 + 1;
    if (Number.isFinite(d) && d >= 0) return Math.round(d);
  }
  return new Date(y, m, 0).getDate();
}

export function buildQatarSif(run: PayrollRunRow, items: PayrollRunItemRow[], employees: EmployeeRow[],
  employer: QatarSifEmployer, now: Date = new Date()): QatarSifResult {
  const empMap = Object.fromEntries(employees.map(e => [e.id, e]));
  const y = run.period_year, m = run.period_month;
  const eid = employer.establishmentId.trim(), bank = employer.bankShortName.trim().toUpperCase();
  const records: string[] = [];
  const skipped: QatarSifResult['skipped'] = [];
  let total = 0;

  for (const it of items) {
    const emp = empMap[it.employee_id];
    const qid = (emp?.emirates_id ?? '').replace(/\s+/g, '');
    const visa = (emp?.visa_no ?? '').replace(/\s+/g, '');
    const missing: string[] = [];
    if (!qid && !visa) missing.push('QID or visa number');
    if (!emp?.iban?.trim()) missing.push('IBAN / account');
    if (!emp?.bank_routing_code?.trim()) missing.push('bank short name');
    if (!emp || missing.length > 0) { skipped.push({ name: emp?.name ?? it.employee_id, missing }); continue; }

    const net = Math.max(0, itemNet(it));
    const basic = Number(it.basic_salary);
    const extraIncome = itemGross(it) - basic;
    const ded = Number(it.deductions) + Number(it.loan_repayment) + Number(it.social_employee ?? 0);
    const hours = Number(it.ot_hours_normal ?? 0) + Number(it.ot_hours_rest ?? 0) + Number(it.ot_hours_holiday ?? 0);
    let code = '', note = '';
    if (ded > 0.005) {
      if (Number(it.loan_repayment) >= Number(it.deductions) && Number(it.loan_repayment) >= Number(it.social_employee ?? 0)) code = '04';
      else if (Number(it.deductions) >= Number(it.social_employee ?? 0)) code = '01';
      else { code = '99'; note = 'Pension contribution'; }
    }
    total += net;
    records.push([
      String(records.length + 1), qid, qid ? '' : visa, clean(emp.name), clean(emp.bank_routing_code).toUpperCase(),
      emp.iban!.replace(/\s+/g, ''), 'M', String(net > 0 ? paidDays(it, y, m) : 0),
      money(net), money(basic), String(Math.round(hours * 100) / 100), money(extraIncome), money(ded),
      'Normal Payment', note, money(Number(it.housing_allowance)), '0.00', money(Number(it.transport_allowance)),
      money(Number(it.overtime)), code,
    ].join(','));
  }

  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}`;
  const lines = [
    QATAR_HEADER.join(','),
    [eid, date, time, eid, '', bank, employer.payerIban.replace(/\s+/g, ''), `${y}${two(m)}`, money(total), String(records.length), '01'].join(','),
    QATAR_RECORD.join(','),
    ...records,
  ];
  return { fileName: `SIF_${eid}_${bank}_${date}_${time}.csv`, content: lines.join('\r\n') + '\r\n', count: records.length, total, skipped };
}

export function downloadQatarSif(r: QatarSifResult) {
  downloadBlob(r.content, r.fileName, 'text/csv;charset=utf-8');
}
