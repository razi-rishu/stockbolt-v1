/**
 * phase183 — exit workflow (H6) and loan recovery at exit (decision L1).
 * The flow was proven on staging (final run to the last day, leave salary,
 * gratuity with Cr 1450, employee inactive, TB 0); this locks the safety points.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261211000001_phase183_employee_exit.sql', 'utf8');
const fn = (name: string) => {
  const i = sql.indexOf(`FUNCTION public.${name}(`);
  const j = sql.indexOf('$function$;', i);
  return sql.slice(i, j);
};

describe('phase183 employee exit', () => {
  it('settle_gratuity keeps one version, owned by ledger_writer, out of anon reach', () => {
    expect(sql).toMatch(/DROP FUNCTION IF EXISTS public\.settle_gratuity\(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean\);/);
    expect(sql).toMatch(/ALTER FUNCTION public\.settle_gratuity\([^)]*numeric, date, uuid\) OWNER TO ledger_writer;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.settle_gratuity\([^)]*\) FROM PUBLIC, anon;/);
  });

  it('the loan part of a gratuity is credited to 1450 and the bank pays the rest (Doc 3 P4)', () => {
    const s = fn('settle_gratuity');
    expect(s).toMatch(/'1450', v_date, 0, v_offset/);
    expect(s).toMatch(/v_bank_code, v_date, 0, p_amount - v_offset/);
    expect(s).toMatch(/INSERT INTO public\.employee_loan_recoveries/);
    expect(s).toMatch(/v_offset > v_owed \+ 0\.005 OR v_offset > p_amount \+ 0\.005/);
  });

  it('the amount owed is one calculation that counts gratuity recoveries', () => {
    expect(fn('_loan_outstanding')).toMatch(/employee_loan_recoveries/);
    expect(fn('employee_loan_balance')).toMatch(/_loan_outstanding\(p_employee\)/);
    expect(fn('_loan_due')).toMatch(/_loan_outstanding\(p_employee\)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._loan_outstanding\(uuid\) FROM PUBLIC, anon, authenticated;/);
  });

  it('payroll pays to the last working day and the final salary recovers the loan', () => {
    const b = fn('build_payroll_run');
    expect(b).toMatch(/FROM public\.employee_exits x/);
    expect(b).toMatch(/CASE WHEN v_final THEN public\._loan_outstanding\(e\.id\) ELSE public\._loan_due\(e\.id, pe\) END/);
    // a flat first copy no longer pins the loan at 0
    expect(b).toMatch(/'loan',\s+CASE WHEN calc IS NULL THEN NULLIF\(loan_repayment, 0\) ELSE loan_repayment END/);
  });

  it('settling needs the final run confirmed, never before the last day, and switches the login off safely', () => {
    const s = fn('settle_exit');
    expect(s).toMatch(/Confirm the payroll run for/);
    expect(s).toMatch(/p_date < x\.last_working_day/);
    expect(s).toMatch(/PERFORM public\.pay_leave_salary\(v_ls\)/);
    expect(s).toMatch(/v_login := 'kept_last_admin'/);
    expect(s).toMatch(/v_login := 'kept_self'/);
  });

  it('exit tables are read-only to the app and every exit action is out of anon reach', () => {
    expect(sql).toMatch(/REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.%I FROM authenticated/);
    for (const f of ['start_exit', 'update_exit', 'set_exit_check', 'cancel_exit', 'exit_settlement_sheet', 'settle_exit'])
      expect(sql).toContain(`'public.${f}(`);
    expect(sql).toMatch(/EXECUTE format\('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f\)/);
  });
});
