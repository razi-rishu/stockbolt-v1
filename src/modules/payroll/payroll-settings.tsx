/**
 * Payroll settings (/payroll/settings, HRMS H3): the company's pay rules
 * (decisions P1, P2, P5 of docs/hrms-audit/04_H3_PAYROLL_DESIGN.md) and its
 * salary components. Read with payroll.read, change with payroll.write.
 * Rules apply to runs built or confirmed after saving; confirmed runs never
 * change.
 */
import { rawMessage } from '@/lib/plain-error';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, ShieldAlert } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { OceanPage } from '@/components/ocean-list';
import { BackButton } from '@/ui/back-button';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { Select } from '@/ui/select';
import type { GratuityRule, HrSettings, PayDayBasis, SalaryComponent, UnpaidBase } from '@/data/adapter';
import { useHrContext } from '../leave/use-hr-context';
import { GratuityFigures } from './gratuity-figures';
import { OvertimeFigures } from './overtime-figures';
import { SocialSchemesCard } from './social-schemes-card';
import '../leave/leave.css';

// Same defaults as the database's _leave_weekend (phase165) for a company with no settings row.
const countryWeekend = (cc?: string): number[] =>
  cc === 'IN' ? [0] : ['SA', 'KW', 'BH', 'OM', 'QA'].includes(cc ?? '') ? [5, 6] : [0, 6];

export default function PayrollSettingsPage() {
  const { t } = useTranslation();
  const canWrite = useHasPermission('payroll.write');
  return (
    <OceanPage testid="payroll-settings" title={t('payH3.settings_title')} subtitle={t('payH3.settings_sub')}
      back={<BackButton to="/payroll/runs" label={t('payOcean.runs_title')} />}>
      <div className="flex flex-col gap-4">
        <PayRulesCard canWrite={canWrite} />
        <ComponentsCard canWrite={canWrite} />
        <SocialSchemesCard canWrite={canWrite} />
      </div>
    </OceanPage>
  );
}

function PayRulesCard({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const ctx = useHrContext();
  const q = useQuery<HrSettings | null>({ queryKey: ['hr-settings', company_id], queryFn: () => getAdapter().leave.getSettings() });
  const company = useQuery({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), enabled: !!company_id });
  const [s, setS] = useState<HrSettings | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!q.isFetched || (!q.data && (!ctx.isFetched || !company.isFetched))) return;
    // No settings row yet: start from today's effective leave rules so saving
    // pay rules never changes the weekend or approval chain.
    setS(q.data ?? { company_id: company_id!, weekend_days: ctx.data?.weekend_days ?? countryWeekend((company.data as { country_code?: string } | undefined)?.country_code), leave_year_start_month: 1,
      approval_chain: ['manager', 'hr'], escalate_after_days: 3 });
  }, [q.isFetched, q.data, ctx.isFetched, ctx.data, company.isFetched, company.data, company_id]);
  const save = useMutation({
    mutationFn: () => getAdapter().leave.saveSettings(s!),
    onSuccess: () => { setMsg(t('leave.saved')); qc.invalidateQueries({ queryKey: ['hr-settings'] }); },
    onError: (e: Error) => setMsg(e.message),
  });
  if (!s) return null;
  const country = (company.data as { country_code?: string } | undefined)?.country_code ?? '';
  // Same country defaults as the database's _gratuity_rule (phase180).
  const byCountry: GratuityRule = country === 'AE' ? 'uae' : country === 'SA' ? 'saudi' : country === 'QA' ? 'qatar'
    : country === 'KW' ? 'kuwait' : country === 'OM' ? 'oman' : country === 'BH' ? 'bahrain' : 'none';
  const rule = s.gratuity_rule ?? null;
  // Only this country's rule (and one already chosen) plus "none": other
  // countries' rules are never offered (feedback: country-relevant options).
  const offered: GratuityRule[] = [...new Set<GratuityRule>([byCountry, ...(country === 'IN' ? ['india' as const] : []), ...(rule ? [rule] : [])])]
    .filter((k): k is GratuityRule => k !== 'none').concat('none' as GratuityRule);
  return (
    <section className="sb-card sb-e360-card" data-testid="pay-rules">
      <p className="sb-e360-sec">{t('payH3.rules')}</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Select label={t('payH3.day_rule')} disabled={!canWrite} value={s.pay_day_basis ?? 'thirty'} data-testid="pay-basis"
          onChange={(e) => setS({ ...s, pay_day_basis: e.target.value as PayDayBasis })}
          options={(['thirty', 'calendar', 'working'] as const).map((k) => ({ value: k, label: t(`payH3.basis_${k}`) }))} />
        <Select label={t('payH3.unpaid_from')} disabled={!canWrite} value={s.unpaid_base ?? 'gross'}
          onChange={(e) => setS({ ...s, unpaid_base: e.target.value as UnpaidBase })}
          options={(['gross', 'basic'] as const).map((k) => ({ value: k, label: t(`payH3.ub_${k}`) }))} />
        <Select label={t('payH3.gratuity_rule')} disabled={!canWrite} value={rule ?? ''} data-testid="pay-gratuity"
          // A different rule starts from its own standard figures.
          onChange={(e) => setS({ ...s, gratuity_rule: (e.target.value || null) as GratuityRule | null, gratuity_params: null })}
          options={[{ value: '', label: t('payH3.gr_country', { rule: t(`payH3.gr_${byCountry}`) }) },
            ...offered.map((k) => ({ value: k, label: t(`payH3.gr_${k}`) }))]} />
      </div>
      <ul className="sb-e360-muted" style={{ margin: '10px 0 0', paddingInlineStart: 18, fontSize: 13 }}>
        <li>{t(`payH3.basis_hint_${s.pay_day_basis ?? 'thirty'}`)}</li>
        <li>{t(`payH3.gr_hint_${rule ?? byCountry}`)}</li>
        <li>{t('payH3.rules_apply')}</li>
      </ul>
      <GratuityFigures rule={rule ?? byCountry} overrides={s.gratuity_params} canWrite={canWrite}
        onChange={(next) => setS({ ...s, gratuity_params: next })} />
      <OvertimeFigures overrides={s.overtime_params} canWrite={canWrite}
        onChange={(next) => setS({ ...s, overtime_params: next })} />
      {(rule ?? byCountry) !== 'none' && (
        <p className="sb-alert sb-alert-warn" style={{ fontWeight: 400, marginTop: 10 }}>
          <ShieldAlert size={14} aria-hidden="true" /> {t('payH3.verify_law')}
        </p>
      )}
      {canWrite && (
        <div className="flex items-center justify-end gap-3" style={{ marginTop: 12 }}>
          {msg && <span className="sb-e360-muted">{msg}</span>}
          <Button size="sm" disabled={save.isPending} onClick={() => { setMsg(null); save.mutate(); }} data-testid="pay-rules-save">{t('common.save')}</Button>
        </div>
      )}
    </section>
  );
}

function ComponentsCard({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation();
  const q = useQuery<SalaryComponent[]>({ queryKey: ['salary-components'], queryFn: () => getAdapter().payroll.listComponents() });
  const [edit, setEdit] = useState<Partial<SalaryComponent> | null>(null);
  const rows = q.data ?? [];
  return (
    <section className="sb-card sb-e360-card" data-testid="pay-components">
      <p className="sb-e360-sec">{t('payH3.components')}
        {canWrite && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} data-testid="pay-comp-add"
          onClick={() => setEdit({ kind: 'earning', calc: 'fixed', prorate: true, is_active: true, sort_order: 0 })}><Plus size={14} aria-hidden="true" /> {t('payH3.add_component')}</button>}
      </p>
      <p className="sb-e360-muted" style={{ marginTop: 0 }}>{t('payH3.components_hint')}</p>
      {rows.length === 0 ? <p className="sb-e360-muted">{t('payH3.no_components')}</p> : (
        <div className="sb-e360-table-wrap">
          <table className="sb-e360-table">
            <thead><tr><th>{t('payH3.component')}</th><th>{t('payH3.kind')}</th><th>{t('payH3.calc')}</th><th>{t('payH3.prorate')}</th><th /></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} style={{ opacity: c.is_active ? 1 : 0.55 }}>
                  <td><strong>{c.name}</strong> <code className="sb-e360-muted">{c.code}</code></td>
                  <td>{t(`payH3.k_${c.kind}`)}</td>
                  <td>{t(`payH3.c_${c.calc}`)}</td>
                  <td>{c.prorate ? t('emp360.on') : t('emp360.off')}</td>
                  <td style={{ textAlign: 'end' }}>{canWrite && <button type="button" className="sb-e360-link" onClick={() => setEdit(c)}><Pencil size={13} aria-hidden="true" /> {t('common.edit')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <ComponentModal row={edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function ComponentModal({ row, onClose }: { row: Partial<SalaryComponent>; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const [r, setR] = useState<Partial<SalaryComponent>>(row);
  const [err, setErr] = useState<string | null>(null);
  const code = (r.code ?? '').trim().toLowerCase();
  const save = useMutation({
    mutationFn: () => getAdapter().payroll.saveComponent({
      ...(r.id ? { id: r.id } : {}), company_id: company_id!, code, name: (r.name ?? '').trim(), name_ar: r.name_ar || null,
      kind: r.kind, calc: r.calc, prorate: !!r.prorate, is_active: r.is_active !== false, sort_order: r.sort_order ?? 0,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['salary-components'] }); onClose(); },
    onError: (e: Error) => setErr(/duplicate|unique/i.test(rawMessage(e)) ? t('payH3.code_used') : e.message),
  });
  return (
    <Modal open onClose={onClose} title={row.id ? t('payH3.edit_component') : t('payH3.add_component')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('payH3.component')} value={r.name ?? ''} onChange={(e) => setR({ ...r, name: e.target.value })} data-testid="pay-comp-name" />
          <Input label={t('leave.type_code')} dir="ltr" value={r.code ?? ''} disabled={!!row.id} placeholder="food" onChange={(e) => setR({ ...r, code: e.target.value })} data-testid="pay-comp-code" />
          <Input label={t('payOcean.f_name_ar')} dir="rtl" value={r.name_ar ?? ''} onChange={(e) => setR({ ...r, name_ar: e.target.value || null })} />
          <Select label={t('payH3.kind')} value={r.kind ?? 'earning'} disabled={!!row.id} onChange={(e) => setR({ ...r, kind: e.target.value as SalaryComponent['kind'] })}
            options={(['earning', 'deduction'] as const).map((k) => ({ value: k, label: t(`payH3.k_${k}`) }))} />
          <Select label={t('payH3.calc')} value={r.calc ?? 'fixed'} onChange={(e) => setR({ ...r, calc: e.target.value as SalaryComponent['calc'] })}
            options={(['fixed', 'percent_basic'] as const).map((k) => ({ value: k, label: t(`payH3.c_${k}`) }))} />
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="sb-e360-check"><input type="checkbox" checked={!!r.prorate} onChange={(e) => setR({ ...r, prorate: e.target.checked })} /><span>{t('payH3.prorate_long')}</span></label>
          <label className="sb-e360-check"><input type="checkbox" checked={r.is_active !== false} onChange={(e) => setR({ ...r, is_active: e.target.checked })} /><span>{t('payOcean.f_active')}</span></label>
        </div>
        <p className="sb-e360-muted" style={{ margin: 0 }}>{t('payH3.component_assign_hint')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button disabled={save.isPending || !(r.name ?? '').trim() || !/^[a-z0-9_]{2,30}$/.test(code)} onClick={() => { setErr(null); save.mutate(); }} data-testid="pay-comp-save">{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
