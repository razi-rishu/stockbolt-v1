/**
 * Every server program, by its address under /api/ (2026-12-22). The
 * Cloudflare Worker (api/_worker.ts) runs them; a new file in api/ must be
 * added here too (tests/unit/cloudflare-routes.test.ts checks).
 */
import type { HandlerModule } from './fetch-adapter.js';

export const ROUTES: Record<string, () => Promise<HandlerModule>> = {
  'einvoice/send': () => import('../einvoice/send.js'),
  'einvoice/webhook': () => import('../einvoice/webhook.js'),
  'paypal/cancel-subscription': () => import('../paypal/cancel-subscription.js'),
  'paypal/create-subscription': () => import('../paypal/create-subscription.js'),
  'paypal/webhook': () => import('../paypal/webhook.js'),
  'razorpay/cancel-subscription': () => import('../razorpay/cancel-subscription.js'),
  'razorpay/create-subscription': () => import('../razorpay/create-subscription.js'),
  'razorpay/webhook': () => import('../razorpay/webhook.js'),
  'zatca/onboard': () => import('../zatca/onboard.js'),
  'zatca/retry': () => import('../zatca/retry.js'),
  'zatca/send': () => import('../zatca/send.js'),
};
