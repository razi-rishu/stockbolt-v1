/**
 * All leave requests (HR, payroll.read): search and filter, see the approval
 * trail, cancel approved leave (days return to the balance), record leave
 * agreed on paper, and adjust a balance (opening, correction, encashment).
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, Scale } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { Modal } from '@/ui/modal';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { EmployeeRow, LeaveRequestRow, LeaveStepRow, LeaveType } from '@/data/adapter';
import { fmtDays, iso, statusPill } from './leave-helpers';
import { RequestModal } from './request-modal';

export function HrRequestsTab({ types }: { types: LeaveType[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('hr.write');
  const canPay = useHasPermission('payroll.read');
  const y = new Date().getFullYear();
  const [from, setFrom] = useState(`${y}-01-01`);
  const [to, setTo] = useState(`${y}-12-31`);
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<LeaveRequestRow | null>(null);
  const [recording, setRecording] = useState(false);
  const [adjusting, setAdjusting] = useState(false);

  const emps = useQuery<EmployeeRow[]>({
    queryKey: ['employees', company_id, true, canPay],
    // phase169 — HR without payroll: the list without pay or bank fields.
    queryFn: () => (canPay ? getAdapter().employees.list(company_id!, { includeInactive: true }) : getAdapter().employees.listHr(true)), enabled: !!company_id,
  });
  const q = useQuery<LeaveRequestRow[]>({ queryKey: ['leave-requests', from, to], queryFn: () => getAdapter().leave.listRequests(from, to) });
  const empOf = (id: string) => (emps.data ?? []).find((e) => e.id === id);
  const typeOf = (id: string) => types.find((x) => x.id === id);
  const rows = useMemo(() => (q.data ?? []).filter((r) => {
    if (status && r.status !== status) return false;
    if (type && r.leave_type_id !== type) return false;
    if (!search.trim()) return true;
    const e = empOf(r.employee_id); const s = search.trim().toLowerCase();
    return [e?.name, e?.code].some((v) => (v ?? '').toLowerCase().includes(s));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [q.data, status, type, search, emps.data]);

  return (
    <div className="flex flex-col gap-3" data-testid="leave-hr">
      <div className="sb-card sb-empdir-filters">
        <label className="sb-empdir-search"><input type="search" value={search} placeholder={t('leave.search_ph')} aria-label={t('leave.search_ph')} onChange={(e) => setSearch(e.target.value)} /></label>
        <input type="date" className="sb-team-select" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('leave.f_from')} />
        <input type="date" className="sb-team-select" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('leave.f_to')} />
        <select className="sb-team-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('emp360.col_status')}>
          <option value="">{t('leave.all_status')}</option>
          {['pending', 'approved', 'returned', 'rejected', 'cancelled'].map((s) => <option key={s} value={s}>{t(`leave.st_${s}`)}</option>)}
        </select>
        <select className="sb-team-select" value={type} onChange={(e) => setType(e.target.value)} aria-label={t('leave.f_type')}>
          <option value="">{t('leave.all_types')}</option>
          {types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {canWrite && (
          <span style={{ display: 'flex', gap: 8, marginInlineStart: 'auto' }}>
            <button type="button" className="sb-gc-btn" onClick={() => setAdjusting(true)} data-testid="leave-adjust-open"><Scale size={15} aria-hidden="true" /> {t('leave.adjust')}</button>
            <button type="button" className="sb-primary-btn sb-btn-inline" onClick={() => setRecording(true)} data-testid="leave-hr-new"><CalendarPlus size={16} aria-hidden="true" /> {t('leave.hr_new')}</button>
          </span>
        )}
      </div>
      <div className="sb-card sb-e360-card">
        {q.isLoading ? <p className="sb-e360-muted">{t('common.loading')}</p> : rows.length === 0 ? <p className="sb-e360-muted">{t('leave.none_found')}</p> : (
          <div className="sb-e360-table-wrap">
            <table className="sb-e360-table">
              <thead><tr><th>{t('leave.f_employee')}</th><th>{t('leave.f_type')}</th><th>{t('leave.f_from')}</th><th>{t('leave.f_to')}</th><th className="is-num">{t('leave.days')}</th><th>{t('emp360.col_status')}</th></tr></thead>
              <tbody>
                {rows.slice(0, 500).map((r) => {
                  const e = empOf(r.employee_id);
                  return (
                    <tr key={r.id} className="is-link" onClick={() => setOpen(r)} style={{ cursor: 'pointer' }} data-testid="leave-hr-row">
                      <td>{e?.name ?? '—'} {e?.code && <bdi dir="ltr" className="sb-acct-code">{e.code}</bdi>}</td>
                      <td>{typeOf(r.leave_type_id)?.name ?? '—'}</td>
                      <td><bdi dir="ltr">{r.date_from}</bdi></td><td><bdi dir="ltr">{r.date_to}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmtDays(r.days)}</bdi></td>
                      <td><span className={`sb-pill ${statusPill(r.status)}`}>{t(`leave.st_${r.status}`)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {open && <RequestDetail row={open} employee={empOf(open.employee_id)} type={typeOf(open.leave_type_id)} canWrite={canWrite}
        employees={emps.data ?? []} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); for (const k of ['leave-requests', 'leave-calendar', 'leave-inbox', 'hr-context']) qc.invalidateQueries({ queryKey: [k] }); }} />}
      {recording && <RequestModal mode="hr" types={types.filter((x) => x.is_active)} employees={emps.data ?? []} onClose={() => setRecording(false)} />}
      {adjusting && <AdjustModal types={types} employees={emps.data ?? []} onClose={() => setAdjusting(false)} />}
    </div>
  );
}

function RequestDetail({ row, employee, type, canWrite, employees, onClose, onChanged }: {
  row: LeaveRequestRow; employee?: EmployeeRow; type?: LeaveType; canWrite: boolean; employees: EmployeeRow[];
  onClose: () => void; onChanged: () => void;
}) {
  const { t } = useTranslation();
  const steps = useQuery<LeaveStepRow[]>({ queryKey: ['leave-steps', row.id], queryFn: () => getAdapter().leave.steps(row.id) });
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const cancel = useMutation({ mutationFn: () => getAdapter().leave.cancel(row.id, note || null), onSuccess: onChanged, onError: (e: Error) => setErr(e.message) });
  const who = (id: string | null) => (id ? employees.find((e) => e.id === id)?.name ?? '—' : t('leave.kind_hr'));
  return (
    <Modal open onClose={onClose} title={`${employee?.name ?? ''} · ${type?.name ?? ''}`}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3" data-testid="leave-detail">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <p style={{ margin: 0 }}>
          <bdi dir="ltr">{row.date_from}</bdi> → <bdi dir="ltr">{row.date_to}</bdi> · <bdi dir="ltr">{fmtDays(row.days)}</bdi> {t('leave.days')}
          {' '}<span className={`sb-pill ${statusPill(row.status)}`}>{t(`leave.st_${row.status}`)}</span>
        </p>
        {row.reason && <p className="sb-leave-note" style={{ margin: 0 }}>{row.reason}</p>}
        <p className="sb-e360-sec" style={{ marginBottom: 0 }}>{t('leave.trail')}</p>
        <ol className="sb-e360-timeline">
          {(steps.data ?? []).map((s) => (
            <li key={s.id}><span className="sb-e360-tl-dot" aria-hidden="true" />
              <div>
                <p className="sb-e360-tl-text">{t(`leave.a_${s.action}`)} · {s.by_employee ? who(s.by_employee) : t('leave.kind_hr')}{s.to_employee && <> → {who(s.to_employee)}</>}</p>
                <p className="sb-e360-muted" style={{ margin: 0 }}><bdi dir="ltr">{s.created_at.slice(0, 16).replace('T', ' ')}</bdi>{s.note && <> · {s.note}</>}</p>
              </div>
            </li>
          ))}
        </ol>
        {canWrite && ['pending', 'returned', 'approved'].includes(row.status) && (
          <>
            <label className="sb-gc-field">
              <span className="sb-gc-label">{row.status === 'approved' ? t('leave.reason_required') : t('leave.note_optional')}</span>
              <textarea className="sb-e360-notes" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>{t('common.close')}</Button>
              <Button variant="primary" style={{ background: 'var(--sb-danger)' }} disabled={cancel.isPending || (row.status === 'approved' && !note.trim())}
                onClick={() => cancel.mutate()} data-testid="leave-cancel">
                {row.status === 'approved' ? t('leave.cancel_approved') : t('leave.withdraw')}
              </Button>
            </div>
            {row.status === 'approved' && <p className="sb-e360-muted" style={{ margin: 0 }}>{t('leave.cancel_hint')}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

function AdjustModal({ types, employees, onClose }: { types: LeaveType[]; employees: EmployeeRow[]; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [emp, setEmp] = useState(''); const [type, setType] = useState(types.find((x) => x.needs_balance)?.id ?? '');
  const [kind, setKind] = useState<'opening' | 'adjustment' | 'encashment'>('adjustment');
  const [days, setDays] = useState(''); const [date, setDate] = useState(iso(new Date())); const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const bal = useQuery({ queryKey: ['leave-balance', emp, type], queryFn: () => getAdapter().leave.balance(emp, type), enabled: !!emp && !!type, retry: false });
  const save = useMutation({
    mutationFn: () => getAdapter().leave.adjust(emp, type, kind, Number(days), date, note),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['leave-balance'] }); qc.invalidateQueries({ queryKey: ['my-leave'] }); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Modal open onClose={onClose} title={t('leave.adjust_title')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3" data-testid="leave-adjust">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <Select label={t('leave.f_employee')} value={emp} onChange={(e) => setEmp(e.target.value)}
          options={[{ value: '', label: t('leave.pick_employee') }, ...employees.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.code ? `${x.code} · ${x.name}` : x.name }))]} />
        <Select label={t('leave.f_type')} value={type} onChange={(e) => setType(e.target.value)}
          options={types.filter((x) => x.needs_balance).map((x) => ({ value: x.id, label: x.name }))} />
        {bal.data && <p className="sb-e360-muted" style={{ margin: 0 }}>{t('leave.current_balance', { n: fmtDays(bal.data.balance) })}</p>}
        <Select label={t('leave.adj_kind')} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}
          options={[{ value: 'opening', label: t('leave.adj_opening') }, { value: 'adjustment', label: t('leave.adj_adjustment') }, { value: 'encashment', label: t('leave.adj_encashment') }]} />
        <div className="grid grid-cols-2 gap-3">
          <Input label={kind === 'adjustment' ? t('leave.adj_days_signed') : t('leave.days')} type="number" step="0.5" dir="ltr" value={days} onChange={(e) => setDays(e.target.value)} />
          <Input label={t('leave.adj_date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <label className="sb-gc-field">
          <span className="sb-gc-label">{t('leave.reason_required')}</span>
          <textarea className="sb-e360-notes" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={save.isPending || !emp || !type || !Number(days) || !note.trim()} onClick={() => save.mutate()}>{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
