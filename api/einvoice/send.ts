/**
 * POST /api/einvoice/send   (UAE E3, phase174)
 * Body: { document_id: string }
 * Auth: Supabase access token (Authorization: Bearer …)
 *
 * 1. Queues the e-invoice AS THE USER (queue_einvoice_send): the database
 *    checks sales.write, the company and that a provider is connected, and
 *    moves the document to 'sending' (which locks it).
 * 2. Sends it with the service role (dispatchSend): claim → provider → record.
 * Returns { status: 'submitted' | 'rejected' | 'sending', reference?, error? }.
 * Called from the website and the Android app (CORS below).
 */
import { createClient } from '@supabase/supabase-js';
import { getAdminClient, getCaller } from '../_lib/supa.js';
import { dispatchSend } from '../_lib/einvoice/dispatch.js';

const ALLOWED_ORIGINS = new Set([
  'https://www.stockbolt.online', 'https://stockbolt.online',
  'https://localhost', 'capacitor://localhost', 'http://localhost',
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cors(req: any, res: any) {
  const origin = String(req.headers.origin ?? '');
  if (ALLOWED_ORIGINS.has(origin) || /^http:\/\/localhost:\d+$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  }
}

/** A client that acts as the signed-in user, so the database applies their rights. */
function userClient(authorization: string) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anon) throw new Error('Supabase env vars not configured (SUPABASE_URL / anon key)');
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const authorization = String(req.headers.authorization ?? '');
    const { companyId } = await getCaller(authorization);
    const documentId = String(req.body?.document_id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(documentId)) return res.status(400).json({ error: 'document_id is required' });

    const { error: qErr } = await userClient(authorization).rpc('queue_einvoice_send', { p_document_id: documentId });
    if (qErr) return res.status(400).json({ error: qErr.message });

    const result = await dispatchSend(getAdminClient(), documentId, companyId);
    return res.status(200).json(result);
  } catch (e) {
    console.error('[einvoice-send]', e);
    const msg = e instanceof Error ? e.message : 'Send failed';
    const auth = /session|token|company for user/i.test(msg);
    return res.status(auth ? 401 : 500).json({ error: auth ? msg : 'The e-invoice could not be sent. Try again.' });
  }
}
