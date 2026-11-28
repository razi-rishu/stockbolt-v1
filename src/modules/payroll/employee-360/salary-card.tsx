/**
 * Employee 360 — salary history and raises (phase167 employee_salary).
 * Each row is a salary from a date; a raise is a new row, never an edit of
 * an old one. set_employee_salary refuses a date inside a confirmed payroll
 * month and keeps the employee record on today's salary.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LineChart, Plus, X } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { Modal } from '@/ui/modal';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { EmployeeSalaryRow, SalaryComponent } from '@/data/adapter';

const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const firstOfNextMonth = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10); };
const pkg = (r: Pick<EmployeeSalaryRow, 'basic_salary' | 'housing_allowance' | 'transport_allowance' | 'other_allowance'>) =>
  Number(r.basic_salary) + Number(r.housing_allowance) + Number(r.transport_allowance) + Number(r.other_allowance);

export function SalaryCard({ employeeId, canWrite }: { employeeId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const hist = useQuery<EmployeeSalaryRow[]>({ queryKey: ['employee-salary', employeeId], queryFn: () => getAdapter().payroll.salaryHistory(employeeId) });
  const comps = useQuery<SalaryComponent[]>({ queryKey: ['salary-components'], queryFn: () => getAdapter().payroll.listComponents() });
  const [open, setOpen] = useState(false);
  const rows = hist.data ?? [];
  const current = rows.find((r) => r.effective_from <= today());
  const compName = (id: string) => comps.data?.find((c) => c.id === id);
  const compText = (r: EmployeeSalaryRow) => r.components.map((c) => {
    const sc = compName(c.component_id);
    return `${sc?.name ?? '?'} ${sc?.calc === 'percent_basic' ? `${c.amount}%` : fmt(Number(c.amount))}`;
  }).join(' · ');

  return (
    <section className="sb-card sb-e360-card" data-testid="e360-salary">
      <p className="sb-e360-sec"><LineChart size={16} aria-hidden="true" /> {t('payH3.salary_history')}
        {canWrite && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => setOpen(true)} data-testid="e360-salary-change">
          <Plus size={14} aria-hidden="true" /> {t('payH3.change_salary')}</button>}
      </p>
      {rows.length === 0 ? <p className="sb-e360-muted">{hist.isLoading ? t('common.loading') : t('payH3.no_salary_history')}</p> : (
        <div className="sb-e360-table-wrap">
          <table className="sb-e360-table">
            <thead><tr>
              <th>{t('payH3.from')}</th><th className="is-num">{t('payOcean.col_basic')}</th>
              <th className="is-num">{t('payH3.allowances')}</th><th>{t('payH3.components')}</th>
              <th className="is-num">{t('payOcean.package_month')}</th><th>{t('payH3.note')}</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}><bdi dir="ltr">{r.effective_from}</bdi>{' '}
                    {r.id === current?.id && <span className="sb-pill sb-pill-good">{t('payH3.current')}</span>}
                    {r.effective_from > today() && <span className="sb-pill sb-pill-warn">{t('payH3.scheduled')}</span>}
                  </td>
                  <td className="is-num"><bdi dir="ltr">{fmt(Number(r.basic_salary))}</bdi></td>
                  <td className="is-num"><bdi dir="ltr">{fmt(Number(r.housing_allowance) + Number(r.transport_allowance) + Number(r.other_allowance))}</bdi></td>
                  <td>{compText(r) || '—'}</td>
                  <td className="is-num"><strong><bdi dir="ltr">{fmt(pkg(r))}</bdi></strong></td>
                  <td className="sb-e360-muted">{r.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sb-e360-muted">{t('payH3.salary_hint')}</p>
      {open && <SalaryModal employeeId={employeeId} current={current ?? rows[0]} components={(comps.data ?? []).filter((c) => c.is_active)} onClose={() => setOpen(false)} />}
    </section>
  );
}

function SalaryModal({ employeeId, current, components, onClose }: {
  employeeId: string; current?: EmployeeSalaryRow; components: SalaryComponent[]; onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [from, setFrom] = useState(firstOfNextMonth());
  const [v, setV] = useState({
    basic: String(current?.basic_salary ?? 0), housing: String(current?.housing_allowance ?? 0),
    transport: String(current?.transport_allowance ?? 0), other: String(current?.other_allowance ?? 0),
  });
  const [lines, setLines] = useState<{ component_id: string; amount: string }[]>(
    (current?.components ?? []).map((c) => ({ component_id: c.component_id, amount: String(c.amount) })));
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const n = (s: string) => Number(s) || 0;
  const bad = Object.values(v).some((x) => n(x) < 0) || lines.some((l) => !l.component_id || n(l.amount) < 0)
    || new Set(lines.map((l) => l.component_id)).size !== lines.length || !from;
  const save = useMutation({
    mutationFn: () => getAdapter().payroll.setSalary({
      employee_id: employeeId, from, basic: n(v.basic), housing: n(v.housing), transport: n(v.transport), other: n(v.other),
      components: lines.map((l) => ({ component_id: l.component_id, amount: n(l.amount) })), note: note.trim() || null,
    }),
    onSuccess: () => {
      for (const k of ['employee-salary', 'employee', 'employee-history', 'employees']) qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: (e: Error) => setErr(e.message),
  });
  const total = n(v.basic) + n(v.housing) + n(v.transport) + n(v.other);
  const field = (k: keyof typeof v, label: string) => (
    <Input label={label} type="number" min="0" step="0.01" dir="ltr" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} data-testid={`e360-sal-${k}`} />
  );
  return (
    <Modal open onClose={onClose} title={t('payH3.change_salary')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <Input label={t('payH3.applies_from')} type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="e360-sal-from" />
        <div className="grid grid-cols-2 gap-3">
          {field('basic', t('payOcean.col_basic'))}{field('housing', t('payOcean.f_housing'))}
          {field('transport', t('payOcean.f_transport'))}{field('other', t('payOcean.f_other'))}
        </div>
        <div>
          <p className="sb-gc-label">{t('payH3.components')}</p>
          {lines.map((l, i) => {
            const sc = components.find((c) => c.id === l.component_id);
            return (
              <div key={i} className="flex items-end gap-2" style={{ marginBottom: 8 }}>
                <div style={{ flex: 2 }}>
                  <Select aria-label={t('payH3.component')} value={l.component_id} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, component_id: e.target.value } : x)))}
                    options={[{ value: '', label: t('payH3.pick_component') }, ...components.map((c) => ({ value: c.id, label: `${c.name} (${t(`payH3.k_${c.kind}`)})` }))]} />
                </div>
                <div style={{ flex: 1 }}>
                  <Input aria-label={t('payH3.calc')} type="number" min="0" step="0.01" dir="ltr" value={l.amount}
                    placeholder={sc?.calc === 'percent_basic' ? '%' : '0.00'} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                </div>
                <button type="button" className="sb-icon-btn" aria-label={t('payOcean.remove_line')} onClick={() => setLines(lines.filter((_, j) => j !== i))}><X size={15} aria-hidden="true" /></button>
              </div>
            );
          })}
          {components.length > 0
            ? <button type="button" className="sb-e360-link" onClick={() => setLines([...lines, { component_id: '', amount: '' }])}><Plus size={13} aria-hidden="true" /> {t('payH3.add_component')}</button>
            : <p className="sb-e360-muted" style={{ margin: 0 }}>{t('payH3.no_components_go')}</p>}
        </div>
        <Input label={t('payH3.note')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('payH3.note_ph')} />
        <p className="sb-info-note" style={{ fontSize: 13 }}>
          {t('payH3.new_package', { amount: fmt(total) })} {t('payH3.salary_from_hint')}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button disabled={bad || save.isPending} onClick={() => { setErr(null); save.mutate(); }} data-testid="e360-sal-save">{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
