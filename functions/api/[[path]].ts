/**
 * Cloudflare Pages Functions entry for /api/* (2026-12-22). Every route runs
 * the unchanged Vercel handler in api/ through runNodeHandler, so moving
 * hosts changes no business code. A new file in api/ must be added here too
 * (tests/unit/cloudflare-routes.test.ts checks).
 */
import { runNodeHandler, type HandlerModule } from '../../api/_lib/fetch-adapter.js';

const ROUTES: Record<string, () => Promise<HandlerModule>> = {
  'einvoice/send': () => import('../../api/einvoice/send.js'),
  'einvoice/webhook': () => import('../../api/einvoice/webhook.js'),
  'paypal/cancel-subscription': () => import('../../api/paypal/cancel-subscription.js'),
  'paypal/create-subscription': () => import('../../api/paypal/create-subscription.js'),
  'paypal/webhook': () => import('../../api/paypal/webhook.js'),
  'razorpay/cancel-subscription': () => import('../../api/razorpay/cancel-subscription.js'),
  'razorpay/create-subscription': () => import('../../api/razorpay/create-subscription.js'),
  'razorpay/webhook': () => import('../../api/razorpay/webhook.js'),
  'zatca/onboard': () => import('../../api/zatca/onboard.js'),
  'zatca/retry': () => import('../../api/zatca/retry.js'),
  'zatca/send': () => import('../../api/zatca/send.js'),
};

interface PagesContext { request: Request; params: { path?: string | string[] } }

export async function onRequest({ request, params }: PagesContext): Promise<Response> {
  const path = ([] as string[]).concat(params.path ?? []).join('/');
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
