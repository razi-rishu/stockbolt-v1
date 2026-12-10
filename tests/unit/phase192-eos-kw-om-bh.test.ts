/**
 * phase192 (stage D) — end of service for Kuwait, Oman and Bahrain.
 * Static checks on the migration file and on the app's rule list. The
 * figures themselves were checked on staging (worked examples) and UAE /
 * Saudi / Qatar / India results were proven unchanged before/after.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const sql = readFileSync('supabase/migrations/20261220000001_phase192_eos_kw_om_bh.sql', 'utf8');
const settings = readFileSync('src/modules/payroll/payroll-settings.tsx', 'utf8');
const wizard = readFileSync('src/modules/onboarding/setup-wizard.tsx', 'utf8');
const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8'));
const ar = JSON.parse(readFileSync('src/i18n/ar.json', 'utf8'));

describe('phase192 end of service for KW / OM / BH', () => {
  it('allows the three rule names and makes each its country default', () => {
    expect(sql).toContain("ARRAY['uae', 'india', 'saudi', 'qatar', 'kuwait', 'oman', 'bahrain', 'none']");
    expect(sql).toContain("WHEN 'KW' THEN 'kuwait' WHEN 'OM' THEN 'oman' WHEN 'BH' THEN 'bahrain'");
    expect(settings).toMatch(/country === 'KW' \? 'kuwait' : country === 'OM' \? 'oman' : country === 'BH' \? 'bahrain'/);
  });

  it('uses the agreed figures', () => {
    // Kuwait: 15 days / 26-day month, a month after 5 years, cap 18 months, resignation shares.
    expect(sql).toMatch(/WHEN 'kuwait' THEN '\{"days_first":15,"first_years":5,"days_after":26,"month_days":26/);
    expect(sql).toContain('"cap_months":18');
    expect(sql).toContain('[{"under":3,"share":0},{"under":5,"share":0.5},{"under":10,"share":0.6666666667}]');
    // Oman: a month a year after 30 Jul 2023, old rate before; Omanis in SPF none.
    expect(sql).toContain('"old_until":"2023-07-30","old_days_first":15,"old_first_years":3,"old_days_after":30,"skip_schemes":["spf_omani"]');
    // Bahrain: nothing after 29 Feb 2024 (SIO pays), old law before; Bahrainis none.
    expect(sql).toMatch(/WHEN 'bahrain' THEN '\{"days_first":0,"first_years":0,"days_after":0/);
    expect(sql).toContain('"old_until":"2024-02-29","old_days_first":15,"old_first_years":3,"old_days_after":30,"skip_schemes":["sio_bahraini"]');
  });

  it('keeps one calculation: accrual, due and the payroll run are patched, nothing duplicated', () => {
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
    for (const fn of ['_gratuity_rule(uuid)', '_gratuity_default_params(text)', '_gratuity_accrual(jsonb,numeric,numeric,numeric,date,date)',
      'confirm_payroll_run(uuid)', '_gratuity_due(uuid,uuid,date,text)']) {
      expect(sql).toContain(`_dp3_patch('public.${fn}'`);
    }
    // The plpgsql due function has a record variable "s": the scheme alias must not clash with it.
    expect(sql).toContain("jsonb_array_elements_text(p->'skip_schemes') sk(code) WHERE sk.code = ANY");
  });

  it('anchors every edit on one line, so CRLF bodies on production match, and re-runs are "already done"', () => {
    // First production try (2026-12-10) failed: a two-line anchor never matches a body with Windows line endings.
    const edits = [...sql.matchAll(/_dp3_patch\('[^']+',\s*\$o\$([\s\S]*?)\$o\$,\s*\$n\$([\s\S]*?)\$n\$/g)];
    expect(edits.length).toBe(8);
    for (const [, oldText, newText] of edits) {
      expect(oldText).not.toMatch(/[\r\n]/);
      expect(newText.includes(oldText)).toBe(false);
    }
    expect(sql).not.toMatch(/_dp3_patch\([^)]*\)',\s*E'/);
  });

  it('refuses to run without phase180 / phase188, is one transaction, and checks its end state', () => {
    expect(sql).toContain("to_regprocedure('public._dp3_patch(regprocedure,text,text,integer)') IS NULL");
    expect(sql).toContain("to_regprocedure('public._gratuity_due(uuid,uuid,date,text)') IS NULL");
    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^COMMIT;/m);
    for (const k of ['kuwait_rule', 'oman_rule', 'bahrain_rule', 'uae_untouched', 'country_defaults', 'run_passes_schemes', 'due_splits_service', 'run_definer_kept']) {
      expect(sql).toContain(k);
    }
  });

  it('opens Kuwait, Bahrain and Oman sign-up', () => {
    expect(wizard).toContain('const COMING_SOON = new Set<string>([]);');
  });

  it('labels every new rule in English and Arabic', () => {
    for (const r of ['kuwait', 'oman', 'bahrain']) {
      for (const [ns, k] of [['payQc', `rule_${r}`], ['payH3', `gr_${r}`], ['payH3', `gr_hint_${r}`]]) {
        expect(en[ns][k], `${ns}.${k} en`).toBeTruthy();
        expect(ar[ns][k], `${ns}.${k} ar`).toBeTruthy();
      }
    }
    for (const k of ['f_old_until', 'f_old_days_first', 'f_old_first_years', 'f_old_days_after', 'old_rates', 'skip_schemes']) {
      expect(en.payEos[k]).toBeTruthy();
      expect(ar.payEos[k]).toBeTruthy();
    }
  });
});
