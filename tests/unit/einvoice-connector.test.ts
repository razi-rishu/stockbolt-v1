/**
 * UAE e-invoicing E3 (phase174) — the provider slot and the pretend provider.
 * Run: npx vitest run tests/unit/einvoice-connector.test.ts
 *
 * The XML comes from the real PINT AE generator, so a change there that a
 * strict provider would refuse shows up here too.
 */
import { createHmac } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import { toPintAeUbl } from '../../src/lib/einvoice/pint-ae';
import { mockProvider, mockValidate } from '../../api/_lib/einvoice/mock';
import { getProvider, type SendRequest } from '../../api/_lib/einvoice/provider';

function xml(buyerPeppol: string | null = '1000000001', kind: 'invoice' | 'credit_note' = 'invoice'): string {
  const input: CanonicalBuildInput = {
    supplier: { legal_name: 'Seller LLC', tax_id: '100000000000003', country_code: 'AE', state_code: null, address_line: 'Street 1', city: 'Dubai', pincode: null, peppol_endpoint_id: '1000000000', emirate_code: 'AE-DU' },
    buyer: { legal_name: 'Buyer LLC', tax_id: '100000000000012', buyer_type: 'registered', country_code: 'AE', place_of_supply_code: null, state_code: null, address_line: 'Street 2', city: 'Sharjah', pincode: null, peppol_endpoint_id: buyerPeppol, emirate_code: 'AE-SH' },
    document: { number: 'INV-1', date: '2026-12-05', currency: 'AED', is_export: false, reference: null, kind, preceding: kind === 'credit_note' ? { number: 'INV-0', date: '2026-12-01' } : null, credit_reason: kind === 'credit_note' ? 'return' : null },
    lines: [{ description: 'Filter', hsn_code: null, is_service: false, quantity: 1, unit: 'EA', unit_price: 100, discount_amount: 0, taxable_value: 100, tax_rate: 5, tax_amount: 5, line_total: 105, default_tax_treatment: null }],
    totals: { subtotal: 100, discount: 0, tax_total: 5, round_off: 0, grand_total: 105 },
  };
  return toPintAeUbl(buildCanonicalInvoice(input));
}

const req = (payload: string, over: Partial<SendRequest> = {}): SendRequest => ({
  documentId: 'd1', kind: 'invoice', format: 'pint_ae_ubl', payload, contentHash: 'abcdef0123456789abcdef',
  environment: 'sandbox', apiKey: null, participantId: null, attempt: 1, ...over,
});

describe('provider slot', () => {
  it('finds the pretend provider and nothing unknown', () => {
    expect(getProvider('mock')?.id).toBe('mock');
    expect(getProvider('nope')).toBeNull();
    expect(getProvider(null)).toBeNull();
  });
});

describe('pretend provider — send', () => {
  it('accepts a complete PINT AE invoice and credit note', async () => {
    expect(mockValidate(xml())).toEqual([]);
    const r = await mockProvider.send(req(xml()));
    expect(r).toMatchObject({ outcome: 'accepted', messageId: 'MOCK-abcdef0123456789', reference: 'MOCK-REF-ABCDEF01' });
    expect((await mockProvider.send(req(xml('1000000001', 'credit_note'), { kind: 'credit_note' }))).outcome).toBe('accepted');
  });

  it('gives the same message id when the same document is sent again', async () => {
    const a = await mockProvider.send(req(xml(), { attempt: 1 }));
    const b = await mockProvider.send(req(xml(), { attempt: 2 }));
    expect(a.messageId).toBe(b.messageId);
  });

  it('rejects a document without the buyer Peppol ID, saying why', async () => {
    const r = await mockProvider.send(req(xml(null)));
    expect(r.outcome).toBe('rejected');
    expect(r.error).toContain("Buyer's Peppol ID");
  });

  it('treats an all-zeros buyer ID as a network outage (retryable)', async () => {
    expect((await mockProvider.send(req(xml('0000000000')))).outcome).toBe('error');
  });

  it('refuses production and other formats', async () => {
    expect((await mockProvider.send(req(xml(), { environment: 'production' }))).outcome).toBe('rejected');
    expect((await mockProvider.send(req('{}', { format: 'india_gst_json' }))).outcome).toBe('rejected');
  });
});

describe('pretend provider — webhook', () => {
  const body = JSON.stringify({ event_id: 'e1', message_id: 'MOCK-1', status: 'accepted', reference: 'R1' });
  afterEach(() => { delete process.env.EINVOICE_MOCK_WEBHOOK_SECRET; });

  it('accepts only a correctly signed body', () => {
    process.env.EINVOICE_MOCK_WEBHOOK_SECRET = 'test-secret';
    const sig = createHmac('sha256', 'test-secret').update(body).digest('hex');
    expect(mockProvider.verifyWebhook(body, { 'x-mock-signature': sig })).toBe(true);
    expect(mockProvider.verifyWebhook(body + ' ', { 'x-mock-signature': sig })).toBe(false);
    expect(mockProvider.verifyWebhook(body, {})).toBe(false);
  });

  it('refuses everything when no secret is configured', () => {
    expect(mockProvider.verifyWebhook(body, { 'x-mock-signature': 'x' })).toBe(false);
  });

  it('parses one event or a list, dropping incomplete ones', () => {
    expect(mockProvider.parseWebhook(body)).toEqual([{ eventId: 'e1', messageId: 'MOCK-1', status: 'accepted', reference: 'R1', error: undefined, raw: JSON.parse(body) }]);
    const list = mockProvider.parseWebhook(JSON.stringify([{ event_id: 'e2', message_id: 'M', status: 'weird' }, { message_id: 'no-id' }]));
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('other');
  });
});
