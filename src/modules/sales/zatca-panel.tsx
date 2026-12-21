/**
 * ZATCA panel on a confirmed invoice / credit note (Saudi, Z4 / phase196).
 *
 * Right after Confirm the document is sent: B2B is CLEARED by ZATCA before it
 * may be shared, B2C is REPORTED. The panel sends on its own the first time
 * (only for users who may write sales), shows ZATCA's answer, and offers Send
 * again. Once cleared or reported the document is locked (phase173 triggers);
 * the correction is a credit note. A refused document is unlocked: fix it and
 * send again (that makes a new document in the chain).
 */
import { rawMessage } from '@/lib/plain-error';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, ShieldCheck } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { formatDate } from '@/lib/locale';
import type { ZatcaDocumentState, ZatcaSendResult } from '@/data/adapter';

type Kind = 'invoice' | 'credit_note';

/** Riyadh calendar date of a timestamp (UTC+3). */
function riyadhDate(ts: string): string {
  return new Date(new Date(ts).getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}

/** 'zatca:not_connected' etc. → translated text; anything else as it is. */
function zatcaSendErrorText(t: (k: string, o?: Record<string, unknown>) => string, e: unknown): string {
  const msg = rawMessage(e);
  const m = /zatca:([a-z_:]+)/.exec(msg);
  return m ? t(`zatcaSend.err.${m[1].replace(/:/g, '_')}`, { defaultValue: t('zatcaSend.err.failed_server') }) : e instanceof Error ? e.message : msg;
}

function Pill({ state }: { state: ZatcaDocumentState }) {
  const { t } = useTranslation();
  const [cls, key] =
    state.status === 'submitted' ? ['sb-pill sb-pill-good', state.reference_number === 'CLEARED' ? 'cleared' : 'reported']
    : state.status === 'rejected' ? ['sb-pill sb-pill-bad', 'rejected']
    : state.status === 'sending' ? ['sb-pill sb-pill-warn', state.error_message ? 'waiting' : 'sending']
    : ['sb-pill sb-pill-muted', 'superseded'];
  return <span className={cls} data-testid="zatca-status">{t(`zatcaSend.status.${key}`)}</span>;
}

export function ZatcaDocPanel({ kind, id, date }: { kind: Kind; id: string; date: string }) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('sales.write');
  const qc = useQueryClient();
  const autoTried = useRef(false);

  const { data: device } = useQuery({
    queryKey: ['zatca_device', company_id], queryFn: () => getAdapter().zatca.getDevice(), enabled: !!company_id,
  });
  const stateKey = ['zatca_doc', kind, id];
  const { data: state, isLoading } = useQuery({
    queryKey: stateKey, queryFn: () => getAdapter().zatca.getDocument(kind, id), enabled: !!company_id,
  });
  const connected = device?.status === 'onboarded';
  const due = connected && !!device?.onboarded_at && date >= riyadhDate(device.onboarded_at);
  const current = state && state.zatca_environment === device?.environment && state.status !== 'superseded' ? state : null;

  const send = useMutation<ZatcaSendResult>({
    mutationFn: () => getAdapter().zatca.send(kind === 'invoice' ? { invoice_id: id } : { credit_note_id: id }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: stateKey });
      // The e-invoice lock hook and the pending list read these.
      qc.invalidateQueries({ queryKey: [kind === 'invoice' ? 'einvoice' : 'einvoice_cn', id] });
      qc.invalidateQueries({ queryKey: ['zatca_pending', company_id] });
    },
  });

  // Right after Confirm: send once, on its own, when nothing was sent yet.
  useEffect(() => {
    if (autoTried.current || isLoading || !canWrite || !due || current) return;
    autoTried.current = true;
    send.mutate();
  }, [isLoading, canWrite, due, current, send]);

  if (!device) return null;
  if (!connected) {
    return (
      <section className="sb-card" data-testid="zatca-panel">
        <p className="sb-form-hint" style={{ margin: 0 }}>
          {t('zatcaSend.not_connected')} <Link to="/settings/zatca" className="text-brand-600" style={{ fontWeight: 600 }}>{t('zatcaSend.connect_link')}</Link>
        </p>
      </section>
    );
  }
  if (!due) {
    return <section className="sb-card" data-testid="zatca-panel"><p className="sb-form-hint" style={{ margin: 0 }}>{t('zatcaSend.before_connection')}</p></section>;
  }

  const r = send.data;
  const done = current?.status === 'submitted';
  const issues = r?.status === 'invalid' ? r.issues ?? [] : [];
  const messages = r && r.status !== 'invalid' ? [...(r.errors ?? []), ...(r.warnings ?? [])] : [];

  return (
    <section className="sb-card" data-testid="zatca-panel">
      <div className="sb-form-head">
        <span className="sb-form-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <h2 className="sb-form-title">{t('zatcaSend.title')}</h2>
          {current && <p className="sb-form-hint">{t(current.zatca_kind === 'standard' ? 'zatcaSend.hint_standard' : 'zatcaSend.hint_simplified')}</p>}
        </span>
        {current && <Pill state={current} />}
      </div>

      {(send.isPending || isLoading) && <p className="sb-form-hint"><Loader2 size={14} className="sb-spin" aria-hidden="true" /> {t('zatcaSend.sending_now')}</p>}
      {done && current?.submitted_at && (
        <p className="sb-form-hint" style={{ margin: 0 }}>
          {t('zatcaSend.done_on', { date: formatDate(current.submitted_at.slice(0, 10)), icv: current.zatca_icv })}{' '}
          {t('zatcaSend.locked')}
        </p>
      )}
      {current?.status === 'rejected' && <p className="sb-form-hint" style={{ margin: 0 }}>{t('zatcaSend.rejected_hint')}</p>}
      {current?.status === 'sending' && current.error_message && !send.isPending && (
        <p className="sb-form-hint" style={{ margin: 0 }}>{t('zatcaSend.waiting_hint')}</p>
      )}
      {current?.error_message && !send.isPending && (
        <bdi dir="ltr" className="sb-form-hint" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{current.error_message}</bdi>
      )}
      {issues.length > 0 && (
        <div className="sb-alert sb-alert-warn" role="alert" style={{ marginTop: 8 }}>
          {t('zatcaSend.fix_first')}
          <ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>
            {[...new Set(issues.map((i) => `${i.field.split(/[.[]/)[0]}:${i.code}`))].map((k) => {
              const [who, code] = k.split(':');
              return <li key={k}>{t(`zatcaSend.issue.${code}`, { who: t(`zatcaSend.who.${who}`, { defaultValue: '' }), defaultValue: code })}</li>;
            })}
          </ul>
        </div>
      )}
      {messages.length > 0 && (
        <ul style={{ margin: '8px 0 0', paddingInlineStart: 18 }}>
          {messages.map((m) => <li key={m}><bdi dir="ltr" className="sb-form-hint">{m}</bdi></li>)}
        </ul>
      )}
      {send.error && <p className="sb-alert sb-alert-danger" role="alert" style={{ marginTop: 8 }}>{zatcaSendErrorText(t, send.error)}</p>}

      {canWrite && !done && !send.isPending && (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="sb-primary-btn sb-btn-inline" onClick={() => send.mutate()}>
            {current ? t('zatcaSend.send_again') : t('zatcaSend.send')}
          </button>
        </div>
      )}
    </section>
  );
}
