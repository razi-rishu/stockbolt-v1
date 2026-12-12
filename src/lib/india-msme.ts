/**
 * India MSME helpers (phase201, queue item 12a).
 *
 * A buyer must pay a micro or small enterprise within 15 days, or within the
 * agreed term when there is a written agreement, never more than 45 days
 * (MSMED Act s.15). Paid later, the purchase is deducted only in the year it
 * is paid (Income-tax Act 1961 s.43B(h) = Income-tax Act 2025 s.37(2)(g)).
 * The same limit is worked out in the database by msme_payment_report.
 */

/** Udyam registration number, e.g. UDYAM-KL-07-0012345 (same rule as contacts_udyam_number_chk). */
export const UDYAM_PATTERN = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/;

/** Upper-case and drop spaces, so " udyam-kl-07-0012345 " is accepted. */
export function cleanUdyamNumber(v: string): string {
  return v.replace(/\s/g, '').toUpperCase();
}

export function isUdyamNumber(v: string | null | undefined): boolean {
  return UDYAM_PATTERN.test(cleanUdyamNumber(v ?? ''));
}

/** Days allowed to pay: the supplier's payment terms capped at 45; 15 when there are none. */
export function msmeLimitDays(payment_terms_days: number | null | undefined): number {
  const terms = Number(payment_terms_days ?? 0);
  return terms > 0 ? Math.min(terms, 45) : 15;
}

/** Only micro and small enterprises are covered by the payment rule. */
export function isMsmeCovered(category: string | null | undefined): boolean {
  return category === 'micro' || category === 'small';
}
