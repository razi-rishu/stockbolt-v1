/**
 * ZATCA phase 2, part Z3 — key, CSR and the Fatoora API client.
 * The CSR is compared byte for byte with what openssl makes from ZATCA's
 * template (tests/fixtures/zatca/openssl-reference.csr); the API client is
 * tested with a fake fetch. The real sandbox run is recorded in
 * docs/country-compliance-audit-2026-12.md (item 11).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createPrivateKey, createPublicKey, createVerify } from 'node:crypto';
import { buildZatcaCsr, csrInfoDer, newZatcaKey, ZATCA_TEMPLATE_NAME, type ZatcaCsrInfo } from '../../api/_lib/zatca/csr';
import { ZatcaApi, ZatcaApiError, ZATCA_BASE_URL } from '../../api/_lib/zatca/api';

const KEY = readFileSync('tests/fixtures/zatca/test-key.pem', 'utf8');
const der = (pem: string) => Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
const REF = der(readFileSync('tests/fixtures/zatca/openssl-reference.csr', 'utf8'));

const INFO: ZatcaCsrInfo = {
  environment: 'sandbox', common_name: 'StockBolt-TEST-1', branch_name: 'Riyadh Branch', taxpayer_name: 'StockBolt Sandbox Test Co',
  vat_number: '300000000000003', solution_name: 'StockBolt', model: '1.0', serial: '3cf5ee18-ee25-44ea-a444-2c37ba7f28be',
  invoice_types: '1100', location: '1234 King Fahd Rd, Riyadh', industry: 'Auto parts',
};

/** Splits a CSR into [CertificationRequestInfo, signature bytes]. */
function parts(csr: Buffer): [Buffer, Buffer] {
  const hdr = (p: number) => (csr[p + 1] & 0x80 ? 2 + (csr[p + 1] & 0x7f) : 2);
  const lenAt = (p: number) => { const b = csr[p + 1]; if (!(b & 0x80)) return b; let n = 0; for (let i = 0; i < (b & 0x7f); i++) n = (n << 8) | csr[p + 2 + i]; return n; };
  const infoStart = hdr(0);
  const infoEnd = infoStart + hdr(infoStart) + lenAt(infoStart);
  const algEnd = infoEnd + hdr(infoEnd) + lenAt(infoEnd);
  const sigStart = algEnd + hdr(algEnd) + 1;
  return [csr.subarray(infoStart, infoEnd), csr.subarray(sigStart, algEnd + hdr(algEnd) + lenAt(algEnd))];
}

describe('ZATCA CSR', () => {
  it('matches the openssl CSR from ZATCA\'s template byte for byte (the signed part)', () => {
    const spki = createPublicKey(createPrivateKey(KEY)).export({ type: 'spki', format: 'der' }) as Buffer;
    expect(csrInfoDer(INFO, spki).equals(parts(REF)[0])).toBe(true);
  });

  it('is signed by the key (ECDSA SHA-256)', () => {
    const [info, sig] = parts(der(buildZatcaCsr(INFO, KEY)));
    const v = createVerify('sha256'); v.update(info);
    expect(v.verify(createPublicKey(createPrivateKey(KEY)), sig)).toBe(true);
  });

  it('uses the right template name per environment, and new keys are secp256k1', () => {
    expect(ZATCA_TEMPLATE_NAME).toEqual({ sandbox: 'TSTZATCA-Code-Signing', simulation: 'PREZATCA-Code-Signing', production: 'ZATCA-Code-Signing' });
    expect(der(buildZatcaCsr({ ...INFO, environment: 'production' }, KEY)).includes(Buffer.from('ZATCA-Code-Signing'))).toBe(true);
    const k = createPrivateKey(newZatcaKey());
    expect(k.asymmetricKeyDetails?.namedCurve).toBe('secp256k1');
  });
});

describe('ZatcaApi', () => {
  type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
  function fake(status: number, reply: unknown) {
    const calls: Call[] = [];
    const f = async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return { status, text: async () => JSON.stringify(reply) };
    };
    return { calls, f };
  }

  it('asks for a compliance certificate with the CSR and OTP', async () => {
    const cert = 'MIIBtest';
    const { calls, f } = fake(200, { binarySecurityToken: Buffer.from(cert).toString('base64'), secret: 's3', requestID: 1234 });
    const r = await new ZatcaApi('sandbox', f).complianceCsid('-----BEGIN CERTIFICATE REQUEST-----\nX\n', '123345');
    expect(calls[0].url).toBe(`${ZATCA_BASE_URL.sandbox}/compliance`);
    expect(calls[0].headers.OTP).toBe('123345');
    expect(calls[0].headers['Accept-Version']).toBe('V2');
    expect(Buffer.from(String(calls[0].body.csr), 'base64').toString()).toContain('BEGIN CERTIFICATE REQUEST');
    expect(r).toEqual({ token: Buffer.from(cert).toString('base64'), secret: 's3', request_id: '1234', certificate: cert });
  });

  it('sends documents with Basic auth and reads ZATCA\'s answer', async () => {
    const { calls, f } = fake(200, { clearanceStatus: 'CLEARED', clearedInvoice: 'PFg+', validationResults: { status: 'PASS', warningMessages: [{ code: 'W1', message: 'w' }], errorMessages: [] } });
    const r = await new ZatcaApi('simulation', f).clear({ token: 'TOK', secret: 'SEC' }, '<x/>', 'HASH', 'U-1');
    expect(calls[0].url).toBe(`${ZATCA_BASE_URL.simulation}/invoices/clearance/single`);
    expect(calls[0].headers.Authorization).toBe(`Basic ${Buffer.from('TOK:SEC').toString('base64')}`);
    expect(calls[0].headers['Clearance-Status']).toBe('1');
    expect(calls[0].body).toEqual({ invoiceHash: 'HASH', uuid: 'U-1', invoice: Buffer.from('<x/>').toString('base64') });
    expect(r.status).toBe('CLEARED');
    expect(r.cleared_invoice).toBe('PFg+');
    expect(r.warnings).toEqual([{ code: 'W1', message: 'w' }]);
  });

  it('a 400 with validation results is a rejection, not a crash; a 401 throws', async () => {
    const bad = fake(400, { reportingStatus: 'NOT_REPORTED', validationResults: { errorMessages: [{ code: 'invalid-invoice-hash', message: 'x' }] } });
    const r = await new ZatcaApi('sandbox', bad.f).report({ token: 't', secret: 's' }, '<x/>', 'H', 'U');
    expect(bad.calls[0].headers['Clearance-Status']).toBe('0');
    expect(r.status).toBe('NOT_REPORTED');
    expect(r.errors[0].code).toBe('invalid-invoice-hash');
    const denied = fake(401, { message: 'Unauthorized' });
    await expect(new ZatcaApi('sandbox', denied.f).complianceCheck({ token: 't', secret: 's' }, '<x/>', 'H', 'U')).rejects.toBeInstanceOf(ZatcaApiError);
  });
});
