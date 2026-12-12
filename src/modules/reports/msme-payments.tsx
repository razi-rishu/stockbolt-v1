/**
 * MSME payments (India, phase201 — queue item 12a).
 *
 * Bills from micro and small suppliers (Udyam-registered) must be paid within
 * 15 days, or within the agreed payment term up to 45 days (MSMED Act s.15).
 * A bill paid later is deducted from taxable profit only in the year it is
 * paid (Income-tax Act 1961 s.43B(h) / 2025 s.37(2)(g)), and the supplier is
 * owed interest. This report lists every such bill dated in the period and
 * shows what is overdue, what was paid late and what is not yet due, as of
 * the end of the period. It also gives the MSME Form 1 figure (unpaid more
 * than 45 days after the bill). Read-only: worked out by msme_payment_report.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { DocLink } from '@/ui/doc-link';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { PeriodPicker } from '@/ui/period-picker';
import { ReportActions } from '@/ui/report-actions';
import { formatDate } from '@/lib/locale';
import { moneyDp } from '@/lib/money';
import {
  OceanReport, ReportCard, ReportMessage, ReportTable, exportFromColumns,
  money as fmt, Num, ltr, type ReportColumn,
} from '@/components/ocean-report';
import type { MsmeBillRow, MsmeBillState } from '@/data/adapter';

const STATE_CLS: Record<MsmeBillState, string> = {
  overdue: 'is-down strong',
  paid_late: 'is-warn',
  not_due: 'muted',
  paid_on_time: 'is-up',
};

export default function MsmePaymentsPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.report.msme-payments.period', 'this_year');
  const periodFrom = from ?? '2000-01-01';
  const asOf = to;

  const { data, isFetching, error } = useQuery({
    queryKey: ['msme_payments', company_id, periodFrom, asOf],
    queryFn: () => getAdapter().reports.getMsmePayments(periodFrom, asOf, asOf),
    enabled: !!company_id,
  });
  const rows = data?.bills ?? [];
  const dash = (n: number) => (n > 0 ? fmt(n) : '—');
  const days = (r: MsmeBillRow) =>
    r.state === 'overdue' ? r.days_overdue : r.state === 'paid_late' ? r.days_late : 0;

  const columns: ReportColumn<MsmeBillRow>[] = [
    { key: 'bill', header: t('msme.col_bill'), cell: r => <DocLink type="vendor_bill" id={r.id} label={r.bill_number} />, exp: r => r.bill_number },
    { key: 'supplier', header: t('reports.supplier'), cell: r => <DocLink type="supplier" id={r.supplier_id} label={r.supplier} />, exp: r => r.supplier },
    { key: 'cat', header: t('msme.category'), hideSm: true, cell: r => t(`msme.category_${r.msme_category}`), exp: r => t(`msme.category_${r.msme_category}`) },
    { key: 'date', header: t('common.date'), cell: r => <bdi dir="ltr">{formatDate(r.date)}</bdi>, exp: r => r.date },
    { key: 'deadline', header: t('msme.col_pay_by'), title: t('msme.col_pay_by_hint'),
      cell: r => <span><bdi dir="ltr">{formatDate(r.deadline)}</bdi> <span className="muted">({t('msme.days_n', { count: r.limit_days })})</span></span>,
      exp: r => r.deadline },
    { key: 'total', header: t('reports.total'), num: true, cell: r => fmt(r.total_amount), exp: r => r.total_amount.toFixed(moneyDp()) },
    { key: 'late', header: t('msme.col_paid_late'), num: true, cls: r => (r.paid_late > 0 ? 'is-warn' : 'muted'),
      cell: r => dash(r.paid_late), foot: data ? fmt(data.totals.paid_late) : '', exp: r => r.paid_late.toFixed(moneyDp()) },
    { key: 'unpaid', header: t('msme.col_unpaid'), num: true, cls: r => (r.state === 'overdue' ? 'is-down strong' : r.unpaid > 0 ? undefined : 'muted'),
      cell: r => dash(r.unpaid), foot: data ? fmt(data.totals.overdue + data.totals.not_due) : '', exp: r => r.unpaid.toFixed(moneyDp()) },
    { key: 'days', header: t('msme.col_days'), title: t('msme.col_days_hint'), num: true,
      cell: r => (days(r) > 0 ? days(r) : '—'), exp: r => days(r) },
    { key: 'state', header: t('msme.col_state'), cls: r => STATE_CLS[r.state], cell: r => t(`msme.state_${r.state}`), exp: r => t(`msme.state_${r.state}`) },
  ];
  const xl = exportFromColumns(columns, rows);

  return (
    <OceanReport
      testid="msme-payments-ocean"
      title={t('msme.report_title')}
      subtitle={t('rptOcean.as_of_date', { date: ltr(asOf) })}
      controls={<>
        <PeriodPicker mode="range" allowAllTime preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
        <ReportActions rows={xl.rows} headers={xl.headers} filename={`msme-payments-${asOf}`} disabled={!data} />
      </>}
    >
      {error && <ReportCard><ReportMessage tone="bad">{(error as Error).message}</ReportMessage></ReportCard>}
      {isFetching && !data && <ReportCard><ReportMessage>{t('common.loading')}</ReportMessage></ReportCard>}
      {data && (
        <ReportCard
          hint={t('msme.report_hint')}
          figures={[
            { label: t('msme.fig_overdue'), value: <Num>{fmt(data.totals.overdue)}</Num>, note: t('msme.fig_overdue_note'), tone: data.totals.overdue > 0 ? 'bad' : undefined },
            { label: t('msme.fig_paid_late'), value: <Num>{fmt(data.totals.paid_late)}</Num>, note: t('msme.fig_paid_late_note'), tone: data.totals.paid_late > 0 ? 'warn' : undefined },
            { label: t('msme.fig_not_due'), value: <Num>{fmt(data.totals.not_due)}</Num> },
            { label: t('msme.fig_over_45'), value: <Num>{fmt(data.totals.over_45_days)}</Num>, note: t('msme.fig_over_45_note') },
          ]}
        >
          {rows.length === 0
            ? <ReportMessage>{t('msme.none')}</ReportMessage>
            : <ReportTable columns={columns} rows={rows} rowKey={r => r.id} footLabel={t('reports.total')} minWidth={980} />}
        </ReportCard>
      )}
    </OceanReport>
  );
}
