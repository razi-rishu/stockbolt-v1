/** Country queue item 10 — Qatar WPS SIF and the GCC salary sheet. */
import { describe, expect, it } from 'vitest';
import type { EmployeeRow, PayrollRunItemRow, PayrollRunRow } from '@/data/adapter';
import { buildQatarSif, QATAR_HEADER, QATAR_RECORD } from '@/modules/payroll/qatar-sif';
import { salarySheetRows, SALARY_SHEET_COLUMNS } from '@/modules/payroll/salary-sheet';

const run = { id: 'r1', run_number: 'PAY-1', period_year: 2027, period_month: 1 } as PayrollRunRow;
const emp = (id: string, x: Partial<EmployeeRow>) => ({ id, name: `Emp ${id}`, iban: 'QA58DOHB00001234567890ABCDEFG', bank_routing_code: 'qnb', ...x }) as EmployeeRow;
const item = (employee_id: string, x: Partial<PayrollRunItemRow> = {}) => ({
  employee_id, basic_salary: 6000, housing_allowance: 1500, transport_allowance: 500, other_allowance: 0,
  overtime: 300, bonus: 0, deductions: 0, loan_repayment: 0, social_employee: 0,
  ot_hours_normal: 8, ot_hours_rest: 0, ot_hours_holiday: 0, calc: null, ...x }) as PayrollRunItemRow;
const now = new Date(2027, 0, 31, 9, 5);
const employer = { establishmentId: '12345678', bankShortName: 'cbq', payerIban: 'QA73 CBQA 0000 0000 4580 1234 5600 1' };

describe('Qatar SIF', () => {
  const r = buildQatarSif(run, [
    item('a'),
    item('b', { loan_repayment: 1000 }),
    item('c'),
  ], [emp('a', { emirates_id: '28412345678' }), emp('b', { visa_no: 'V998' }), emp('c', {})], employer, now);
  const lines = r.content.trimEnd().split('\r\n');

  it('names the file as banks require, matching the date and time inside', () => {
    expect(r.fileName).toBe('SIF_12345678_CBQ_20270131_0905.csv');
    expect(lines[1].split(',').slice(0, 3)).toEqual(['12345678', '20270131', '0905']);
  });

  it('has the header block, record titles and SIF version 01', () => {
    expect(lines[0]).toBe(QATAR_HEADER.join(','));
    expect(lines[2]).toBe(QATAR_RECORD.join(','));
    expect(lines[1]).toBe('12345678,20270131,0905,12345678,,CBQ,QA73CBQA000000004580123456001,202701,15600.00,2,01');
  });

  it('writes QID or visa never both, and totals the net pay', () => {
    const a = lines[3].split(','), b = lines[4].split(',');
    expect(a.slice(0, 3)).toEqual(['1', '28412345678', '']);
    expect(b.slice(0, 3)).toEqual(['2', '', 'V998']);
    expect(a.length).toBe(QATAR_RECORD.length);
    expect(a.slice(6, 14)).toEqual(['M', '31', '8300.00', '6000.00', '8', '2300.00', '0.00', 'Normal Payment']);
    expect(b[8]).toBe('7300.00');
    expect(b[12]).toBe('1000.00');
    expect(b[19]).toBe('04');
    expect(r.total).toBe(15600);
  });

  it('skips employees missing an ID and says why', () => {
    expect(r.count).toBe(2);
    expect(r.skipped).toEqual([{ name: 'Emp c', missing: ['QID or visa number'] }]);
  });
});

describe('Salary sheet', () => {
  it('has one row per line with net pay after loan and social insurance', () => {
    const rows = salarySheetRows([item('a', { loan_repayment: 200, social_employee: 585 })], [emp('a', { emirates_id: '1012345678', name_ar: 'أحمد' })]);
    expect(Object.keys(rows[0])).toEqual(SALARY_SHEET_COLUMNS);
    expect(rows[0]['National ID / Iqama']).toBe('1012345678');
    expect(rows[0]['Net salary']).toBe(7515);
  });
});
