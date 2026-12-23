/** Signing in, users and roles, setup, subscription and terms. */
import { authRedirectOrigin, isNative } from '@/lib/platform';
import type { Database, Json } from '@/types/database';
import type {
  ApiKeyRow, ApiScope, AppRole, BankAccountInsert, CoaInsert, CoaRow, CompanyInviteRow,
  DataAdapter, OnboardingRpcInput, PaymentMethodInsert, PendingInvite, Profile, RoleRow,
  TaxRateInsert, UnitInsert, WarehouseInsert,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError } from './shared';
import { plainError } from '@/lib/plain-error';

class SupabaseAuthError extends Error {
  constructor(message: string) { super(message); this.name = 'SupabaseAuthError'; }
}

/** Supabase's error code, which the screens translate; its text if it has none. */
const authCode = (e: { code?: string; message: string }) => e.code ?? e.message;

// ── Auth ───────────────────────────────────────────────────────────────
export function authApi(ctx: AdapterContext): DataAdapter['auth'] {
  const { client } = ctx;
  return {
    async signUp({ email, password, first_name, last_name }) {
      // Land the confirmation link on /verify-email so the user sees a clear
      // "Email verified" page. (The redirect URL must be allow-listed in
      // Supabase → Auth → URL Configuration.)
      const emailRedirectTo = typeof window !== 'undefined'
        ? `${authRedirectOrigin()}/verify-email`
        : undefined;
      const full_name = [first_name, last_name].filter(Boolean).join(' ');
      const { data, error } = await client.auth.signUp({
        email, password,
        options: {
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
          ...(full_name ? { data: { first_name, last_name, full_name } } : {}),
        },
      });
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
      if (!data.user) throw new SupabaseAuthError('signUp returned no user');
      return { user_id: data.user.id };
    },
    async signIn({ email, password }) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
      if (!data.user) throw new SupabaseAuthError('signIn returned no user');
      return { user_id: data.user.id };
    },
    async signInWithOAuth(provider) {
      // The redirect URL must be allow-listed in Supabase → Auth →
      // URL Configuration (same rule as /verify-email above).
      if (isNative()) {
        // Android app: Custom Tab + deep link back into the app (native/oauth.ts).
        const { startNativeOAuth } = await import('@/native/oauth');
        try {
          await startNativeOAuth(provider);
        } catch (err) {
          throw new SupabaseAuthError(err instanceof Error ? err.message : String(err));
        }
        return;
      }
      const { error } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
    },
    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
    },
    async getCurrentUserId() {
      const { data } = await client.auth.getUser();
      return data.user?.id ?? null;
    },
    async getSession() {
      const { data } = await client.auth.getSession();
      const session = data.session;
      if (!session) return null;
      return { user_id: session.user.id, email: session.user.email ?? '' };
    },
    onAuthStateChange(callback) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          callback('SIGNED_IN', session?.user.id ?? null);
        } else if (event === 'SIGNED_OUT') {
          callback('SIGNED_OUT', null);
        }
      });
      return () => data.subscription.unsubscribe();
    },
    async sendPasswordResetEmail(email) {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: `${authRedirectOrigin()}/reset-password`,
      });
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
    },
    async resendSignupEmail(email) {
      const { error } = await client.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: `${authRedirectOrigin()}/verify-email` },
      });
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
    },
    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
    },
    async secondStepDue() {
      const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
      return data.currentLevel === 'aal1' && data.nextLevel === 'aal2';
    },
    async passSecondStep(code) {
      const { data, error } = await client.auth.mfa.listFactors();
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
      // The user need not say which authenticator the code came from.
      let refused: string | null = null;
      for (const f of data.totp) {
        const { error: vErr } = await client.auth.mfa.challengeAndVerify({ factorId: f.id, code });
        if (!vErr) return;
        refused = authCode(vErr);
      }
      throw new SupabaseAuthError(refused ?? 'no_authenticator');
    },
    async listAuthenticators() {
      const { data, error } = await client.auth.mfa.listFactors();
      if (error) throw new SupabaseAuthError(plainError(error.message).text);
      return data.totp.map((f) => ({ id: f.id, name: f.friendly_name ?? '', created_at: f.created_at }));
    },
    async startAuthenticator(name) {
      // A setup that was left halfway would keep its name and block a new one.
      const { data: list, error: lErr } = await client.auth.mfa.listFactors();
      if (lErr) throw new SupabaseAuthError(plainError(lErr.message).text);
      for (const f of list.all) if (f.status === 'unverified') await client.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: name, issuer: 'StockBolt' });
      if (error) throw new SupabaseAuthError(authCode(error));
      return { id: data.id, qr_code: data.totp.qr_code, secret: data.totp.secret };
    },
    async confirmAuthenticator(id, code) {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId: id, code });
      if (error) throw new SupabaseAuthError(authCode(error));
    },
    async removeAuthenticator(id) {
      const { error } = await client.auth.mfa.unenroll({ factorId: id });
      if (error) throw new SupabaseAuthError(authCode(error));
    },
  };
}

// ── Profiles ───────────────────────────────────────────────────────────
export function profilesApi(ctx: AdapterContext): DataAdapter['profiles'] {
  const { client } = ctx;
  return {
    async getCurrent(): Promise<Profile | null> {
      const { data: userData } = await client.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return null;
      const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
      assertNoError(error, 'profiles.getCurrent');
      return data;
    },
  };
}

// ── Users & Roles (Phase 22) ───────────────────────────────────────────
export function usersApi(ctx: AdapterContext): DataAdapter['users'] {
  const { client, rpcAny } = ctx;
  return {
    async listUsers(company_id) {
      const { data, error } = await client.from('profiles').select('*')
        .eq('company_id', company_id).order('created_at', { ascending: true });
      assertNoError(error, 'users.listUsers');
      return (data ?? []) as Profile[];
    },
    async listInvites(company_id) {
      const { data, error } = await client.from('company_invites').select('*')
        .eq('company_id', company_id).eq('status', 'pending').order('created_at', { ascending: false });
      assertNoError(error as Error | null, 'users.listInvites');
      return (data ?? []) as CompanyInviteRow[];
    },
    async listRolePermissions() {
      const { data, error } = await client.from('role_permissions').select('role, permission');
      assertNoError(error as Error | null, 'users.listRolePermissions');
      return (data ?? []) as { role: AppRole; permission: string }[];
    },
    async inviteUser(email, role) {
      const { data, error } = await rpcAny('invite_user', { p_email: email, p_role: role });
      assertNoError(error as Error | null, 'users.inviteUser');
      return data as string;
    },
    async revokeInvite(invite_id) {
      const { error } = await rpcAny('revoke_invite', { p_invite_id: invite_id });
      assertNoError(error as Error | null, 'users.revokeInvite');
    },
    async setRole(user_id, role) {
      const { error } = await rpcAny('set_user_role', { p_user_id: user_id, p_role: role });
      assertNoError(error as Error | null, 'users.setRole');
    },
    async setActive(user_id, active) {
      const { error } = await rpcAny('set_user_active', { p_user_id: user_id, p_active: active });
      assertNoError(error as Error | null, 'users.setActive');
    },
    async myPendingInvite() {
      const { data, error } = await rpcAny('my_pending_invite', {});
      assertNoError(error as Error | null, 'users.myPendingInvite');
      return (data ?? null) as PendingInvite | null;
    },
    async getInvitePreview(token) {
      const { data, error } = await rpcAny('get_invite_preview', { p_token: token });
      // A malformed token is just "not a valid invite".
      if (error) return null;
      return (data ?? null) as import('../adapter').InvitePreview | null;
    },
    async acceptInvite() {
      const { data, error } = await rpcAny('accept_invite', {});
      assertNoError(error as Error | null, 'users.acceptInvite');
      return data as { company_id: string; role: AppRole };
    },
    // ── Custom roles (Phase 23) ──
    async listRoles() {
      const { data, error } = await client.from('roles').select('id, company_id, key, name, is_system').order('is_system', { ascending: false }).order('name');
      assertNoError(error as Error | null, 'users.listRoles');
      return (data ?? []) as RoleRow[];
    },
    async myPermissions() {
      const { data, error } = await rpcAny('my_permissions', {});
      assertNoError(error as Error | null, 'users.myPermissions');
      return (data ?? []) as string[];
    },
    async createRole(name, permissions) {
      const { data, error } = await rpcAny('create_role', { p_name: name, p_permissions: permissions });
      assertNoError(error as Error | null, 'users.createRole');
      return data as string;
    },
    async updateRole(roleKey, name, permissions) {
      const { error } = await rpcAny('update_role', { p_role_key: roleKey, p_name: name, p_permissions: permissions });
      assertNoError(error as Error | null, 'users.updateRole');
    },
    async deleteRole(roleKey) {
      const { error } = await rpcAny('delete_role', { p_role_key: roleKey });
      assertNoError(error as Error | null, 'users.deleteRole');
    },
    async getUserOverrides(userId) {
      const { data, error } = await client.from('user_permission_overrides')
        .select('permission, mode').eq('user_id', userId);
      assertNoError(error as Error | null, 'users.getUserOverrides');
      return (data ?? []) as { permission: string; mode: 'allow' | 'deny' }[];
    },
    async setUserOverrides(userId, allow, deny) {
      const { error } = await rpcAny('set_user_overrides', { p_user_id: userId, p_allow: allow, p_deny: deny });
      assertNoError(error as Error | null, 'users.setUserOverrides');
    },
  };
}

// ── Onboarding ─────────────────────────────────────────────────────────
export function onboardingApi(ctx: AdapterContext): DataAdapter['onboarding'] {
  const { client } = ctx;
  return {
    async createCompanyAndProfile(input: OnboardingRpcInput) {
      const { data, error } = await client.rpc('complete_onboarding', { p_data: input as unknown as Json });
      if (error) throw new SupabaseDataError(`complete_onboarding: ${error.message}`);
      const result = (data as unknown) as { company_id: string; resumed?: boolean; country_updated?: boolean };
      return { company_id: result.company_id, resumed: Boolean(result.resumed), country_updated: Boolean(result.country_updated) };
    },
    async getSetupState(company_id) {
      const [coa, tax, pm, units, wh] = await Promise.all([
        client.from('chart_of_accounts').select('*').eq('company_id', company_id),
        client.from('tax_rates').select('id', { count: 'exact', head: true }).eq('company_id', company_id).not('coa_output_account_id', 'is', null),
        client.from('payment_methods').select('name').eq('company_id', company_id),
        client.from('units_of_measure').select('code').eq('company_id', company_id),
        client.from('warehouses').select('id', { count: 'exact', head: true }).eq('company_id', company_id),
      ]);
      for (const r of [coa, tax, pm, units, wh]) assertNoError(r.error, 'onboarding.getSetupState');
      return {
        coa: (coa.data ?? []) as CoaRow[],
        linked_tax_rates: tax.count ?? 0,
        payment_method_names: (pm.data ?? []).map((r) => r.name),
        unit_codes: (units.data ?? []).map((r) => r.code),
        warehouses: wh.count ?? 0,
      };
    },
    async insertCoaBatch(rows: CoaInsert[]): Promise<CoaRow[]> {
      const { data, error } = await client.from('chart_of_accounts').insert(rows).select();
      assertNoError(error, 'onboarding.insertCoaBatch');
      return (data ?? []) as CoaRow[];
    },
    async insertTaxRate(row: TaxRateInsert) {
      const { error } = await client.from('tax_rates').insert(row);
      assertNoError(error, 'onboarding.insertTaxRate');
    },
    async insertPaymentMethod(row: PaymentMethodInsert) {
      const { error } = await client.from('payment_methods').insert(row);
      assertNoError(error, 'onboarding.insertPaymentMethod');
    },
    async insertUnit(row: UnitInsert) {
      const { error } = await client.from('units_of_measure').insert(row);
      assertNoError(error, 'onboarding.insertUnit');
    },
    async insertWarehouse(row: WarehouseInsert) {
      const { data, error } = await client.from('warehouses').insert(row as Database['public']['Tables']['warehouses']['Insert']).select('id').single();
      assertNoError(error, 'onboarding.insertWarehouse');
      return { id: data!.id };
    },
    async insertBankAccount(row: BankAccountInsert) {
      const { error } = await client.from('bank_accounts').insert(row);
      assertNoError(error, 'onboarding.insertBankAccount');
    },
    async getCoaByCodes(company_id, codes) {
      const { data, error } = await client.from('chart_of_accounts').select('*').eq('company_id', company_id).in('code', codes);
      assertNoError(error, 'onboarding.getCoaByCodes');
      return (data ?? []) as CoaRow[];
    },
  };
}

// ── Phase 49 — Public API keys (per-company) ────────────────────────────
export function apiKeysApi(ctx: AdapterContext): DataAdapter['apiKeys'] {
  const { rpcAny } = ctx;
  return {
    async hasApiAccess() {
      const { data, error } = await rpcAny('company_has_api_access', {});
      assertNoError(error as Error | null, 'apiKeys.hasApiAccess');
      return Boolean(data);
    },
    async list() {
      const { data, error } = await rpcAny('list_api_keys', {});
      assertNoError(error as Error | null, 'apiKeys.list');
      return (data ?? []) as ApiKeyRow[];
    },
    async create(name: string, scopes: ApiScope[]) {
      // Secret + hash are generated in the browser; the DB only ever sees the hash.
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      const toHex = (arr: Uint8Array) => Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
      const apiKey = `sk_live_${toHex(bytes)}`;
      const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(apiKey));
      const keyHash = toHex(new Uint8Array(digestBuf));
      const { data, error } = await rpcAny('create_api_key', {
        p_name: name,
        p_scopes: scopes,
        p_key_prefix: apiKey.slice(0, 16),
        p_key_hash: keyHash,
      });
      assertNoError(error as Error | null, 'apiKeys.create');
      const row = (Array.isArray(data) ? data[0] : data) as { id?: string } | null;
      return { id: (row?.id ?? '') as string, api_key: apiKey };
    },
    async revoke(id: string) {
      const { error } = await rpcAny('revoke_api_key', { p_id: id });
      assertNoError(error as Error | null, 'apiKeys.revoke');
    },
  };
}

// ── Phase 31 — SaaS subscription & billing (M1/M2) ──────────────────────
export function billingApi(ctx: AdapterContext): DataAdapter['billing'] {
  const { client, rpcAny } = ctx;
  return {
    async getSubscription() {
      const { data, error } = await rpcAny('get_my_subscription', {});
      // Null (→ "not set up yet") if the RPC isn't installed (M1 not applied) or no row exists.
      if (error) return null;
      return (data ?? null) as import('../adapter').SubscriptionView | null;
    },
    async getAddress(company_id: string) {
      const { data, error } = await client.from('billing_addresses')
        .select('*').eq('company_id', company_id).maybeSingle();
      if (error) assertNoError(error, 'billing.getAddress');
      return (data ?? null);
    },
    async upsertAddress(company_id: string, patch: Record<string, unknown>) {
      const { error } = await client.from('billing_addresses')
        .upsert({ company_id, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'company_id' });
      assertNoError(error, 'billing.upsertAddress');
    },
    async listPayments(company_id: string) {
      const { data, error } = await client.from('subscription_payments')
        .select('id, provider, provider_payment_id, amount, currency, status, paid_at, created_at')
        .eq('company_id', company_id)
        .order('created_at', { ascending: false })
        .limit(50);
      // Table arrives with the M3 migration — degrade to empty until then.
      if (error) return [];
      return (data ?? []);
    },
    async getActiveProvider() {
      // phase139 — one row at most is active; set with set_billing_provider().
      const { data, error } = await client.from('payment_provider_configs')
        .select('provider').eq('is_active', true).limit(1).maybeSingle();
      if (error) return null;
      return ((data as { provider?: string } | null)?.provider ?? null);
    },
    async getAccess() {
      // phase151 — null (→ full access, no banner) until the migration exists.
      const { data, error } = await rpcAny('my_company_access', {});
      if (error) return null;
      return (data ?? null) as import('../adapter').CompanyAccess | null;
    },
  };
}

// ── Payroll P1 (owner override 2026-06-13) ───────────────────────────
// phase135 — Terms / Privacy agreement. The server decides what is owed
// and records acceptance only for the caller and the current versions.
export function legalApi(ctx: AdapterContext): DataAdapter['legal'] {
  const { client } = ctx;
  return {
    async status() {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('legal_status');
      if (error) throw new SupabaseDataError(`legal.status: ${error.message}`);
      return data as import('../adapter').LegalStatus;
    },
    async accept(items, opts) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('accept_legal', {
        p_items: items, p_on_behalf_of_company: opts.onBehalfOfCompany,
        p_platform: opts.platform, p_app_version: opts.appVersion ?? null,
      });
      if (error) throw new SupabaseDataError(error.message);
      return data as import('../adapter').LegalStatus;
    },
    async decline(opts) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('decline_legal', { p_platform: opts.platform, p_app_version: opts.appVersion ?? null });
      if (error) throw new SupabaseDataError(error.message);
      return data as import('../adapter').LegalStatus;
    },
  };
}
