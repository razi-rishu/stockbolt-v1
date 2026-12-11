/**
 * E-invoicing provider slot (UAE E3, phase174).
 *
 * Every Accredited Service Provider (ASP) is one implementation of
 * EInvoiceProvider. The send function and the webhook only talk to this
 * interface, so adding a real ASP in E6 is one new file plus one line in
 * PROVIDERS — nothing else changes.
 */
import { mockProvider } from './mock.js';

export interface SendRequest {
  documentId: string;
  kind: 'invoice' | 'credit_note';
  format: string;            // 'pint_ae_ubl' | 'pint_om_ubl'
  payload: string;           // the PINT AE / PINT OM XML exactly as stored
  contentHash: string;
  environment: 'sandbox' | 'production';
  apiKey: string | null;
  participantId: string | null;
  attempt: number;
}

export type SendOutcome = 'accepted' | 'rejected' | 'error';

export interface SendResult {
  /** accepted = the ASP took it · rejected = it refused the document ·
   *  error = could not reach it / try again (the document stays "sending"). */
  outcome: SendOutcome;
  messageId?: string;
  reference?: string;
  error?: string;
  response?: unknown;
}

export interface WebhookEvent {
  eventId: string;
  messageId: string;
  status: 'accepted' | 'rejected' | 'other';
  reference?: string;
  error?: string;
  raw: unknown;
  /** E4 (phase175) — a supplier's e-invoice addressed to one of our companies. */
  document?: InboundDelivery;
}

export interface InboundDelivery {
  /** Peppol ID the document was addressed to (our company). */
  receiver: string | null;
  kind?: 'invoice' | 'credit_note';
  /** The supplier's UBL XML, exactly as delivered. */
  xml: string;
}

export interface EInvoiceProvider {
  id: string;
  send(req: SendRequest): Promise<SendResult>;
  /** True when the callback really came from this provider (signature). */
  verifyWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(rawBody: string): WebhookEvent[];
}

const PROVIDERS: Record<string, EInvoiceProvider> = {
  [mockProvider.id]: mockProvider,
};

export function getProvider(id: string | null | undefined): EInvoiceProvider | null {
  return (id && PROVIDERS[id]) || null;
}
