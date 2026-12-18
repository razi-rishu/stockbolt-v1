/**
 * My leave (HRMS H2): the signed-in employee's balances and requests.
 * Balances come from the leave ledger (never stored); a returned request can
 * be changed and sent again; a pending one can be withdrawn.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, RotateCcw, X } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { LeaveType, MyLeave, MyLeaveRequest } from '@/data/adapter';
import { fmtDays, statusPill } from './leave-helpers';
import { RequestModal } from './request-modal';
import { LoadingSkeleton } from '@/ui/states';

/** The request form's view of a type, built from my_leave (employees cannot read leave_types). */
function typesFrom(data: MyLeave | undefined): LeaveType[] {
  return (data?.balances ?? []).map((b, i) => ({
    id: b.leave_type_id, company_id: '', code: b.code, name: b.leave_type, name_ar: b.leave_type_ar, pay_kind: b.pay_kind,
    needs_balance: b.needs_balance, requires_document: b.requires_document, allow_half_day: b.allow_half_day,
    max_days_per_request: b.max_days_per_request, gender_only: null, color: null, is_active: true, sort_order: i,
  }));
}

export function MyLeaveTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery<MyLeave>({ queryKey: ['my-leave'], queryFn: () => getAdapter().leave.myLeave() });
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState<MyLeaveRequest | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: (id: string) => getAdapter().leave.cancel(id),
    onSuccess: () => { for (const k of ['my-leave', 'leave-inbox', 'hr-context', 'leave-calendar']) qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e: Error) => setErr(e.message),
  });
  const data = q.data;
  // Only leave types that have a policy for me can be asked for.
  const mine = typesFrom(data);

  if (q.isLoading) return <LoadingSkeleton />;
  if (!data?.employee_id) return <div className="sb-card sb-empty">{t('leave.not_linked')}</div>;

  return (
    <div className="flex flex-col gap-3" data-testid="leave-my">
      {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
      <div className="flex justify-end">
        <button type="button" className="sb-primary-btn sb-btn-inline" onClick={() => setAsking(true)} disabled={mine.length === 0} data-testid="leave-ask">
          <CalendarPlus size={18} aria-hidden="true" /> {t('leave.ask')}
        </button>
      </div>
      {data.balances.length === 0
        ? <div className="sb-card sb-empty">{t('leave.no_policy_for_me')}</div>
        : (
          <div className="sb-leave-balances">
            {data.balances.map((b) => (
              <div key={b.leave_type_id} className="sb-card sb-leave-bal" data-testid="leave-balance-card">
                <p className="sb-leave-bal-name">{b.leave_type}</p>
                {b.needs_balance ? (
                  <>
                    <p className="sb-leave-bal-num"><bdi dir="ltr">{fmtDays(b.available)}</bdi> <span>{t('leave.days_available')}</span></p>
                    <p className="sb-e360-muted" style={{ margin: 0 }}>
                      {t('leave.bal_line', { earned: fmtDays(Number(b.opening) + Number(b.accrued) + Number(b.adjusted)), taken: fmtDays(b.taken), pending: fmtDays(b.pending) })}
                      {Number(b.expired) > 0 && <> · {t('leave.bal_lapsed', { n: fmtDays(b.expired) })}</>}
                      {Number(b.encashed) > 0 && <> · {t('leave.bal_paid', { n: fmtDays(b.encashed) })}</>}
                    </p>
                  </>
                ) : <p className="sb-e360-muted" style={{ margin: 0 }}>{t('leave.no_balance_type')}</p>}
              </div>
            ))}
          </div>
        )}
      <section className="sb-card sb-e360-card">
        <p className="sb-e360-sec">{t('leave.my_requests')}</p>
        {data.requests.length === 0 ? <p className="sb-e360-muted">{t('leave.none_yet')}</p> : (
          <div className="sb-e360-table-wrap">
            <table className="sb-e360-table">
              <thead><tr><th>{t('leave.f_type')}</th><th>{t('leave.f_from')}</th><th>{t('leave.f_to')}</th><th className="is-num">{t('leave.days')}</th><th>{t('emp360.col_status')}</th><th /></tr></thead>
              <tbody>
                {data.requests.map((r) => (
                  <tr key={r.id}>
                    <td>{r.leave_type}{r.half_day !== 'none' && <span className="sb-e360-muted"> · {t(`leave.half_${r.half_day}`)}</span>}</td>
                    <td><bdi dir="ltr">{r.date_from}</bdi></td><td><bdi dir="ltr">{r.date_to}</bdi></td>
                    <td className="is-num"><bdi dir="ltr">{fmtDays(r.days)}</bdi></td>
                    <td>
                      <span className={`sb-pill ${statusPill(r.status)}`}>{t(`leave.st_${r.status}`)}</span>
                      {r.status === 'returned' && r.last_note && <span className="sb-leave-note">{r.last_note}</span>}
                    </td>
                    <td style={{ textAlign: 'end' }}>
                      {r.status === 'returned' && (
                        <button type="button" className="sb-e360-link" onClick={() => setEditing(r)}><RotateCcw size={13} aria-hidden="true" /> {t('leave.change_resend')}</button>
                      )}
                      {(r.status === 'pending' || r.status === 'returned') && (
                        <button type="button" className="sb-e360-link" style={{ marginInlineStart: 10 }} disabled={cancel.isPending}
                          onClick={() => { if (window.confirm(t('leave.withdraw_confirm'))) cancel.mutate(r.id); }}>
                          <X size={13} aria-hidden="true" /> {t('leave.withdraw')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {asking && <RequestModal mode="self" employeeId={data.employee_id} types={mine} onClose={() => setAsking(false)} />}
      {editing && (
        <RequestModal mode="self" employeeId={data.employee_id} onClose={() => setEditing(null)}
          types={mine.filter((x) => x.id === editing.leave_type_id)}
          edit={{ id: editing.id, leave_type_id: editing.leave_type_id, date_from: editing.date_from,
                  date_to: editing.date_to, half_day: editing.half_day, reason: editing.reason }} />
      )}
    </div>
  );
}
