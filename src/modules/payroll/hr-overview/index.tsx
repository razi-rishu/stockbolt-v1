/**
 * HR overview (2026-12) — the company-wide HR page: head count, where people
 * work, who is away today, leave waiting for approval, what is coming up
 * (leave, document expiry, contract and probation ends, anniversaries), leave
 * taken this year and, for payroll users, the recent payroll totals.
 *
 * Read-only. Every figure is derived from the employee rows, the leave
 * calendar and payroll runs the other HR pages already read; nothing is
 * stored. Attendance and recruitment are not built, so they are not shown.
 */
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, Building2, CalendarClock, CalendarDays, Inbox, Palmtree, PieChart as PieIcon, Plus, Users, Wallet,
} from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { useCompanyCountry, useCompanyCurrency } from '@/hooks/use-company-currency';
import { formatCurrency } from '@/lib/locale';
import { OceanPage } from '@/components/ocean-list';
import type { BranchRow, EmployeeRow, LeaveCalendarRow, LeaveInboxRow, LeaveType, PayrollRunRow } from '@/data/adapter';
import { iso } from '../../leave/leave-helpers';
import { useHrContext } from '../../leave/use-hr-context';
import { ApprovalList, CardHead, EventList, Kpi, LeaveTypeBars, PayBars, WorkforceDonut } from './cards';
import { awayOn, companyEvents, isUrgent, joinedIn, leaveByType, payrollMonths, workforceBy } from './overview-data';
import '@/styles/stockbolt-ocean-teal.css';
import '../employee-360/employee-360.css';
import './hr-overview.css';
import { LoadingSkeleton } from '@/ui/states';

const GCC = ['AE', 'SA', 'KW', 'BH', 'OM', 'QA'];

function useOverviewData(canPay: boolean, canHr: boolean) {
  const { company_id } = useAuthStore();
  const today = new Date();
  // Leave from 1 January to two weeks ahead; the calendar accepts at most ~400 days.
  const from = `${today.getFullYear()}-01-01`;
  const ahead = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14);
  const cap = new Date(today.getFullYear(), 0, 1 + 399);
  const to = iso(ahead < cap ? ahead : cap);

  const emps = useQuery<EmployeeRow[]>({
    queryKey: ['employees', company_id, true, canPay],
    queryFn: () => (canPay ? getAdapter().employees.list(company_id!, { includeInactive: true }) : getAdapter().employees.listHr(true)),
    enabled: !!company_id,
  });
  const branches = useQuery<BranchRow[]>({ queryKey: ['e360-branches', company_id], queryFn: () => getAdapter().branches.list(company_id!), enabled: !!company_id });
  const cal = useQuery<LeaveCalendarRow[]>({
    queryKey: ['leave-calendar', from, to, ''],
    // Leave not set up on this database yet: no leave figures, no error.
    queryFn: async () => { try { return await getAdapter().leave.calendar(from, to, null); } catch { return []; } },
    enabled: !!company_id,
  });
  const inbox = useQuery<LeaveInboxRow[]>({
    queryKey: ['leave-inbox'],
    queryFn: async () => { try { return await getAdapter().leave.inbox(); } catch { return []; } },
  });
  const types = useQuery<LeaveType[]>({ queryKey: ['leave-types'], queryFn: () => getAdapter().leave.listTypes(), enabled: canHr, retry: false });
  const runs = useQuery<PayrollRunRow[]>({ queryKey: ['payroll_runs', company_id], queryFn: () => getAdapter().payroll.listRuns(company_id!), enabled: !!company_id && canPay });
  return { today, from, emps, branches, cal, inbox, types, runs };
}

export default function HrOverviewPage() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  const navigate = useNavigate();
  const canPay = useHasPermission('payroll.read');
  const canHr = useHasPermission('hr.read');
  const canWrite = useHasPermission('hr.write');
  const country = useCompanyCountry() ?? 'AE';
  const gcc = GCC.includes(country);
  const idLabel = country === 'AE' ? t('payOcean.f_emirates_id') : t('emp360.doc_national_id');
  const currency = useCompanyCurrency();
  const money = (n: number) => formatCurrency(n, currency);
  const hrCtx = useHrContext();
  const d = useOverviewData(canPay, canHr);

  const emps = d.emps.data ?? [];
  const branches = d.branches.data ?? [];
  const cal = d.cal.data ?? [];
  const todayIso = iso(d.today);

  const v = useMemo(() => {
    const active = emps.filter((e) => e.is_active);
    const branchName = new Map(branches.map((b) => [b.id, b.name]));
    const byBranch = branches.length > 0;
    const slices = workforceBy(active, (e) => (byBranch ? branchName.get(e.branch_id ?? '') : e.department),
      byBranch ? t('hrOv.no_branch') : t('hrOv.no_department'), t('dashboardOcean.others'));
    const events = companyEvents(emps, cal, { gcc }, d.today);
    return {
      active, byBranch, slices, events,
      urgent: events.filter(isUrgent).length,
      away: awayOn(cal, todayIso),
      joined: joinedIn(emps, todayIso.slice(0, 7)),
      departments: new Set(active.map((e) => (e.department ?? '').trim()).filter(Boolean)).size,
      leaveTypes: leaveByType(cal, d.from, todayIso),
      months: payrollMonths(d.runs.data ?? []),
      draftRuns: (d.runs.data ?? []).filter((r) => r.status === 'draft').length,
    };
  }, [emps, branches, cal, gcc, todayIso, d.from, d.runs.data, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameAr = new Map((d.types.data ?? []).map((x) => [x.name, x.name_ar]));
  const typeName = (n: string) => (ar && nameAr.get(n)) || n;
  const pending = d.inbox.data ?? [];
  const lastPay = v.months[v.months.length - 1];
  const prevPay = v.months[v.months.length - 2];
  const payDelta = lastPay && prevPay && prevPay.net > 0 ? Math.round(((lastPay.net - prevPay.net) / prevPay.net) * 100) : null;
  const ym = (m: { year: number; month: number }) => `${m.year}-${String(m.month).padStart(2, '0')}`;

  return (
    <OceanPage testid="hr-overview" title={t('hrOv.title')} subtitle={t('hrOv.subtitle')}
      actions={canWrite ? (
        <button type="button" className="sb-primary-btn sb-btn-inline" onClick={() => navigate('/payroll/employees/new')}>
          <Plus size={18} aria-hidden="true" />{t('hrOv.add_employee')}
        </button>
      ) : undefined}>
      {d.emps.isLoading ? <LoadingSkeleton /> : (
        <div className="sb-hro">
          <div className="sb-e360-kpis sb-hro-kpis" data-testid="hro-kpis">
            <Kpi icon={<Users size={18} />} tone="brand" label={t('hrOv.k_employees')} value={v.active.length} to="/payroll/employees"
              note={v.joined > 0 ? t('hrOv.joined_month', { count: v.joined }) : t('hrOv.inactive_n', { count: emps.length - v.active.length })} />
            <Kpi icon={<Building2 size={18} />} tone="good" label={v.byBranch ? t('hrOv.k_branches') : t('hrOv.k_departments')}
              value={v.byBranch ? branches.length : v.departments} />
            <Kpi icon={<Palmtree size={18} />} tone="warn" label={t('hrOv.k_on_leave')} value={v.away.length}
              note={v.active.length > 0 ? t('hrOv.pct_staff', { pct: Math.round((v.away.length / v.active.length) * 100) }) : undefined} to="/leave?tab=calendar" />
            <Kpi icon={<Inbox size={18} />} tone={pending.length ? 'warn' : 'good'} label={t('hrOv.k_pending')}
              value={hrCtx.data?.pending_approvals ?? pending.length} to="/leave?tab=approvals" />
            <Kpi icon={<AlertTriangle size={18} />} tone={v.urgent ? 'bad' : 'good'} label={t('hrOv.k_attention')} value={v.urgent}
              note={t('hrOv.attention_note')} />
            {canPay && (
              <Kpi icon={<Wallet size={18} />} tone="brand" label={t('hrOv.k_payroll')} to="/payroll/runs"
                value={lastPay ? <bdi dir="ltr">{money(lastPay.net)}</bdi> : '—'}
                note={lastPay ? <><bdi dir="ltr">{ym(lastPay)}</bdi>{payDelta !== null ? ` · ${payDelta > 0 ? '+' : ''}${payDelta}%` : ''}</> : t('hrOv.no_runs')} />
            )}
          </div>

          <div className="sb-hro-grid">
            <section className="sb-card sb-e360-card" data-testid="hro-workforce">
              <CardHead icon={<PieIcon size={16} aria-hidden="true" />} title={v.byBranch ? t('hrOv.by_branch') : t('hrOv.by_department')} to="/payroll/employees" />
              <WorkforceDonut slices={v.slices} total={v.active.length} />
            </section>

            <section className="sb-card sb-e360-card sb-hro-span2">
              <CardHead icon={<CalendarClock size={16} aria-hidden="true" />} title={t('hrOv.upcoming')} />
              <EventList events={v.events} idLabel={idLabel} />
            </section>

            <section className="sb-card sb-e360-card">
              <CardHead icon={<CalendarDays size={16} aria-hidden="true" />} title={t('hrOv.leave_year', { year: d.today.getFullYear() })} to="/leave?tab=calendar" />
              <LeaveTypeBars rows={v.leaveTypes} nameOf={typeName} />
              {v.away.length > 0 && (
                <p className="sb-hro-away">{t('hrOv.away_today')}{' '}
                  {v.away.slice(0, 4).map((r) => r.employee).join(', ')}{v.away.length > 4 ? ` +${v.away.length - 4}` : ''}</p>
              )}
            </section>

            <section className="sb-card sb-e360-card">
              <CardHead icon={<Inbox size={16} aria-hidden="true" />} title={t('hrOv.pending')} to="/leave?tab=approvals" linkLabel={t('hrOv.review')} />
              <ApprovalList rows={pending} />
            </section>

            {canPay && (
              <section className="sb-card sb-e360-card" data-testid="hro-payroll">
                <CardHead icon={<Wallet size={16} aria-hidden="true" />} title={t('emp360.payroll_summary')} to="/payroll/runs" />
                {v.months.length === 0 ? <p className="sb-e360-muted">{t('hrOv.no_runs')}</p> : (
                  <>
                    <div className="sb-e360-paysum">
                      <div><span>{t('hrOv.net_month', { month: ym(lastPay!) })}</span><strong><bdi dir="ltr">{money(lastPay!.net)}</bdi></strong>
                        <small>{t('hrOv.gross_x', { amount: money(lastPay!.gross) })}</small></div>
                      <div><span>{t('hrOv.six_months')}</span><strong><bdi dir="ltr">{money(v.months.reduce((s, m) => s + m.net, 0))}</bdi></strong>
                        <small>{v.draftRuns > 0 ? t('hrOv.draft_runs', { count: v.draftRuns }) : t('emp360.runs_count', { count: v.months.reduce((s, m) => s + m.runs, 0) })}</small></div>
                    </div>
                    <PayBars months={v.months} money={money} />
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </OceanPage>
  );
}
