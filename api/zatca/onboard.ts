/**
 * POST /api/zatca/onboard   (ZATCA phase 2, Z3, phase195)
 * Body: { environment: 'simulation' | 'production' | 'sandbox', otp: string }
 * Auth: Supabase access token (Authorization: Bearer …)
 *
 * 1. zatca_begin_onboarding AS THE USER: settings.write, Saudi company,
 *    VAT number, CR number and national address all present.
 * 2. onboardZatcaDevice: key, CSR, compliance certificate, six checks,
 *    production certificate.
 * 3. zatca_finish_onboarding (service role): key and credentials into Vault.
 * Returns { status: 'onboarded', environment, expires_at, checks } or
 * { error, step?, checks? }. The OTP is used once and never stored.
 */
import { createClient } from '@supabase/supabase-js';
import { getAdminClient, getCaller } from '../_lib/supa.js';
import { ZatcaApi } from '../_lib/zatca/api.js';
import { onboardZatcaDevice, ZatcaOnboardingError, type ZatcaOnboardingCompany } from '../_lib/zatca/onboard.js';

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

  let companyId: string | null = null;
  try {
    const authorization = String(req.headers.authorization ?? '');
    ({ companyId } = await getCaller(authorization));
    const environment = String(req.body?.environment ?? '');
    const otp = String(req.body?.otp ?? '').trim();
    if (!['sandbox', 'simulation', 'production'].includes(environment)) return res.status(400).json({ error: 'zatca:bad_environment' });
    // ZATCA's developer sandbox hands out fake certificates: never on the live site.
    if (environment === 'sandbox' && process.env.VERCEL_ENV === 'production') return res.status(400).json({ error: 'zatca:bad_environment' });
    if (!/^\d{6}$/.test(otp)) return res.status(400).json({ error: 'zatca:otp_invalid' });

    const { data: begin, error: bErr } = await userClient(authorization).rpc('zatca_begin_onboarding', { p_environment: environment });
    if (bErr) return res.status(400).json({ error: bErr.message });
    const company = begin as ZatcaOnboardingCompany;
    if (company.company_id !== companyId) return res.status(403).json({ error: 'Forbidden' });

    const admin = getAdminClient();
    try {
      const r = await onboardZatcaDevice(company, otp, new ZatcaApi(company.environment));
      const { error: fErr } = await admin.rpc('zatca_finish_onboarding', {
        p_company_id: companyId, p_environment: company.environment, p_private_key: r.private_key,
        p_token: r.token, p_secret: r.secret, p_certificate: r.certificate, p_expires_at: r.expires_at,
        p_compliance_request_id: r.compliance_request_id, p_checks: r.checks, p_user: company.user_id,
      });
      if (fErr) throw new Error(fErr.message);
      return res.status(200).json({ status: 'onboarded', environment: company.environment, expires_at: r.expires_at, checks: r.checks });
    } catch (e) {
      const step = e instanceof ZatcaOnboardingError ? e.step : 'store';
      const checks = e instanceof ZatcaOnboardingError ? e.checks : [];
      const message = e instanceof Error ? e.message : String(e);
      await admin.rpc('zatca_onboarding_failed', { p_company_id: companyId, p_error: `${step}: ${message}`, p_checks: checks.length ? checks : null });
      console.error('[zatca-onboard]', step, message);
      return res.status(step === 'store' ? 500 : 400).json({ error: `zatca:failed:${step}`, detail: message, checks });
    }
  } catch (e) {
    console.error('[zatca-onboard]', e);
    const msg = e instanceof Error ? e.message : 'Onboarding failed';
    const auth = /session|token|company for user/i.test(msg);
    return res.status(auth ? 401 : 500).json({ error: auth ? msg : 'zatca:failed:server' });
  }
}
