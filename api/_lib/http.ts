/**
 * Shared bits for the server functions called from the website and the
 * Android app: CORS for our own origins, and a Supabase client that acts as
 * the signed-in user (so the database applies their rights and company).
 */
import { createClient } from '@supabase/supabase-js';

// Our website and the Android app (Capacitor 8 serves it from https://localhost;
// capacitor:// is older builds). Plain http://localhost (a developer's machine)
// is let in only when the Worker is started with ALLOW_LOCAL_ORIGINS=1, never
// on the live site (pre-launch check, 2026-12-23).
const ALLOWED_ORIGINS = new Set([
  'https://www.stockbolt.online', 'https://stockbolt.online',
  'https://localhost', 'capacitor://localhost',
]);

export const isOwnOrigin = (origin: string): boolean =>
  ALLOWED_ORIGINS.has(origin)
  || (process.env.ALLOW_LOCAL_ORIGINS === '1' && /^http:\/\/localhost(:\d+)?$/.test(origin));

/** Calls to outside services give up after this long, so a slow provider cannot hold a request open. */
export const OUTSIDE_CALL_TIMEOUT_MS = 20_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function cors(req: any, res: any) {
  const origin = String(req.headers.origin ?? '');
  if (isOwnOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  }
}

export function userClient(authorization: string) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anon) throw new Error('Supabase env vars not configured (SUPABASE_URL / anon key)');
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
}
