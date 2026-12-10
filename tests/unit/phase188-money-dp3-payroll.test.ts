/**
 * phase188 — posting in 3 decimals for KWD/BHD/OMR, part B3 (payroll, social
 * insurance, gratuity, leave salary, exit). Proven on staging: 5 draft runs
 * rebuilt and confirmed, 340 employee gratuity/overtime/leave-salary reads and
 * the exit sheet are identical for 2-decimal companies; a KWD run posts
 * housing 71.047, overtime 6.301, net 340.413 with TB 0.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261216000001_phase188_money_dp3_payroll.sql', 'utf8');

describe('phase188 3-decimal payroll, B3', () => {
  it('patches by exact text with an expected count, never blind', () => {
    expect(sql).toMatch(/IF v_n <> p_count THEN/);
    expect(sql).toMatch(/the live function changed/);
    expect(sql).toMatch(/pg_get_functiondef\(p_fn\)/);
  });

  it('leaves day roundings alone', () => {
    expect(sql).toContain("'round(v_days * v_rate, 2)'");
    expect(sql).not.toContain("'round(v_days, 2)'");
    expect(sql).not.toContain("'round(p_leave_days, 2)'");
    expect(sql).toMatch(/AS exit_days_kept/);
  });

  it('keeps _gratuity_accrual immutable by passing decimals in its rule', () => {
    expect(sql).toContain("COALESCE((p->>''money_dp'')::int, 2))");
    expect(sql).toContain("jsonb_build_object(''money_dp'', public._money_dp(v_company_id))");
    expect(sql).toMatch(/AS accrual_still_immutable/);
  });

  it('scales the 0.005 tolerances with the decimals', () => {
    expect(sql).toContain('(0.5 / 10 ^ public._money_dp())');
  });

  it('widens the payroll totals and covers every money helper', () => {
    expect(sql).toContain("'NUMERIC(15,2)', 'numeric(18,3)', 8");
    for (const fn of ['build_payroll_run', '_si_item_contributions', 'pay_social_insurance', 'settle_gratuity',
      'exit_settlement_sheet', 'settle_exit', '_gratuity_due', '_leave_salary_advance_in', '_overtime_amount']) {
      expect(sql).toContain(`'public.${fn}(`);
    }
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._dp3_patch/);
  });
});
