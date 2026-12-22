/**
 * The Cloudflare Worker (2026-12-22): /api/* runs the (req, res) handlers in
 * api/ through runNodeHandler; everything else is the website from dist/
 * (wrangler.toml [assets], with public/_headers and the single-page-app
 * fallback). Nightly, it resends ZATCA invoices that failed to send.
 */
import { runNodeHandler } from './_lib/fetch-adapter.js';
import { ROUTES } from './_lib/routes.js';

interface Env { ASSETS: { fetch(request: Request): Promise<Response> } }

async function api(request: Request, path: string): Promise<Response> {
  const load = ROUTES[path];
  if (!load) return Response.json({ error: 'Not found' }, { status: 404 });
  try {
    return await runNodeHandler(await load(), request);
  } catch (e) {
    // The handlers answer their own errors; this is only for a crash.
    console.error('[api]', path, e);
    return Response.json({ error: 'Something went wrong on our side. Please try again.' }, { status: 500 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // www is the one address (canonical, sitemap, Supabase redirects). Pages
    // on the bare domain are redirected by a Cloudflare Redirect Rule before
    // they reach here; this covers /api on it.
    if (url.hostname === 'stockbolt.online') {
      url.hostname = 'www.stockbolt.online';
      return Response.redirect(url.toString(), 301);
    }
    const { pathname } = url;
    if (pathname.startsWith('/api/')) return api(request, pathname.slice('/api/'.length).replace(/\/+$/, ''));
    return env.ASSETS.fetch(request);
  },

  /** wrangler.toml [triggers]: the nightly ZATCA retry, with the same password check as a call from outside. */
  async scheduled(): Promise<void> {
    const res = await api(new Request('https://www.stockbolt.online/api/zatca/retry', {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ''}` },
    }), 'zatca/retry');
    console.log('[zatca retry]', res.status, await res.text());
  },
};
