/**
 * Website review card (2026-12-18): "Enjoying StockBolt?" with a link to
 * StockBolt's Google review page. Shown by the good-moment rule in
 * src/lib/app-review.ts; "Not now" waits 60 days, writing a review stops it
 * for good. The Android app uses Google Play's own card instead.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Star, X } from 'lucide-react';
import { isNative } from '@/lib/platform';
import { openGoogleReview, useReviewCard } from '@/lib/app-review';

export function ReviewCard() {
  const { t } = useTranslation();
  const open = useReviewCard((s) => s.open);
  const setOpen = useReviewCard((s) => s.set);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, setOpen]);
  if (!open || isNative()) return null;
  return (
    <section className="sb-review-card" role="dialog" aria-labelledby="sb-review-title" data-print-hide>
      <button type="button" className="sb-review-close" onClick={() => setOpen(false)} aria-label={t('common.close')}>
        <X size={16} aria-hidden="true" />
      </button>
      <div className="sb-review-stars" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => <Star key={i} size={18} />)}
      </div>
      <h2 id="sb-review-title" className="sb-review-title">{t('appReview.card_title')}</h2>
      <p className="sb-review-body">{t('appReview.card_body')}</p>
      <div className="sb-review-actions">
        <button type="button" className="sb-review-later" onClick={() => setOpen(false)}>{t('appReview.not_now')}</button>
        <button type="button" className="sb-review-go" onClick={() => { openGoogleReview(); setOpen(false); }}>
          {t('appReview.write_review')}
        </button>
      </div>
    </section>
  );
}
