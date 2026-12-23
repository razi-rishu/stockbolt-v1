import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { AuthShell } from './auth-shell';
import { VerifyResult, signupMarketing } from './signup-sent';

/**
 * The page the sign-up email's button opens (emailRedirectTo = /verify-email).
 *
 * Until 2026-12-23 it always said "Email verified", even when Supabase sent the
 * user here with an expired or already-used link. Now it reads what Supabase
 * put in the address:
 *  - an error (otp_expired, access_denied …) → "This link has expired" and a
 *    box to send a new one;
 *  - a session (supabase-js signs the user in from the link) → "You're all
 *    set" and a button into the business setup;
 *  - neither (the link was opened in another browser or app) → the email is
 *    confirmed, so ask them to sign in.
 */
type State = 'checking' | 'ok' | 'signed_out' | 'expired';

function linkError(): boolean {
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return Boolean(search.get('error') || search.get('error_code') || hash.get('error') || hash.get('error_code'));
}

export default function EmailVerificationPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [state, setState] = useState<State>(() => (linkError() ? 'expired' : 'checking'));

  useEffect(() => {
    if (state !== 'checking') return;
    let done = false;
    const adapter = getAdapter();
    // The session from the link can land a moment after the page opens.
    const stop = adapter.auth.onAuthStateChange((event, user_id) => {
      if (!done && event === 'SIGNED_IN' && user_id) { done = true; setState('ok'); }
    });
    adapter.auth.getSession()
      .then((s) => { if (!done && s) { done = true; setState('ok'); } })
      .catch((e) => console.warn('[verify-email] session check', e));
    const timer = window.setTimeout(() => { if (!done) { done = true; setState('signed_out'); } }, 2500);
    return () => { stop(); window.clearTimeout(timer); };
  }, [state]);

  return (
    <AuthShell
      marketing={signupMarketing(t)}
      topQuestion={t('auth.register.have_account')}
      topLinkLabel={t('auth.register.signin_link')}
      topLinkTo="/login"
    >
      {state === 'checking' ? (
        <p className="text-center text-sm text-ink-secondary" role="status">{t('auth.verification.checking')}</p>
      ) : (
        <VerifyResult
          state={state}
          // /dashboard sends a company-less user on to the business setup.
          onContinue={() => navigate(state === 'ok' ? '/dashboard' : '/login', { replace: true })}
        />
      )}
    </AuthShell>
  );
}
