import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { getAdapter } from '@/data/index';
import { errorText } from '@/lib/plain-error';
import { IconBolt, IconChart, IconShield, type AuthMarketing } from './auth-shell';

/**
 * The screens around sign-up confirmation (2026-12-23):
 *  - SignupSentPanel: right after "Create account" — where the email went,
 *    what to do next, open-your-inbox shortcuts and a resend button.
 *  - VerifyResult: the page the email's button opens — success, or a clear
 *    "this link has expired" with a way to get a new one.
 * Both sit inside AuthShell, so they match the sign-up page on the website
 * (teal) and in the Android app (black) through the --auth-* tokens.
 */

/** The left panel text of the sign-up pages. */
export function signupMarketing(t: TFunction): AuthMarketing {
  return {
    line1: t('landing.auth.line1'),
    line2_pre: t('landing.auth.line2_pre'),
    line2_accent: t('landing.auth.line2_accent'),
    line2_post: t('landing.auth.line2_post'),
    subtitle: t('landing.auth.register_sub'),
    features: [
      { icon: <IconBolt />, title: t('landing.auth.f1_title'), caption: t('landing.auth.f1_caption') },
      { icon: <IconShield />, title: t('landing.auth.f2_title'), caption: t('landing.auth.f2_caption') },
      { icon: <IconChart />, title: t('landing.auth.f3_title'), caption: t('landing.auth.f3_caption') },
    ],
  };
}

/** Webmail inboxes we can open straight away, by the address's domain. */
const INBOXES: Array<{ match: RegExp; label: string; url: string }> = [
  { match: /@(gmail|googlemail)\.com$/i, label: 'Gmail', url: 'https://mail.google.com/mail/u/0/#search/from%3Astockbolt+OR+confirm' },
  { match: /@(outlook|hotmail|live|msn)\.[a-z.]+$/i, label: 'Outlook', url: 'https://outlook.live.com/mail/0/' },
  { match: /@(yahoo|ymail)\.[a-z.]+$/i, label: 'Yahoo Mail', url: 'https://mail.yahoo.com/' },
  { match: /@(icloud|me|mac)\.com$/i, label: 'iCloud Mail', url: 'https://www.icloud.com/mail' },
];

const RESEND_WAIT_S = 60;

function StatusIcon({ tone, children }: { tone: 'ok' | 'mail' | 'warn'; children: ReactNode }) {
  const ring = tone === 'ok' ? 'bg-[var(--st-success-bg)] text-[var(--st-success-text)]'
    : tone === 'warn' ? 'bg-[var(--st-warn-bg)] text-[var(--st-warn-text)]'
    : 'bg-[var(--sb-primary-light)] text-ink-primary';
  return (
    <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-[20px] ${ring}`} aria-hidden="true">
      {children}
    </div>
  );
}

const MailGlyph = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-8 w-8">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.5 7.5l8.5 6 8.5-6" />
  </svg>
);
const CheckGlyph = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-8 w-8">
    <circle cx="12" cy="12" r="9" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12.5l2.6 2.6L16.2 9.4" />
  </svg>
);
const ClockGlyph = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-8 w-8">
    <circle cx="12" cy="12" r="9" />
    <path strokeLinecap="round" d="M12 7.5V12l3 2" />
  </svg>
);

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="mt-6 flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface-subtle p-4 text-start">
      {items.map((s, i) => (
        <li key={s} className="flex items-start gap-3 text-sm text-ink-secondary">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--auth-fill)] text-xs font-semibold text-[var(--auth-on-fill)]">
            {i + 1}
          </span>
          <span className="pt-0.5">{s}</span>
        </li>
      ))}
    </ol>
  );
}

const primaryBtn = 'flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--auth-fill)] text-sm font-semibold text-[var(--auth-on-fill)] shadow-card transition-colors hover:bg-[var(--auth-fill-hover)] disabled:pointer-events-none disabled:opacity-60';
const secondaryBtn = 'flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface-card text-sm font-semibold text-ink-primary transition-colors hover:bg-surface-subtle disabled:pointer-events-none disabled:opacity-60';

/** Resend with a one-minute wait between tries (Supabase limits how often it sends). */
function useResend(email: string, startWaiting: boolean) {
  const [wait, setWait] = useState(startWaiting ? RESEND_WAIT_S : 0);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);
  async function resend() {
    setBusy(true);
    setError('');
    setSent(false);
    try {
      await getAdapter().auth.resendSignupEmail(email.trim());
      setSent(true);
      setWait(RESEND_WAIT_S);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { wait, busy, sent, error, resend };
}

function ResendNote({ sent, error }: { sent: boolean; error: string }) {
  const { t } = useTranslation();
  if (error) return <p role="alert" className="mt-3 text-center text-sm text-[var(--sb-danger)]">{error}</p>;
  if (sent) return <p role="status" className="mt-3 text-center text-sm text-[var(--st-success-text)]">{t('auth.signup_sent.resent')}</p>;
  return null;
}

/** Shown in place of the sign-up form once the account is created. */
export function SignupSentPanel({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  const { t } = useTranslation();
  const inbox = INBOXES.find((b) => b.match.test(email));
  const r = useResend(email, true);

  return (
    <div className="text-center" data-testid="signup-sent">
      <StatusIcon tone="mail"><MailGlyph /></StatusIcon>
      <p className="mt-5 text-sm font-medium text-[var(--st-success-text)]">{t('auth.signup_sent.eyebrow')}</p>
      <h2 className="mt-1 text-[26px] font-semibold tracking-tight text-ink-primary">{t('auth.signup_sent.title')}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{t('auth.signup_sent.body')}</p>
      <p className="mt-2 break-all text-[15px] font-semibold text-ink-primary" dir="ltr">{email}</p>

      <Steps items={[t('auth.signup_sent.step1'), t('auth.signup_sent.step2'), t('auth.signup_sent.step3')]} />

      <div className="mt-6 flex flex-col gap-3">
        {inbox && (
          <a href={inbox.url} target="_blank" rel="noopener noreferrer" className={primaryBtn}>
            {t('auth.signup_sent.open_inbox', { name: inbox.label })}
          </a>
        )}
        <button type="button" onClick={r.resend} disabled={r.busy || r.wait > 0} className={inbox ? secondaryBtn : primaryBtn}>
          {r.wait > 0 ? t('auth.signup_sent.resend_in', { s: r.wait }) : t('auth.signup_sent.resend')}
        </button>
      </div>
      <ResendNote sent={r.sent} error={r.error} />

      <p className="mt-5 text-[13px] leading-relaxed text-ink-tertiary">{t('auth.signup_sent.spam_tip')}</p>
      <p className="mt-3 text-sm text-ink-secondary">
        {t('auth.signup_sent.wrong_email')}{' '}
        <button type="button" onClick={onChangeEmail} className="sb-auth-link font-semibold hover:underline">
          {t('auth.signup_sent.change_email')}
        </button>
      </p>
    </div>
  );
}

/** What the confirmation link's page shows. */
export function VerifyResult({ state, onContinue }: { state: 'ok' | 'signed_out' | 'expired'; onContinue: () => void }) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const r = useResend(email, false);

  if (state === 'expired') {
    return (
      <div className="text-center" data-testid="verify-expired">
        <StatusIcon tone="warn"><ClockGlyph /></StatusIcon>
        <h2 className="mt-5 text-[26px] font-semibold tracking-tight text-ink-primary">{t('auth.verification.expired_title')}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{t('auth.verification.expired_body')}</p>
        <form
          className="mt-6 flex flex-col gap-3 text-start"
          onSubmit={(e) => { e.preventDefault(); if (email.trim()) void r.resend(); }}
        >
          <label htmlFor="verify-email-input" className="text-sm font-medium text-ink-primary">{t('auth.email')}</label>
          <input
            id="verify-email-input"
            type="email"
            required
            autoComplete="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11 rounded-xl border border-border-subtle bg-surface-card px-4 text-sm text-ink-primary outline-none focus:border-[var(--auth-ring)] focus:ring-2 focus:ring-[var(--auth-ring)]/25"
          />
          <button type="submit" disabled={r.busy || r.wait > 0} className={primaryBtn}>
            {r.wait > 0 ? t('auth.signup_sent.resend_in', { s: r.wait }) : t('auth.verification.send_new')}
          </button>
        </form>
        <ResendNote sent={r.sent} error={r.error} />
        <p className="mt-5 text-sm text-ink-secondary">
          {t('auth.verification.already')}{' '}
          <Link to="/login" className="sb-auth-link font-semibold hover:underline">{t('auth.register.signin_link')}</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="text-center" data-testid="verify-ok">
      <StatusIcon tone="ok"><CheckGlyph /></StatusIcon>
      <p className="mt-5 text-sm font-medium text-[var(--st-success-text)]">{t('auth.verification.eyebrow')}</p>
      <h2 className="mt-1 text-[26px] font-semibold tracking-tight text-ink-primary">{t('auth.verification.title')}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
        {state === 'ok' ? t('auth.verification.description') : t('auth.verification.signin_body')}
      </p>
      {state === 'ok' && (
        <Steps items={[t('auth.verification.next1'), t('auth.verification.next2'), t('auth.verification.next3')]} />
      )}
      <button type="button" onClick={onContinue} className={`${primaryBtn} mt-6`}>
        {state === 'ok' ? t('auth.verification.continue') : t('auth.register.signin_link')}
      </button>
    </div>
  );
}
