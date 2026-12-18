/**
 * End of service (/payroll/end-of-service): who is leaving, what each employee
 * would be owed today, and who was settled. Until 2026-12 the exit could only
 * be opened from the employee's own page.
 *
 * Nothing is worked out here: the amount is gratuity_estimates (the same
 * figure as the employee list and the settlement), and the exit and the
 * payment are on the employee's EOS & clearance tab (phase223).
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { useCompanyCountry } from '@/hooks/use-company-currency';
import { useListSort } from '@/hooks/use-list-sort';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { ReportFigures, Num } from '@/components/ocean-report';
import type { Column } from '@/ui/table';
import { Pagination, paginate } from '@/ui/pagination';
import type { EmployeeExit, EmployeeRow, GratuityEstimate } from '@/data/adapter';
import { StartExitModal } from './employee-360/exit-window';
import { fmtMoney } from './loan-helpers';
import { useServiceLabel } from './use-service-label';
import './employee-360/employee-360.css';
import { LoadingSkeleton } from '@/ui/states';

type Show = 'current' | 'leaving' | 'settled';
interface Row { emp: EmployeeRow; exit: EmployeeExit | null }
const PAGE_SIZE = 50;

export default function EndOfServicePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { company_id } = useAuthStore();
  const canPay = useHasPermission('payroll.read');
  const canPayWrite = useHasPermission('payroll.write');
  const canHrWrite = useHasPermission('hr.write');
  const canWrite = canHrWrite || canPayWrite;
  const country = useCompanyCountry() ?? 'AE';
  const service = useServiceLabel();
  const [show, setShow] = useState<Show>('current');
  const [page, setPage] = useState(1);
  const toExit = (id: string) => navigate(`/payroll/employees/${id}?section=exit`);
  const [openId, setOpenId] = useState<string | null>(null);

  const emps = useQuery<EmployeeRow[]>({
    queryKey: ['employees', company_id, true, canPay],
    queryFn: () => (canPay ? getAdapter().employees.list(company_id!, { includeInactive: true }) : getAdapter().employees.listHr(true)),
    enabled: !!company_id,
  });
  const exits = useQuery<EmployeeExit[]>({ queryKey: ['employee-exits', company_id], queryFn: () => getAdapter().payroll.listExits(), enabled: !!company_id });
  const estimates = useQuery<GratuityEstimate[]>({
    queryKey: ['gratuity-estimates', company_id], queryFn: () => getAdapter().payroll.gratuityEstimates(), enabled: !!company_id && canPay,
  });

  const rows = useMemo<Row[]>(() => {
    const by = new Map((exits.data ?? []).map((x) => [x.employee_id, x]));
    return (emps.data ?? []).map((emp) => ({ emp, exit: by.get(emp.id) ?? null }));
  }, [emps.data, exits.data]);
  const owedBy = useMemo(() => new Map((estimates.data ?? []).map((g) => [g.employee_id, g.amount])), [estimates.data]);
  const leaving = rows.filter((r) => r.exit?.status === 'open');
  const settled = rows.filter((r) => r.exit?.status === 'settled');
  // People leaving come first; the rest keep the employee list's order.
  const current = [...leaving, ...rows.filter((r) => !r.exit && r.emp.is_active)];
  const shown = show === 'leaving' ? leaving : show === 'settled' ? settled : current;
  const owedTotal = current.reduce((s, r) => s + (owedBy.get(r.emp.id) ?? 0), 0);

  const columns: Column<Row>[] = [
    { key: 'name', sortValue: (r) => r.emp.name, header: t('payOcean.col_name'), render: (r) => (
      <span className="sb-pay-namecode">
        <span style={{ fontWeight: 600 }}>{r.emp.name}</span>
        {r.emp.code && <bdi dir="ltr" className="sb-acct-code">{r.emp.code}</bdi>}
      </span>
    ) },
    { key: 'joined', sortValue: (r) => r.emp.joining_date, header: t('exitH6.col_joined'), render: (r) => <bdi dir="ltr">{r.emp.joining_date ?? '—'}</bdi> },
    ...(show === 'settled' ? [] : [
      { key: 'service', sortValue: (r: Row) => r.emp.joining_date, header: t('payOcean.col_service'), render: (r: Row) => service(r.emp.joining_date) },
    ]),
    { key: 'last_day', sortValue: (r) => r.exit?.last_working_day, header: t('exitH6.last_day'), render: (r) => <bdi dir="ltr">{r.exit?.last_working_day ?? '—'}</bdi> },
    ...(!canPay ? [] : show === 'settled'
      ? [{ key: 'paid', sortValue: (r: Row) => r.exit?.settlement?.gratuity, header: t('exitH6.col_settled_eos'), align: 'end' as const,
          render: (r: Row) => <Num>{fmtMoney(Number(r.exit?.settlement?.gratuity ?? 0))}</Num> }]
      : [{ key: 'owed', sortValue: (r: Row) => owedBy.get(r.emp.id), header: t('exitH6.col_owed'), align: 'end' as const,
          render: (r: Row) => (owedBy.has(r.emp.id) ? <Num>{fmtMoney(owedBy.get(r.emp.id)!)}</Num> : '—') }]),
    { key: 'status', sortLabel: t('common.status'), sortKind: 'rank', sortValue: (r) => (r.exit ? 0 : 1), header: t('common.status'), render: (r) => (
      <span className={`sb-pill ${r.exit?.status === 'open' ? 'sb-pill-warn' : r.exit ? 'sb-pill-muted' : 'sb-pill-good'}`}>
        {r.exit ? t(`exitH6.st_${r.exit.status}`) : t('exitH6.st_working')}
      </span>
    ) },
    { key: 'action', header: '', align: 'end', render: (r) => ((r.exit || canWrite) && (
      <button type="button" className="sb-row-link text-brand-600" data-testid={`eos-open-${r.emp.id}`}
        onClick={(ev) => { ev.stopPropagation(); if (r.exit) toExit(r.emp.id); else setOpenId(r.emp.id); }}>
        {!r.exit ? t('exitH6.qa_start') : r.exit.status === 'open' ? t('exitH6.qa_open') : t('exitH6.qa_record')}
      </button>
    )) },
  ];
  const sorted = useListSort('end-of-service', columns, shown, () => setPage(1));
  const open = rows.find((r) => r.emp.id === openId) ?? null;
  const error = emps.error ?? exits.error ?? estimates.error;

  return (
    <OceanPage testid="end-of-service" title={t('exitH6.nav')} subtitle={t(canPay ? 'exitH6.page_sub' : 'exitH6.page_sub_hr')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && <p className="sb-alert sb-alert-danger" role="alert">{(error as Error).message}</p>}
        <div className="sb-card sb-rpt-card">
          <ReportFigures figures={[
            { label: t('exitH6.st_open'), value: <Num>{String(leaving.length)}</Num>, tone: leaving.length ? 'warn' : undefined },
            ...(canPay ? [{ label: t('exitH6.fig_owed'), value: estimates.data ? <Num>{fmtMoney(owedTotal)}</Num> : '—', note: t('payOcean.fig_gratuity_note') }] : []),
            { label: t('exitH6.st_settled'), value: <Num>{String(settled.length)}</Num> },
          ]} />
        </div>
        <div className="sb-card sb-empdir-filters">
          <select className="sb-team-select" style={{ minWidth: 230, maxWidth: '100%' }} value={show} aria-label={t('common.status')} data-testid="eos-show"
            onChange={(e) => { setShow(e.target.value as Show); setPage(1); }}>
            {(['current', 'leaving', 'settled'] as const).map((k) => <option key={k} value={k}>{t(`exitH6.show_${k}`)}</option>)}
          </select>
        </div>
        {emps.isLoading || exits.isLoading
          ? <LoadingSkeleton />
          : <OceanTable columns={columns} rows={paginate(sorted.rows, page, PAGE_SIZE)} sort={sorted} keyFn={(r) => r.emp.id}
              onRowClick={(r) => (r.exit ? toExit(r.emp.id) : navigate(`/payroll/employees/${r.emp.id}`))} emptyMessage={t(`exitH6.empty_${show}`)} cardTitleKey="name" />}
        {sorted.rows.length > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={sorted.rows.length} onChange={setPage} />}
        {canPay && <p className="sb-e360-muted" style={{ fontSize: 13 }}>{t('exitH6.page_hint')}</p>}
      </div>
      {open && !open.exit && (
        <StartExitModal employeeId={open.emp.id} name={open.emp.name} country={country} onClose={() => setOpenId(null)} onStarted={() => toExit(open.emp.id)} />)}
    </OceanPage>
  );
}
