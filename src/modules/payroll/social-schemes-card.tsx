/**
 * Social insurance schemes (phase182, Doc 3 P6): the funds payroll pays into
 * (GOSI, SIO, PIFSS, GPSSA, India PF / ESI …). The company's country schemes
 * install switched off and marked "check before use"; HR checks the rates,
 * turns a scheme on and ticks it on each employee. Payroll then takes the
 * employee share off net pay and books the employer share (Dr 6110 / Cr 2370).
 */
import { rawMessage } from '@/lib/plain-error';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, ShieldCheck } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { Select } from '@/ui/select';
import type { SocialScheme, SocialWageBase } from '@/data/adapter';

import { moneyStep } from '@/lib/money';
const pct = (n: number | null | undefined) => (n == null ? '—' : `${Number(n)}%`);
const num = (v: string) => (v.trim() === '' ? null : Number(v));

export function SocialSchemesCard({ canWrite }: { canWrite: boolean }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery<SocialScheme[]>({ queryKey: ['social-schemes'], queryFn: () => getAdapter().payroll.listSocialSchemes() });
  const [edit, setEdit] = useState<Partial<SocialScheme> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const install = useMutation({
    mutationFn: () => getAdapter().payroll.installSocialSchemes(),
    onSuccess: (r) => { setMsg(t('socialIns.installed', { count: r.added })); qc.invalidateQueries({ queryKey: ['social-schemes'] }); },
    onError: (e: Error) => setErr(e.message),
  });
  const rows = q.data ?? [];
  const name = (s: SocialScheme) => (i18n.language === 'ar' && s.name_ar ? s.name_ar : s.name);
  return (
    <section className="sb-card sb-e360-card" data-testid="social-schemes">
      <p className="sb-e360-sec">{t('socialIns.schemes_title')}
        {canWrite && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} data-testid="social-add"
          onClick={() => setEdit({ wage_base: 'gross', employee_pct: 0, employer_pct: 0, is_active: false, needs_verification: false, sort_order: 50 })}>
          <Plus size={14} aria-hidden="true" /> {t('socialIns.add_scheme')}</button>}
      </p>
      <p className="sb-e360-muted" style={{ marginTop: 0 }}>{t('socialIns.schemes_hint')}</p>
      {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
      {canWrite && (
        <div className="flex flex-wrap items-center gap-3" style={{ marginBottom: 10 }}>
          <Button size="sm" variant="secondary" disabled={install.isPending} onClick={() => { setErr(null); setMsg(null); install.mutate(); }} data-testid="social-install">
            <ShieldCheck size={15} aria-hidden="true" /> {t('socialIns.install')}
          </Button>
          {msg && <span className="sb-e360-muted" role="status">{msg}</span>}
        </div>
      )}
      {rows.length === 0 ? <p className="sb-e360-muted">{q.isLoading ? t('common.loading') : t('socialIns.no_schemes')}</p> : (
        <div className="sb-e360-table-wrap">
          <table className="sb-e360-table" data-testid="social-schemes-table">
            <thead><tr>
              <th>{t('socialIns.scheme')}</th><th className="is-num">{t('socialIns.employee_pct')}</th><th className="is-num">{t('socialIns.employer_pct')}</th>
              <th>{t('socialIns.wage_base')}</th><th>{t('emp360.col_status')}</th><th />
            </tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} style={{ opacity: s.is_active ? 1 : 0.6 }}>
                  <td><strong>{name(s)}</strong> <code className="sb-e360-muted">{s.code}</code></td>
                  <td className="is-num"><bdi dir="ltr">{pct(s.employee_pct)}</bdi></td>
                  <td className="is-num"><bdi dir="ltr">{pct(s.employer_pct)}{s.employer_pct_after != null ? ` → ${pct(s.employer_pct_after)}` : ''}</bdi></td>
                  <td>{t(`socialIns.base_${s.wage_base}`)}{s.wage_cap ? <> · {t('socialIns.cap_short')} <bdi dir="ltr">{Number(s.wage_cap).toLocaleString('en-US')}</bdi></> : null}</td>
                  <td>
                    <span className={`sb-pill ${s.is_active ? 'sb-pill-good' : 'sb-pill-muted'}`}>{s.is_active ? t('emp360.on') : t('emp360.off')}</span>
                    {s.needs_verification && <span className="sb-pill sb-pill-warn" style={{ marginInlineStart: 6 }}>{t('socialIns.check')}</span>}
                  </td>
                  <td style={{ textAlign: 'end' }}>{canWrite && <button type="button" className="sb-e360-link" onClick={() => setEdit(s)} data-testid={`social-edit-${s.code}`}><Pencil size={13} aria-hidden="true" /> {t('common.edit')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sb-e360-muted">{t('socialIns.posting_note')} <bdi dir="ltr">Dr 6110 / Cr 2370</bdi></p>
      {edit && <SchemeModal row={edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function SchemeModal({ row, onClose }: { row: Partial<SocialScheme>; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const s = (v: number | null | undefined) => (v == null ? '' : String(Number(v)));
  const [f, setF] = useState({
    name: row.name ?? '', name_ar: row.name_ar ?? '', code: row.code ?? '',
    employee_pct: s(row.employee_pct), employer_pct: s(row.employer_pct), employer_pct_after: s(row.employer_pct_after), after_years: s(row.after_years),
    wage_base: (row.wage_base ?? 'gross') as SocialWageBase, wage_cap: s(row.wage_cap), max_wage: s(row.max_wage),
    is_active: !!row.is_active, checked: !row.needs_verification, source_note: row.source_note ?? '',
  });
  const [err, setErr] = useState<string | null>(null);
  const code = f.code.trim().toLowerCase();
  const inRange = (v: string) => v.trim() === '' || (Number(v) >= 0 && Number(v) <= 100);
  const ok = !!f.name.trim() && /^[a-z0-9_]{2,30}$/.test(code) && f.employee_pct !== '' && f.employer_pct !== ''
    && inRange(f.employee_pct) && inRange(f.employer_pct) && inRange(f.employer_pct_after)
    && (f.employer_pct_after.trim() === '') === (f.after_years.trim() === '');
  const save = useMutation({
    mutationFn: () => getAdapter().payroll.saveSocialScheme({
      ...(row.id ? { id: row.id } : {}), company_id: company_id!, code, name: f.name.trim(), name_ar: f.name_ar.trim() || null,
      country_code: row.country_code ?? null, employee_pct: Number(f.employee_pct), employer_pct: Number(f.employer_pct),
      employer_pct_after: num(f.employer_pct_after), after_years: num(f.after_years), wage_base: f.wage_base,
      wage_cap: num(f.wage_cap), max_wage: num(f.max_wage), is_active: f.is_active, needs_verification: !f.checked,
      source_note: f.source_note.trim() || null, sort_order: row.sort_order ?? 50,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['social-schemes'] }); onClose(); },
    onError: (e: Error) => setErr(/duplicate|unique/i.test(rawMessage(e)) ? t('payH3.code_used') : e.message),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={row.id ? t('socialIns.edit_scheme') : t('socialIns.add_scheme')} width="lg">
      <div className="sb-ocean sb-modal-form flex flex-col gap-3" data-testid="social-modal">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        {row.source_note && <p className="sb-info-note" style={{ fontSize: 13 }}>{row.source_note}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('socialIns.scheme')} value={f.name} onChange={set('name')} />
          <Input label={t('leave.type_code')} dir="ltr" value={f.code} disabled={!!row.id} placeholder="gosi_saudi" onChange={set('code')} />
          <Input label={t('payOcean.f_name_ar')} dir="rtl" value={f.name_ar} onChange={set('name_ar')} />
          <Select label={t('socialIns.wage_base')} value={f.wage_base} onChange={(e) => setF({ ...f, wage_base: e.target.value as SocialWageBase })}
            options={(['basic', 'basic_housing', 'gross'] as const).map((k) => ({ value: k, label: t(`socialIns.base_${k}`) }))} />
          <Input label={t('socialIns.employee_pct')} type="number" min="0" max="100" step="0.01" dir="ltr" value={f.employee_pct} onChange={set('employee_pct')} data-testid="social-ee" />
          <Input label={t('socialIns.employer_pct')} type="number" min="0" max="100" step="0.01" dir="ltr" value={f.employer_pct} onChange={set('employer_pct')} data-testid="social-er" />
          <Input label={t('socialIns.employer_pct_after')} type="number" min="0" max="100" step="0.01" dir="ltr" value={f.employer_pct_after} onChange={set('employer_pct_after')} placeholder={t('socialIns.optional')} />
          <Input label={t('socialIns.after_years')} type="number" min="0" step="0.5" dir="ltr" value={f.after_years} onChange={set('after_years')} placeholder={t('socialIns.optional')} />
          <Input label={t('socialIns.wage_cap')} type="number" min="0" step={moneyStep()} dir="ltr" value={f.wage_cap} onChange={set('wage_cap')} placeholder={t('socialIns.no_limit')} />
          <Input label={t('socialIns.max_wage')} type="number" min="0" step={moneyStep()} dir="ltr" value={f.max_wage} onChange={set('max_wage')} placeholder={t('socialIns.no_limit')} />
        </div>
        <Input label={t('socialIns.source_note')} value={f.source_note} onChange={set('source_note')} />
        <div className="flex flex-wrap gap-4">
          <label className="sb-e360-check"><input type="checkbox" checked={f.checked} onChange={(e) => setF({ ...f, checked: e.target.checked })} data-testid="social-checked" /><span>{t('socialIns.rates_checked')}</span></label>
          <label className="sb-e360-check"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} data-testid="social-active" /><span>{t('socialIns.active_long')}</span></label>
        </div>
        <p className="sb-e360-muted" style={{ margin: 0 }}>{t('socialIns.assign_hint')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button disabled={!ok || save.isPending} onClick={() => { setErr(null); save.mutate(); }} data-testid="social-save">{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
