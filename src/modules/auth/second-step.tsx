import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { authenticatorError } from '@/lib/authenticator-errors';
import { Button } from '@/ui/button';
import { Card } from '@/ui/card';
import { Input } from '@/ui/input';

/**
 * phase216 — the password was right; this asks for the authenticator code.
 * Until it is given the database answers nothing, so no app screen is mounted.
 */
export function SecondStep({ onPassed }: { onPassed?: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await getAdapter().auth.passSecondStep(code);
      // A fresh start loads the profile and rights exactly like any sign-in.
      if (onPassed) onPassed();
      else window.location.reload();
    } catch (err) {
      setError(authenticatorError(t, err));
      setCode('');
      setBusy(false);
    }
  }

  async function signOut() {
    try { await getAdapter().auth.signOut(); } finally { useAuthStore.getState().clear(); }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-surface-page p-4">
      <Card className="w-full max-w-sm" padding="lg">
        <h1 className="text-xl font-semibold text-ink-primary">{t('secondStep.title')}</h1>
        <p className="mb-6 mt-2 text-sm text-ink-secondary">{t('secondStep.body')}</p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Input
            label={t('secondStep.code')}
            name="code"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          {error && <p role="alert" className="text-sm" style={{ color: 'var(--sb-danger)' }}>{error}</p>}
          <Button type="submit" loading={busy} disabled={code.length !== 6} className="w-full">{t('secondStep.continue')}</Button>
          <Button type="button" variant="secondary" onClick={signOut} className="w-full">{t('secondStep.sign_out')}</Button>
        </form>
        <p className="mt-4 text-xs text-ink-secondary">{t('secondStep.lost')}</p>
      </Card>
    </div>
  );
}
