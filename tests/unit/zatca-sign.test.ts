/**
 * ZATCA phase 2, part Z2 — signing (api/_lib/zatca/sign.ts).
 * Uses a TEST-ONLY secp256k1 key and self-signed certificate
 * (tests/fixtures/zatca); real certificates come from ZATCA at onboarding (Z3).
 * Run: npx vitest run tests/unit/zatca-sign.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash, createVerify, X509Certificate } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import { buildZatcaXml, zatcaInvoiceHash, ZATCA_FIRST_PIH, type ZatcaExtras } from '../../src/lib/einvoice/zatca';
import { signZatcaXml, certificateInfo, cleanCertificate, signingTime } from '../../api/_lib/zatca/sign';

const KEY = readFileSync('tests/fixtures/zatca/test-key.pem', 'utf8');
const CERT_PEM = readFileSync('tests/fixtures/zatca/test-cert.pem', 'utf8');

const input: CanonicalBuildInput = {
  supplier: { legal_name: 'Riyadh Auto Parts & Co', tax_id: '300000000000003', country_code: 'SA', state_code: null, address_line: null, city: 'Riyadh', pincode: null },
  buyer: { legal_name: '', tax_id: null, buyer_type: null, country_code: null, place_of_supply_code: null, state_code: null, address_line: null, city: null, pincode: null },
  document: { number: 'INV-1001', date: '2026-12-20', currency: 'SAR', is_export: false, reference: null },
  lines: [{ description: 'Oil filter', hsn_code: null, is_service: false, quantity: 2, unit: 'PCE', unit_price: 50, discount_amount: 0, taxable_value: 100, tax_rate: 15, tax_amount: 15, line_total: 115, default_tax_treatment: null }],
  totals: { subtotal: 100, discount: 0, tax_total: 15, round_off: 0, grand_total: 115 },
};
const extras: ZatcaExtras = {
  kind: 'simplified', doc_type: 'invoice', icv: 1, pih: ZATCA_FIRST_PIH, uuid: '3cf5ee18-ee25-44ea-a444-2c37ba7f28be',
  issue_time: '14:05:09', payment_means: '10',
  seller: { address: { street: 'King Fahd Rd', building_number: '1234', district: 'Al Olaya', city: 'Riyadh', postal_code: '12211', country_code: 'SA' }, id: { scheme: 'CRN', value: '1010010000' } },
  buyer: null,
};
const unsigned = buildZatcaXml(buildCanonicalInvoice(input), extras);
const NOW = new Date('2026-12-20T11:05:10.123Z');

function readTlv(b64: string): Map<number, Buffer> {
  const buf = Buffer.from(b64, 'base64');
  const out = new Map<number, Buffer>();
  for (let i = 0; i < buf.length;) { const t = buf[i], l = buf[i + 1]; out.set(t, buf.subarray(i + 2, i + 2 + l)); i += 2 + l; }
  return out;
}

describe('signZatcaXml', () => {
  it('signs without changing the invoice hash, and the XML stays well-formed', async () => {
    const s = await signZatcaXml(unsigned, { private_key_pem: KEY, certificate: CERT_PEM }, NOW);
    expect(s.invoice_hash).toBe(await zatcaInvoiceHash(unsigned));
    expect(await zatcaInvoiceHash(s.xml)).toBe(s.invoice_hash);
    const errors: string[] = [];
    new DOMParser({ onError: (_l: string, m: string) => { errors.push(m); } }).parseFromString(s.xml, 'text/xml');
    expect(errors).toEqual([]);
    expect(s.xml).toContain(`<ds:DigestValue>${s.invoice_hash}</ds:DigestValue>`);
    expect(s.xml).toContain('<xades:SigningTime>2026-12-20T11:05:10Z</xades:SigningTime>');
    expect(s.xml.indexOf('<cbc:ID>QR</cbc:ID>')).toBeGreaterThan(s.xml.indexOf('<cbc:ID>PIH</cbc:ID>'));
    expect(s.xml.indexOf('<cbc:ID>QR</cbc:ID>')).toBeLessThan(s.xml.indexOf('<cac:Signature>'));
  });

  it('the signature verifies with the certificate key over the raw hash bytes', async () => {
    const s = await signZatcaXml(unsigned, { private_key_pem: KEY, certificate: CERT_PEM }, NOW);
    const sig = s.xml.match(/<ds:SignatureValue>([^<]+)<\/ds:SignatureValue>/)![1];
    const v = createVerify('sha256');
    v.update(Buffer.from(s.invoice_hash, 'base64'));
    expect(v.verify(new X509Certificate(CERT_PEM).publicKey, Buffer.from(sig, 'base64'))).toBe(true);
  });

  it('writes the phase 2 QR with tags 1–9', async () => {
    const s = await signZatcaXml(unsigned, { private_key_pem: KEY, certificate: CERT_PEM }, NOW);
    const t = readTlv(s.qr);
    expect([...t.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(t.get(1)!.toString('utf8')).toBe('Riyadh Auto Parts & Co');
    expect(t.get(2)!.toString('utf8')).toBe('300000000000003');
    expect(t.get(3)!.toString('utf8')).toBe('2026-12-20T14:05:09');
    expect(t.get(4)!.toString('utf8')).toBe('115.00');
    expect(t.get(5)!.toString('utf8')).toBe('15.00');
    expect(t.get(6)!.toString('utf8')).toBe(s.invoice_hash);
    const info = certificateInfo(CERT_PEM);
    expect(t.get(8)!.equals(info.public_key)).toBe(true);
    expect(t.get(9)!.equals(info.signature)).toBe(true);
    expect(s.xml).toContain(`<cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${s.qr}</cbc:EmbeddedDocumentBinaryObject>`);
  });

  it('refuses a document that is already signed', async () => {
    const s = await signZatcaXml(unsigned, { private_key_pem: KEY, certificate: CERT_PEM }, NOW);
    await expect(signZatcaXml(s.xml, { private_key_pem: KEY, certificate: CERT_PEM })).rejects.toThrow(/already signed/);
  });
});

describe('certificate details', () => {
  it('digest is base64 of the hex SHA-256 of the one-line base64 body; issuer reversed; serial in decimal', () => {
    const b64 = cleanCertificate(CERT_PEM);
    expect(b64).not.toMatch(/\s|-----/);
    const info = certificateInfo(CERT_PEM);
    expect(info.hash).toBe(Buffer.from(createHash('sha256').update(b64).digest('hex')).toString('base64'));
    expect(info.issuer).toBe('CN=TEST ONLY - not a ZATCA certificate, O=StockBolt Test, C=SA');
    expect(info.serial_number).toBe(BigInt('0x' + new X509Certificate(CERT_PEM).serialNumber).toString(10));
    expect(info.signature.length).toBeGreaterThan(60);
    expect(certificateInfo(b64).hash).toBe(info.hash);
  });

  it('signing time is UTC without milliseconds', () => {
    expect(signingTime(NOW)).toBe('2026-12-20T11:05:10Z');
  });
});
