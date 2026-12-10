/**
 * phase190 — 3-decimal money, stage B4 (assets, amortization, year-end close,
 * bank reconciliation, projects). Proven on staging: the B4 harness (25
 * operations over 4 companies) is identical except partial disposals with
 * 50.505 proceeds, which were refused (unbalanced) and now post at 50.51; a
 * KWD asset depreciates 142.857/month, disposes at a 235.209 loss, amortizes
 * 33.333/33.333/33.334, closes a year at 11.234 — trial balance 0.000.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261218000001_phase190_money_dp3_assets_close.sql', 'utf8');

describe('phase190 B4 3-decimal money', () => {
  it('adds p_dp overloads for the IMMUTABLE helpers and keeps the originals', () => {
    expect(sql).toMatch(/_amortization_installment\(p_total numeric, p_periods integer, p_index integer, p_dp integer\)/);
    expect(sql).toMatch(/_fixed_asset_monthly_charge\(p_cost numeric[^)]*p_period_end date, p_dp integer\)/);
    expect(sql).not.toMatch(/DROP FUNCTION/);
  });

  it('patches the live definitions with counted exact-text edits', () => {
    expect(sql).toMatch(/_dp3_patch\('public\.run_depreciation\(date\)'/);
    expect(sql).toMatch(/_dp3_patch\('public\.run_amortization\(date\)'/);
    expect(sql).toMatch(/_dp3_patch\('public\.close_fiscal_year\(integer\)', 'numeric\(15,2\)', 'numeric', 5\)/);
  });

  it('rounds disposal proceeds to the company decimals on the way in', () => {
    expect(sql).toMatch(/round\(COALESCE\(p_proceeds, 0\), public\._money_dp\(public\.current_user_company_id\(\)\)\)/);
  });

  it('keeps anon away from the new overloads', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._amortization_installment\(numeric, integer, integer, integer\) FROM PUBLIC, anon/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._fixed_asset_monthly_charge\([^)]*integer\) FROM PUBLIC, anon/);
  });
});
