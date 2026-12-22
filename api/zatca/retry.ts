/**
 * GET /api/zatca/retry   (ZATCA Z4, phase196) — the daily backstop.
 * Called nightly by the Worker's cron (api/_worker.ts) with Authorization: Bearer <CRON_SECRET>. Sends
 * again every document still in flight for companies that chose automatic
 * retries (zatca_retry_queue). The app also retries while it is open; this
 * catches the rest, so B2C documents still reach ZATCA within 24 hours.
 * Refuses everything when CRON_SECRET is not set.
 */
import { getAdminClient } from '../_lib/supa.js';
import { resend } from '../_lib/zatca/send.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  const secret = process.env.CRON_SECRET;
  if (!secret || String(req.headers.authorization ?? '') !== `Bearer ${secret}`) return res.status(401).json({ error: 'Unauthorized' });
  const admin = getAdminClient();
  const { data, error } = await admin.rpc('zatca_retry_queue', { p_limit: 100 });
  if (error) return res.status(500).json({ error: error.message });

  const tally: Record<string, number> = {};
  const started = Date.now();
  for (const row of (data ?? []) as Array<{ company_id: string; kind: string; id: string }>) {
    if (Date.now() - started > 50_000) { tally.stopped_for_time = 1; break; }
    const { data: doc } = await admin.from('e_invoice_documents').select('id')
      .eq('company_id', row.company_id).eq(row.kind === 'invoice' ? 'invoice_id' : 'credit_note_id', row.id)
      .eq('status', 'sending').maybeSingle();
    if (!doc) continue;
    try {
      const r = await resend(admin, row.company_id, (doc as { id: string }).id);
      tally[r.status] = (tally[r.status] ?? 0) + 1;
    } catch (e) {
      console.error('[zatca-retry]', row.company_id, e);
      tally.failed = (tally.failed ?? 0) + 1;
    }
  }
  return res.status(200).json({ checked: (data ?? []).length, ...tally });
}
