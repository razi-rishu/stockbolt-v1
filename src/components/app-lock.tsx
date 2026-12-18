/**
 * Phone lock for the Android app (see src/lib/app-lock.ts).
 *
 * <AppLockGate>: covers the app until the phone unlocks it — on start, and on
 * return after more than 5 minutes away — and offers the lock once after
 * sign-in. <AppLockSwitch>: the on/off row in the app's Menu.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { App as CapApp } from '@capacitor/app';
import { Fingerprint } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { useAppLockStore } from '@/store/app-lock';
import { isNative } from '@/lib/platform';
import { askPhoneUnlock, phoneLockReady, shouldRelock, type UnlockResult } from '@/lib/app-lock';
import { BrandTile } from '@/components/brand-logo';

const btn = 'inline-flex min-h-[44px] items-center justify-center rounded-pill px-5 text-sm font-semibold';
const primary = `${btn} bg-[var(--sb-action-bg)] text-[var(--sb-action-text)]`;
const quiet = `${btn} text-ink-secondary`;

function useUnlock() {
  const { t } = useTranslation();
  return useCallback(
    () => askPhoneUnlock(t('appLock.prompt_title'), t('appLock.prompt_subtitle')),
    [t],
  );
}

/** Calls `onResume(awayMs)` when the app comes back to the front. */
function useResume(onResume: (hiddenAt: number | null) => void) {
  const hiddenAt = useRef<number | null>(null);
  const cb = useRef(onResume);
  cb.current = onResume;
  useEffect(() => {
    const change = (active: boolean) => {
      if (!active) { hiddenAt.current = Date.now(); return; }
      cb.current(hiddenAt.current);
      hiddenAt.current = null;
    };
    if (isNative()) {
      const h = CapApp.addListener('appStateChange', (s) => change(s.isActive));
      return () => { void h.then((x) => x.remove()); };
    }
    const vis = () => change(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, []);
}

export function AppLockGate({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useTranslation();
  const user_id = useAuthStore((s) => s.user_id);
  const on = useAppLockStore((s) => !!(user_id && s.on[user_id]));
  const offered = useAppLockStore((s) => !!(user_id && s.offered[user_id]));
  const setOn = useAppLockStore((s) => s.setOn);
  const markOffered = useAppLockStore((s) => s.markOffered);
  const unlockNow = useUnlock();

  // Locked from the first paint when the lock is on, so no data shows first.
  const [locked, setLocked] = useState(on);
  const [note, setNote] = useState<UnlockResult | null>(null);
  const [offer, setOffer] = useState(false);
  const asking = useRef(false);

  const tryUnlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      // The phone's screen lock was removed: nothing to check against.
      if (!(await phoneLockReady())) { setLocked(false); return; }
      const r = await unlockNow();
      setNote(r === 'ok' ? null : r);
      if (r === 'ok' || r === 'unavailable') setLocked(false);
    } finally {
      asking.current = false;
    }
  }, [unlockNow]);

  useEffect(() => { if (locked) void tryUnlock(); }, [locked, tryUnlock]);

  useResume((hiddenAt) => {
    if (on && shouldRelock(hiddenAt, Date.now())) { setNote(null); setLocked(true); }
  });

  // Offer it once, after sign-in, on a phone that has a lock.
  useEffect(() => {
    if (!user_id || on || offered || !isNative()) return;
    let live = true;
    void phoneLockReady().then((ok) => { if (live && ok) setOffer(true); });
    return () => { live = false; };
  }, [user_id, on, offered]);

  const accept = async () => {
    const r = await unlockNow();
    if (r === 'ok' && user_id) setOn(user_id, true);
    if (r === 'ok' || r === 'unavailable') { if (user_id) markOffered(user_id); setOffer(false); }
  };
  const decline = () => { if (user_id) markOffered(user_id); setOffer(false); };

  if (locked) {
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="app-lock-title"
        className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-5 bg-surface-page px-8 text-center"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <BrandTile size={56} tone="ink" />
        <div>
          <h1 id="app-lock-title" className="text-lg font-semibold text-ink-primary">{t('appLock.locked_title')}</h1>
          <p className="mt-1 text-sm text-ink-secondary">{t('appLock.locked_body')}</p>
          {note === 'locked_out' && <p className="mt-2 text-sm text-[var(--sb-danger)]">{t('appLock.locked_out')}</p>}
        </div>
        <button type="button" className={primary} onClick={() => void tryUnlock()}>
          <Fingerprint size={18} aria-hidden="true" className="me-2" />{t('appLock.unlock')}
        </button>
        <button type="button" className={quiet} onClick={onSignOut}>{t('appLock.sign_out')}</button>
      </div>
    );
  }

  if (offer) {
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="app-lock-offer"
        className="fixed inset-0 z-[200] flex items-end justify-center bg-black/40 p-3"
        style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>
        <div className="w-full max-w-md rounded-card border border-border-subtle bg-surface-card p-5 shadow-card">
          <Fingerprint size={28} aria-hidden="true" className="text-ink-primary" />
          <h2 id="app-lock-offer" className="mt-3 text-base font-semibold text-ink-primary">{t('appLock.offer_title')}</h2>
          <p className="mt-1 text-sm text-ink-secondary">{t('appLock.offer_body')}</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={quiet} onClick={decline}>{t('appLock.not_now')}</button>
            <button type="button" className={primary} onClick={() => void accept()}>{t('appLock.turn_on')}</button>
          </div>
        </div>
      </div>
    );
  }
  return null;
}

/** On/off row for the app's Menu. Changing it asks the phone first. */
export function AppLockSwitch() {
  const { t } = useTranslation();
  const user_id = useAuthStore((s) => s.user_id);
  const on = useAppLockStore((s) => !!(user_id && s.on[user_id]));
  const setOn = useAppLockStore((s) => s.setOn);
  const unlockNow = useUnlock();
  const [ready, setReady] = useState<boolean | null>(null);

  useEffect(() => { void phoneLockReady().then(setReady); }, []);

  const toggle = async () => {
    if (!user_id) return;
    // Both ways need the phone: someone holding an unlocked phone cannot switch it off.
    if ((await unlockNow()) === 'ok') setOn(user_id, !on);
  };

  return (
    <div className="flex items-center gap-3 px-1">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-primary">{t('appLock.switch_label')}</p>
        <p className="text-xs text-ink-tertiary">{ready === false ? t('appLock.no_phone_lock') : t('appLock.switch_hint')}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={t('appLock.switch_label')}
        disabled={!ready} onClick={() => void toggle()}
        className={`relative h-7 w-12 shrink-0 rounded-pill transition-colors disabled:opacity-50 ${on ? 'bg-[var(--sb-primary-fill)]' : 'bg-surface-muted border border-border-subtle'}`}>
        <span className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-pill bg-white shadow transition-[inset-inline-start] ${on ? 'start-[26px]' : 'start-[3px]'}`} />
      </button>
    </div>
  );
}
