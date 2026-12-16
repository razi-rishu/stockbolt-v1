/**
 * Shared bits for the Vercel functions called from the website and the
 * Android app: CORS for our own origins, and a Supabase client that acts as
 * the signed-in user (so the database applies their rights and company).
 */
import { createClient } from '@supabase/supabase-js';

const ALLOWED_ORIGINS = new Set([
  'https://www.stockbolt.online', 'https://stockbolt.online',
  'https://localhost', 'capacitor://localhost', 'http://localhost',
]);

export const isOwnOrigin = (origin: string): boolean => ALLOWED_ORIGINS.has(origin) || /^http:\/\/localhost:\d+$/.test(origin);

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
