/**
 * Oman O5 — the invoice-editor readiness hint for Oman, and phase200 (the
 * "sent and not sent" overview for Oman; static checks — the staging run,
 * incl. the UAE answer being unchanged, is in the compliance audit doc).
 * Run: npx vitest run tests/unit/einvoice-oman-compliance.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { eInvoiceReadiness } from '../../src/lib/einvoice-metadata';

const keys = (r: ReturnType<typeof eInvoiceReadiness>) => r.missing.map((m) => m.key);

describe('Oman invoice readiness hint', () => {
  it('a business buyer needs an Oman VAT number and an address; so does the seller', () => {
    const r = eInvoiceReadiness({ jurisdiction: 'OM_VAT', contact: { tax_id: '123', buyer_type: 'registered' }, company: { tax_id: null }, lines: [] });
    expect(keys(r)).toEqual(['einvReady.om_company_vat', 'einvReady.om_buyer_vat', 'einvReady.buyer_address']);
  });

  it('ready when both VAT numbers are valid and the address is there; never asks for UAE details', () => {
    const r = eInvoiceReadiness({ jurisdiction: 'OM_VAT', contact: { tax_id: 'om 110000999 9', buyer_type: 'registered', address_street: 'Way 1', address_city: 'Sohar' }, company: { tax_id: 'OM1100003554' }, lines: [{ hsn_code: null }] });
    expect(r).toEqual({ ready: true, missing: [] });
  });

  it('a consumer sale asks nothing of the buyer', () => {
    expect(eInvoiceReadiness({ jurisdiction: 'OM_VAT', contact: { tax_id: null }, company: { tax_id: 'OM1100003554' }, lines: [] }).ready).toBe(true);
  });
});

const SQL = readFileSync('supabase/migrations/20261228000001_phase200_oman_einvoice_compliance.sql', 'utf8');

describe('phase200 Oman overview', () => {
  it('patches by single-line anchors, each required exactly once', () => {
    expect(SQL).toContain('expected the anchor once');
    const anchors = [...SQL.matchAll(/_p200_swap\(d, \$a\$([\s\S]*?)\$a\$/g)].map((m) => m[1]);
    expect(anchors.length).toBe(6);
    for (const a of anchors) expect(a, a).not.toContain('\n');
  });

  it('reads the Oman register for Oman and keeps the UAE rules for everyone else', () => {
    expect(SQL).toContain("THEN 'OM_VAT' ELSE 'AE_VAT' END");
    expect(SQL).toContain("'missing_emirate', NOT b.is_om AND b.emirate_code IS NULL,");
    expect(SQL).toContain("'missing_vat',     b.is_om AND NOT coalesce(");
  });

  it('is additive and safe to re-run', () => {
    expect(SQL).toContain("IF position('phase200' IN d) > 0 THEN");
    expect(SQL).not.toMatch(/DROP |GRANT |REVOKE |ALTER TABLE|SECURITY DEFINER/);
  });
});
