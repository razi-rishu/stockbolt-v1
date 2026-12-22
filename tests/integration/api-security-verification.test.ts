/**
 * The public API (/v1) and the website's server endpoints, attacked: another
 * company's records, missing rights, tricks in the search text, retries sent at
 * the same moment, bursts. Two scratch companies on the local test database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';
import { createSupabaseAdapter } from '../../src/data/supabaseAdapter';
import { runOnboarding } from '../../src/core/onboarding';
import { assertNotProductionTarget, loadStagingEnv } from './_env-guard';
import { destroyTenantOrThrow } from './_tenant-cleanup';
import { loadEdgeApi, type EdgeApi } from './_edge-api';

const env = loadStagingEnv();
const URL_ = env.VITE_SUPABASE_URL!;
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient<Database>(URL_, env.SUPABASE_SECRET_KEY!, opts);
const tag = `${Date.now()}`;

interface Tenant {
  userId: string; companyId: string; client: SupabaseClient<Database>; token: string;
  full: string; readOnly: string; fullId: string; contactId: string; productId: string;
}

async function makeTenant(name: string): Promise<Tenant> {
  const email = `api-${name}-${tag}@stockbolt.test`.toLowerCase();
  const password = randomBytes(15).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const client = createClient<Database>(URL_, env.VITE_SUPABASE_PUBLISHABLE_KEY!, opts);
  const signed = await client.auth.signInWithPassword({ email, password });
  if (signed.error) throw signed.error;
  const adapter = createSupabaseAdapter(client);
  const { company_id: companyId } = await runOnboarding({
    full_name: name, company_name: `API Scratch ${name} ${tag}`, company_name_ar: 'تجربة', address: 'Dubai',
    country_code: 'AE', is_tax_registered: false, tax_id: '', currency: 'AED', fiscal_year_start: '2026-01-01',
    warehouse_name: 'Main', warehouse_name_ar: 'رئيسي', warehouse_code: 'MAIN', load_sample_data: false,
  }, adapter);
  const full = await adapter.apiKeys.create('full', ['read', 'write:contacts', 'write:orders']);
  const ro = await adapter.apiKeys.create('read only', ['read']);
  const contact = await admin.from('contacts').insert({
    company_id: companyId, type: 'customer', name: `${name} First Customer`, email: `first@${name.toLowerCase()}.test`, currency: 'AED', credit_limit: 7777,
  }).select('id').single();
  if (contact.error) throw contact.error;
  const product = await admin.from('products').insert({
    company_id: companyId, sku: `${name}-1`, name: `${name} (Front, Left) part`, selling_price: 100,
  }).select('id').single();
  if (product.error) throw product.error;
  return {
    userId: data.user.id, companyId, client, token: `Bearer ${signed.data.session!.access_token}`,
    full: full.api_key, fullId: full.id, readOnly: ro.api_key, contactId: contact.data.id, productId: product.data.id,
  };
}

/** Enough of a Node-style response for the handlers in api/. */
function fakeRes() {
  const r = {
    code: 0, body: null as any, headers: {} as Record<string, string>,   // eslint-disable-line @typescript-eslint/no-explicit-any
    status(c: number) { r.code = c; return r; }, json(b: unknown) { r.body = b; return r; }, end() { return r; },
    setHeader(k: string, v: string) { r.headers[k] = v; },
  };
  return r;
}

describe('the public API under attack', () => {
  let a: Tenant, b: Tenant, api: EdgeApi;

  beforeAll(async () => {
    assertNotProductionTarget(URL_);
    api = loadEdgeApi(URL_, env.SUPABASE_SECRET_KEY!);
    a = await makeTenant('Alpha');
    b = await makeTenant('Beta');
    vi.stubEnv('SUPABASE_URL', URL_);
    vi.stubEnv('SUPABASE_SECRET_KEY', env.SUPABASE_SECRET_KEY);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    vi.stubEnv('SUPABASE_ANON_KEY', env.VITE_SUPABASE_PUBLISHABLE_KEY);
  }, 120_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const t of [a, b]) if (t?.companyId) await destroyTenantOrThrow(admin, { companyId: t.companyId, userIds: [t.userId], namePrefix: 'API Scratch ' });
  }, 60_000);

  // ── who may call ──
  it('refuses no key, a wrong key, a revoked key and an expired key', async () => {
    expect((await api('/v1/me')).status).toBe(401);
    expect((await api('/v1/me', { key: `sk_live_${'0'.repeat(48)}` })).status).toBe(401);
    const adapter = createSupabaseAdapter(a.client);
    const k = await adapter.apiKeys.create('temp', ['read']);
    expect((await api('/v1/me', { key: k.api_key })).status).toBe(200);
    await admin.from('api_keys').update({ expires_at: '2020-01-01' }).eq('id', k.id);
    expect((await api('/v1/me', { key: k.api_key })).status).toBe(401);
    await admin.from('api_keys').update({ expires_at: null }).eq('id', k.id);
    await adapter.apiKeys.revoke(k.id);
    expect((await api('/v1/me', { key: k.api_key })).status).toBe(401);
  });

  it('a read-only key cannot write', async () => {
    expect((await api('/v1/contacts', { key: a.readOnly, body: { name: 'x' } })).status).toBe(403);
    expect((await api('/v1/orders', { key: a.readOnly, body: {} })).status).toBe(403);
    expect((await api(`/v1/contacts/${a.contactId}`, { key: a.readOnly, method: 'PATCH', body: { name: 'x' } })).status).toBe(403);
  });

  // ── another company's records ──
  it("another company's records cannot be read, changed or ordered", async () => {
    expect((await api(`/v1/contacts/${b.contactId}`, { key: a.full, method: 'PATCH', body: { name: 'stolen' } })).status).toBe(404);
    const order = (customer: unknown, items: unknown) => api('/v1/orders', { key: a.full, body: { external_ref: `x-${Math.random()}`, customer, items } });
    expect((await order({ id: b.contactId }, [{ product_id: a.productId, quantity: 1 }])).status).toBe(404);
    expect((await order({ id: a.contactId }, [{ product_id: b.productId, quantity: 1 }])).status).toBe(400);
    expect((await order({ id: a.contactId }, [{ sku: 'Beta-1', quantity: 1 }])).status).toBe(400);
    const made = await api('/v1/orders', { key: b.full, body: { external_ref: 'b-1', customer: { id: b.contactId }, items: [{ sku: 'Beta-1', quantity: 1 }] } });
    expect(made.status).toBe(201);
    expect((await api(`/v1/invoices/${made.json.data.invoice_id}`, { key: a.full })).status).toBe(404);
    const names = (await api('/v1/contacts', { key: a.full })).json.data.map((c: { name: string }) => c.name);
    expect(names.join()).not.toMatch(/Beta/);
  });

  it('company_id and prices from the caller are refused or ignored', async () => {
    expect((await api('/v1/contacts', { key: a.full, body: { name: 'x', company_id: b.companyId } })).status).toBe(400);
    expect((await api('/v1/contacts', { key: a.full, body: { name: 'x', credit_limit: 1e9 } })).status).toBe(400);
    const r = await api('/v1/orders', { key: a.full, body: { external_ref: 'cheap', customer: { id: a.contactId }, items: [{ sku: 'Alpha-1', quantity: 2, unit_price: 0.01 }] } });
    expect(r.json.data.subtotal).toBe(200);
    expect(r.json.data.status).toBe('draft');
  });

  // ── search text ──
  it('search text is only ever text', async () => {
    const q = (s: string, what = 'contacts') => api(`/v1/${what}?search=${encodeURIComponent(s)}`, { key: a.full });
    // Would be true for every customer with a credit limit if it ran as a filter.
    const inject = await q('zzz%,credit_limit.eq.7777,name.ilike.%zzz');
    expect(inject.status).toBe(200);
    expect(inject.json.data).toEqual([]);
    for (const s of ['*zzz*', 'F*t', '%', '_', '"', '\\', 'a"b,c)', '(', '[']) {
      const r = await q(s);
      expect([s, r.status, r.json.data]).toEqual([s, 200, []]);
    }
    expect((await q('first cust')).json.data).toHaveLength(1);
    // Commas and brackets are normal in a part name.
    expect((await q('(Front, Left)', 'products')).json.data).toHaveLength(1);
  });

  it("a shopper cannot reach another customer with a pattern instead of an email", async () => {
    const r = await api('/v1/orders', { key: a.full, body: { external_ref: 'wild', customer: { email: '*@*.*', name: 'Shopper' }, items: [{ sku: 'Alpha-1', quantity: 1 }] } });
    expect(r.json?.data?.customer?.name).not.toBe('Alpha First Customer');
    // The normal match still ignores upper and lower case.
    const ok = await api('/v1/orders', { key: a.full, body: { external_ref: 'known', customer: { email: 'FIRST@alpha.test' }, items: [{ sku: 'Alpha-1', quantity: 1 }] } });
    expect(ok.json.data.customer.id).toBe(a.contactId);
  });

  // ── the same order at the same moment ──
  it('eight copies of one order at once make one draft and one customer', async () => {
    const send = () => api('/v1/orders', { key: a.full, body: { external_ref: 'SHOP-77', customer: { email: 'new@shop.test', name: 'New Shopper' }, items: [{ sku: 'Alpha-1', quantity: 1 }] } });
    const all = await Promise.all(Array.from({ length: 8 }, send));
    expect(all.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(new Set(all.map((r) => r.json.data.invoice_id)).size).toBe(1);
    expect((await admin.from('invoices').select('id').eq('company_id', a.companyId).eq('reference', 'SHOP-77')).data).toHaveLength(1);
    expect((await admin.from('contacts').select('id').eq('company_id', a.companyId).eq('email', 'new@shop.test')).data).toHaveLength(1);
  });

  // ── size and speed ──
  it('refuses a body too large to be an order', async () => {
    const r = await api('/v1/contacts', { key: a.full, raw: JSON.stringify({ name: 'x', notes: 'y'.repeat(2_000_000) }) });
    expect(r.status).toBe(413);
  });

  it('stops a burst at 120 a minute', async () => {
    const k = await createSupabaseAdapter(b.client).apiKeys.create('burst', ['read']);
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push(...(await Promise.all(Array.from({ length: 30 }, () => api('/v1/me', { key: k.api_key })))).map((r) => r.status));
    expect(codes).toContain(429);
    expect(codes.filter((c) => c === 200).length).toBeLessThanOrEqual(240);   // the minute may turn over once
  }, 60_000);

  it('answers are never stored by a browser or a proxy', async () => {
    const r = await api('/v1/contacts', { key: a.full });
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('a read-only company (subscription ended) cannot write through the API either', async () => {
    const before = (await admin.from('billing_settings').select('enforcement').eq('id', 1).single()).data!.enforcement;
    await admin.from('subscriptions').update({ trial_end: '2020-01-01', current_period_end: null }).eq('company_id', b.companyId);
    await admin.from('billing_settings').update({ enforcement: true }).eq('id', 1);
    try {
      expect((await api('/v1/contacts', { key: b.full, body: { name: 'late' } })).status).toBe(402);
      expect((await api('/v1/me', { key: b.full })).status).toBe(200);
    } finally {
      await admin.from('billing_settings').update({ enforcement: before }).eq('id', 1);
    }
  });

  it('a company holds at most 20 keys, and nobody reads the key table directly', async () => {
    const keys = createSupabaseAdapter(b.client).apiKeys;
    await expect((async () => { for (let i = 0; i < 21; i++) await keys.create(`k${i}`, ['read']); })()).rejects.toThrow(/20 keys are in use/);
    const { data } = await admin.from('api_keys').select('id').eq('company_id', b.companyId).is('revoked_at', null);
    expect(data).toHaveLength(20);
    expect((await b.client.from('api_keys').select('key_hash')).error).not.toBeNull();
  });

  it('creating and revoking a key leaves a trace', async () => {
    const { data } = await admin.from('audit_logs').select('action, user_id, new_data').eq('company_id', a.companyId).eq('entity_type', 'api_key');
    expect(data?.filter((r) => r.action === 'create').length).toBeGreaterThanOrEqual(3);
    expect(data?.some((r) => r.action === 'void')).toBe(true);
    expect(data?.every((r) => r.user_id === a.userId)).toBe(true);
    expect(JSON.stringify(data)).not.toMatch(/hash/);
  });

  // ── the website's own endpoints ──
  it('only an active admin, or someone allowed to manage billing, may change the subscription', async () => {
    const handlers = [
      ['razorpay/cancel', (await import('../../api/razorpay/cancel-subscription')).default],
      ['razorpay/create', (await import('../../api/razorpay/create-subscription')).default],
      ['paypal/cancel', (await import('../../api/paypal/cancel-subscription')).default],
      ['paypal/create', (await import('../../api/paypal/create-subscription')).default],
    ] as const;
    const call = async (h: (req: unknown, res: unknown) => Promise<unknown>) => {
      const res = fakeRes();
      await h({ method: 'POST', headers: { authorization: a.token }, body: { cycle: 'monthly' } }, res);
      return res;
    };
    try {
      for (const change of [{ role: 'viewer' }, { role: 'admin', is_active: false }]) {
        await admin.from('profiles').update(change).eq('id', a.userId);
        for (const [p, h] of handlers) {
          const res = await call(h);
          expect([p, change, res.code]).toEqual([p, change, 403]);
        }
      }
    } finally {
      await admin.from('profiles').update({ role: 'admin', is_active: true }).eq('id', a.userId);
    }
    expect((await call(handlers[0]![1])).code).toBe(400);   // the admin gets through: nothing to cancel
    await admin.from('profiles').update({ role: 'viewer' }).eq('id', a.userId);
    const given = await admin.from('user_permission_overrides').insert({ user_id: a.userId, permission: 'billing.manage', mode: 'allow' });
    expect(given.error).toBeNull();
    expect((await call(handlers[0]![1])).code).toBe(400);
    await admin.from('user_permission_overrides').delete().eq('user_id', a.userId);
    await admin.from('profiles').update({ role: 'admin' }).eq('id', a.userId);
  });

  it('an unsigned payment message changes nothing and stores nothing; a signed one is kept', async () => {
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'test-webhook-secret');
    const { default: hook } = await import('../../api/razorpay/webhook');
    const raw = JSON.stringify({ event: 'invoice.paid', created_at: 1, payload: {} });
    const call = async (id: string, signature: string) => {
      const res = fakeRes();
      const req = Object.assign(Readable.from([Buffer.from(raw)]), { method: 'POST', headers: { 'x-razorpay-signature': signature, 'x-razorpay-event-id': id } });
      await hook(req, res);
      return res.code;
    };
    const rows = async (id: string) => (await admin.from('webhook_logs').select('id, processed').eq('provider_event_id', `razorpay:${id}`)).data ?? [];
    const id = `evt-${tag}`;
    expect(await call(id, 'forged')).toBe(400);
    expect(await rows(id)).toEqual([]);
    expect(await call(id, createHmac('sha256', 'test-webhook-secret').update(raw).digest('hex'))).toBe(200);
    expect(await rows(id)).toMatchObject([{ processed: true }]);
    await admin.from('webhook_logs').delete().eq('provider_event_id', `razorpay:${id}`);

    const { default: paypal } = await import('../../api/paypal/webhook');
    const res = fakeRes();
    await paypal({ method: 'POST', headers: {}, body: { id: `pp-${tag}`, event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: { custom_id: a.companyId } } }, res);
    expect(res.code).toBe(400);
    expect((await admin.from('webhook_logs').select('id').eq('provider_event_id', `pp-${tag}`)).data).toEqual([]);
  });
});
