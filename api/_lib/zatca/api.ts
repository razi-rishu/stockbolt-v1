/**
 * ZATCA phase 2 — Fatoora API client (server only).
 *
 * Environments: sandbox = ZATCA's developer portal (fixed test OTP, fake
 * certificates, nothing reaches a taxpayer's record), simulation = the
 * pre-production copy each taxpayer onboards to first, production = live.
 *
 * Auth after onboarding: HTTP Basic, user = the binarySecurityToken ZATCA
 * returned (base64 of the certificate's base64), password = its secret.
 */
import type { ZatcaEnvironment } from './csr.js';
import { OUTSIDE_CALL_TIMEOUT_MS } from '../http.js';

export const ZATCA_BASE_URL: Record<ZatcaEnvironment, string> = {
  sandbox: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal',
  simulation: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
  production: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core',
};

export interface ZatcaCredentials {
  /** binarySecurityToken as ZATCA returned it. */
  token: string;
  secret: string;
}

export interface ZatcaCsid extends ZatcaCredentials {
  request_id: string;
  /** The certificate itself (base64 DER), decoded from the token. */
  certificate: string;
}

export interface ZatcaValidationMessage { type?: string; code?: string; category?: string; message?: string; status?: string }
export interface ZatcaInvoiceResult {
  http_status: number;
  status: string | null;              // e.g. REPORTED / CLEARED / NOT_REPORTED / PASS / ERROR
  errors: ZatcaValidationMessage[];
  warnings: ZatcaValidationMessage[];
  info: ZatcaValidationMessage[];
  /** Clearance only: the invoice as ZATCA stamped it (base64 XML). */
  cleared_invoice: string | null;
  raw: unknown;
}

export class ZatcaApiError extends Error {
  constructor(public http_status: number, public body: unknown) {
    super(`ZATCA API error ${http_status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ status: number; text(): Promise<string> }>;

const timedFetch: FetchLike = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(OUTSIDE_CALL_TIMEOUT_MS) }) as unknown as ReturnType<FetchLike>;

export class ZatcaApi {
  // The real call gives up after OUTSIDE_CALL_TIMEOUT_MS: a slow ZATCA must not hold the request open.
  constructor(private env: ZatcaEnvironment, private doFetch: FetchLike = timedFetch) {}

  private async post(path: string, body: unknown, headers: Record<string, string>): Promise<{ status: number; body: unknown }> {
    const res = await this.doFetch(`${ZATCA_BASE_URL[this.env]}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Version': 'V2', 'Accept-Language': 'en', ...headers },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    return { status: res.status, body: parsed };
  }

  private static basic(c: ZatcaCredentials): Record<string, string> {
    return { Authorization: `Basic ${Buffer.from(`${c.token}:${c.secret}`).toString('base64')}` };
  }

  private static csid(status: number, body: unknown): ZatcaCsid {
    const b = body as { binarySecurityToken?: string; secret?: string; requestID?: string | number } | null;
    if (status !== 200 || !b?.binarySecurityToken || !b.secret) throw new ZatcaApiError(status, body);
    return {
      token: b.binarySecurityToken,
      secret: b.secret,
      request_id: String(b.requestID ?? ''),
      certificate: Buffer.from(b.binarySecurityToken, 'base64').toString('utf8'),
    };
  }

  /** Compliance certificate (CCSID) from a CSR and the taxpayer's OTP. */
  async complianceCsid(csr_pem: string, otp: string): Promise<ZatcaCsid> {
    const r = await this.post('/compliance', { csr: Buffer.from(csr_pem).toString('base64') }, { OTP: otp });
    return ZatcaApi.csid(r.status, r.body);
  }

  /** Production certificate (PCSID) once the compliance checks passed. */
  async productionCsid(compliance: ZatcaCredentials & { request_id: string }): Promise<ZatcaCsid> {
    const r = await this.post('/production/csids', { compliance_request_id: compliance.request_id }, ZatcaApi.basic(compliance));
    return ZatcaApi.csid(r.status, r.body);
  }

  private static result(status: number, body: unknown): ZatcaInvoiceResult {
    const b = (body && typeof body === 'object' ? body : {}) as {
      validationResults?: { infoMessages?: ZatcaValidationMessage[]; warningMessages?: ZatcaValidationMessage[]; errorMessages?: ZatcaValidationMessage[]; status?: string };
      reportingStatus?: string; clearanceStatus?: string; clearedInvoice?: string;
    };
    if (status >= 500 || (status >= 400 && !b.validationResults)) throw new ZatcaApiError(status, body);
    const v = b.validationResults ?? {};
    return {
      http_status: status,
      status: b.clearanceStatus ?? b.reportingStatus ?? v.status ?? null,
      errors: v.errorMessages ?? [],
      warnings: v.warningMessages ?? [],
      info: v.infoMessages ?? [],
      cleared_invoice: b.clearedInvoice ?? null,
      raw: body,
    };
  }

  private static invoiceBody(xml: string, invoice_hash: string, uuid: string) {
    return { invoiceHash: invoice_hash, uuid, invoice: Buffer.from(xml, 'utf8').toString('base64') };
  }

  /** Onboarding check: ZATCA validates a sample document under the compliance certificate. */
  async complianceCheck(c: ZatcaCredentials, xml: string, invoice_hash: string, uuid: string): Promise<ZatcaInvoiceResult> {
    const r = await this.post('/compliance/invoices', ZatcaApi.invoiceBody(xml, invoice_hash, uuid), ZatcaApi.basic(c));
    return ZatcaApi.result(r.status, r.body);
  }

  /** Simplified (B2C) document: reported within 24 hours. */
  async report(c: ZatcaCredentials, xml: string, invoice_hash: string, uuid: string): Promise<ZatcaInvoiceResult> {
    const r = await this.post('/invoices/reporting/single', ZatcaApi.invoiceBody(xml, invoice_hash, uuid), { ...ZatcaApi.basic(c), 'Clearance-Status': '0' });
    return ZatcaApi.result(r.status, r.body);
  }

  /** Standard (B2B) document: cleared before it is shared; ZATCA returns the stamped XML. */
  async clear(c: ZatcaCredentials, xml: string, invoice_hash: string, uuid: string): Promise<ZatcaInvoiceResult> {
    const r = await this.post('/invoices/clearance/single', ZatcaApi.invoiceBody(xml, invoice_hash, uuid), { ...ZatcaApi.basic(c), 'Clearance-Status': '1' });
    return ZatcaApi.result(r.status, r.body);
  }
}
