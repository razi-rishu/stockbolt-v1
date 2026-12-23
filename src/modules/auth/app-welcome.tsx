import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageToggle } from '@/components/language-toggle';
import { LegalLink } from '@/components/legal-link';
import { BrandTile } from '@/components/brand-logo';
import { useAuthStore } from '@/store/auth';
import { isAppShell } from '@/lib/platform';
import { IconChart, IconCloud, IconShield } from './auth-shell';

/**
 * The phone app's first screen for someone not signed in (2026-12-23): the
 * logo, one line about StockBolt and two buttons, Sign in and Create account.
 * It replaces opening straight on the Sign in form. The website keeps its
 * landing page, so anywhere else this sends you to `/`.
 *
 * It is the app's own screen, so it wears the app's black and warm grey
 * (`.sb-mono`) and follows light and dark mode, like the phone lock screen.
 */

const btn = 'flex h-12 w-full items-center justify-center rounded-pill text-[15px] font-semibold transition-colors';

export default function AppWelcome() {
  const { t } = useTranslation();
  const user_id = useAuthStore((s) => s.user_id);
  if (user_id) return <Navigate to="/dashboard" replace />;
  if (!isAppShell()) return <Navigate to="/" replace />;

  const points = [
    { icon: <IconChart className="h-5 w-5" />, text: t('appWelcome.point_sales') },
    { icon: <IconCloud className="h-5 w-5" />, text: t('appWelcome.point_sync') },
    { icon: <IconShield className="h-5 w-5" />, text: t('appWelcome.point_safe') },
  ];

  return (
    <div
      className="flex min-h-screen flex-col bg-surface-page px-6 text-ink-primary"
      style={{
        paddingTop: 'max(env(safe-area-inset-top), 16px)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 20px)',
      }}
    >
      <div className="flex justify-end">
        <LanguageToggle />
      </div>

      <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center">
        <span className="inline-flex items-center gap-3 self-start" dir="ltr">
          <BrandTile size={48} tone="ink" />
          <span className="text-[20px] font-semibold leading-none">STOCKBOLT</span>
        </span>

        <h1 className="mt-8 text-[28px] font-semibold leading-tight">{t('appWelcome.title')}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary">{t('appWelcome.line')}</p>

        <ul className="mt-8 flex flex-col gap-4">
          {points.map((p) => (
            <li key={p.text} className="flex items-center gap-3">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-ink-primary"
                style={{ background: 'var(--sb-primary-light)' }}
                aria-hidden="true"
              >
                {p.icon}
              </span>
              <span className="text-[14px]">{p.text}</span>
            </li>
          ))}
        </ul>
      </main>

      <div className="mx-auto flex w-full max-w-[400px] flex-col gap-3">
        <Link to="/login" className={`${btn} bg-[var(--sb-action-bg)] text-[var(--sb-action-text)] hover:bg-[var(--sb-action-bg-hover)]`}>
          {t('appWelcome.sign_in')}
        </Link>
        <Link to="/register" className={`${btn} border border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle`}>
          {t('appWelcome.create')}
        </Link>
        <p className="mt-2 flex justify-center gap-4 text-[12.5px] text-ink-secondary">
          <LegalLink to="/terms" className="underline">{t('legal.terms')}</LegalLink>
          <LegalLink to="/privacy" className="underline">{t('legal.privacy')}</LegalLink>
        </p>
      </div>
    </div>
  );
}
