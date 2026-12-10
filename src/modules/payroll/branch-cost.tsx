/**
 * Payroll cost by branch (HRMS H3.7, decision P6) — /payroll/branch-cost.
 * Confirmed and paid runs only (draft and void never count). Each line keeps
 * the branch the employee was in when the run was built, so a transfer does
 * not move past cost. The total is checked against the Salaries & Wages
 * expense (6100) the same runs posted; gratuity accrual is company-wide (the
 * posting does not split it by person), so it is shown as its own line.
 * Leave salary paid outside a run is not included.
 */
import { useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { OceanPage } from '@/components/ocean-list';
import { ReportFigures, Num } from '@/components/ocean-report';
import { Select } from '@/ui/select';
import type { BranchRow, PayrollRunItemRow, PayrollRunRow } from '@/data/adapter';
import './employee-360/employee-360.css';

import { moneyFractionDigits, roundMoneyPlain } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const r2 = (n: number) => roundMoneyPlain(n);

interface Agg { branch_id: string | null; people: Set<string>; gross: number; ded: number; loan: number }

export default function BranchCostPage() {
  const { t, i18n } = useTranslation();
  const { company_id } = useAuthStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(12);
  const runsQ = useQuery<PayrollRunRow[]>({ queryKey: ['payroll_runs', company_id], queryFn: () => getAdapter().payroll.listRuns(company_id!), enabled: !!company_id });
  const branchesQ = useQuery<BranchRow[]>({ queryKey: ['e360-branches', company_id], queryFn: () => getAdapter().branches.list(company_id!), enabled: !!company_id });
  const runs = useMemo(() => (runsQ.data ?? []).filter((r) => (r.status === 'confirmed' || r.status === 'paid')
    && r.period_year === year && r.period_month >= from && r.period_month <= to), [runsQ.data, year, from, to]);
  const itemsQ = useQueries({ queries: runs.map((r) => ({ queryKey: ['payroll_run_items', r.id], queryFn: () => getAdapter().payroll.getItems(r.id) })) });
  const glQ = useQueries({ queries: runs.map((r) => ({
    queryKey: ['gl-lines', r.journal_entry_id], enabled: !!r.journal_entry_id,
    queryFn: () => getAdapter().accounting.getGLLines(r.journal_entry_id!),
  })) });
  const loading = runsQ.isLoading || itemsQ.some((q) => !q.isSuccess && !q.isError);

  const rows = useMemo(() => {
    const m = new Map<string, Agg>();
    itemsQ.forEach((q) => (q.data as PayrollRunItemRow[] | undefined)?.forEach((i) => {
      const k = i.branch_id ?? '';
      const a = m.get(k) ?? { branch_id: i.branch_id ?? null, people: new Set<string>(), gross: 0, ded: 0, loan: 0 };
      a.people.add(i.employee_id);
      a.gross += +i.basic_salary + +i.housing_allowance + +i.transport_allowance + +i.other_allowance + +i.overtime + +i.bonus;
      a.ded += +i.deductions; a.loan += +i.loan_repayment;
      m.set(k, a);
    }));
    return [...m.values()].sort((a, b) => (b.gross - b.ded) - (a.gross - a.ded));
  }, [itemsQ]);
  const name = (id: string | null) => (id ? (branchesQ.data ?? []).find((b) => b.id === id)?.name ?? '—' : t('payH3.no_branch'));
  const salary = r2(rows.reduce((s, a) => s + a.gross - a.ded, 0));
  const gratuity = r2(runs.reduce((s, r) => s + (Number(r.total_gratuity) || 0), 0));
  // Compare only once every run's lines and postings are in (a partial sum would look like a mismatch).
  const glReady = glQ.length > 0 && glQ.every((q) => q.isSuccess) && itemsQ.every((q) => q.isSuccess);
  const posted = r2(glQ.reduce((s, q) => s + ((q.data ?? []) as { account_code: string; debit: number; credit: number }[])
    .filter((l) => l.account_code === '6100').reduce((x, l) => x + +l.debit - +l.credit, 0), 0));
  const total = r2(salary + gratuity);
  const matches = glReady && Math.abs(posted - total) < 0.01;
  const month = (m: number) => new Date(2000, m - 1, 1).toLocaleString(i18n.language, { month: 'short' });
  const years = [...new Set([now.getFullYear(), ...(runsQ.data ?? []).map((r) => r.period_year)])].sort((a, b) => b - a);

  return (
    <OceanPage testid="branch-cost" title={t('payH3.branch_cost')} subtitle={t('payH3.branch_cost_sub')}>
      <div className="flex flex-col gap-4">
        <div className="sb-card sb-e360-card">
          <div className="grid grid-cols-3 gap-3" style={{ maxWidth: 480 }}>
            <Select label={t('payH3.year')} value={String(year)} onChange={(e) => setYear(Number(e.target.value))} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
            <Select label={t('payH3.from')} value={String(from)} onChange={(e) => setFrom(Number(e.target.value))} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: month(i + 1) }))} />
            <Select label={t('payH3.to')} value={String(to)} onChange={(e) => setTo(Number(e.target.value))} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: month(i + 1) }))} />
          </div>
        </div>
        <div className="sb-card sb-rpt-card">
          <ReportFigures figures={[
            { label: t('payH3.runs_counted'), value: <Num>{String(runs.length)}</Num> },
            { label: t('payH3.salary_cost'), value: <Num>{fmt(salary)}</Num> },
            { label: t('payH3.gratuity_accrued'), value: <Num>{fmt(gratuity)}</Num> },
            { label: t('payH3.total_cost'), value: <Num>{fmt(total)}</Num>, tone: 'brand' },
          ]} />
        </div>
        <section className="sb-card sb-e360-card">
          {loading ? <p className="sb-e360-muted">{t('common.loading')}</p> : rows.length === 0 ? <p className="sb-e360-muted">{t('payH3.no_runs_period')}</p> : (
            <div className="sb-e360-table-wrap">
              <table className="sb-e360-table" data-testid="branch-cost-table">
                <thead><tr>
                  <th>{t('emp360.f_branch')}</th><th className="is-num">{t('payH3.people')}</th>
                  <th className="is-num">{t('payOcean.col_gross')}</th><th className="is-num">{t('payOcean.col_deductions')}</th>
                  <th className="is-num">{t('payH3.salary_cost')}</th><th className="is-num">{t('payH3.share')}</th>
                  <th className="is-num">{t('payOcean.col_loan')}</th><th className="is-num">{t('payOcean.col_net')}</th>
                </tr></thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.branch_id ?? 'none'}>
                      <td>{name(a.branch_id)}</td>
                      <td className="is-num">{a.people.size}</td>
                      <td className="is-num"><bdi dir="ltr">{fmt(a.gross)}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmt(a.ded)}</bdi></td>
                      <td className="is-num"><strong><bdi dir="ltr">{fmt(a.gross - a.ded)}</bdi></strong></td>
                      <td className="is-num"><bdi dir="ltr">{salary ? `${Math.round(((a.gross - a.ded) / salary) * 1000) / 10}%` : '—'}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmt(a.loan)}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmt(a.gross - a.ded - a.loan)}</bdi></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td><strong>{t('payH3.salary_cost')}</strong></td><td /><td /><td />
                    <td className="is-num"><strong><bdi dir="ltr">{fmt(salary)}</bdi></strong></td><td /><td /><td /></tr>
                  <tr><td>{t('payH3.gratuity_company')}</td><td /><td /><td />
                    <td className="is-num"><bdi dir="ltr">{fmt(gratuity)}</bdi></td><td /><td /><td /></tr>
                  <tr><td><strong>{t('payH3.total_cost')}</strong></td><td /><td /><td />
                    <td className="is-num"><strong><bdi dir="ltr" data-testid="branch-cost-total">{fmt(total)}</bdi></strong></td><td /><td /><td /></tr>
                </tfoot>
              </table>
            </div>
          )}
          {runs.length > 0 && (glReady ? (
            <p className={`sb-alert ${matches ? 'sb-alert-good' : 'sb-alert-warn'}`} style={{ fontWeight: 400, marginTop: 12 }} data-testid="branch-cost-check">
              {matches ? <CheckCircle2 size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}{' '}
              {matches ? t('payH3.matches_6100', { amount: fmt(posted) }) : t('payH3.differs_6100', { posted: fmt(posted), total: fmt(total) })}
            </p>
          ) : null)}
          <p className="sb-e360-muted">{t('payH3.branch_cost_hint')}</p>
        </section>
      </div>
    </OceanPage>
  );
}
