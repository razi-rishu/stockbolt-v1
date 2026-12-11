/**
 * ZATCA phase 2, part Z3 — onboarding one company (server only).
 *
 *   1. new signing key + CSR from the company's own details
 *   2. compliance certificate (CCSID) with the taxpayer's OTP
 *   3. ZATCA's six compliance checks: standard and simplified invoice,
 *      credit note and debit note, signed with the compliance certificate
 *   4. production certificate (PCSID)
 *
 * The caller stores the result (zatca_finish_onboarding) or the failure.
 * Nothing here touches the books: the six samples are ZATCA's test
 * documents, sent only to ZATCA's compliance endpoint and never recorded.
 * The same steps passed ZATCA's developer sandbox on 2026-12-11.
 */
import { createPrivateKey, createPublicKey, randomUUID, X509Certificate } from 'node:crypto';
import { buildZatcaCsr, newZatcaKey, type ZatcaEnvironment } from './csr.js';
import { ZatcaApi, type ZatcaInvoiceResult } from './api.js';
import { signZatcaXml } from './sign.js';
import { buildCanonicalInvoice } from '../../../src/lib/einvoice/canonical.js';
import { buildZatcaXml, ZATCA_FIRST_PIH, type ZatcaDocType, type ZatcaExtras, type ZatcaKind } from '../../../src/lib/einvoice/zatca.js';

/** What zatca_begin_onboarding returns. */
export interface ZatcaOnboardingCompany {
  company_id: string;
  user_id: string;
  environment: ZatcaEnvironment;
  egs_serial: string;
  taxpayer_name: string;
  vat_number: string;
  cr_number: string;
  street: string;
  building_number: string;
  district: string;
  city: string;
  postal_code: string;
}

export interface ZatcaCheckResult {
  kind: ZatcaKind;
  doc_type: ZatcaDocType;
  status: string | null;
  passed: boolean;
  errors: string[];
  warnings: string[];
}

export interface ZatcaOnboardingResult {
  private_key: string;
  token: string;
  secret: string;
  certificate: string;
  expires_at: string | null;
  compliance_request_id: string;
  checks: ZatcaCheckResult[];
}

export class ZatcaOnboardingError extends Error {
  constructor(public step: 'compliance_csid' | 'checks' | 'production_csid', message: string, public checks: ZatcaCheckResult[] = []) {
    super(message);
  }
}

const SAMPLES: Array<[ZatcaKind, ZatcaDocType]> = [
  ['standard', 'invoice'], ['standard', 'credit_note'], ['standard', 'debit_note'],
  ['simplified', 'invoice'], ['simplified', 'credit_note'], ['simplified', 'debit_note'],
];

/** Riyadh date and time (UTC+3, no daylight saving). */
function riyadhNow(now: Date): { date: string; time: string } {
  const r = new Date(now.getTime() + 3 * 3600_000).toISOString();
  return { date: r.slice(0, 10), time: r.slice(11, 19) };
}

/** One of ZATCA's sample documents for this company (made-up buyer and lines). */
export function sampleDocument(c: ZatcaOnboardingCompany, kind: ZatcaKind, doc: ZatcaDocType, icv: number, pih: string, now: Date) {
  const std = kind === 'standard';
  const { date, time } = riyadhNow(now);
  const inv = buildCanonicalInvoice({
    supplier: { legal_name: c.taxpayer_name, tax_id: c.vat_number, country_code: 'SA', state_code: null, address_line: null, city: c.city, pincode: c.postal_code },
    buyer: std
      ? { legal_name: 'ZATCA compliance check buyer', tax_id: '311111111111113', buyer_type: 'registered', country_code: 'SA', place_of_supply_code: null, state_code: null, address_line: null, city: 'Riyadh', pincode: '12244' }
      : { legal_name: '', tax_id: null, buyer_type: null, country_code: null, place_of_supply_code: null, state_code: null, address_line: null, city: null, pincode: null },
    document: { number: `ZATCA-CHECK-${icv}`, date, currency: 'SAR', is_export: false, reference: null },
    lines: [
      { description: 'Compliance check item', hsn_code: null, is_service: false, quantity: 2, unit: 'PCE', unit_price: 50, discount_amount: 0,
        taxable_value: 100, tax_rate: 15, tax_amount: 15, line_total: 115, default_tax_treatment: null },
    ],
    totals: { subtotal: 100, discount: 0, tax_total: 15, round_off: 0, grand_total: 115 },
  });
  const x: ZatcaExtras = {
    kind, doc_type: doc, icv, pih, uuid: randomUUID(), issue_time: time, payment_means: std ? '30' : '10',
    seller: {
      address: { street: c.street, building_number: c.building_number, district: c.district, city: c.city, postal_code: c.postal_code, country_code: 'SA' },
      id: { scheme: 'CRN', value: c.cr_number },
    },
    buyer: std ? { address: { street: 'Olaya St', building_number: '5678', district: 'Al Malaz', city: 'Riyadh', postal_code: '12244', country_code: 'SA' }, id: null } : null,
    ...(doc !== 'invoice' ? { billing_reference: 'ZATCA-CHECK-1', note_reason: doc === 'credit_note' ? 'Goods returned' : 'Price correction' } : {}),
  };
  return { xml: buildZatcaXml(inv, x), uuid: x.uuid };
}

function checkResult(kind: ZatcaKind, doc_type: ZatcaDocType, r: ZatcaInvoiceResult): ZatcaCheckResult {
  const msg = (m: { code?: string; message?: string }) => `${m.code ?? ''}: ${m.message ?? ''}`.trim();
  return {
    kind, doc_type, status: r.status,
    passed: r.errors.length === 0 && r.http_status < 400 && r.status !== 'NOT_REPORTED' && r.status !== 'NOT_CLEARED',
    errors: r.errors.map(msg), warnings: r.warnings.map(msg),
  };
}

/** Certificate expiry as ISO text, or null when it cannot be read. */
export function certificateExpiry(certificate_b64: string): string | null {
  try { return new Date(new X509Certificate(Buffer.from(certificate_b64, 'base64')).validTo).toISOString(); } catch { return null; }
}

/** True when the certificate's public key is the one belonging to this private key. */
export function certificateMatchesKey(certificate_b64: string, private_key_pem: string): boolean {
  try {
    const cert = new X509Certificate(Buffer.from(certificate_b64, 'base64')).publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
    const ours = createPublicKey(createPrivateKey(private_key_pem)).export({ type: 'spki', format: 'der' }) as Buffer;
    return cert.equals(ours);
  } catch { return false; }
}

export async function onboardZatcaDevice(c: ZatcaOnboardingCompany, otp: string, api: ZatcaApi, now = new Date()): Promise<ZatcaOnboardingResult> {
  const private_key = newZatcaKey();
  const csr = buildZatcaCsr({
    environment: c.environment,
    common_name: `StockBolt-${c.egs_serial.slice(0, 8)}`,
    branch_name: c.city,
    taxpayer_name: c.taxpayer_name,
    vat_number: c.vat_number,
    solution_name: 'StockBolt',
    model: '1.0',
    serial: c.egs_serial,
    invoice_types: '1100',                     // standard and simplified
    location: `${c.building_number} ${c.street}, ${c.district}, ${c.city}`,
    industry: 'Trading',
  }, private_key);

  let ccsid;
  try { ccsid = await api.complianceCsid(csr, otp); } catch (e) {
    throw new ZatcaOnboardingError('compliance_csid', e instanceof Error ? e.message : String(e));
  }

  const checks: ZatcaCheckResult[] = [];
  let pih = ZATCA_FIRST_PIH;
  let icv = 0;
  for (const [kind, doc] of SAMPLES) {
    icv++;
    const s = sampleDocument(c, kind, doc, icv, pih, now);
    const signed = await signZatcaXml(s.xml, { private_key_pem: private_key, certificate: ccsid.certificate }, now);
    try {
      checks.push(checkResult(kind, doc, await api.complianceCheck(ccsid, signed.xml, signed.invoice_hash, s.uuid)));
    } catch (e) {
      checks.push({ kind, doc_type: doc, status: null, passed: false, errors: [e instanceof Error ? e.message : String(e)], warnings: [] });
    }
    pih = signed.invoice_hash;
  }
  if (checks.some((k) => !k.passed)) {
    throw new ZatcaOnboardingError('checks', 'ZATCA refused one or more compliance checks.', checks);
  }

  let pcsid;
  try { pcsid = await api.productionCsid(ccsid); } catch (e) {
    throw new ZatcaOnboardingError('production_csid', e instanceof Error ? e.message : String(e), checks);
  }
  // The production login (token + secret) is what clearance and reporting
  // accept; the compliance login gets 401 there (sandbox, 2026-12-11).
  // ZATCA's developer sandbox answers with a fixed sample production
  // certificate for another company, so there we sign with the compliance
  // certificate, which does carry our key; the sandbox accepts that pairing.
  // Anywhere else the production certificate must carry our key, or nothing
  // we sign would verify.
  const signing = c.environment === 'sandbox' ? ccsid.certificate : pcsid.certificate;
  if (!certificateMatchesKey(signing, private_key)) {
    throw new ZatcaOnboardingError('production_csid', 'The certificate ZATCA returned is not for this device\'s key.', checks);
  }
  return {
    private_key, token: pcsid.token, secret: pcsid.secret, certificate: signing,
    expires_at: certificateExpiry(signing), compliance_request_id: ccsid.request_id, checks,
  };
}
