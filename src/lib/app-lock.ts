/**
 * Phone lock for the Android app (2026-12-18).
 *
 * The user can choose to open StockBolt with the phone's own lock:
 * fingerprint, face, or the phone's PIN / pattern / password. The phone checks
 * it; StockBolt never sees or stores any of it. The Supabase session stays as
 * it is: this is a lock over a signed-in app, not a second way to sign in.
 *
 * Off by default; each user turns it on (offered once after sign-in, and a
 * switch in Menu). The app asks when it starts and when it comes back after
 * more than LOCK_AFTER_MS in the background. Saved per user, per phone.
 */
import { BiometricAuth, BiometryError, BiometryErrorType } from '@aparajita/capacitor-biometric-auth';

/** Away longer than this → ask again. Quick app switches never ask. */
export const LOCK_AFTER_MS = 5 * 60 * 1000;

/** True when the app was in the background long enough to lock again. */
export function shouldRelock(hiddenAt: number | null, now: number): boolean {
  return hiddenAt !== null && now - hiddenAt > LOCK_AFTER_MS;
}

/** The phone has a screen lock (PIN, pattern, password) or fingerprint/face. */
export async function phoneLockReady(): Promise<boolean> {
  try {
    const r = await BiometricAuth.checkBiometry();
    return r.deviceIsSecure || r.isAvailable;
  } catch (e) {
    console.warn('[app-lock] checkBiometry failed', e);
    return false;
  }
}

export type UnlockResult = 'ok' | 'cancel' | 'locked_out' | 'unavailable';

/** Shows the phone's own unlock sheet. */
export async function askPhoneUnlock(title: string, subtitle: string): Promise<UnlockResult> {
  try {
    await BiometricAuth.authenticate({
      reason: subtitle,
      androidTitle: title,
      androidSubtitle: subtitle,
      allowDeviceCredential: true,
      androidConfirmationRequired: false,
    });
    return 'ok';
  } catch (e) {
    const code = e instanceof BiometryError ? e.code : BiometryErrorType.none;
    if (code === BiometryErrorType.biometryLockout) return 'locked_out';
    if (code === BiometryErrorType.noDeviceCredential || code === BiometryErrorType.passcodeNotSet
      || code === BiometryErrorType.biometryNotAvailable) return 'unavailable';
    if (code !== BiometryErrorType.userCancel && code !== BiometryErrorType.systemCancel
      && code !== BiometryErrorType.appCancel) console.warn('[app-lock] authenticate failed', e);
    return 'cancel';
  }
}
