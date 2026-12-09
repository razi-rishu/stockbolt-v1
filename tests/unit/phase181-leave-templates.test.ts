/**
 * phase181 — leave templates per country + emergency leave. The database
 * behaviour was proven on staging; this locks the safety points of the
 * migration and the country-only template rule on screen.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { leaveTemplateFor } from '@/data/adapter';

const sql = readFileSync('supabase/migrations/20261209000001_phase181_leave_country_templates.sql', 'utf8');

describe('phase181 leave templates', () => {
  it('each company is offered only its own country template', () => {
    expect(leaveTemplateFor('AE')).toBe('ae_mainland');
    expect(leaveTemplateFor('sa')).toBe('sa');
    for (const c of ['BH', 'OM', 'KW', 'QA']) expect(leaveTemplateFor(c)).toBe(c.toLowerCase());
    expect(leaveTemplateFor('IN')).toBeNull();
    expect(leaveTemplateFor(null)).toBeNull();
  });

  it('a country pack refuses a company of another country', () => {
    expect(sql).toMatch(/IF v_country IS DISTINCT FROM v_pack_country THEN\s+RAISE EXCEPTION 'This template is for companies in %\.'/);
  });

  it('keeps the HR guard and stays out of reach of anon', () => {
    expect(sql).toMatch(/IF NOT public\._hr_write\(\) THEN RAISE EXCEPTION 'Only HR can install templates\.'/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.install_leave_template\(text\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.set_emergency_leave\(numeric\) FROM PUBLIC, anon;/);
  });

  it('country policies install switched off and marked for checking', () => {
    const insert = sql.slice(sql.indexOf('CONTINUE WHEN t.pack <> p_pack'), sql.indexOf('-- Unpaid leave, as in the UAE pack'));
    expect(insert).toMatch(/t\.carry, true, v_src, false\);/);
  });

  it('emergency leave has its own balance and never touches annual leave', () => {
    const fn = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.set_emergency_leave'));
    expect(fn).toMatch(/'annual', p_days, 0, true, 0, false/);
    expect(fn).not.toMatch(/code = 'annual'/);
  });
});
