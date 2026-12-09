/**
 * B3 — ZATCA phase 1 QR payload. The expected string is ZATCA's published
 * example (seller "Bobs Records", VAT 310122393500003, 2022-04-25 15:30 UTC,
 * total 1000.00, VAT 150.00).
 */
import { describe, expect, it } from 'vitest';
import { qrMatrix, zatcaQrPayload, zatcaTimestamp } from '@/lib/zatca-qr';

describe('ZATCA QR', () => {
  it('matches the published example', () => {
    expect(zatcaQrPayload({
      seller_name: 'Bobs Records', vat_number: '310122393500003',
      timestamp: '2022-04-25T15:30:00Z', total_with_vat: 1000, vat_total: 150,
    })).toBe('AQxCb2JzIFJlY29yZHMCDzMxMDEyMjM5MzUwMDAwMwMUMjAyMi0wNC0yNVQxNTozMDowMFoEBzEwMDAuMDAFBjE1MC4wMA==');
  });

  it('encodes an Arabic seller name as UTF-8 bytes', () => {
    const p = zatcaQrPayload({ seller_name: 'شركة', vat_number: '300000000000003', timestamp: '2026-12-09T10:00:00Z', total_with_vat: 115, vat_total: 15 });
    const bytes = Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
    expect(bytes[0]).toBe(1);
    expect(bytes[1]).toBe(8); // 4 Arabic letters × 2 bytes
    expect(new TextDecoder().decode(bytes.slice(2, 10))).toBe('شركة');
  });

  it('uses the stored time in UTC, or the date at midnight', () => {
    expect(zatcaTimestamp('2026-12-09T13:45:12.345+03:00', '2026-12-09')).toBe('2026-12-09T10:45:12Z');
    expect(zatcaTimestamp(null, '2026-12-09')).toBe('2026-12-09T00:00:00Z');
  });

  it('builds a scannable matrix synchronously', () => {
    const m = qrMatrix('AQxCb2JzIFJlY29yZHM=');
    expect(m.size).toBeGreaterThanOrEqual(21);
    expect(m.dark(0, 0)).toBe(true); // finder pattern corner
  });
});
