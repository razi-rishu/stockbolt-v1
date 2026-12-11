/**
 * phase198 (Oman O2) — Oman e-invoices in the document register. Static checks
 * on the migration; the staging run (record, mark sent, edit and cancel
 * refused, all rolled back) is recorded in docs/country-compliance-audit-2026-12.md.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { jurisdictionAndFormat } from '../../src/lib/einvoice/from-invoice';

const SQL = readFileSync('supabase/migrations/20261226000001_phase198_oman_einvoice_documents.sql', 'utf8');

describe('phase198 Oman e-invoice register', () => {
  it('widens the checks additively (every old value kept)', () => {
    expect(SQL).toContain("CHECK (jurisdiction IN ('AE_VAT','IN_GST','SA_VAT','OM_VAT'))");
    expect(SQL).toContain("CHECK (format IN ('india_gst_json','pint_ae_ubl','zatca_ubl','pint_om_ubl'))");
    expect(SQL).not.toMatch(/DROP (TABLE|COLUMN|FUNCTION)/i);
  });

  it('patches the live functions by single-line anchors, each required exactly once', () => {
    expect(SQL).toContain("expected the anchor once");
    const anchors = [...SQL.matchAll(/_p198_swap\(d, \$a\$([\s\S]*?)\$a\$/g)].map((m) => m[1]);
    expect(anchors.length).toBe(4);
    for (const a of anchors) expect(a, a).not.toContain('\n');   // CRLF-safe on production
  });

  it('an Oman e-credit note must name its invoice, and a sent Oman e-invoice cannot be cancelled', () => {
    expect(SQL).toContain("IF p_jurisdiction IN ('AE_VAT','OM_VAT') AND v_linked IS NULL THEN");
    expect(SQL).toContain("v_row.status = 'submitted' AND v_row.jurisdiction = 'OM_VAT'");
  });

  it('grants nothing new', () => {
    expect(SQL).not.toMatch(/\bGRANT\b/);
  });
});

describe('jurisdictionAndFormat', () => {
  it('Oman builds PINT OM; Kuwait stays unsupported', () => {
    expect(jurisdictionAndFormat('OM')).toEqual({ jurisdiction: 'OM_VAT', format: 'pint_om_ubl', supported: true });
    expect(jurisdictionAndFormat('AE').format).toBe('pint_ae_ubl');
    expect(jurisdictionAndFormat('KW').supported).toBe(false);
  });
});
