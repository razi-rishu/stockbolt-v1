/**
 * Oman O3 — sending a PINT OM e-invoice through the pretend provider.
 * Run: npx vitest run tests/unit/einvoice-oman-send.test.ts
 */
import { describe, it, expect } from 'vitest';
import { mockProvider, mockValidateOman } from '../../api/_lib/einvoice/mock';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import { buildPintOmXml, type OmanExtras } from '../../src/lib/einvoice/pint-om';

const UUID = 'a3bb189e-8bf9-5888-9912-ace4e6543002';
const input = (buyerVat: string | null): CanonicalBuildInput => ({
  supplier: { legal_name: 'Muscat Auto Parts LLC', tax_id: 'OM1100003554', country_code: 'OM', state_code: null, address_line: 'Ruwi', city: 'Muscat', pincode: null },
  buyer: { legal_name: 'Sohar Motors', tax_id: buyerVat, buyer_type: buyerVat ? 'registered' : 'unregistered', country_code: 'OM', place_of_supply_code: null, state_code: null, address_line: 'Industrial Area', city: 'Sohar', pincode: null },
  document: { number: 'INV-1', date: '2027-04-02', currency: 'OMR', is_export: false, reference: null },
  lines: [{ description: 'Brake Pad', hsn_code: '870830000000', is_service: false, quantity: 1, unit: 'H87', unit_price: 10, discount_amount: 0, taxable_value: 10, tax_rate: 5, tax_amount: 0.5, line_total: 10.5, default_tax_treatment: null }],
  totals: { subtotal: 10, discount: 0, tax_total: 0.5, round_off: 0, grand_total: 10.5 },
});
const xml = (buyerVat: string | null, x: Partial<OmanExtras> = {}) =>
  buildPintOmXml(buildCanonicalInvoice(input(buyerVat)), { kind: buyerVat ? 'full' : 'simplified', uuid: UUID, seller_zone: 'MO', buyer_zone: 'MO', ...x });
const send = (payload: string, environment: 'sandbox' | 'production' = 'sandbox') => mockProvider.send({
  documentId: 'd1', kind: 'invoice', format: 'pint_om_ubl', payload, contentHash: 'abcdef0123456789abcdef', environment, apiKey: null, participantId: null, attempt: 1,
});

describe('Oman sending (pretend provider)', () => {
  it('accepts a full tax invoice built by StockBolt', async () => {
    expect(mockValidateOman(xml('OM1100009999'))).toEqual([]);
    const r = await send(xml('OM1100009999'));
    expect(r.outcome).toBe('accepted');
    expect(r.reference).toMatch(/^MOCK-REF-/);
  });

  it('accepts a simplified invoice with no buyer endpoint', async () => {
    expect((await send(xml(null))).outcome).toBe('accepted');
  });

  it('refuses a full invoice missing the buyer endpoint, and a bad UUID', async () => {
    const noBuyer = xml(null, { kind: 'full' });
    const r = await send(noBuyer);
    expect(r.outcome).toBe('rejected');
    expect(r.error).toContain("Buyer's Peppol ID");
    expect(mockValidateOman(xml('OM1100009999', { uuid: 'x' }))).toContain('Missing a version 5 UUID.');
  });

  it('a buyer endpoint of zeros simulates an outage; production is refused', async () => {
    expect((await send(xml('OM0000000000'))).outcome).toBe('error');
    expect((await send(xml('OM1100009999'), 'production')).outcome).toBe('rejected');
  });

  it('UAE documents still go through the UAE checks', async () => {
    const r = await mockProvider.send({ documentId: 'd', kind: 'invoice', format: 'pint_ae_ubl', payload: xml('OM1100009999'), contentHash: 'abcdef0123456789', environment: 'sandbox', apiKey: null, participantId: null, attempt: 1 });
    expect(r.outcome).toBe('rejected');
    expect(r.error).toContain('PINT AE');
  });
});
