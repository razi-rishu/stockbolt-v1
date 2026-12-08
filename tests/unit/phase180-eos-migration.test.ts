/**
 * phase180 — end of service by country. Locks the safety points of the
 * migration file (the database behaviour itself was proven on staging):
 * older apps keep the old settlement posting, the posting functions stay
 * with ledger_writer, the new table is read-only for users, and every run's
 * kept amounts must add up to what it posted.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261208000002_phase180_eos_by_country.sql', 'utf8');

describe('phase180 migration', () => {
  it('older apps settle as before: no release unless asked', () => {
    expect(sql).toMatch(/p_leaving_reason text DEFAULT NULL::text, p_release boolean DEFAULT false\)/);
  });
  it('settle_gratuity stays a ledger_writer function, not callable by anon', () => {
    expect(sql).toMatch(/ALTER FUNCTION public\.settle_gratuity\([^)]*text, text, boolean\) OWNER TO ledger_writer;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.settle_gratuity\([^)]*\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/REVOKE CREATE ON SCHEMA public FROM ledger_writer;/);
  });
  it('the per-employee gratuity table has RLS and users cannot write it', () => {
    expect(sql).toMatch(/ALTER TABLE public\.payroll_gratuity_accruals ENABLE ROW LEVEL SECURITY;/);
    expect(sql).toMatch(/REVOKE ALL ON public\.payroll_gratuity_accruals FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT SELECT ON public\.payroll_gratuity_accruals TO authenticated;/);
  });
  it('helpers taking a company id are private; the check proves runs add up', () => {
    expect(sql).toMatch(/'public\._gratuity_due\(uuid, uuid, date, text\)'\] LOOP\s+EXECUTE format\('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated'/);
    expect(sql).toMatch(/AS runs_match;/);
  });
  it('India keeps its old default (none) — only AE, SA and QA get a rule by country', () => {
    expect(sql).toMatch(/WHEN 'AE' THEN 'uae' WHEN 'SA' THEN 'saudi' WHEN 'QA' THEN 'qatar' ELSE 'none' END/);
  });
});
