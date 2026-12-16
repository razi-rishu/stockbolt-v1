/**
 * phase223 — exit clearance, company property and warnings. The database flow
 * is checked by scripts/staging-test-phase223.sql; this covers the gratuity
 * working shown on screen, the texts, and the safety points of the migration.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gratuitySteps } from '@/modules/payroll/gratuity-steps';
import type { GratuityDue } from '@/data/adapter';

const UAE = { days_first: 21, first_years: 5, days_after: 30, month_days: 30, min_years: 1, cap_months: 24 };
const due = (years: number, over: Record<string, unknown> = {}) => ({
  eligible: years >= 1, counted_years: years, wage: 10000, cap: 240000, share: 1, params: UAE, ...over,
}) as unknown as GratuityDue;
const sum = (g: GratuityDue) => gratuitySteps(g)!.steps.filter((s) => s.key === 'first' || s.key === 'after').reduce((a, s) => a + s.amount, 0);

describe('UAE gratuity working', () => {
  it('21 days a year up to 5 years, 30 days after', () => {
    expect(sum(due(1))).toBeCloseTo(7000, 6);
    expect(sum(due(5))).toBeCloseTo(35000, 6);
    expect(gratuitySteps(due(5))!.steps).toHaveLength(1);
    expect(sum(due(7))).toBeCloseTo(55000, 6);
    expect(gratuitySteps(due(7))!.steps.map((s) => [s.key, s.days, Math.round(s.amount)])).toEqual([['first', 21, 35000], ['after', 30, 20000]]);
  });
  it('uses the exact days, so the working equals the amount paid', () => {
    const g = due(4.0877, { service_days: 1492, unpaid_days: 0, wage: 3000, cap: 72000 });
    expect(sum(g)).toBeCloseTo(8584.11, 2);
  });
  it('shows the cap only when it applies, and nothing below one year', () => {
    expect(gratuitySteps(due(30))!.steps.at(-1)).toEqual({ key: 'cap', amount: 240000 });
    expect(gratuitySteps(due(0.9))).toBeNull();
  });
  it('a reduced share is the last step; mixed old and new rates show only the total', () => {
    const last = gratuitySteps(due(4, { share: 1 / 3 }))!.steps.at(-1)!;
    expect(last.key).toBe('share');
    expect(last.amount).toBeCloseTo(28000 / 3, 6);
    expect(gratuitySteps(due(4, { params: { ...UAE, old_until: '2023-07-31' } }))).toBeNull();
  });
});

describe('phase223 migration and texts', () => {
  const sql = readFileSync('supabase/migrations/20270102000019_phase223_exit_clearance.sql', 'utf8');
  it('every item, warning, kind and state has a text in both languages', () => {
    const keys = [...sql.matchAll(/'code',\s*'([a-z_]+)'/g)].map((m) => `w_${m[1]}`);
    expect(keys.length).toBeGreaterThanOrEqual(8);
    const all = [...new Set([...keys, 'w_leave_unpaid', 'w_run_missing', 'w_run_draft', 'w_clearance_pending', 'w_documents_pending', ...['handover', 'it_access', 'assets', 'finance', 'documents', 'exit_interview', 'settlement_signed',
      'service_certificate', 'work_permit_cancel', 'visa_cancel', 'health_insurance', 'social_insurance', 'air_ticket', 'pf_esi', 'tax_form'].map((k) => `it_${k}`),
      ...['laptop', 'phone', 'sim', 'vehicle', 'keys', 'access_card', 'tools', 'uniform', 'other'].map((k) => `ak_${k}`),
      ...['issued', 'returned', 'damaged', 'lost', 'handed_over'].map((k) => `as_${k}`)])];
    for (const lang of ['en', 'ar']) {
      const texts = JSON.parse(readFileSync(`src/i18n/${lang}.json`, 'utf8')).eosW as Record<string, string>;
      for (const k of all) expect(texts[k], `${lang} ${k}`).toBeTruthy();
    }
  });
  it('property is read-only to the app, behind row security, and removes nothing', () => {
    expect(sql).toMatch(/ALTER TABLE public\.employee_assets ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON public\.employee_assets FROM[^;]*anon/);
    expect(sql).not.toMatch(/GRANT[^;]*(INSERT|UPDATE|DELETE)[^;]*employee_assets/);
    expect(sql).not.toMatch(/DROP TABLE|DROP COLUMN|TRUNCATE public/);
  });
});
