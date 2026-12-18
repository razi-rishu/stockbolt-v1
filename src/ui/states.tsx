/**
 * Shared screen states (2026-12-18): what a list shows while it loads, when
 * it is empty, and when loading failed. One look everywhere.
 *
 * - <LoadingSkeleton>: grey shapes in the layout of the rows to come.
 * - <EmptyState>: says what to do next, with the page's own button.
 * - <ErrorState>: what went wrong, how to fix it, and Try again.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Inbox, RotateCw } from 'lucide-react';
import { friendlyError } from '@/lib/error-message';

export function LoadingSkeleton({ rows = 6 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div className="sb-card sb-skel" aria-busy="true" aria-live="polite">
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sb-skel-row" aria-hidden="true">
          <span className="sb-skel-line" style={{ width: `${38 + ((i * 17) % 30)}%` }} />
          <span className="sb-skel-line is-end" style={{ width: `${14 + ((i * 7) % 10)}%` }} />
          <span className="sb-skel-line is-sub" style={{ width: `${24 + ((i * 11) % 20)}%` }} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="sb-card sb-state">
      <Inbox size={28} aria-hidden="true" className="sb-state-icon" />
      <p className="sb-state-title">{title}</p>
      {hint && <p className="sb-state-hint">{hint}</p>}
      {action && <div className="sb-state-action">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const f = friendlyError(error);
  return (
    <div className="sb-card sb-state is-error" role="alert">
      <AlertCircle size={28} aria-hidden="true" className="sb-state-icon" />
      <p className="sb-state-title">{t(f.what)}</p>
      <p className="sb-state-hint">{t(f.fix)}</p>
      {f.detail && <p className="sb-state-detail">{f.detail}</p>}
      {onRetry && (
        <div className="sb-state-action">
          <button type="button" className="sb-secondary-btn" onClick={onRetry}>
            <RotateCw size={16} aria-hidden="true" /> {t('uiState.try_again')}
          </button>
        </div>
      )}
    </div>
  );
}
