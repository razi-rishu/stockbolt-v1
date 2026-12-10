/**
 * phase191 (stage C4) — settle_gratuity / settle_exit error messages format
 * money in the company's decimals. Static checks on the migration file.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const sql = readFileSync('supabase/migrations/20261219000001_phase191_money_dp3_messages.sql', 'utf8');

describe('phase191 money decimals in payroll messages', () => {
  it('patches settle_gratuity 6 times and settle_exit once, through _dp3_patch', () => {
    expect(sql).toMatch(/_dp3_patch\(\s*'public\.settle_gratuity\([^)]*\)',[\s\S]*?,\s*6\);/);
    expect(sql).toMatch(/_dp3_patch\(\s*'public\.settle_exit\([^)]*\)',[\s\S]*?,\s*1\);/);
  });

  it('switches only the format: 3 decimals when _money_dp() is 3, else the old one', () => {
    expect(sql).toContain("CASE public._money_dp() WHEN 3 THEN ''FM999999999990.000'' ELSE ''FM999999999990.00'' END");
  });

  it('refuses to run without phase188, is one transaction, and checks its end state', () => {
    expect(sql).toContain("to_regprocedure('public._dp3_patch(regprocedure,text,text,integer)') IS NULL");
    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^COMMIT;/m);
    for (const k of ['both_patched', 'none_left', 'definer_kept', 'gratuity_owner_kept']) expect(sql).toContain(k);
  });

  it('creates no new function (nothing to grant)', () => {
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
  });
});
