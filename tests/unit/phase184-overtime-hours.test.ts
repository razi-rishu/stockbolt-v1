/**
 * phase184 — overtime hours in payroll. Proven on staging (Faisal, SA:
 * 10 000 basic → 41.67 an hour; 10 normal + 2 holiday hours at 150 % / 200 %
 * = 791.67, kept through a rebuild); this locks the safety points.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261212000001_phase184_overtime_hours.sql', 'utf8');

describe('phase184 overtime hours', () => {
  it('is additive: new columns with defaults, no drops', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS ot_hours_normal\s+numeric\(8,2\) NOT NULL DEFAULT 0/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS overtime_params jsonb/);
    expect(sql).not.toMatch(/DROP (TABLE|COLUMN|FUNCTION)/);
  });

  it('works the amount out in one place, only on draft runs with hours', () => {
    const trg = sql.slice(sql.indexOf('FUNCTION public.tg_payroll_item_overtime'), sql.indexOf('DROP TRIGGER IF EXISTS payroll_run_items_overtime'));
    expect(trg).toMatch(/> 0\s+AND EXISTS \(SELECT 1 FROM public\.payroll_runs WHERE id = NEW\.run_id AND status = 'draft'\)/);
    expect(trg).toMatch(/NEW\.overtime := public\._overtime_amount\(/);
  });

  it('uses the gratuity wage rule and full monthly salary for the hourly wage', () => {
    expect(sql).toMatch(/public\._gratuity_wage\(p, e\.basic_salary, e\.housing_allowance/);
    expect(sql).toMatch(/FROM public\.employees e/);
  });

  it('country defaults follow the labour laws in the audit', () => {
    expect(sql).toMatch(/WHEN 'SA' THEN ARRAY\[1\.5, 1\.5, 1\.5\]/);
    expect(sql).toMatch(/WHEN 'KW' THEN ARRAY\[1\.25, 1\.5, 2\.0\]/);
    expect(sql).toMatch(/WHEN 'IN' THEN ARRAY\[2\.0, 2\.0, 2\.0\]/);
    expect(sql).toMatch(/ELSE ARRAY\[1\.25, 1\.5, 1\.5\]/);
  });

  it('the builder keeps the hours and still carries phase183 exit logic', () => {
    expect(sql).toMatch(/'h_n', ot_hours_normal, 'h_r', ot_hours_rest, 'h_h', ot_hours_holiday/);
    expect(sql).toMatch(/ot_hours_normal, ot_hours_rest, ot_hours_holiday\)/);
    expect(sql).toMatch(/FROM public\.employee_exits x/);
    expect(sql).toMatch(/_si_item_contributions/);
  });

  it('no new function is open to anon', () => {
    expect(sql).toMatch(/EXECUTE format\('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f\)/);
    // the new functions run as the signed-in user (the patched builder keeps its own definer)
    expect(sql.slice(0, sql.indexOf('-- build_payroll_run: keep the hours'))).not.toMatch(/SECURITY DEFINER/);
  });
});
