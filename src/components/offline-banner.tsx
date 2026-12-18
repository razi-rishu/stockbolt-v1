/**
 * Offline notice (UI states, 2026-12-18). Screens keep what they already
 * loaded (TanStack Query keeps its cache and waits); this bar says why
 * nothing new arrives and that saving needs a connection.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WifiOff } from 'lucide-react';
import { toast } from '@/store/toast';
import i18n from 'i18next';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    const on = () => { setOnline(true); toast.info(i18n.t('uiState.back_online')); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnline();
  if (online) return null;
  return (
    <div className="sb-offline" role="status" data-print-hide>
      <WifiOff size={16} aria-hidden="true" />
      <span><strong>{t('uiState.offline_title')}</strong> {t('uiState.offline_body')}</span>
    </div>
  );
}
