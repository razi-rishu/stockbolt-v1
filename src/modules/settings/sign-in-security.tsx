/**
 * Settings → Sign-in security (phase216). Two-step sign-in for the person who
 * is signed in: their own login, not the company's. Once an authenticator is
 * added the database itself asks for its code at every new sign-in.
 */
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { OceanPage } from '@/components/ocean-list';
import { authenticatorError } from '@/lib/authenticator-errors';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import type { Authenticator } from '@/data/adapter';

interface Setup { id: string; qr_code: string; secret: string }

export default function SignInSecurityPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const user_id = useAuthStore((s) => s.user_id);
  const key = ['authenticators', user_id];
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [removing, setRemoving] = useState<Authenticator | null>(null);
  const [error, setError] = useState('');

  const { data: list = [], isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: () => getAdapter().auth.listAuthenticators(),
    enabled: !!user_id,
  });
  const fail = (e: unknown) => setError(authenticatorError(t, e));

  const start = useMutation({
    mutationFn: () => {
      // Supabase wants a different name for each one; the first free number.
      let n = list.length + 1;
      const name = (i: number) => t('signInSecurity.default_name', { n: i });
      while (list.some((a) => a.name === name(n))) n++;
      return getAdapter().auth.startAuthenticator(name(n));
    },
    onMutate: () => setError(''),
    onSuccess: (s) => { setCode(''); setSetup(s); },
    onError: fail,
  });
  const confirm = useMutation({
    mutationFn: () => getAdapter().auth.confirmAuthenticator(setup!.id, code),
    onMutate: () => setError(''),
    onSuccess: async () => { setSetup(null); await qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => { setCode(''); fail(e); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => getAdapter().auth.removeAuthenticator(id),
    onMutate: () => setError(''),
    onSuccess: async () => { setRemoving(null); await qc.invalidateQueries({ queryKey: key }); },
    onError: fail,
  });

  // An unfinished setup never locks anyone out; the next start clears it.
  const cancelSetup = () => { setSetup(null); setError(''); };
  const submitCode = (e: FormEvent) => { e.preventDefault(); confirm.mutate(); };
  const alert = error && <p role="alert" style={{ color: 'var(--sb-danger)', fontSize: 14 }}>{error}</p>;

  return (
    <OceanPage narrow testid="sign-in-security" title={t('settingsNav.items.security.title')} subtitle={t('signInSecurity.subtitle')}>
      <section className="sb-card sb-form">
        <div className="sb-form-head">
          <span className="sb-form-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
          <span style={{ minWidth: 0 }}>
            <h2 className="sb-form-title">{t('signInSecurity.heading')}</h2>
            <p className="sb-form-hint">{t('signInSecurity.hint')}</p>
          </span>
        </div>
        <div className="sb-form-stack">
          {isLoading ? <p className="sb-form-hint">{t('common.loading')}</p> : isError ? (
            <p role="alert" style={{ color: 'var(--sb-danger)' }}>{t('secondStep.errors.other')}</p>
          ) : (
            <>
              <p className="sb-check-text" data-testid="two-step-state">{t(list.length ? 'signInSecurity.on' : 'signInSecurity.off')}</p>
              {list.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 border-t border-border-subtle pt-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink-primary">{a.name || t('signInSecurity.app')}</span>
                    <span className="block text-xs text-ink-secondary">{t('signInSecurity.added', { date: new Date(a.created_at).toLocaleDateString(i18n.language) })}</span>
                  </span>
                  <button type="button" className="sb-icon-btn sb-danger" aria-label={`${t('signInSecurity.remove')} ${a.name}`} onClick={() => { setError(''); setRemoving(a); }}><Trash2 size={18} /></button>
                </div>
              ))}
              {list.length === 1 && <p className="sb-form-hint">{t('signInSecurity.second_hint')}</p>}
              {!setup && !removing && alert}
              <div>
                <button type="button" className={`${list.length ? 'sb-secondary-btn' : 'sb-primary-btn'} sb-btn-inline`} disabled={start.isPending} onClick={() => start.mutate()}>
                  <Plus size={18} aria-hidden="true" />{t(list.length ? 'signInSecurity.add_another' : 'signInSecurity.turn_on')}
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <Modal open={!!setup} onClose={cancelSetup} title={t('signInSecurity.setup_title')} width="sm">
        {setup && (
          <form onSubmit={submitCode} className="flex flex-col gap-4">
            <p className="text-sm text-ink-primary">{t('signInSecurity.scan')}</p>
            {/* Always on white: a camera cannot read it on a dark page. */}
            <img src={setup.qr_code} alt={t('signInSecurity.qr_alt')} width={200} height={200} className="self-center rounded-card p-2" style={{ background: '#FFFFFF' }} />
            <p className="text-sm text-ink-secondary">{t('signInSecurity.or_type')}</p>
            <bdi dir="ltr" data-testid="authenticator-secret" className="break-all rounded-card bg-surface-muted p-3 text-center font-mono text-sm text-ink-primary">{setup.secret}</bdi>
            <Input label={t('signInSecurity.enter_code')} name="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            {alert}
            <p className="text-xs text-ink-secondary">{t('signInSecurity.others_out')}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" onClick={cancelSetup}>{t('common.cancel')}</Button>
              <Button type="submit" loading={confirm.isPending} disabled={code.length !== 6}>{t('signInSecurity.turn_on')}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!removing} onClose={() => setRemoving(null)} title={t('signInSecurity.remove_title')} size="dialog" width="sm">
        <p className="text-sm text-ink-primary">{t(list.length > 1 ? 'signInSecurity.remove_one' : 'signInSecurity.remove_last')}</p>
        {alert}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
          <Button type="button" variant="danger" loading={remove.isPending} onClick={() => remove.mutate(removing!.id)}>{t('signInSecurity.remove')}</Button>
        </div>
      </Modal>
    </OceanPage>
  );
}
