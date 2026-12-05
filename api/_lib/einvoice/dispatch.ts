/**
 * Send one queued e-invoice to the company's provider and record the result
 * (UAE E3, phase174). Used by POST /api/einvoice/send.
 *
 * The document must already be 'sending' (queue_einvoice_send, run as the
 * user, so permissions and the company are checked by the database). Each try
 * is claimed through einvoice_claim_send (service role; it hands over the
 * decrypted key) and its outcome written by einvoice_record_send_result.
 * A network error is tried again a few times with a short wait; if it still
 * fails the document stays 'sending' with the reason, for a later Retry.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getProvider, type SendResult } from './provider.js';

export const MAX_TRIES_PER_REQUEST = 3;
const BACKOFF_MS = [0, 800, 2000];

export interface DispatchResult {
  status: 'submitted' | 'rejected' | 'sending' | 'not_claimed';
  outcome?: SendResult['outcome'];
  messageId?: string;
  reference?: string;
  error?: string;
}

interface Claim {
  claimed: boolean;
  status?: string;
  document_id: string; company_id: string; kind: 'invoice' | 'credit_note';
  format: string; payload: string; content_hash: string;
  provider: string; environment: 'sandbox' | 'production';
  participant_id: string | null; api_key: string | null; attempt: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function dispatchSend(
  supa: SupabaseClient, documentId: string, callerCompanyId: string,
  opts: { wait?: (ms: number) => Promise<void> } = {},
): Promise<DispatchResult> {
  const wait = opts.wait ?? sleep;
  let last: SendResult | null = null;

  for (let i = 0; i < MAX_TRIES_PER_REQUEST; i++) {
    if (BACKOFF_MS[i]) await wait(BACKOFF_MS[i]);

    const { data, error } = await supa.rpc('einvoice_claim_send', { p_document_id: documentId });
    if (error) throw new Error(`claim failed: ${error.message}`);
    const claim = data as Claim;
    if (!claim?.claimed) return { status: 'not_claimed', error: claim?.status ?? 'not sending' };
    // Defence in depth: the queue step already checked the company as the user.
    if (claim.company_id !== callerCompanyId) throw new Error('Document belongs to another company');

    const provider = getProvider(claim.provider);
    if (!provider) {
      last = { outcome: 'rejected', error: `No connector for provider "${claim.provider}".` };
    } else {
      try {
        last = await provider.send({
          documentId: claim.document_id, kind: claim.kind, format: claim.format, payload: claim.payload,
          contentHash: claim.content_hash, environment: claim.environment, apiKey: claim.api_key,
          participantId: claim.participant_id, attempt: claim.attempt,
        });
      } catch (e) {
        last = { outcome: 'error', error: e instanceof Error ? e.message : String(e) };
      }
    }

    const { error: recErr } = await supa.rpc('einvoice_record_send_result', {
      p_document_id: documentId, p_outcome: last.outcome, p_message_id: last.messageId ?? null,
      p_reference: last.reference ?? null, p_error: last.error ?? null,
      p_response: (last.response ?? null) as never,
    });
    if (recErr) throw new Error(`recording the result failed: ${recErr.message}`);

    if (last.outcome !== 'error') break;   // only a network error is worth another try
  }

  const out = last!;
  return {
    status: out.outcome === 'accepted' ? 'submitted' : out.outcome === 'rejected' ? 'rejected' : 'sending',
    outcome: out.outcome, messageId: out.messageId, reference: out.reference, error: out.error,
  };
}
