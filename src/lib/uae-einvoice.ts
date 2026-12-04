/**
 * UAE e-invoicing (PINT AE) reference data and small pure helpers — E1,
 * phase172. No React, no data access.
 *
 * Values follow OpenPeppol PINT AE Billing 1.0.4 where it publishes them
 * (BTAE-02 transaction flags, AE-Exempt reasons, scheme 0235). The emirate
 * codes are ISO 3166-2:AE and the credit-note reason is StockBolt's own
 * credit_notes.reason; both are mapped to the official codes once confirmed (see
 * docs/E1_UAE_EINVOICE_FIELD_MAP_2026-12-04.md §5).
 */

export const EMIRATE_CODES = ['AE-AZ', 'AE-DU', 'AE-SH', 'AE-AJ', 'AE-UQ', 'AE-RK', 'AE-FU'] as const;
export type EmirateCode = typeof EMIRATE_CODES[number];
export function isEmirateCode(v: unknown): v is EmirateCode {
  return typeof v === 'string' && (EMIRATE_CODES as readonly string[]).includes(v);
}

export const REGISTRATION_TYPES = ['trade_license', 'emirates_id', 'passport', 'other'] as const;
export type RegistrationType = typeof REGISTRATION_TYPES[number];

/** AE-Exempt — reason a supply is VAT-exempt (needed when the category is E). */
export const EXEMPTION_REASONS = ['DL8.46.1', 'DL8.46.2', 'DL8.46.3', 'DL8.46.4'] as const;
export type ExemptionReason = typeof EXEMPTION_REASONS[number];

/**
 * A credit note's own reason (credit_notes.reason: return, rebate,
 * price_correction, damage, bad_debt) as written to PINT AE BTAE-03. The
 * official code values are mapped here once confirmed; until then the
 * StockBolt reason is sent as is.
 */
export function creditNoteReasonCode(reason: string | null | undefined): string {
  return reason && reason.trim() ? reason : 'return';
}

/**
 * BTAE-02 positions (1-based in the spec, 0-based here). Export (position 8)
 * is not stored as a flag the user ticks: it follows `invoices.is_export`.
 */
export const TRANSACTION_FLAGS = [
  'free_zone', 'deemed_supply', 'margin_scheme', 'summary_invoice',
  'continuous_supply', 'agent_billing', 'ecommerce', 'export',
] as const;
export type TransactionFlag = typeof TRANSACTION_FLAGS[number];
export const EMPTY_FLAGS = '00000000';

export function normaliseFlags(flags: string | null | undefined): string {
  return typeof flags === 'string' && /^[01]{8}$/.test(flags) ? flags : EMPTY_FLAGS;
}

export function hasFlag(flags: string | null | undefined, flag: TransactionFlag): boolean {
  return normaliseFlags(flags)[TRANSACTION_FLAGS.indexOf(flag)] === '1';
}

export function setFlag(flags: string | null | undefined, flag: TransactionFlag, on: boolean): string {
  const f = normaliseFlags(flags).split('');
  f[TRANSACTION_FLAGS.indexOf(flag)] = on ? '1' : '0';
  return f.join('');
}

/** The BTAE-02 value written to the file: stored flags, with export from is_export. */
export function effectiveFlags(flags: string | null | undefined, is_export: boolean | null | undefined): string {
  return setFlag(flags, 'export', !!is_export);
}

/** Peppol participant id with scheme 0235 (UAE TIN): digits only, 10 to 15. */
export function isPeppolEndpointId(v: string | null | undefined): boolean {
  return typeof v === 'string' && /^[0-9]{10,15}$/.test(v);
}

/** Strips spaces and dashes people type; keeps an empty value empty. */
export function cleanPeppolEndpointId(v: string | null | undefined): string {
  return (v ?? '').replace(/[\s-]/g, '');
}
