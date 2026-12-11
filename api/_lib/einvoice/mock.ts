/**
 * The pretend Accredited Service Provider (UAE E3, phase174) — test only.
 *
 * Behaves like a strict ASP so the whole send flow can be exercised before a
 * real provider is chosen (UAE PINT AE, and since O3 Oman PINT OM):
 *   • checks the PINT AE essentials a real ASP would refuse without
 *     (profile, both Peppol endpoints with scheme 0235, number, date, tax
 *     total, payable amount) → "rejected" with the reasons;
 *   • a buyer Peppol ID of all zeros simulates an unreachable network →
 *     "error" (the document stays "sending" and can be retried);
 *   • otherwise "accepted", with a message id derived from the content hash,
 *     so sending the same document again gives the same id (idempotent).
 * Webhooks: JSON { event_id, message_id, status, reference?, error? } signed
 * with HMAC-SHA256 of the raw body in x-mock-signature, keyed by
 * EINVOICE_MOCK_WEBHOOK_SECRET. A received supplier document (E4) is
 * { event_id, type: 'document_received', message_id, receiver, document_type?,
 *   xml }.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { EInvoiceProvider, SendRequest, SendResult, WebhookEvent } from './provider.js';

const PINT_AE = 'urn:peppol:pint:billing-1@ae-1';
const PINT_OM = 'urn:peppol:pint:billing-1@om-1';
const OM_ENDPOINT = /<cbc:EndpointID schemeID="0248">OM\d{9}[\dX]<\/cbc:EndpointID>/;

/**
 * Oman O3 — what a strict Oman provider would refuse: the PINT OM profile,
 * a v5 UUID, the seller's Oman VAT endpoint (scheme 0248), the buyer's one on
 * a full tax invoice (a simplified one, position 2 of the transaction type,
 * may have none), number, date, tax total and amount due.
 */
export function mockValidateOman(xml: string): string[] {
  const problems: string[] = [];
  const has = (re: RegExp) => re.test(xml);
  if (!has(/<(Invoice|CreditNote)\s/)) problems.push('Not a UBL Invoice or CreditNote document.');
  if (!xml.includes(`<cbc:CustomizationID>${PINT_OM}</cbc:CustomizationID>`)) problems.push('Missing the PINT OM customization ID.');
  if (!has(/<cbc:UUID>[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}<\/cbc:UUID>/i)) problems.push('Missing a version 5 UUID.');
  if (!has(/<cbc:ID>[^<]+<\/cbc:ID>/)) problems.push('Missing the document number.');
  if (!has(/<cbc:IssueDate>\d{4}-\d{2}-\d{2}<\/cbc:IssueDate>/)) problems.push('Missing the issue date.');
  const type = /<cbc:(?:Invoice|CreditNote)TypeCode name="([01]{20})">/.exec(xml)?.[1] ?? '';
  if (!type || (type[0] !== '1' && type[1] !== '1')) problems.push('Missing the transaction type (full or simplified).');
  if (!OM_ENDPOINT.test(section(xml, 'cac:AccountingSupplierParty'))) problems.push("Seller's Oman VAT endpoint (scheme 0248) is missing.");
  if (type[0] === '1' && !/<cbc:EndpointID schemeID="0248">[^<]+<\/cbc:EndpointID>/.test(section(xml, 'cac:AccountingCustomerParty'))) {
    problems.push("Buyer's Peppol ID is missing on a full tax invoice.");
  }
  if (!has(/<cac:TaxTotal>/)) problems.push('Missing the tax total.');
  if (!has(/<cbc:PayableAmount currencyID="[A-Z]{3}">-?\d+\.\d{2,3}<\/cbc:PayableAmount>/)) problems.push('Missing the amount due.');
  return problems;
}

/** The reasons a real ASP would refuse this document (empty = acceptable). */
export function mockValidate(xml: string): string[] {
  const problems: string[] = [];
  const has = (re: RegExp) => re.test(xml);
  if (!has(/<(Invoice|CreditNote)\s/)) problems.push('Not a UBL Invoice or CreditNote document.');
  if (!xml.includes(`<cbc:CustomizationID>${PINT_AE}</cbc:CustomizationID>`)) problems.push('Missing the PINT AE customization ID.');
  if (!has(/<cbc:ID>[^<]+<\/cbc:ID>/)) problems.push('Missing the document number.');
  if (!has(/<cbc:IssueDate>\d{4}-\d{2}-\d{2}<\/cbc:IssueDate>/)) problems.push('Missing the issue date.');

  const supplier = section(xml, 'cac:AccountingSupplierParty');
  const buyer = section(xml, 'cac:AccountingCustomerParty');
  if (!/<cbc:EndpointID schemeID="0235">\d{10,15}<\/cbc:EndpointID>/.test(supplier)) problems.push("Seller's Peppol ID is missing or not scheme 0235.");
  if (!/<cbc:EndpointID schemeID="0235">\d{10,15}<\/cbc:EndpointID>/.test(buyer)) problems.push("Buyer's Peppol ID is missing or not scheme 0235.");

  if (!has(/<cac:TaxTotal>/)) problems.push('Missing the tax total.');
  if (!has(/<cbc:PayableAmount currencyID="[A-Z]{3}">-?\d+\.\d{2}<\/cbc:PayableAmount>/)) problems.push('Missing the amount due.');
  return problems;
}

function section(xml: string, tag: string): string {
  const start = xml.indexOf(`<${tag}>`);
  const end = xml.indexOf(`</${tag}>`);
  return start >= 0 && end > start ? xml.slice(start, end) : '';
}

function buyerEndpoint(xml: string): string | null {
  const m = /<cbc:EndpointID schemeID="(?:0235|0248)">([^<]+)<\/cbc:EndpointID>/.exec(section(xml, 'cac:AccountingCustomerParty'));
  return m ? m[1] : null;
}

export const mockProvider: EInvoiceProvider = {
  id: 'mock',

  async send(req: SendRequest): Promise<SendResult> {
    if (req.environment !== 'sandbox') {
      return { outcome: 'rejected', error: 'The pretend provider only accepts test (sandbox) documents.' };
    }
    if (req.format !== 'pint_ae_ubl' && req.format !== 'pint_om_ubl') {
      return { outcome: 'rejected', error: `Unsupported format ${req.format}; PINT AE or PINT OM expected.` };
    }
    const buyer = buyerEndpoint(req.payload);
    if (buyer && /^(OM)?0+$/.test(buyer)) {
      return { outcome: 'error', error: 'Pretend network outage (buyer Peppol ID is all zeros).' };
    }
    const problems = req.format === 'pint_om_ubl' ? mockValidateOman(req.payload) : mockValidate(req.payload);
    if (problems.length > 0) {
      return { outcome: 'rejected', error: problems.join(' '), response: { problems } };
    }
    const messageId = `MOCK-${req.contentHash.slice(0, 16)}`;
    return {
      outcome: 'accepted',
      messageId,
      reference: `MOCK-REF-${req.contentHash.slice(0, 8).toUpperCase()}`,
      response: { accepted: true, message_id: messageId, kind: req.kind },
    };
  },

  verifyWebhook(rawBody, headers): boolean {
    const secret = process.env.EINVOICE_MOCK_WEBHOOK_SECRET;
    const sig = headers['x-mock-signature'];
    const given = Array.isArray(sig) ? sig[0] : sig;
    if (!secret || !given) return false;
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(given, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  },

  parseWebhook(rawBody): WebhookEvent[] {
    const body = JSON.parse(rawBody) as Record<string, unknown> | Array<Record<string, unknown>>;
    const list = Array.isArray(body) ? body : [body];
    return list.map((e): WebhookEvent => {
      const received = e.type === 'document_received' && typeof e.xml === 'string';
      return {
        eventId: String(e.event_id ?? ''),
        messageId: String(e.message_id ?? ''),
        status: e.status === 'accepted' ? 'accepted' : e.status === 'rejected' ? 'rejected' : 'other',
        reference: typeof e.reference === 'string' ? e.reference : undefined,
        error: typeof e.error === 'string' ? e.error : undefined,
        // The XML is stored separately; keep the logged copy small.
        raw: received ? { ...e, xml: `[${(e.xml as string).length} chars]` } : e,
        document: received
          ? {
              receiver: typeof e.receiver === 'string' ? e.receiver : null,
              kind: e.document_type === 'credit_note' ? 'credit_note' : e.document_type === 'invoice' ? 'invoice' : undefined,
              xml: e.xml as string,
            }
          : undefined,
      };
    }).filter((e) => e.eventId && e.messageId);
  },
};
