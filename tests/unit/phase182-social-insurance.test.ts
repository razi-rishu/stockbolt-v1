/**
 * phase182 — social insurance in payroll (Doc 3 P1 / P6 / P7). The posting
 * was proven on staging (balanced entry, recompute at confirm, pay cap, void
 * guard); this locks the safety points of the migration and the app's net pay.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSlip } from '@/modules/payroll/payslips/payslip-lines';
import type { PayrollRunItemRow } from '@/data/adapter';

const sql = readFileSync('supabase/migrations/20261210000001_phase182_social_insurance.sql', 'utf8');

describe('phase182 social insurance', () => {
  it('adds the source type and keeps every existing one', () => {
    const check = sql.slice(sql.indexOf('ADD CONSTRAINT journal_entries_source_type_check'), sql.indexOf('-- ── 3. Tables'));
    for (const st of ['sales_invoice', 'payroll_run', 'gratuity_settlement', 'leave_salary', 'employee_loan', 'opening_gl', 'opening_bank', 'social_insurance_payment'])
      expect(check).toContain(`'${st}'`);
  });

  it('confirm posts Dr 6110 and Cr 2370 and takes the employee share off net pay', () => {
    const confirm = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.confirm_payroll_run'), sql.indexOf('ALTER FUNCTION public.confirm_payroll_run'));
    expect(confirm).toMatch(/v_net\s+:= v_expense - v_loan - v_si_ee;/);
    expect(confirm).toMatch(/'6110', v_run\.date, v_si_er, 0/);
    expect(confirm).toMatch(/'2370', v_run\.date, 0, v_si_ee \+ v_si_er/);
    expect(confirm).toMatch(/v_expense \+ v_grat \+ v_si_er, v_expense \+ v_grat \+ v_si_er/);
    // worked out again from the final figures at confirm
    expect(confirm).toMatch(/PERFORM public\._si_item_contributions\(v_it\);/);
  });

  it('one calculation, private to the database', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._si_item_contributions\(uuid\) FROM PUBLIC, anon, authenticated;/);
    const build = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.build_payroll_run'), sql.indexOf('CREATE OR REPLACE FUNCTION public.confirm_payroll_run'));
    expect(build).toMatch(/PERFORM public\._si_item_contributions\(v_item\);/);
  });

  it('paying a fund is capped, posts Dr 2370 / Cr bank and is out of reach of anon', () => {
    const pay = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.pay_social_insurance'), sql.indexOf('CREATE OR REPLACE FUNCTION public.void_social_insurance_payment'));
    expect(pay).toMatch(/IF p_amount > v_owed \+ 0\.005 THEN RAISE EXCEPTION/);
    expect(pay).toMatch(/'social_insurance_payment', v_id, round\(p_amount, 2\)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.pay_social_insurance\(text, numeric, uuid, date, text\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/ALTER FUNCTION public\.pay_social_insurance\(text, numeric, uuid, date, text\) OWNER TO ledger_writer;/);
  });

  it('a run cannot be voided once its contributions were paid on', () => {
    const v = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.void_payroll_run'));
    expect(v).toMatch(/already been paid to the fund\. Void that payment first\./);
  });

  it('country schemes install switched off and marked for checking', () => {
    const t = sql.slice(sql.indexOf('CREATE TABLE IF NOT EXISTS public.social_schemes'), sql.indexOf('-- Which schemes an employee belongs to'));
    expect(t).toMatch(/is_active\s+boolean NOT NULL DEFAULT false/);
    expect(t).toMatch(/needs_verification boolean NOT NULL DEFAULT true/);
  });

  it('the payslip shows the employee share and nets it off', () => {
    const item = { basic_salary: 10000, housing_allowance: 2500, transport_allowance: 500, other_allowance: 0, overtime: 0, bonus: 0,
      deductions: 0, loan_repayment: 0, social_employee: 1218.75, calc: null } as unknown as PayrollRunItemRow;
    const slip = buildSlip(item, [], () => null);
    expect(slip.deductions.find((d) => d.key === 'social')?.amount).toBe(1218.75);
    expect(slip.net).toBe(11781.25);
  });
});
