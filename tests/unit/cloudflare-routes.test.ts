/**
 * The Cloudflare Worker runs the api/ handlers (2026-12-22): every api/ route
 * is wired, the site headers are there, and the adapter gives handlers what
 * a Node (req, res) server gave them.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { runNodeHandler } from '../../api/_lib/fetch-adapter';

const routes = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = `${dir}/${n}`;
  if (n.startsWith('_')) return [];   // _lib and _worker.ts are not routes
  if (statSync(p).isDirectory()) return routes(p);
  return p.endsWith('.ts') ? [p.slice('api/'.length, -3)] : [];
});

describe('Cloudflare wiring', () => {
  it('every api/ handler has a route', () => {
    const entry = readFileSync('api/_lib/routes.ts', 'utf8');
    for (const r of routes('api')) expect(entry, r).toContain(`'${r}': () => import('../${r}.js')`);
  });
  it('_headers keeps the security headers and the long cache on built files', () => {
    const h = readFileSync('public/_headers', 'utf8');
    for (const k of ['X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Strict-Transport-Security:', 'Permissions-Policy:', 'Referrer-Policy:', 'Content-Security-Policy:', 'Cache-Control: public, max-age=31536000, immutable'])
      expect(h).toContain(k);
  });
});

describe('runNodeHandler', () => {
  it('parses JSON, passes headers and query, returns status and headers', async () => {
    const res = await runNodeHandler({
      default: (req, res) => res.status(201).setHeader('X-Test', 'yes').json({ got: req.body, q: req.query.a, auth: req.headers.authorization, m: req.method }),
    }, new Request('https://x.test/api/a?a=1', { method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: '{"n":2}' }));
    expect(res.status).toBe(201);
    expect(res.headers.get('x-test')).toBe('yes');
    expect(await res.json()).toEqual({ got: { n: 2 }, q: '1', auth: 'Bearer t', m: 'POST' });
  });
  it('gives the exact raw bytes to a webhook that signs them', async () => {
    const raw = '{"event":"x","a":  1}';
    const sig = createHmac('sha256', 's').update(raw).digest('hex');
    const res = await runNodeHandler({
      config: { api: { bodyParser: false } },
      default: async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        const body = Buffer.concat(chunks).toString('utf8');
        res.status(200).json({ ok: createHmac('sha256', 's').update(body).digest('hex') === sig, parsed: req.body });
      },
    }, new Request('https://x.test/api/w', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw }));
    expect(await res.json()).toEqual({ ok: true });
  });
  it('answers 204 with no body, and only the first answer counts', async () => {
    const res = await runNodeHandler({ default: (_q, r) => { r.status(204).end(); r.status(500).json({ late: true }); } }, new Request('https://x.test/api/o', { method: 'OPTIONS' }));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });
});

describe('the Worker', () => {
  it('sends the bare domain to www, keeping the page and query', async () => {
    const worker = (await import('../../api/_worker')).default;
    const env = { ASSETS: { fetch: async () => new Response('site') } };
    const r = await worker.fetch(new Request('https://stockbolt.online/reports/by-location?x=1'), env);
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe('https://www.stockbolt.online/reports/by-location?x=1');
    expect(await (await worker.fetch(new Request('https://www.stockbolt.online/'), env)).text()).toBe('site');
  });
});
