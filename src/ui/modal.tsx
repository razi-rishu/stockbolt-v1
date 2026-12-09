import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useBackHandler } from '@/navigation/use-back-handler';

/**
 * The app's one window component.
 *
 * F1 (2026-12-09, Rashid: "need a full screen for every window"): a window
 * opens FULL SCREEN by default — a page of its own with a title bar, the form
 * centred in a card, room to work. Short yes/no confirmations (void, delete,
 * reverse, reopen, "are you sure?") pass size="dialog" and stay a small box
 * over the page, so a one-line question never takes the whole screen.
 *
 * `width` keeps its meaning: the box width for a dialog, the content width
 * inside a full-screen window.
 */
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: 'sm' | 'md' | 'lg' | 'xl';
  /** 'screen' (default): full-screen window. 'dialog': small confirmation box. */
  size?: 'screen' | 'dialog';
}

const dialogWidths = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
};

// Full screen: the form stays a readable width instead of stretching edge to edge.
const screenWidths = {
  sm: 'max-w-2xl',
  md: 'max-w-3xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
};

function CloseIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path strokeLinecap="round" d="M3 3l10 10M13 3 3 13" />
    </svg>
  );
}

export function Modal({ open, onClose, title, children, width = 'md', size = 'screen' }: ModalProps) {
  const { t } = useTranslation();
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);
  useBackHandler(open, onClose);

  // The page behind a full-screen window must not scroll with it.
  useEffect(() => {
    if (!open || size !== 'screen') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open, size]);

  if (!open) return null;

  if (size === 'dialog') {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Backdrop */}
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

        {/* Panel */}
        <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-modal-size="dialog"
          className={`relative w-full ${dialogWidths[width]} rounded-card bg-surface-card shadow-elevated flex flex-col max-h-[90vh]`}>
          <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4 shrink-0">
            <h2 id={titleId} className="text-base font-semibold text-ink-primary">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t('common.close')}
              className="flex h-8 w-8 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-surface-muted hover:text-ink-primary">
              <CloseIcon />
            </button>
          </div>
          <div className="overflow-y-auto px-6 py-5 flex-1">
            {children}
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-modal-size="screen"
      className="fixed inset-0 z-50 flex flex-col bg-surface-page">
      {/* Title bar — clears the phone's status bar in the Android app. */}
      <div className="flex shrink-0 items-center gap-3 border-b border-border-subtle bg-surface-card px-4 sm:px-6"
        style={{ paddingTop: 'env(safe-area-inset-top)', minHeight: 56 }}>
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold text-ink-primary">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t('common.close')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-surface-muted hover:text-ink-primary">
          <CloseIcon />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className={`mx-auto w-full ${screenWidths[width]} px-3 py-4 sm:px-6 sm:py-6`}>
          <div className="rounded-card border border-border-subtle bg-surface-card shadow-card px-4 py-5 sm:px-6">
            {children}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
