/**
 * Leave settings — leave types and policies (HR, payroll.write).
 * A policy says how much leave a group of employees earns for a type; the
 * most specific active policy applies. Template policies arrive switched
 * off and marked "check before use": HR must confirm the values to turn
 * them on (decision D1 — StockBolt never decides labour law silently).
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, ShieldAlert } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Modal } from '@/ui/modal';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { BranchRow, LeavePolicy, LeaveType } from '@/data/adapter';
import { EMPLOYMENT_TYPES } from '../payroll/employee-360/draft';
import { fmtDays } from './leave-helpers';

const refresh = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['leave-types', 'leave-policies', 'my-leave', 'leave-balance']) qc.invalidateQueries({ queryKey: [k] }); };

export function TypesCard({ types, canWrite }: { types: LeaveType[]; canWrite: boolean }) {
  const { t } = useTranslation();
  const [edit, setEdit] = useState<Partial<LeaveType> | null>(null);
  return (
    <section className="sb-card sb-e360-card" data-testid="leave-types">
      <p className="sb-e360-sec">{t('leave.types')}
        {canWrite && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => setEdit({ pay_kind: 'paid', needs_balance: true, allow_half_day: true, is_active: true })}><Plus size={14} aria-hidden="true" /> {t('leave.add_type')}</button>}
      </p>
      {types.length === 0 ? <p className="sb-e360-muted">{t('leave.no_types')}</p> : (
        <div className="sb-e360-table-wrap">
          <table className="sb-e360-table">
            <thead><tr><th>{t('leave.f_type')}</th><th>{t('leave.pay_kind')}</th><th>{t('leave.limited')}</th><th>{t('leave.document')}</th><th /></tr></thead>
            <tbody>
              {types.map((x) => (
                <tr key={x.id} style={{ opacity: x.is_active ? 1 : 0.55 }}>
                  <td><strong>{x.name}</strong> <code className="sb-e360-muted">{x.code}</code></td>
                  <td>{t(`leave.pk_${x.pay_kind}`)}</td>
                  <td>{x.needs_balance ? t('emp360.on') : t('emp360.off')}{x.max_days_per_request ? ` · ${t('leave.max_per', { n: fmtDays(x.max_days_per_request) })}` : ''}</td>
                  <td>{x.requires_document ? t('leave.required') : '—'}</td>
                  <td style={{ textAlign: 'end' }}>{canWrite && <button type="button" className="sb-e360-link" onClick={() => setEdit(x)}><Pencil size={13} aria-hidden="true" /> {t('common.edit')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <TypeModal row={edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function TypeModal({ row, onClose }: { row: Partial<LeaveType>; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const [r, setR] = useState<Partial<LeaveType>>(row);
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => getAdapter().leave.saveType({ ...r, company_id: company_id!, name: (r.name ?? '').trim(), code: (r.code ?? '').trim().toLowerCase() } as never),
    onSuccess: () => { refresh(qc); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  const chk = (k: keyof LeaveType, label: string) => (
    <label className="sb-e360-check"><input type="checkbox" checked={!!r[k]} onChange={(e) => setR({ ...r, [k]: e.target.checked })} /><span>{label}</span></label>
  );
  return (
    <Modal open onClose={onClose} title={row.id ? t('leave.edit_type') : t('leave.add_type')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('leave.type_name')} value={r.name ?? ''} onChange={(e) => setR({ ...r, name: e.target.value })} />
          <Input label={t('leave.type_code')} dir="ltr" value={r.code ?? ''} disabled={!!row.id} placeholder="annual" onChange={(e) => setR({ ...r, code: e.target.value })} />
          <Input label={t('payOcean.f_name_ar')} dir="rtl" value={r.name_ar ?? ''} onChange={(e) => setR({ ...r, name_ar: e.target.value || null })} />
          <Select label={t('leave.pay_kind')} value={r.pay_kind ?? 'paid'} onChange={(e) => setR({ ...r, pay_kind: e.target.value as LeaveType['pay_kind'] })}
            options={(['paid', 'partly_paid', 'unpaid'] as const).map((k) => ({ value: k, label: t(`leave.pk_${k}`) }))} />
          <Input label={t('leave.max_days')} type="number" min="0" step="0.5" dir="ltr" value={r.max_days_per_request ?? ''} onChange={(e) => setR({ ...r, max_days_per_request: e.target.value ? Number(e.target.value) : null })} />
          <Select label={t('leave.only_for')} value={r.gender_only ?? ''} onChange={(e) => setR({ ...r, gender_only: (e.target.value || null) as LeaveType['gender_only'] })}
            options={[{ value: '', label: t('leave.everyone') }, { value: 'female', label: t('emp360.g_female') }, { value: 'male', label: t('emp360.g_male') }]} />
        </div>
        <div className="flex flex-wrap gap-4">
          {chk('needs_balance', t('leave.needs_balance'))}{chk('requires_document', t('leave.requires_document'))}{chk('allow_half_day', t('leave.allow_half'))}{chk('is_active', t('payOcean.f_active'))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={save.isPending || !(r.name ?? '').trim() || !/^[a-z0-9_]{2,30}$/.test((r.code ?? '').trim().toLowerCase())} onClick={() => save.mutate()}>{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}

export function PoliciesCard({ types, policies, branches, canWrite }: { types: LeaveType[]; policies: LeavePolicy[]; branches: BranchRow[]; canWrite: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Partial<LeavePolicy> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (p: LeavePolicy) => getAdapter().leave.savePolicy({ id: p.id, company_id: p.company_id, leave_type_id: p.leave_type_id, name: p.name, is_active: !p.is_active,
      ...(p.needs_verification && !p.is_active ? { needs_verification: false } : {}) }),
    onSuccess: () => refresh(qc),
    onError: (e: Error) => setErr(e.message),
  });
  const typeName = (id: string) => types.find((x) => x.id === id)?.name ?? '—';
  const scope = (p: LeavePolicy) => [p.country_code, branches.find((b) => b.id === p.branch_id)?.name, p.employment_type && t(`emp360.et_${p.employment_type}`), p.department].filter(Boolean).join(' · ') || t('leave.scope_all');
  return (
    <section className="sb-card sb-e360-card" data-testid="leave-policies">
      <p className="sb-e360-sec">{t('leave.policies')}
        {canWrite && types.length > 0 && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => setEdit({ leave_type_id: types[0].id, accrual: 'annual', entitlement_days: 0, min_service_months: 0, probation_allowed: true, is_active: true, negative_limit: 0 })}><Plus size={14} aria-hidden="true" /> {t('leave.add_policy')}</button>}
      </p>
      {err && <p className="sb-e360-err">{err}</p>}
      <p className="sb-e360-muted">{t('leave.policies_hint')}</p>
      {policies.length === 0 ? <p className="sb-e360-muted">{t('leave.no_policies')}</p> : (
        <div className="sb-e360-table-wrap">
          <table className="sb-e360-table">
            <thead><tr><th>{t('leave.policy')}</th><th>{t('leave.f_type')}</th><th>{t('leave.applies_to')}</th><th>{t('leave.entitlement')}</th><th>{t('emp360.col_status')}</th><th /></tr></thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id} data-testid="leave-policy-row">
                  <td><strong>{p.name}</strong>{p.needs_verification && <span className="sb-pill sb-pill-warn" style={{ marginInlineStart: 6 }} title={p.source_note ?? ''}><ShieldAlert size={11} aria-hidden="true" /> {t('leave.verify')}</span>}</td>
                  <td>{typeName(p.leave_type_id)}</td>
                  <td>{scope(p)}</td>
                  <td>{p.accrual === 'none' ? t('leave.acc_none') : t(`leave.acc_${p.accrual}_n`, { n: fmtDays(p.entitlement_days) })}</td>
                  <td><span className={`sb-pill ${p.is_active ? 'sb-pill-good' : 'sb-pill-muted'}`}>{p.is_active ? t('common.active') : t('payOcean.inactive')}</span></td>
                  <td style={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
                    {canWrite && <button type="button" className="sb-e360-link" onClick={() => setEdit(p)}><Pencil size={13} aria-hidden="true" /> {t('common.edit')}</button>}
                    {canWrite && (
                      <button type="button" className="sb-e360-link" style={{ marginInlineStart: 10 }} disabled={toggle.isPending} data-testid="leave-policy-toggle"
                        onClick={() => {
                          if (!p.is_active && p.needs_verification && !window.confirm(t('leave.verify_confirm', { name: p.name, source: p.source_note ?? '' }))) return;
                          setErr(null); toggle.mutate(p);
                        }}>
                        {p.is_active ? t('emp360.deactivate') : p.needs_verification ? t('leave.verify_activate') : t('leave.activate')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <PolicyModal row={edit} types={types} branches={branches} onClose={() => setEdit(null)} />}
    </section>
  );
}

function PolicyModal({ row, types, branches, onClose }: { row: Partial<LeavePolicy>; types: LeaveType[]; branches: BranchRow[]; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const [r, setR] = useState<Partial<LeavePolicy>>(row);
  const [bands, setBands] = useState(JSON.stringify(row.service_bands ?? []));
  const [pay, setPay] = useState(JSON.stringify(row.pay_bands ?? []));
  const [err, setErr] = useState<string | null>(null);
  const num = (k: keyof LeavePolicy, nullable = true) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setR({ ...r, [k]: e.target.value === '' ? (nullable ? null : 0) : Number(e.target.value) });
  const save = useMutation({
    mutationFn: async () => {
      let sb: unknown, pb: unknown;
      try { sb = JSON.parse(bands || '[]'); pb = JSON.parse(pay || '[]'); } catch { throw new Error(t('leave.bands_invalid')); }
      const clean = { ...r, company_id: company_id!, name: (r.name ?? '').trim(), leave_type_id: r.leave_type_id!,
        service_bands: Array.isArray(sb) && sb.length ? sb : null, pay_bands: Array.isArray(pb) && pb.length ? pb : null,
        // Editing a template policy means HR now owns its values.
        needs_verification: false };
      await getAdapter().leave.savePolicy(clean as never);
    },
    onSuccess: () => { refresh(qc); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  const chk = (k: keyof LeavePolicy, label: string) => (
    <label className="sb-e360-check"><input type="checkbox" checked={!!r[k]} onChange={(e) => setR({ ...r, [k]: e.target.checked })} /><span>{label}</span></label>
  );
  return (
    <Modal open onClose={onClose} title={row.id ? t('leave.edit_policy') : t('leave.add_policy')} width="lg">
      <div className="sb-ocean sb-modal-form flex flex-col gap-3" data-testid="leave-policy-modal">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        {row.needs_verification && <p className="sb-alert sb-alert-warn" style={{ margin: 0 }}>{row.source_note}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('leave.policy_name')} value={r.name ?? ''} onChange={(e) => setR({ ...r, name: e.target.value })} />
          <Select label={t('leave.f_type')} value={r.leave_type_id ?? ''} onChange={(e) => setR({ ...r, leave_type_id: e.target.value })} options={types.map((x) => ({ value: x.id, label: x.name }))} />
        </div>
        <p className="sb-gc-label" style={{ margin: 0 }}>{t('leave.applies_to')}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Input label={t('leave.country')} dir="ltr" maxLength={2} placeholder="AE" value={r.country_code ?? ''} onChange={(e) => setR({ ...r, country_code: e.target.value.toUpperCase() || null })} />
          <Select label={t('emp360.f_branch')} value={r.branch_id ?? ''} onChange={(e) => setR({ ...r, branch_id: e.target.value || null })}
            options={[{ value: '', label: t('leave.any') }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />
          <Select label={t('emp360.f_employment_type')} value={r.employment_type ?? ''} onChange={(e) => setR({ ...r, employment_type: e.target.value || null })}
            options={[{ value: '', label: t('leave.any') }, ...EMPLOYMENT_TYPES.map((k) => ({ value: k, label: t(`emp360.et_${k}`) }))]} />
          <Input label={t('staff.f_department')} value={r.department ?? ''} onChange={(e) => setR({ ...r, department: e.target.value || null })} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select label={t('leave.accrual')} value={r.accrual ?? 'annual'} onChange={(e) => setR({ ...r, accrual: e.target.value as LeavePolicy['accrual'] })}
            options={(['annual', 'monthly', 'none'] as const).map((k) => ({ value: k, label: t(`leave.acc_${k}`) }))} />
          <Input label={t('leave.entitlement_year')} type="number" min="0" step="0.5" dir="ltr" value={r.entitlement_days ?? 0} onChange={num('entitlement_days', false)} />
          <Input label={t('leave.min_service')} type="number" min="0" dir="ltr" value={r.min_service_months ?? 0} onChange={num('min_service_months', false)} />
          <Input label={t('leave.carry_max')} type="number" min="0" step="0.5" dir="ltr" placeholder={t('leave.no_limit')} value={r.carry_forward_max ?? ''} onChange={num('carry_forward_max')} />
          <Input label={t('leave.carry_expiry')} type="number" min="1" max="36" dir="ltr" placeholder={t('leave.never')} value={r.carry_forward_expiry_months ?? ''} onChange={num('carry_forward_expiry_months')} />
          <Input label={t('leave.max_balance')} type="number" min="0" step="0.5" dir="ltr" placeholder={t('leave.no_limit')} value={r.max_balance ?? ''} onChange={num('max_balance')} />
          <Input label={t('leave.doc_after')} type="number" min="0" step="0.5" dir="ltr" placeholder={t('leave.never')} value={r.document_after_days ?? ''} onChange={num('document_after_days')} />
          <Input label={t('leave.negative_limit')} type="number" min="0" step="0.5" dir="ltr" disabled={!r.allow_negative} value={r.negative_limit ?? 0} onChange={num('negative_limit', false)} />
        </div>
        <div className="flex flex-wrap gap-4">
          {chk('probation_allowed', t('leave.probation_ok'))}{chk('allow_negative', t('leave.allow_negative'))}{chk('count_weekends', t('leave.count_weekends'))}{chk('count_holidays', t('leave.count_holidays'))}{chk('is_active', t('payOcean.f_active'))}
        </div>
        <label className="sb-gc-field"><span className="sb-gc-label">{t('leave.service_bands')}</span>
          <input className="sb-team-select" dir="ltr" value={bands} onChange={(e) => setBands(e.target.value)} placeholder='[{"from_month":0,"days":2},{"from_month":12,"days":2.5}]' />
          <span className="sb-team-muted">{t('leave.service_bands_hint')}</span></label>
        <label className="sb-gc-field"><span className="sb-gc-label">{t('leave.pay_bands')}</span>
          <input className="sb-team-select" dir="ltr" value={pay} onChange={(e) => setPay(e.target.value)} placeholder='[{"days":15,"pay_pct":100},{"days":30,"pay_pct":50}]' />
          <span className="sb-team-muted">{t('leave.pay_bands_hint')}</span></label>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={save.isPending || !(r.name ?? '').trim() || !r.leave_type_id} onClick={() => save.mutate()} data-testid="leave-policy-save">{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
