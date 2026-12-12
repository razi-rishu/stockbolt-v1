/**
 * India MSME (phase201, queue item 12a) — the Udyam number rule, the payment
 * limit, and static checks on the migration. The numbers of the report itself
 * were checked on local staging (bills paid on time, late, overdue, not due,
 * TDS and a debit note settling a bill, draft documents ignored, another
 * company sees nothing); see docs/country-compliance-audit-2026-12.md.
 * Run: npx vitest run tests/unit/india-msme.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { cleanUdyamNumber, isMsmeCovered, isUdyamNumber, msmeLimitDays } from '../../src/lib/india-msme';

describe('Udyam number', () => {
  it('accepts UDYAM-XX-00-0000000, case and spaces forgiven', () => {
    expect(isUdyamNumber('UDYAM-KL-07-0012345')).toBe(true);
    expect(isUdyamNumber(' udyam-kl-07-0012345 ')).toBe(true);
    expect(cleanUdyamNumber(' udyam-kl-07-0012345 ')).toBe('UDYAM-KL-07-0012345');
  });
  it('refuses anything else', () => {
    for (const v of ['', 'UDYAM-KL-7-0012345', 'UDYAM-K1-07-0012345', 'UDYAM-KL-07-001234', 'UAM-KL-07-0012345']) {
      expect(isUdyamNumber(v), v).toBe(false);
    }
  });
});

describe('payment limit', () => {
  it('15 days without terms, the terms up to 45 days', () => {
    expect(msmeLimitDays(0)).toBe(15);
    expect(msmeLimitDays(null)).toBe(15);
    expect(msmeLimitDays(30)).toBe(30);
    expect(msmeLimitDays(60)).toBe(45);
  });
  it('only micro and small suppliers are covered', () => {
    expect(isMsmeCovered('micro')).toBe(true);
    expect(isMsmeCovered('small')).toBe(true);
    expect(isMsmeCovered('medium')).toBe(false);
    expect(isMsmeCovered(null)).toBe(false);
  });
});

const SQL = readFileSync('supabase/migrations/20261229000001_phase201_india_msme_payments.sql', 'utf8');

describe('phase201 migration', () => {
  it('adds the two columns safely, with the same Udyam rule as the app', () => {
    expect(SQL).toContain('ADD COLUMN IF NOT EXISTS msme_category text');
    expect(SQL).toContain('ADD COLUMN IF NOT EXISTS udyam_number text');
    expect(SQL).toContain("msme_category IN ('micro','small','medium')");
    expect(SQL).toContain("udyam_number ~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'");
  });
  it('the report uses the same limit, covers micro and small only, and reads confirmed documents', () => {
    expect(SQL).toContain('THEN least(s.payment_terms_days, 45) ELSE 15 END');
    expect(SQL).toContain("s.msme_category IN ('micro','small')");
    expect(SQL).toContain("b.status = 'confirmed'");
    expect(SQL).toContain("p.status = 'confirmed'");
    expect(SQL).toContain("t.status = 'posted'");
    expect(SQL).toContain("d.status = 'confirmed' AND d.linked_bill_id IS NOT NULL");
  });
  it('is read-only and closed to anonymous callers', () => {
    expect(SQL).not.toMatch(/SECURITY DEFINER/);
    expect(SQL).toContain('STABLE');
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.msme_payment_report(date, date, date) FROM PUBLIC, anon;');
    expect(SQL).not.toMatch(/\b(INSERT INTO|UPDATE public\.|DELETE FROM)\b/);
  });
});
