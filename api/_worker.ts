/**
 * The Cloudflare Worker (2026-12-22): /api/* runs the unchanged Vercel
 * handlers through runNodeHandler; everything else is the website from
 * dist/ (wrangler.toml [assets], with public/_headers and the
 * single-page-app fallback). Vercel ignores this file: its name starts
 * with an underscore.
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
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) return api(request, pathname.slice('/api/'.length).replace(/\/+$/, ''));
    return env.ASSETS.fetch(request);
  },
};
