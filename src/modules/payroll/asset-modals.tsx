/** Company property (phase223): give or correct an item, and close it (returned, damaged, lost, handed over). */
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { ASSET_KINDS, type AssetKind, type AssetStatus, type EmployeeAssetRow, type EmployeeRow, type FixedAssetRow } from '@/data/adapter';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { Select } from '@/ui/select';
import { moneyStep } from '@/lib/money';

const today = () => new Date().toISOString().slice(0, 10);

export function AssetFormModal({ employeeId, asset, onClose, onSaved }: {
  employeeId: string; asset: EmployeeAssetRow | null; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canAccounts = useHasPermission('accounting.read');
  const [f, setF] = useState({ kind: (asset?.kind ?? 'laptop') as AssetKind, name: asset?.name ?? '', serial_no: asset?.serial_no ?? '',
    issued_on: asset?.issued_on ?? today(), note: asset?.note ?? '', fixed_asset_id: asset?.fixed_asset_id ?? '' });
  const [error, setError] = useState<string | null>(null);
  // Linking to the accounting register is optional, for people who can see it.
  const fixed = useQuery<FixedAssetRow[]>({ queryKey: ['fixed-assets', company_id, 'pick'], queryFn: () => getAdapter().fixedAssets.list(company_id!),
    enabled: !!company_id && canAccounts, retry: false });
  const options = (fixed.data ?? []).filter((x) => x.status === 'active' || x.id === f.fixed_asset_id);
  const save = useMutation({
    mutationFn: () => getAdapter().payroll.saveEmployeeAsset({ id: asset?.id ?? null, employee_id: employeeId, kind: f.kind, name: f.name.trim(),
      serial_no: f.serial_no.trim() || null, issued_on: f.issued_on, note: f.note.trim() || null, fixed_asset_id: f.fixed_asset_id || null }),
    onSuccess: () => { onSaved(); onClose(); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <Modal open onClose={onClose} title={asset ? t('eosW.asset_edit') : t('eosW.asset_give')} width="md">
      <div className="sb-ocean sb-modal-form flex flex-col gap-4" data-testid="asset-form">
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('eosW.asset_kind')} value={f.kind} data-testid="asset-kind" onChange={(e) => setF({ ...f, kind: e.target.value as AssetKind })}
            options={ASSET_KINDS.map((k) => ({ value: k, label: t(`eosW.ak_${k}`) }))} />
          <Input label={t('eosW.asset_name')} required value={f.name} placeholder={t('eosW.asset_name_ph')} data-testid="asset-name" onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input label={t('eosW.asset_serial')} dir="ltr" value={f.serial_no} onChange={(e) => setF({ ...f, serial_no: e.target.value })} />
          <Input label={t('eosW.asset_issued')} type="date" value={f.issued_on} onChange={(e) => setF({ ...f, issued_on: e.target.value })} />
          <Input label={t('exitH6.notes')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          {options.length > 0 && (
            <Select label={t('eosW.asset_fixed')} value={f.fixed_asset_id} onChange={(e) => setF({ ...f, fixed_asset_id: e.target.value })}
              options={[{ value: '', label: t('eosW.asset_fixed_none') }, ...options.map((x) => ({ value: x.id, label: x.asset_tag ? `${x.name} · ${x.asset_tag}` : x.name }))]} />
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>{t('common.cancel')}</Button>
          <Button onClick={() => save.mutate()} disabled={!f.name.trim() || !f.issued_on || save.isPending} data-testid="asset-save">
            {save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}

const CLOSE: Exclude<AssetStatus, 'issued'>[] = ['returned', 'damaged', 'lost', 'handed_over'];

export function AssetCloseModal({ asset, onClose, onSaved }: { asset: EmployeeAssetRow; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ status: 'returned' as AssetStatus, date: today(), note: '', charge: '', to: '' });
  const [error, setError] = useState<string | null>(null);
  const people = useQuery<EmployeeRow[]>({ queryKey: ['employees', 'hr', 'active'], queryFn: () => getAdapter().employees.listHr(false), enabled: f.status === 'handed_over' });
  const charges = f.status === 'damaged' || f.status === 'lost';
  const save = useMutation({
    mutationFn: () => getAdapter().payroll.setEmployeeAssetStatus({ id: asset.id, status: f.status, date: f.date, note: f.note.trim() || null,
      charge: charges ? parseFloat(f.charge) || 0 : 0, to_employee_id: f.status === 'handed_over' ? f.to || null : null }),
    onSuccess: () => { onSaved(); onClose(); },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <Modal open onClose={onClose} title={t('eosW.asset_close', { name: asset.name })} size="dialog" width="lg">
      <div className="sb-ocean sb-modal-form flex flex-col gap-4" data-testid="asset-close">
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('eosW.asset_what')} value={f.status} data-testid="asset-status" onChange={(e) => setF({ ...f, status: e.target.value as AssetStatus })}
            options={CLOSE.map((k) => ({ value: k, label: t(`eosW.as_${k}`) }))} />
          <Input label={t('eosW.asset_date')} type="date" min={asset.issued_on} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          {f.status === 'handed_over' && (
            <Select label={t('eosW.asset_to')} value={f.to} data-testid="asset-to" onChange={(e) => setF({ ...f, to: e.target.value })}
              options={[{ value: '', label: t('payH3.pick_employee') }, ...(people.data ?? []).filter((p) => p.is_active && p.id !== asset.employee_id)
                .map((p) => ({ value: p.id, label: p.code ? `${p.name} · ${p.code}` : p.name }))]} />
          )}
          {charges && (
            <Input label={t('eosW.asset_charge')} dir="ltr" type="number" min="0" step={moneyStep()} value={f.charge} data-testid="asset-charge"
              onChange={(e) => setF({ ...f, charge: e.target.value })} />
          )}
          <Input label={t('exitH6.notes')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
        {charges && <p className="sb-info-note" style={{ fontSize: 13 }}>{t('eosW.asset_charge_hint')}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>{t('common.cancel')}</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !f.date || (f.status === 'handed_over' && !f.to)} data-testid="asset-close-save">
            {save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
