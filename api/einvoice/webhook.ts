/**
 * POST /api/einvoice/webhook?provider=<id>   (UAE E3, phase174)
 *
 * Status callbacks from an e-invoicing provider. Every call is:
 *   1. signature-VERIFIED by that provider's connector (raw body),
 *   2. DEDUPED on (provider, event_id) by einvoice_record_webhook,
 *   3. applied with the service role (accepted → sent, rejected → rejected),
 *      or — for a supplier's e-invoice addressed to us (E4, phase175) — read
 *      and stored in the company's inbox by einvoice_record_inbound.
 * Unknown or unrelated events are logged and acknowledged (200) so the
 * provider stops retrying. Same pattern as api/razorpay/webhook.
 */
import { readRawBody } from '../_lib/razorpay.js';
import { getAdminClient } from '../_lib/supa.js';
import { createHash } from 'crypto';
import { getProvider } from '../_lib/einvoice/provider.js';
import { readInboundUbl } from '../_lib/einvoice/read-ubl.js';

// Providers sign the exact bytes they sent: Vercel must not parse the body.
export const config = { api: { bodyParser: false } };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const provider = getProvider(String(req.query?.provider ?? ''));
  if (!provider) return res.status(404).json({ error: 'Unknown provider' });

  const raw = await readRawBody(req);
  if (!provider.verifyWebhook(raw, req.headers)) return res.status(401).json({ error: 'Invalid signature' });

  try {
    const events = provider.parseWebhook(raw);
    const supa = getAdminClient();
    for (const ev of events) {
      if (ev.document) {
        let parsed: ReturnType<typeof readInboundUbl> | null = null;
        try { parsed = readInboundUbl(ev.document.xml); } catch (e) { console.warn('[einvoice-webhook] unreadable document', ev.eventId, e); }
        const { error } = await supa.rpc('einvoice_record_inbound', {
          p_provider: provider.id, p_event_id: ev.eventId, p_message_id: ev.messageId,
          p_receiver: ev.document.receiver ?? parsed?.buyer_endpoint ?? null,
          p_kind: ev.document.kind ?? parsed?.kind ?? 'unknown',
          p_payload: ev.document.xml,
          p_content_hash: createHash('sha256').update(ev.document.xml).digest('hex'),
          p_parsed: (parsed ?? {}) as never,
        });
        if (error) throw new Error(error.message);
        continue;
      }
      const { error } = await supa.rpc('einvoice_record_webhook', {
        p_provider: provider.id, p_event_id: ev.eventId, p_message_id: ev.messageId,
        p_status: ev.status, p_payload: ev.raw as never, p_reference: ev.reference ?? null, p_error: ev.error ?? null,
      });
      if (error) throw new Error(error.message);
    }
    return res.status(200).json({ received: events.length });
  } catch (e) {
    console.error('[einvoice-webhook]', e);
    // 500 so the provider retries; dedupe makes the retry safe.
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
}
