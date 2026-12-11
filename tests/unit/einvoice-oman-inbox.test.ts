/**
 * Oman O4 — supplier e-invoices received on the Oman network.
 *  • the inbox reader reads a PINT OM file (the same one StockBolt sends);
 *  • phase199 lets einvoice_record_inbound find an Oman company by its Oman
 *    VAT number (static checks; the staging run is in the compliance audit doc).
 * Run: npx vitest run tests/unit/einvoice-oman-inbox.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { readInboundUbl } from '../../api/_lib/einvoice/read-ubl';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import { buildPintOmXml } from '../../src/lib/einvoice/pint-om';

const input: CanonicalBuildInput = {
  supplier: { legal_name: 'Sohar Spares LLC', tax_id: 'OM1100009999', country_code: 'OM', state_code: null, address_line: 'Industrial Area', city: 'Sohar', pincode: null },
  buyer: { legal_name: 'Muscat Auto Parts LLC', tax_id: 'OM1100003554', buyer_type: 'registered', country_code: 'OM', place_of_supply_code: null, state_code: null, address_line: 'Ruwi', city: 'Muscat', pincode: null },
  document: { number: 'SS-77', date: '2027-04-02', currency: 'OMR', is_export: false, reference: null },
  lines: [{ description: 'Brake Pad', hsn_code: '870830000000', is_service: false, quantity: 4, unit: 'H87', unit_price: 2.125, discount_amount: 0, taxable_value: 8.5, tax_rate: 5, tax_amount: 0.425, line_total: 8.925, default_tax_treatment: null }],
  totals: { subtotal: 8.5, discount: 0, tax_total: 0.425, round_off: 0, grand_total: 8.925 },
};
const xml = buildPintOmXml(buildCanonicalInvoice(input), { kind: 'full', uuid: 'a3bb189e-8bf9-5888-9912-ace4e6543002', seller_zone: 'SHRFZ', buyer_zone: 'MO' });

describe('Oman supplier e-invoice in the inbox', () => {
  it('reads the supplier, the receiver and 3-decimal OMR amounts', () => {
    const d = readInboundUbl(xml);
    expect(d.kind).toBe('invoice');
    expect(d.number).toBe('SS-77');
    expect(d.currency).toBe('OMR');
    expect(d.supplier_name).toBe('Sohar Spares LLC');
    expect(d.supplier_tax_id).toBe('OM1100009999');
    expect(d.buyer_endpoint).toBe('OM1100003554');   // the Oman company it is addressed to
    expect(d.tax_total).toBe(0.425);
    expect(d.payable).toBe(8.925);
    expect(d.lines).toHaveLength(1);
    expect(d.lines[0]).toMatchObject({ description: 'Brake Pad', quantity: 4, unit_price: 2.125, line_extension: 8.5, tax_rate: 5 });
  });
});

const SQL = readFileSync('supabase/migrations/20261227000001_phase199_oman_einvoice_inbox.sql', 'utf8');

describe('phase199 Oman receiver match', () => {
  it('patches one live line, required exactly once, and keeps the UAE match', () => {
    expect(SQL).toContain('expected the anchor once');
    expect(SQL).toContain("$a$AND (a.participant_id = p_receiver OR c.peppol_endpoint_id = p_receiver)$a$");
    expect(SQL).toContain("OR (c.country_code = 'OM'");
    expect(SQL).toMatch(/upper\(regexp_replace\(coalesce\(c\.tax_id, ''\), '\\s', '', 'g'\)\) = upper\(trim\(p_receiver\)\)/);
  });

  it('is additive and safe to re-run', () => {
    expect(SQL).toContain("IF position('phase199' IN d) > 0 THEN");
    expect(SQL).not.toMatch(/DROP |GRANT |REVOKE |ALTER TABLE/);
    expect(SQL).toMatch(/^BEGIN;$/m);
    expect(SQL).toMatch(/^COMMIT;$/m);
  });
});
