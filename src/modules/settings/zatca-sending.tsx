/**
 * Settings → ZATCA e-invoicing → Sending (Z4 / phase196): the company's retry
 * choice and the documents still waiting to reach ZATCA, with Send all.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Send } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { formatDate } from '@/lib/locale';
import type { ZatcaDevice } from '@/data/adapter';

export function ZatcaSending({ device }: { device: ZatcaDevice }) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canSettings = useHasPermission('settings.write');
  const canSend = useHasPermission('sales.write');
  const qc = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const { data: pending = [], isLoading } = useQuery({
    queryKey: ['zatca_pending', company_id], queryFn: () => getAdapter().zatca.pending(100), enabled: !!company_id,
  });
  const toggle = useMutation({
    mutationFn: (on: boolean) => getAdapter().zatca.setAutoRetry(on),
    onSettled: () => qc.invalidateQueries({ queryKey: ['zatca_device', company_id] }),
  });
  const sendAll = useMutation({
    mutationFn: async () => {
      const list = pending.filter((p) => p.document_status !== 'rejected');
      setProgress({ done: 0, total: list.length });
      for (const [i, p] of list.entries()) {
        try { await getAdapter().zatca.send(p.kind === 'invoice' ? { invoice_id: p.id } : { credit_note_id: p.id }); } catch { /* shown in the list */ }
        setProgress({ done: i + 1, total: list.length });
      }
    },
    onSettled: () => { setProgress(null); qc.invalidateQueries({ queryKey: ['zatca_pending', company_id] }); },
  });

  return (
    <section className="sb-card" data-testid="zatca-sending">
      <div className="sb-form-head">
        <span className="sb-form-icon" aria-hidden="true"><Send size={20} /></span>
        <span style={{ minWidth: 0 }}>
          <h2 className="sb-form-title">{t('zatcaSend.settings_title')}</h2>
          <p className="sb-form-hint">{t('zatcaSend.settings_hint')}</p>
        </span>
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={device.auto_retry} disabled={!canSettings || toggle.isPending}
          onChange={(e) => toggle.mutate(e.target.checked)} style={{ marginTop: 4 }} />
        <span>
          <span style={{ fontWeight: 600 }}>{t('zatcaSend.auto_retry')}</span>
          <span className="sb-form-hint" style={{ display: 'block' }}>{t(device.auto_retry ? 'zatcaSend.auto_retry_on' : 'zatcaSend.auto_retry_off')}</span>
        </span>
      </label>

      <h3 className="sb-form-title" style={{ fontSize: 15, marginTop: 16 }}>{t('zatcaSend.pending_title', { count: pending.length })}</h3>
      {isLoading ? <Loader2 size={18} className="sb-spin" aria-label={t('common.loading')} />
        : pending.length === 0 ? <p className="sb-form-hint" style={{ margin: 0 }}>{t('zatcaSend.pending_none')}</p>
        : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
            {pending.map((p) => (
              <li key={`${p.kind}-${p.id}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <Link to={p.kind === 'invoice' ? `/sales/invoices/${p.id}` : `/sales/credit-notes/${p.id}`} className="text-brand-600" style={{ fontWeight: 600 }}>
                  <bdi dir="ltr">{p.number}</bdi>
                </Link>
                <span className="sb-form-hint" style={{ margin: 0 }}>{formatDate(p.date)}</span>
                <span className={p.document_status === 'rejected' ? 'sb-pill sb-pill-bad' : 'sb-pill sb-pill-warn'}>
                  {t(p.document_status === 'rejected' ? 'zatcaSend.status.rejected' : p.document_status === 'sending' ? 'zatcaSend.status.waiting' : 'zatcaSend.status.not_sent')}
                </span>
              </li>
            ))}
          </ul>
        )}
      {canSend && pending.some((p) => p.document_status !== 'rejected') && (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="sb-primary-btn sb-btn-inline" disabled={sendAll.isPending} onClick={() => sendAll.mutate()}>
            {sendAll.isPending && <Loader2 size={16} className="sb-spin" aria-hidden="true" />}
            {progress ? t('zatcaSend.sending_progress', progress) : t('zatcaSend.send_all')}
          </button>
        </div>
      )}
    </section>
  );
}
