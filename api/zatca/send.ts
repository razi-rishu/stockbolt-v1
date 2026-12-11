/**
 * POST /api/zatca/send   (ZATCA phase 2, Z4, phase196)
 * Body: { invoice_id } or { credit_note_id }
 * Auth: Supabase access token (Authorization: Bearer …)
 *
 * 1. zatca_queue_document AS THE USER: sales.write, connected, confirmed,
 *    dated from the connection day. Answers build / resend / done.
 * 2. build: rows → XML → sign → chain → clear (B2B) or report (B2C);
 *    resend: the stored signed copy again.
 * Returns ZatcaSendResult: cleared | reported | rejected | waiting |
 * already_done | invalid (with the issues to fix first).
 */
import { getAdminClient, getCaller } from '../_lib/supa.js';
import { cors, userClient } from '../_lib/http.js';
import { buildAndSend, resend } from '../_lib/zatca/send.js';

const UUID = /^[0-9a-f-]{36}$/i;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const authorization = String(req.headers.authorization ?? '');
    const { companyId } = await getCaller(authorization);
    const invoiceId = req.body?.invoice_id ? String(req.body.invoice_id) : null;
    const creditNoteId = req.body?.credit_note_id ? String(req.body.credit_note_id) : null;
    if ((invoiceId ? 1 : 0) + (creditNoteId ? 1 : 0) !== 1 || ![invoiceId, creditNoteId].some((v) => v && UUID.test(v))) {
      return res.status(400).json({ error: 'zatca:bad_document' });
    }

    const { data: q, error: qErr } = await userClient(authorization)
      .rpc('zatca_queue_document', { p_invoice_id: invoiceId, p_credit_note_id: creditNoteId });
    if (qErr) return res.status(400).json({ error: qErr.message });
    const queued = q as { action: 'build' | 'resend' | 'done'; document_id?: string; company_id: string };
    if (queued.company_id !== companyId) return res.status(403).json({ error: 'Forbidden' });
    if (queued.action === 'done') return res.status(200).json({ status: 'already_done', document_id: queued.document_id });

    const admin = getAdminClient();
    const result = queued.action === 'resend'
      ? await resend(admin, companyId, queued.document_id!)
      : await buildAndSend(admin, companyId, invoiceId ? 'invoice' : 'credit_note', (invoiceId ?? creditNoteId)!);
    return res.status(200).json(result);
  } catch (e) {
    console.error('[zatca-send]', e);
    const msg = e instanceof Error ? e.message : 'Send failed';
    const auth = /session|token|company for user/i.test(msg);
    return res.status(auth ? 401 : 500).json({ error: auth ? msg : 'zatca:failed:server' });
  }
}
