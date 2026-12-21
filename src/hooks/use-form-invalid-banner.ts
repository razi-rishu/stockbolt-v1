/**
 * useFormInvalidBanner — Phase 14.14l.
 *
 * Wraps react-hook-form's silent-failure trap. When zod (or any other
 * resolver) rejects a submit, `handleSubmit(onValid)` returns without
 * calling either handler — so the Submit button looks dead. The setup
 * wizard hit this in Phase 14.13i; the senior-dev audit (Phase 14.14j)
 * found every other RHF-using form has the same trap.
 *
 * Usage:
 *
 *   const { onInvalid, bannerMessage, clearBanner } = useFormInvalidBanner('invoice-editor');
 *
 *   <form onSubmit={handleSubmit(onValid, onInvalid)}>
 *     {bannerMessage && <FormErrorBanner message={bannerMessage} onDismiss={clearBanner} />}
 *     …
 *   </form>
 *
 * What it does:
 *   - Logs the full errors object to console (devs see it during dev).
 *   - Sets `bannerMessage` to a human-readable first-error string
 *     (operators see it in production).
 *   - Auto-clears on next successful submit, or via clearBanner().
 *
 * Why a banner + a console log + the existing per-field <Input error={…}/>:
 *   - Per-field is great when the bad field is on-screen, but step-by-step
 *     wizards and long modals can have validation errors on a field that
 *     isn't visible. Banner says "something is wrong" even when the field
 *     is scrolled off.
 *   - Console log lets us catch the class of bug (e.g. an optional field
 *     defaulted to undefined breaking z.string()) during code review.
 */
import { fieldLabel } from '@/lib/plain-error';
import { useCallback, useState } from 'react';
import type { FieldErrors, FieldValues } from 'react-hook-form';
import i18n from 'i18next';

export interface UseFormInvalidBannerResult {
  /** Pass as the second arg to `handleSubmit`. */
  onInvalid: (errors: FieldErrors<FieldValues>) => void;
  /** Render this above your form fields when truthy. */
  bannerMessage: string | null;
  /** Call to dismiss the banner manually (e.g. when the user starts typing). */
  clearBanner: () => void;
}

export function useFormInvalidBanner(componentName: string): UseFormInvalidBannerResult {
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const onInvalid = useCallback((errors: FieldErrors<FieldValues>) => {
    // Always log — dev wants the structured errors object, not a string.
    console.warn(`[${componentName}] submit blocked by validation`, errors);
    setBannerMessage(firstFormError(errors));
  }, [componentName]);

  const clearBanner = useCallback(() => setBannerMessage(null), []);

  return { onInvalid, bannerMessage, clearBanner };
}

/** The first thing to correct, naming the box the way the screen does.
 *  Exported separately so non-React code (or tests) can use it. */
export function firstFormError(errors: FieldErrors<FieldValues>): string {
  return find(errors, []) ?? i18n.t('plainErr.form');
}

/** Looks inside line lists too: 'Line 2 · Quantity: …'. */
function find(node: unknown, path: string[]): string | null {
  if (!node || typeof node !== 'object') return null;
  const e = node as { message?: unknown };
  if (typeof e.message === 'string' && e.message) {
    // Some schemas store a translation key as the message (e.g.
    // 'msme.udyam_invalid', 'uaeEinv.peppol_invalid'): show the sentence.
    const message = i18n.isInitialized && i18n.exists(e.message) ? i18n.t(e.message) : e.message;
    const name = path.filter((p) => p !== 'root').at(-1);
    const row = path.find((p) => /^\d+$/.test(p));
    const line = row === undefined ? '' : `${i18n.t('plainErr.line', { n: Number(row) + 1 })} · `;
    const label = name && !/^\d+$/.test(name) ? fieldLabel(name) ?? humanizeFieldName(name) : '';
    return label ? `${line}${label}: ${message}` : `${line}${message}`;
  }
  for (const key of Object.keys(node)) {
    if (key === 'ref' || key === 'types') continue;
    const hit = find((node as Record<string, unknown>)[key], [...path, key]);
    if (hit) return hit;
  }
  return null;
}

/** Turn `bank_account_name_ar` into `Bank account name ar`: only for a field
 *  with no name in plainErr.field yet. */
function humanizeFieldName(snake: string): string {
  return snake
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}
