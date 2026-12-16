/** Company property held by one employee (phase223). Shown on Details and in the exit's clearance. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Laptop, Plus } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { EmployeeAssetRow } from '@/data/adapter';
import { AssetCloseModal, AssetFormModal } from './asset-modals';
import { fmtMoney } from './loan-helpers';

const TONE = { issued: 'sb-pill-warn', returned: 'sb-pill-good', handed_over: 'sb-pill-good', damaged: 'sb-pill-muted', lost: 'sb-pill-muted' } as const;

export function AssetsCard({ employeeId, active, canWrite }: { employeeId: string; active: boolean; canWrite: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery<EmployeeAssetRow[]>({ queryKey: ['employee-assets', employeeId], queryFn: () => getAdapter().payroll.listEmployeeAssets(employeeId), retry: false });
  const [form, setForm] = useState<EmployeeAssetRow | 'new' | null>(null);
  const [closing, setClosing] = useState<EmployeeAssetRow | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['employee-assets'] }); qc.invalidateQueries({ queryKey: ['exit-workspace'] }); };
  const act = useMutation({
    mutationFn: (a: { row: EmployeeAssetRow; what: 'undo' | 'delete' }) => (a.what === 'undo'
      ? getAdapter().payroll.setEmployeeAssetStatus({ id: a.row.id, status: 'issued' }) : getAdapter().payroll.deleteEmployeeAsset(a.row.id)),
    onSuccess: refresh,
  });
  const error = (q.error ?? act.error) as Error | null;
  const rows = q.data ?? [];
  const link = (label: string, onClick: () => void, testid?: string) => (
    <button type="button" className="sb-e360-link" disabled={act.isPending} onClick={onClick} data-testid={testid}>{label}</button>
  );
  return (
    <section className="sb-card sb-e360-card" data-testid="e360-assets">
      <p className="sb-e360-sec"><Laptop size={16} aria-hidden="true" /> {t('eosW.assets')}
        {canWrite && active && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => setForm('new')} data-testid="asset-give">
          <Plus size={14} aria-hidden="true" /> {t('eosW.asset_give')}</button>}
      </p>
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error.message}</p>}
      {rows.length === 0 ? <p className="sb-e360-muted">{q.isLoading ? t('common.loading') : t('eosW.assets_none')}</p> : (
        <ul className="sb-eosw-list">
          {rows.map((a) => (
            <li key={a.id} data-testid={`asset-${a.status}`}>
              <div className="sb-eosw-main">
                <strong>{a.name}</strong>
                <small>{t(`eosW.ak_${a.kind}`)}{a.serial_no && <> · <bdi dir="ltr">{a.serial_no}</bdi></>} · {t('eosW.asset_given')} <bdi dir="ltr">{a.issued_on}</bdi></small>
                {a.status !== 'issued' && <small><bdi dir="ltr">{a.closed_on}</bdi>{a.close_note && <> · {a.close_note}</>}
                  {a.charge_amount > 0 && <> · {t('eosW.asset_charge')} <bdi dir="ltr">{fmtMoney(a.charge_amount)}</bdi></>}</small>}
              </div>
              <span className={`sb-pill ${TONE[a.status]}`}>{t(`eosW.as_${a.status}`)}</span>
              {canWrite && (
                <div className="sb-eosw-acts">
                  {a.status === 'issued' ? <>
                    {link(t('eosW.asset_take_back'), () => setClosing(a), 'asset-take-back')}
                    {link(t('common.edit'), () => setForm(a))}
                    {!a.from_asset_id && link(t('common.delete'), () => { if (window.confirm(t('eosW.asset_delete_confirm', { name: a.name }))) act.mutate({ row: a, what: 'delete' }); })}
                  </> : link(t('eosW.undo'), () => act.mutate({ row: a, what: 'undo' }))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {form && <AssetFormModal employeeId={employeeId} asset={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={refresh} />}
      {closing && <AssetCloseModal asset={closing} onClose={() => setClosing(null)} onSaved={refresh} />}
    </section>
  );
}
