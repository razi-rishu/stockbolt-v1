/**
 * "Rate StockBolt" in the app's Menu (2026-12-18): opens StockBolt's page in
 * the Play Store, so anyone can leave a review whenever they like, not only
 * when the app asks. Android app only.
 */
import { useTranslation } from 'react-i18next';
import { ChevronRight, Star } from 'lucide-react';
import { openStoreReview } from '@/lib/app-review';
import { toast } from '@/store/toast';

export function RateAppRow() {
  const { t } = useTranslation();
  const open = () => {
    openStoreReview().catch((e: unknown) => {
      console.warn('[app-review] could not open the store', e);
      toast.error(t('appReview.open_failed'));
    });
  };
  return (
    <button type="button" onClick={open} className="flex w-full items-center gap-3 px-1 text-start">
      <Star size={18} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink-primary">{t('appReview.rate_title')}</span>
        <span className="block text-xs text-ink-tertiary">{t('appReview.rate_hint')}</span>
      </span>
      <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />
    </button>
  );
}
