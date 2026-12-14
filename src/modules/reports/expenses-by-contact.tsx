import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { PeriodPicker } from '@/ui/period-picker';
import { ReportActions } from '@/ui/report-actions';
import { OceanReport, ReportCard, ReportMessage, ReportTable, exportFromColumns, money as fmt, Num, ltr, type ReportColumn } from '@/components/ocean-report';
import type { ExpensesByContactLine } from '@/data/adapter';
import { moneyDp } from '@/lib/money';

/**
 * phase204 — Expenses by customer / supplier: what the costs tagged "Related
 * to" a contact add up to, and how much of it was charged back. Confirmed
 * expenses only, net of tax. None of it is part of the contact's balance.
 */
export default function ExpensesByContactPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.report.expenses-by-contact.period', 'this_month');

  const { data: rows = [], isFetching } = useQuery({
    queryKey: ['expenses_by_contact', company_id, from, to],
    queryFn: () => getAdapter().expenses.byRelatedContact(company_id!, from, to),
    enabled: !!company_id,
  });

  const dash = (n: number) => (n > 0 ? fmt(n) : '—');
  const sum = (k: 'cost' | 'charged' | 'to_charge') => rows.reduce((s, r) => s + r[k], 0);
  const columns: ReportColumn<ExpensesByContactLine>[] = [
    {
      key: 'contact', header: t('expByContact.col_contact'),
      cell: r => <Link className="text-brand-600 hover:underline"
        to={`/contacts/${r.contact_type === 'supplier' ? 'suppliers' : 'customers'}/${r.contact_id}`}>{r.contact_name}</Link>,
      exp: r => r.contact_name,
    },
    { key: 'type', header: t('expByContact.col_type'), cls: 'muted',
      cell: r => (r.contact_type === 'supplier' ? t('expOcean.related_supplier') : t('expOcean.related_customer')),
      exp: r => (r.contact_type === 'supplier' ? t('expOcean.related_supplier') : t('expOcean.related_customer')) },
    { key: 'count', header: t('expByContact.col_count'), num: true, cell: r => <Num>{r.expense_count}</Num>, exp: r => String(r.expense_count) },
    { key: 'cost', header: t('expByContact.col_cost'), num: true, cls: 'strong', cell: r => fmt(r.cost), foot: fmt(sum('cost')), exp: r => r.cost.toFixed(moneyDp()) },
    { key: 'charged', header: t('expByContact.col_charged'), num: true, cell: r => dash(r.charged), foot: dash(sum('charged')), exp: r => r.charged.toFixed(moneyDp()) },
    { key: 'to_charge', header: t('expByContact.col_to_charge'), num: true, cell: r => dash(r.to_charge), foot: dash(sum('to_charge')), exp: r => r.to_charge.toFixed(moneyDp()) },
  ];
  const xl = exportFromColumns(columns, rows);

  return (
    <OceanReport
      testid="expenses-by-contact-ocean"
      title={t('expByContact.title')}
      subtitle={t('rptOcean.range', { from: ltr(from), to: ltr(to) })}
      controls={<>
        <PeriodPicker mode="range" preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
        <ReportActions rows={xl.rows} headers={xl.headers} filename={`expenses-by-contact-${from}_${to}`} disabled={rows.length === 0} />
      </>}
    >
      <ReportCard meta={t('expByContact.hint')}>
        {isFetching && rows.length === 0
          ? <ReportMessage>{t('common.loading')}</ReportMessage>
          : rows.length === 0
            ? <ReportMessage>{t('reports.no_data')}</ReportMessage>
            : <ReportTable columns={columns} rows={rows} rowKey={r => r.contact_id} footLabel={t('expByContact.total')} minWidth={620} />}
      </ReportCard>
    </OceanReport>
  );
}
