/**
 * phase216 — two-step sign-in, attacked the way a stolen password would be.
 * Real Supabase Auth, real codes. Runs on the throwaway stack, where the
 * authenticator option is on (tests/stack/supabase/config.toml).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';
import { createSupabaseAdapter } from '../../src/data/supabaseAdapter';
import { runOnboarding } from '../../src/core/onboarding';
import { assertNotProductionTarget, loadStagingEnv } from './_env-guard';
import { destroyTenantOrThrow } from './_tenant-cleanup';
import { totp } from './_totp';

const env = loadStagingEnv();
const URL_ = env.VITE_SUPABASE_URL!;
const KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY!;
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient<Database>(URL_, env.SUPABASE_SECRET_KEY!, opts);
const onTestStack = (env.STAGING_DB_CONTAINER ?? '').endsWith('stockbolt_ci');

describe.skipIf(!onTestStack)('phase216 — two-step sign-in', () => {
  const tag = `${Date.now()}`;
  const email = `step2-${tag}@stockbolt.test`;
  const password = randomBytes(15).toString('base64url');
  let userId = '', companyId = '', secret = '', factorId = '';
  let owner: SupabaseClient<Database>;     // gave the code
  let thief: SupabaseClient<Database>;     // only knows the password

  async function signIn() {
    const c = createClient<Database>(URL_, KEY, opts);
    const { error } = await c.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return c;
  }

  beforeAll(async () => {
    assertNotProductionTarget(URL_);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    owner = await signIn();
    ({ company_id: companyId } = await runOnboarding({
      full_name: 'Two Step', company_name: `TS Scratch ${tag}`, company_name_ar: 'خطوتان', address: 'Dubai',
      country_code: 'AE', is_tax_registered: false, tax_id: '', currency: 'AED', fiscal_year_start: '2026-01-01',
      warehouse_name: 'Main', warehouse_name_ar: 'رئيسي', warehouse_code: 'MAIN', load_sample_data: false,
    }, createSupabaseAdapter(owner)));
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (companyId) await destroyTenantOrThrow(admin, { companyId, userIds: [userId], namePrefix: 'TS Scratch ' });
  });

  it('without an authenticator a password is enough, as before', async () => {
    const { data, error } = await owner.from('companies').select('id');
    expect(error).toBeNull();
    expect(data).toEqual([{ id: companyId }]);
  });

  it('starting the setup but not finishing it locks nobody out', async () => {
    const { data, error } = await owner.auth.mfa.enroll({ factorType: 'totp' });
    if (error) throw error;
    factorId = data.id; secret = data.totp.secret;
    expect((await owner.from('companies').select('id')).data).toHaveLength(1);
  });

  it('a wrong code does not switch it on; the right one does', async () => {
    expect((await owner.auth.mfa.challengeAndVerify({ factorId, code: '000000' })).error).not.toBeNull();
    const { error } = await owner.auth.mfa.challengeAndVerify({ factorId, code: totp(secret) });
    expect(error).toBeNull();
    expect((await owner.from('companies').select('id')).data).toHaveLength(1);
  });

  it('the password alone reads nothing and posts nothing', async () => {
    thief = await signIn();
    const read = await thief.from('companies').select('id');
    expect(read.status).toBe(403);
    expect(read.error?.message).toMatch(/^second_step:/);
    expect((await thief.from('profiles').select('id')).status).toBe(403);
    // A posting function that looks the user up by itself.
    const post = await thief.rpc('confirm_invoice', { p_invoice_id: '00000000-0000-0000-0000-000000000000' });
    expect(post.status).toBe(403);
    expect(post.error?.message).toMatch(/^second_step:/);
    expect((await thief.from('contacts').insert({ company_id: companyId, type: 'customer', name: 'x', currency: 'AED' })).status).toBe(403);
  });

  it('the password alone cannot switch the second step off, or get around it', async () => {
    expect((await thief.auth.mfa.unenroll({ factorId })).error).not.toBeNull();
    expect((await thief.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'mine' })).error).not.toBeNull();
    expect((await thief.auth.updateUser({ password: randomBytes(15).toString('base64url') })).error).not.toBeNull();
  });

  it('the server endpoints refuse the password-only session too', async () => {
    vi.stubEnv('SUPABASE_URL', URL_);
    vi.stubEnv('SUPABASE_SECRET_KEY', env.SUPABASE_SECRET_KEY);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const { getCaller } = await import('../../api/_lib/supa');
    const token = async (c: SupabaseClient<Database>) => `Bearer ${(await c.auth.getSession()).data.session!.access_token}`;
    await expect(getCaller(await token(thief))).rejects.toThrow(/second_step/);
    await expect(getCaller(await token(owner))).resolves.toEqual({ userId, companyId });
  });

  it('signed-out requests and other users are not affected', async () => {
    const anon = createClient<Database>(URL_, KEY, opts);
    expect((await anon.from('subscription_plans').select('id')).status).not.toBe(403);
    expect((await admin.from('companies').select('id').eq('id', companyId)).data).toHaveLength(1);
  });

  it('the owner can switch it off again, and a password is enough once more', async () => {
    expect((await owner.auth.mfa.unenroll({ factorId })).error).toBeNull();
    const c = await signIn();
    expect((await c.from('companies').select('id')).data).toHaveLength(1);
  });
});
