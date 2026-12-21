/**
 * phase205–211 — the database refuses unsafe changes with a short code and a
 * plain English sentence, e.g. "settle: INV-1002 has REC-1002 applied to it.
 * Void or reopen those first." This turns that into what the user reads:
 * the sentence itself in English (it names the documents involved), or the
 * translated sentence for the code in any other language.
 */
import i18next from 'i18next';
import { rawMessage } from './plain-error';

export const REFUSAL_CODES = [
  'posted_doc', 'settle', 'bill_dup', 'total_lines', 'journal', 'period_lock', 'edit_conflict', 'tax_return', 'second_step', 'credit_limit', 'stock_gone', 'sales_order', 'billing_admin',
  'part_sku', 'part_brand', 'brand_code', 'part_number', 'part_dup', 'part_same',
] as const;
export type RefusalCode = (typeof REFUSAL_CODES)[number];

const PATTERN = new RegExp(`(?:^|:\\s)(${REFUSAL_CODES.join('|')}):\\s+(.+)$`, 's');

/** The code and sentence inside a raw error, or null when it is not one of ours. */
export function parseRefusal(raw: string): { code: RefusalCode; sentence: string } | null {
  const m = PATTERN.exec(raw ?? '');
  if (!m) return null;
  return { code: m[1] as RefusalCode, sentence: m[2]!.trim() };
}

/** The database wants the authenticator code first (phase216). */
export const isSecondStepError = (e: unknown): boolean => parseRefusal(rawMessage(e))?.code === 'second_step';

/** The message to show instead of `raw`, or null to keep `raw`. */
export function serverRefusalMessage(raw: string): string | null {
  const r = parseRefusal(raw);
  if (!r) return null;
  const lang = (i18next.language || 'en').toLowerCase();
  if (lang.startsWith('en')) return r.sentence.charAt(0).toUpperCase() + r.sentence.slice(1);
  return i18next.t(`serverRefusal.${r.code}`, { defaultValue: r.sentence });
}
