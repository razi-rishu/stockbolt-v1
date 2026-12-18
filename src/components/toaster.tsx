/**
 * The message bar (UI states, 2026-12-18): success after a save, problems
 * loading, back online. Sits above the phone app's bottom tabs.
 */
import { useTranslation } from 'react-i18next';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useToastStore } from '@/store/toast';

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info } as const;

export function Toaster() {
  const { t } = useTranslation();
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="sb-toaster" aria-live="polite" role="status" data-print-hide>
      {toasts.map((x) => {
        const Icon = ICON[x.kind];
        return (
          <div key={x.id} className={`sb-toast is-${x.kind}`} role={x.kind === 'error' ? 'alert' : undefined}>
            <Icon size={18} aria-hidden="true" className="sb-toast-icon" />
            <div className="sb-toast-body">
              <p className="sb-toast-text">{x.text}</p>
              {x.detail && <p className="sb-toast-detail">{x.detail}</p>}
            </div>
            <button type="button" className="sb-toast-close" onClick={() => dismiss(x.id)} aria-label={t('common.close')}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
