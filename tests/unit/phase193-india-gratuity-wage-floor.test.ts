/**
 * phase193 — India gratuity: the wage is at least half of total pay (Code on
 * Social Security 2020, s. 2(88)), and employees with no employment type get
 * India's whole-year rule. Static checks; figures were checked on staging.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const sql = readFileSync('supabase/migrations/20261221000001_phase193_india_gratuity_wage_floor.sql', 'utf8');

describe('phase193 India gratuity wage floor', () => {
  it('adds min_wage_share 0.5 to the india rule only, used by the one wage calculation', () => {
    expect(sql).toContain('$n$"cap_amount":2000000,"min_wage_share":0.5,"wage_basis":"basic"$n$');
    expect(sql).toContain("SELECT GREATEST(COALESCE((p->>'min_wage_share')::numeric, 0) * COALESCE(p_gross, 0), CASE p->>'wage_basis'");
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
  });

  it('treats a missing employment type as not contract staff', () => {
    expect(sql).toContain("$n$v_contract := COALESCE(e.employment_type, '') = 'contract'$n$");
  });

  it('anchors every edit on one line and never inside its own new text (CRLF-safe, re-runnable)', () => {
    const edits = [...sql.matchAll(/_dp3_patch\('[^']+',\s*\$o\$([\s\S]*?)\$o\$,\s*\$n\$([\s\S]*?)\$n\$/g)];
    expect(edits.length).toBe(3);
    for (const [, o, n] of edits) {
      expect(o).not.toMatch(/[\r\n]/);
      expect(n.includes(o)).toBe(false);
    }
  });

  it('is one transaction with guards and a check row', () => {
    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^COMMIT;/m);
    for (const k of ['india_share', 'uae_untouched', 'floor_applies', 'basic_kept', 'uae_basic', 'null_type_fixed']) expect(sql).toContain(k);
  });
});
