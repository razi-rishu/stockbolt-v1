/**
 * Employee page (2026-12) — one person's leave: balance per leave type (from
 * the leave engine, never stored here), their requests, and leave salary paid.
 * Balances need hr.read; leave salary needs payroll.read. Recording leave
 * opens the existing HR leave form with this person already chosen.
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CalendarDays, History, Plus, Wallet } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { LeaveBalance, LeaveRequestRow, LeaveSalaryRow, LeaveType } from '@/data/adapter';
import { fmtDays, statusPill } from '../../leave/leave-helpers';
import type { Draft } from './draft';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

export interface TypeBalance { type: LeaveType; bal: LeaveBalance | null }

/** Leave types this person can take, with their balance. */
export function useEmployeeLeave(employeeId: string, draft: Draft, enabled: boolean) {
  const typesQ = useQuery<LeaveType[]>({ queryKey: ['leave-types'], queryFn: () => getAdapter().leave.listTypes(), enabled, retry: false });
  const types = (typesQ.data ?? []).filter((x) => x.is_active && x.needs_balance && (!x.gender_only || !draft.gender || x.gender_only === draft.gender));
  const bals = useQueries({
    queries: types.map((x) => ({
      queryKey: ['leave-balance', employeeId, x.id],
      queryFn: () => getAdapter().leave.balance(employeeId, x.id),
      enabled, retry: false,
    })),
  });
  const balances: TypeBalance[] = types.map((type, i) => ({ type, bal: (bals[i]?.data as LeaveBalance | undefined) ?? null }));
  return { allTypes: typesQ.data ?? [], balances, loading: typesQ.isLoading || bals.some((b) => b.isLoading) };
}

/** Days the person is entitled to so far (opening + accrued + adjustments). */
export const entitled = (b: LeaveBalance) => Number(b.opening) + Number(b.accrued) + Number(b.adjusted);

export function LeaveBars({ balances }: { balances: TypeBalance[] }) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  const shown = balances.filter((b) => b.bal);
  if (shown.length === 0) return <p className="sb-e360-muted">{t('emp360.leave_no_balance')}</p>;
  return (
    <ul className="sb-e360-lbars">
      {shown.map(({ type, bal }) => {
        const ent = entitled(bal!);
        const pct = ent > 0 ? Math.max(0, Math.min(100, Math.round((Number(bal!.available) / ent) * 100))) : 0;
        return (
          <li key={type.id}>
            <span className="sb-e360-lbar-name">{ar && type.name_ar ? type.name_ar : type.name}</span>
            <span className="sb-e360-lbar" aria-hidden="true"><span style={{ width: `${pct}%`, background: type.color || undefined }} /></span>
            <span className="sb-e360-lbar-num"><bdi dir="ltr">{fmtDays(Number(bal!.available))}{ent > 0 ? ` / ${fmtDays(ent)}` : ''}</bdi></span>
          </li>
        );
      })}
    </ul>
  );
}

export function LeaveSection({ employeeId, companyId, draft, canPay, onRecord }: {
  employeeId: string; companyId: string; draft: Draft; canPay: boolean; onRecord?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  const { allTypes, balances, loading } = useEmployeeLeave(employeeId, draft, true);
  const reqQ = useQuery<LeaveRequestRow[]>({
    queryKey: ['leave-requests', 'employee', employeeId],
    queryFn: () => getAdapter().leave.listForEmployee(employeeId), retry: false,
  });
  const salQ = useQuery<LeaveSalaryRow[]>({
    queryKey: ['leave_salary', companyId],
    queryFn: () => getAdapter().payroll.listLeaveSalary(companyId), enabled: canPay,
  });
  const typeName = (id: string) => {
    const x = allTypes.find((y) => y.id === id);
    return x ? (ar && x.name_ar ? x.name_ar : x.name) : '—';
  };
  const reqs = reqQ.data ?? [];
  const salary = (salQ.data ?? []).filter((l) => l.employee_id === employeeId);

  return (
    <div className="sb-e360-main" data-testid="e360-section-leave">
      <section className="sb-card sb-e360-card">
        <p className="sb-e360-sec"><CalendarDays size={16} aria-hidden="true" /> {t('emp360.leave_balance')}</p>
        {loading ? <p className="sb-e360-muted">{t('common.loading')}</p> : (
          balances.some((b) => b.bal) ? (
            <div className="sb-e360-stats">
              {balances.filter((b) => b.bal).map(({ type, bal }) => (
                <div key={type.id} className="sb-e360-stat">
                  <span className="sb-e360-stat-label">{ar && type.name_ar ? type.name_ar : type.name}</span>
                  <span className="sb-e360-stat-num"><bdi dir="ltr">{fmtDays(Number(bal!.available))}</bdi></span>
                  <span className="sb-e360-stat-note">
                    {t('emp360.leave_detail', { taken: fmtDays(Number(bal!.taken)), pending: fmtDays(Number(bal!.pending)) })}
                  </span>
                </div>
              ))}
            </div>
          ) : <p className="sb-e360-muted">{t('emp360.leave_no_balance')}</p>
        )}
      </section>

      <section className="sb-card sb-e360-card">
        <p className="sb-e360-sec"><History size={16} aria-hidden="true" /> {t('emp360.leave_requests')}
          {onRecord && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={onRecord} data-testid="e360-leave-record">
            <Plus size={14} aria-hidden="true" /> {t('leave.record')}</button>}
        </p>
        {reqs.length === 0 ? <p className="sb-e360-muted">{reqQ.isLoading ? t('common.loading') : t('emp360.leave_requests_none')}</p> : (
          <div className="sb-e360-table-wrap">
            <table className="sb-e360-table">
              <thead><tr>
                <th>{t('leave.f_type')}</th><th>{t('leave.f_from')}</th><th>{t('leave.f_to')}</th>
                <th className="is-num">{t('leave.days')}</th><th>{t('emp360.col_status')}</th>
              </tr></thead>
              <tbody>
                {reqs.map((r) => (
                  <tr key={r.id}>
                    <td>{typeName(r.leave_type_id)}</td>
                    <td><bdi dir="ltr">{r.date_from}</bdi></td>
                    <td><bdi dir="ltr">{r.date_to}</bdi></td>
                    <td className="is-num"><bdi dir="ltr">{fmtDays(Number(r.days))}</bdi></td>
                    <td><span className={`sb-pill ${statusPill(r.status)}`}>{t(`leave.st_${r.status}`)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canPay && (
        <section className="sb-card sb-e360-card" data-testid="e360-profile-leave">
          <p className="sb-e360-sec"><Wallet size={16} aria-hidden="true" /> {t('emp360.sec_leave_history')}</p>
          {salary.length === 0 ? <p className="sb-e360-muted">{salQ.isLoading ? t('common.loading') : t('emp360.leave_none')}</p> : (
            <div className="sb-e360-table-wrap">
              <table className="sb-e360-table">
                <thead><tr>
                  <th>{t('emp360.col_from')}</th><th>{t('emp360.col_to')}</th><th className="is-num">{t('payOcean.days')}</th>
                  <th className="is-num">{t('emp360.col_amount')}</th><th>{t('emp360.col_status')}</th>
                </tr></thead>
                <tbody>
                  {salary.map((l) => (
                    <tr key={l.id}>
                      <td><bdi dir="ltr">{l.leave_from ?? '—'}</bdi></td>
                      <td><bdi dir="ltr">{l.leave_to ?? '—'}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{Number(l.days)}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmt(Number(l.amount))}</bdi></td>
                      <td><span className="sb-pill sb-pill-muted">{t(`emp360.run_${l.status}`, { defaultValue: l.status })}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
