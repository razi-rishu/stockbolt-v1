/**
 * Supabase service-role client + caller auth for the server functions (SaaS M3).
 *
 * SUPABASE_SERVICE_ROLE_KEY must ONLY exist in the Cloudflare Worker's secrets (server side) —
 * never in client code or the DB. The caller's identity is proven by their
 * Supabase access token (Authorization: Bearer <jwt>), which we verify with
 * auth.getUser() before doing anything on their behalf.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { userClient } from './http.js';

/** A refusal whose text is written for the person reading it. */
export class CallerError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

let admin: SupabaseClient | null = null;

export function getAdminClient(): SupabaseClient {
  if (admin) return admin;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Supabase env vars not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** Verify the caller's Supabase JWT and resolve their company. Throws on failure. */
export async function getCaller(authorization: string | undefined): Promise<{ userId: string; companyId: string }> {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
  if (!token) throw new CallerError(401, 'Missing Authorization bearer token');
  const supa = getAdminClient();
  const { data, error } = await supa.auth.getUser(token);
  if (error || !data?.user) throw new CallerError(401, 'Invalid or expired session');
  // phase216 — this client bypasses the database's own check, so it is made
  // here: with an authenticator, the password alone is not enough. getUser has
  // just proven the token, so its claims can be read without verifying again.
  const { aal } = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { aal?: string };
  if (aal !== 'aal2' && data.user.factors?.some((f) => f.status === 'verified')) {
    throw new CallerError(401, 'second_step: Enter the code from your authenticator app to continue.');
  }
  const { data: profile, error: pErr } = await supa
    .from('profiles').select('company_id').eq('id', data.user.id).single();
  if (pErr || !profile?.company_id) throw new CallerError(401, 'No company for user');
  return { userId: data.user.id, companyId: profile.company_id as string };
}

/**
 * The caller, only if they may manage billing: an active admin, or someone
 * given billing.manage or settings.write (the rule the billing address already
 * follows in the database). The billing endpoints write with the service role, so
 * nothing in the database stops a viewer or a switched-off account from ending
 * the company's subscription. Asked as the user, so has_perm stays the one rule.
 */
export async function getBillingManager(authorization: string | undefined): Promise<{ userId: string; companyId: string }> {
  const caller = await getCaller(authorization);
  const asUser = userClient(authorization!);
  const may = async (permission: string) => {
    const { data, error } = await asUser.rpc('has_perm', { p_permission: permission });
    if (error) throw new Error(error.message);
    return data === true;
  };
  if (!(await may('billing.manage')) && !(await may('settings.write'))) {
    throw new CallerError(403, 'billing_admin: Only an admin, or someone allowed to manage billing, can change the subscription.');
  }
  return caller;
}

/** Answer a failed billing request: our own refusals as written, anything else
 *  (provider replies, missing settings) only in the server log. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function billingFailure(res: any, where: string, e: unknown) {
  if (e instanceof CallerError) return res.status(e.status).json({ error: e.message });
  console.error(`[${where}]`, e);
  return res.status(502).json({ error: 'The payment service could not complete this. Try again, or contact support.' });
}
