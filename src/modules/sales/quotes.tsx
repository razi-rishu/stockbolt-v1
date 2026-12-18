import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApprovalGate } from '@/components/approvals/use-approval';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { formatDate } from '@/lib/locale';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import type { Column } from '@/ui/table';
import { statusRank } from '@/hooks/use-list-sort';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { Plus, ArrowRightLeft } from 'lucide-react';
import { StatusBadge } from '@/ui/status-badge';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { PeriodPicker } from '@/ui/period-picker';
import { VoidedToggle } from '@/ui/voided-toggle';
import { useHideVoided, showsInList } from '@/hooks/use-hide-voided';
import type { SalesQuoteRow, ContactRow } from '@/data/adapter';

import { moneyFractionDigits } from '@/lib/money';
import { LoadingSkeleton } from '@/ui/states';
function fmt(n: number) {
  return n.toLocaleString('en-US', moneyFractionDigits());
}

export default function QuotesPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Phase 47c — period filter (default All time = show every quote).
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.list.quotes.period', 'all_time');
  const { hideVoided, setHideVoided } = useHideVoided('stockbolt.list.quotes.voided');

  const { data: allQuotes = [], isLoading } = useQuery({
    queryKey: ['sales_quotes', company_id],
    queryFn: () => getAdapter().salesQuotes.list(company_id!),
    enabled: !!company_id,
  });
  const quotesInPeriod = (allQuotes as SalesQuoteRow[]).filter(q => {
    if (from && (q.date as string) < from) return false;
    if (to && (q.date as string) > to) return false;
    return true;
  });
  // Z4 — the count is what THIS period is holding back, not all
  // history, so "Show 2 voided" always reveals exactly two.
  const quotesVoidedCount = quotesInPeriod.filter(r => r.status === 'void').length;
  const quotes = quotesInPeriod.filter(r => showsInList(r, hideVoided));

  const { data: customers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: !!company_id,
  });
  const customerMap = Object.fromEntries(customers.map(c => [c.id, c.name]));

  // phase219 — a quote with a sales order is invoiced from that order.
  const { data: orders = [] } = useQuery({
    queryKey: ['sales_orders', company_id],
    queryFn: () => getAdapter().salesOrders.list(company_id!),
    enabled: !!company_id,
  });
  const ordered = new Set(orders.filter(o => o.status !== 'void').map(o => o.source_quote_id));
  const quoteGate = useApprovalGate('sales_quote');
  const convertMutation = useMutation({
    meta: { success: 'toastOk.converted' },
    mutationFn: (quote_id: string) => getAdapter().salesQuotes.convertToInvoice(quote_id),
    onSuccess: (inv) => {
      qc.invalidateQueries({ queryKey: ['sales_quotes', company_id] });
      qc.invalidateQueries({ queryKey: ['invoices', company_id] });
      navigate(`/sales/invoices/${inv.id}`);
    },
  });

  const columns: Column<SalesQuoteRow>[] = [
    { key: 'no', header: t('sales.quote_number'), sortValue: (q) => q.quote_number, render: (q) => <bdi dir="ltr" className="sb-inv-no">{q.quote_number}</bdi> },
    { key: 'cust', header: t('sales.customer'), sortValue: (q) => customerMap[q.contact_id], render: (q) => <span style={{ fontWeight: 600 }}>{customerMap[q.contact_id] ?? '—'}</span> },
    { key: 'date', header: t('sales.date'), sortValue: (q) => q.date, render: (q) => <bdi dir="ltr">{formatDate(q.date)}</bdi> },
    { key: 'exp', header: t('sales.expiry_date'), sortValue: (q) => q.expiry_date, sortKind: 'date', render: (q) => <bdi dir="ltr">{q.expiry_date ?? '—'}</bdi> },
    { key: 'amt', header: t('sales.total_amount'), sortValue: (q) => Number(q.total_amount), align: 'end', render: (q) => <bdi dir="ltr" className="sb-dash-num">{ccyLabel(q.currency)} {fmt(Number(q.total_amount))}</bdi> },
    { key: 'status', header: '', sortLabel: t('common.status'), sortKind: 'rank', sortValue: (r) => statusRank(r.status), render: (q) => <StatusBadge status={q.status} /> },
    {
      key: 'convert', header: '', align: 'end',
      // phase146 — a quote that needs approval is invoiced only once approved.
      render: (q) => ['draft', 'sent', 'accepted'].includes(q.status) && !ordered.has(q.id)
        && !(q.status === 'draft' && quoteGate.needs(Number(q.total_amount))) && (
        <button type="button" className="sb-row-link text-brand-600" disabled={convertMutation.isPending}
          onClick={(e) => { e.stopPropagation(); convertMutation.mutate(q.id); }}>
          <ArrowRightLeft size={15} aria-hidden="true" />{t('sales.convert_to_invoice')}
        </button>
      ),
    },
  ];

  // Ocean Teal (UI v1.1): look only — same quotes, period, voided toggle and
  // convert-to-invoice as before.
  return (
    <OceanPage
      testid="quotes-ocean"
      title={t('sales.quotes_title')}
      subtitle={t('salesOcean.quotes_count', { count: quotes.length })}
      actions={<>
        <PeriodPicker mode="range" allowAllTime preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
        <VoidedToggle hideVoided={hideVoided} onChange={setHideVoided} count={quotesVoidedCount} />
        <button type="button" className="sb-primary-btn sb-btn-inline" onClick={() => navigate('/sales/quotes/new')}><Plus size={18} aria-hidden="true" />{t('sales.new_quote')}</button>
      </>}
    >
      {isLoading
        ? <LoadingSkeleton />
        : <OceanTable columns={columns} rows={quotes as SalesQuoteRow[]} keyFn={(q) => q.id} cardTitleKey="cust" sortId="quotes"
            onRowClick={(q) => navigate(`/sales/quotes/${q.id}`)} rowMuted={(q) => q.status === 'void'} emptyMessage={t('sales.quotes_empty')} emptyHint={t('emptyHint.quotes')} />}
    </OceanPage>
  );
}
