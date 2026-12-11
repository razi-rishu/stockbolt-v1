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

describe('onboardZatcaDevice (fake ZATCA)', async () => {
  const { onboardZatcaDevice, ZatcaOnboardingError, certificateMatchesKey } = await import('../../api/_lib/zatca/onboard');
  const COMPANY = {
    company_id: 'c', user_id: 'u', environment: 'simulation' as const, egs_serial: '3cf5ee18-ee25-44ea-a444-2c37ba7f28be',
    taxpayer_name: 'Test Co', vat_number: '399999999900003', cr_number: '1010010000', street: 'King Fahd Rd',
    building_number: '1234', district: 'Al Olaya', city: 'Riyadh', postal_code: '12211',
  };
  const TEST_CERT = readFileSync('tests/fixtures/zatca/test-cert.pem', 'utf8').replace(/-----[^-]+-----|\s/g, '');

  /** A fake Fatoora: issues TEST_CERT for any CSR; each call's answer can be overridden. */
  function fakeZatca(opts: { otpOk?: boolean; failCheck?: number; prodCert?: string } = {}) {
    let n = 0;
    const calls: string[] = [];
    const f = async (url: string, init: { body: string }) => {
      const path = url.replace(/^https:\/\/[^/]+\/e-invoicing\/[a-z-]+/, '');
      calls.push(path);
      const token = (cert: string) => Buffer.from(cert).toString('base64');
      if (path === '/compliance') {
        return opts.otpOk === false
          ? { status: 400, text: async () => JSON.stringify({ errors: [{ code: 'Invalid-OTP', message: 'bad' }] }) }
          : { status: 200, text: async () => JSON.stringify({ binarySecurityToken: token(TEST_CERT), secret: 's', requestID: 42 }) };
      }
      if (path === '/compliance/invoices') {
        n++;
        const bad = n === opts.failCheck;
        JSON.parse(init.body);
        return { status: bad ? 400 : 200, text: async () => JSON.stringify(bad
          ? { reportingStatus: 'NOT_REPORTED', validationResults: { errorMessages: [{ code: 'BR-X', message: 'nope' }] } }
          : { reportingStatus: 'REPORTED', validationResults: { status: 'PASS', errorMessages: [] } }) };
      }
      if (path === '/production/csids') {
        return { status: 200, text: async () => JSON.stringify({ binarySecurityToken: token(opts.prodCert ?? TEST_CERT), secret: 'ps', requestID: 43 }) };
      }
      return { status: 404, text: async () => '' };
    };
    return { calls, f };
  }
  // onboardZatcaDevice makes its own key, so the fake's certificate never matches it — except
  // when we hand it the fixture key. These tests swap newZatcaKey for the fixture key.
  const csr = await import('../../api/_lib/zatca/csr');
  const { vi } = await import('vitest');

  it('runs CSR → compliance certificate → six checks → production certificate', async () => {
    const spy = vi.spyOn(csr, 'newZatcaKey').mockReturnValue(KEY);
    const z = fakeZatca();
    const r = await onboardZatcaDevice(COMPANY, '123456', new ZatcaApi('simulation', z.f));
    expect(z.calls).toEqual(['/compliance', ...Array(6).fill('/compliance/invoices'), '/production/csids']);
    expect(r.checks.map((c) => `${c.kind}/${c.doc_type}:${c.passed}`)).toEqual([
      'standard/invoice:true', 'standard/credit_note:true', 'standard/debit_note:true',
      'simplified/invoice:true', 'simplified/credit_note:true', 'simplified/debit_note:true']);
    expect(r.secret).toBe('ps');                    // the production credentials are kept
    expect(r.compliance_request_id).toBe('42');
    expect(r.certificate).toBe(TEST_CERT);
    spy.mockRestore();
  });

  it('sandbox: signs with the compliance certificate but logs in with the production token', async () => {
    const spy = vi.spyOn(csr, 'newZatcaKey').mockReturnValue(KEY);
    // the sandbox's production certificate is a sample for another key
    const r = await onboardZatcaDevice({ ...COMPANY, environment: 'sandbox' }, '123345', new ZatcaApi('sandbox', fakeZatca({ prodCert: 'not ours' }).f));
    expect(r.certificate).toBe(TEST_CERT);
    expect(r.secret).toBe('ps');
    expect(r.token).toBe(Buffer.from('not ours').toString('base64'));
    spy.mockRestore();
  });

  it('a refused OTP, a failed check, or a certificate for another key all stop onboarding', async () => {
    const spy = vi.spyOn(csr, 'newZatcaKey').mockReturnValue(KEY);
    await expect(onboardZatcaDevice(COMPANY, '000000', new ZatcaApi('simulation', fakeZatca({ otpOk: false }).f)))
      .rejects.toMatchObject({ step: 'compliance_csid' });
    const failed = fakeZatca({ failCheck: 4 });
    const e = await onboardZatcaDevice(COMPANY, '123456', new ZatcaApi('simulation', failed.f)).catch((x) => x);
    expect(e).toBeInstanceOf(ZatcaOnboardingError);
    expect(e.step).toBe('checks');
    expect(e.checks.filter((c: { passed: boolean }) => !c.passed)).toHaveLength(1);
    expect(failed.calls).not.toContain('/production/csids');
    spy.mockRestore();
    // a fresh key: the fake's certificate is not for it
    await expect(onboardZatcaDevice(COMPANY, '123456', new ZatcaApi('simulation', fakeZatca().f)))
      .rejects.toMatchObject({ step: 'production_csid' });
  });

  it('certificateMatchesKey', () => {
    expect(certificateMatchesKey(TEST_CERT, KEY)).toBe(true);
    expect(certificateMatchesKey(TEST_CERT, newZatcaKey())).toBe(false);
    expect(certificateMatchesKey('not a cert', KEY)).toBe(false);
  });
});
