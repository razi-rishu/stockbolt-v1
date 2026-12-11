/**
 * ZATCA Z5 — Saudi prints use the phase 2 QR once it may be shared, and the
 * title follows ZATCA's B2B/B2C class. Other countries unchanged.
 */
import { describe, it, expect } from 'vitest';
import { invoiceToDocumentData, zatcaPrintQr } from '@/modules/print/_signature/adapters';
import { zatcaQrPayload, zatcaTimestamp } from '@/lib/zatca-qr';

type Input = Parameters<typeof invoiceToDocumentData>[0];
const base = (zatca: Input['zatca'], contactTax: string | null = null, country = 'SA') => ({
  invoice: { id: 'i1', invoice_number: 'INV-1', date: '2026-12-11', due_date: null, status: 'confirmed', currency: 'SAR',
    subtotal: 200, tax_amount: 30, total_amount: 230, discount_amount: 0, notes: null, terms: null, created_at: '2026-12-11T10:00:00Z' },
  items: [],
  contact: { id: 'k1', name: 'Buyer', tax_id: contactTax },
  company: { id: 'c1', name: 'Test Co', country_code: country, is_tax_registered: true, tax_id: '399999999900003' },
  zatca,
}) as unknown as Input;
const phase1 = zatcaQrPayload({ seller_name: 'Test Co', vat_number: '399999999900003',
  timestamp: zatcaTimestamp('2026-12-11T10:00:00Z', '2026-12-11'), total_with_vat: 230, vat_total: 30 });

describe('ZATCA print QR', () => {
  it('uses the saved QR when accepted, or for a simplified one in flight', () => {
    expect(zatcaPrintQr({ status: 'submitted', zatca_kind: 'standard', qr_data: 'P2' })).toBe('P2');
    expect(zatcaPrintQr({ status: 'sending', zatca_kind: 'simplified', qr_data: 'P2' })).toBe('P2');
    // a tax invoice is not shared before clearance; refused or superseded: no phase 2 QR
    expect(zatcaPrintQr({ status: 'sending', zatca_kind: 'standard', qr_data: 'P2' })).toBeNull();
    expect(zatcaPrintQr({ status: 'rejected', zatca_kind: 'simplified', qr_data: 'P2' })).toBeNull();
    expect(zatcaPrintQr({ status: 'superseded', zatca_kind: 'simplified', qr_data: 'P2' })).toBeNull();
    expect(zatcaPrintQr(null)).toBeNull();
  });

  it('a cleared invoice prints ZATCA\'s QR; without a record the phase 1 QR stays', () => {
    expect(invoiceToDocumentData(base({ status: 'submitted', zatca_kind: 'standard', qr_data: 'STAMPED' }, '311111111111113')).qr_payload).toBe('STAMPED');
    expect(invoiceToDocumentData(base(null)).qr_payload).toBe(phase1);
  });

  it('the title follows ZATCA\'s class once sent', () => {
    // registered buyer without a VAT number on the contact: ZATCA cleared it as a tax invoice
    expect(invoiceToDocumentData(base({ status: 'submitted', zatca_kind: 'standard', qr_data: 'Q' }, null)).title).toMatch(/^Tax Invoice/);
    expect(invoiceToDocumentData(base(null, null)).title).toMatch(/^Simplified Tax Invoice/);
  });

  it('other countries are unchanged', () => {
    expect(invoiceToDocumentData(base({ status: 'submitted', zatca_kind: 'standard', qr_data: 'Q' }, null, 'AE')).qr_payload ?? null).toBeNull();
  });
});
