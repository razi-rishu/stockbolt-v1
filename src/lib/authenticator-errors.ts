/** phase216 — Supabase Auth's answers about authenticator codes, in the user's words. */
import type { TFunction } from 'i18next';

const KEYS: Record<string, string> = {
  mfa_verification_failed: 'wrong_code',
  mfa_challenge_expired: 'wrong_code',
  mfa_totp_enroll_not_enabled: 'not_available',
  mfa_totp_verify_not_enabled: 'not_available',
  mfa_factor_name_conflict: 'name_used',
  too_many_enrolled_mfa_factors: 'too_many',
  over_request_rate_limit: 'wait',
  insufficient_aal: 'sign_in_again',
  session_not_found: 'sign_in_again',
};

export function authenticatorError(t: TFunction, err: unknown): string {
  const code = err instanceof Error ? err.message : '';
  return t(`secondStep.errors.${KEYS[code] ?? 'other'}`);
}
