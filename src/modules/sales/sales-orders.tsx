/** Sales orders (phase219): what customers asked for, and how far each one is. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { ContactRow, SalesOrderRow } from '@/data/adapter';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { useHideVoided, showsInList } from '@/hooks/use-hide-voided';
import { statusRank } from '@/hooks/use-list-sort';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { formatDate } from '@/lib/locale';
import { moneyFractionDigits } from '@/lib/money';
import { useAuthStore } from '@/store/auth';
import { PeriodPicker } from '@/ui/period-picker';
import { StatusBadge } from '@/ui/status-badge';
import type { Column } from '@/ui/table';
import { VoidedToggle } from '@/ui/voided-toggle';
import { OrderStateBadge } from './order-status';
import { LoadingSkeleton } from '@/ui/states';

const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

export default function SalesOrdersPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const navigate = useNavigate();
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.list.sales_orders.period', 'all_time');
  const { hideVoided, setHideVoided } = useHideVoided('stockbolt.list.sales_orders.voided');
  const [openOnly, setOpenOnly] = useState(false);

  const { data: all = [], isLoading } = useQuery<SalesOrderRow[]>({
    queryKey: ['sales_orders', company_id],
    queryFn: () => getAdapter().salesOrders.list(company_id!),
    enabled: !!company_id,
  });
  const { data: states = {} } = useQuery({
    queryKey: ['sales_orders_state', company_id],
    queryFn: () => getAdapter().salesOrders.states(),
    enabled: !!company_id,
  });
  const { data: customers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: !!company_id,
  });
  const nameOf = Object.fromEntries(customers.map((c) => [c.id, c.name]));

  const inPeriod = all.filter((o) => (!from || o.date >= from) && (!to || o.date <= to));
  const voidedCount = inPeriod.filter((o) => o.status === 'void').length;
  const orders = inPeriod.filter((o) => showsInList(o, hideVoided))
    .filter((o) => !openOnly || (o.status === 'confirmed' && states[o.id]?.invoiced !== 'full'));

  const columns: Column<SalesOrderRow>[] = [
    { key: 'no', header: t('orders.number'), sortValue: (o) => o.order_number, render: (o) => <bdi dir="ltr" className="sb-inv-no">{o.order_number}</bdi> },
    { key: 'cust', header: t('sales.customer'), sortValue: (o) => nameOf[o.contact_id], render: (o) => <span style={{ fontWeight: 600 }}>{nameOf[o.contact_id] ?? '—'}</span> },
    { key: 'date', header: t('sales.date'), sortValue: (o) => o.date, render: (o) => <bdi dir="ltr">{formatDate(o.date)}</bdi> },
    { key: 'due', header: t('orders.expected'), sortValue: (o) => o.expected_delivery_date, sortKind: 'date', render: (o) => <bdi dir="ltr">{o.expected_delivery_date ? formatDate(o.expected_delivery_date) : '—'}</bdi> },
    { key: 'amt', header: t('sales.total_amount'), sortValue: (o) => Number(o.total_amount), align: 'end', render: (o) => <bdi dir="ltr" className="sb-dash-num">{ccyLabel(o.currency)} {fmt(Number(o.total_amount))}</bdi> },
    { key: 'delivered', header: t('orders.delivery'), sortValue: (o) => states[o.id]?.delivered ?? '', render: (o) => <OrderStateBadge kind="delivered" state={states[o.id]} /> },
    { key: 'invoiced', header: t('orders.invoicing'), sortValue: (o) => states[o.id]?.invoiced ?? '', render: (o) => <OrderStateBadge kind="invoiced" state={states[o.id]} /> },
    { key: 'status', header: '', sortLabel: t('common.status'), sortKind: 'rank', sortValue: (o) => statusRank(o.status), render: (o) => <StatusBadge status={o.status} /> },
  ];

  return (
    <OceanPage
      testid="sales-orders-ocean"
      title={t('orders.title')}
      subtitle={t('orders.count', { count: orders.length })}
      actions={<>
        <label className="inline-flex items-center gap-2 text-sm text-ink-secondary">
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} data-testid="orders-open-only" />
          {t('orders.open_only')}
        </label>
        <PeriodPicker mode="range" allowAllTime preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
        <VoidedToggle hideVoided={hideVoided} onChange={setHideVoided} count={voidedCount} />
        <button type="button" className="sb-primary-btn sb-btn-inline" onClick={() => navigate('/sales/orders/new')}><Plus size={18} aria-hidden="true" />{t('orders.new')}</button>
      </>}
    >
      {isLoading
        ? <LoadingSkeleton />
        : <OceanTable columns={columns} rows={orders} keyFn={(o) => o.id} cardTitleKey="cust" sortId="sales_orders"
            onRowClick={(o) => navigate(`/sales/orders/${o.id}`)} rowMuted={(o) => o.status === 'void'} emptyMessage={t('orders.empty')} emptyHint={t('emptyHint.sales_orders')} />}
    </OceanPage>
  );
}
