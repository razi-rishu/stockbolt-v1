/** Delivery notes (phase219): what was handed over, and to whom. */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import type { ContactRow, DeliveryNoteRow, SalesOrderRow } from '@/data/adapter';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { useHideVoided, showsInList } from '@/hooks/use-hide-voided';
import { statusRank } from '@/hooks/use-list-sort';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { formatDate } from '@/lib/locale';
import { useAuthStore } from '@/store/auth';
import { DocLink } from '@/ui/doc-link';
import { PeriodPicker } from '@/ui/period-picker';
import { StatusBadge } from '@/ui/status-badge';
import type { Column } from '@/ui/table';
import { VoidedToggle } from '@/ui/voided-toggle';
import { LoadingSkeleton } from '@/ui/states';

export default function DeliveryNotesPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const navigate = useNavigate();
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.list.delivery_notes.period', 'all_time');
  const { hideVoided, setHideVoided } = useHideVoided('stockbolt.list.delivery_notes.voided');

  const { data: all = [], isLoading } = useQuery<DeliveryNoteRow[]>({
    queryKey: ['delivery_notes', company_id],
    queryFn: () => getAdapter().deliveryNotes.list(company_id!),
    enabled: !!company_id,
  });
  const { data: orders = [] } = useQuery<SalesOrderRow[]>({
    queryKey: ['sales_orders', company_id],
    queryFn: () => getAdapter().salesOrders.list(company_id!),
    enabled: !!company_id,
  });
  const { data: customers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: !!company_id,
  });
  const nameOf = Object.fromEntries(customers.map((c) => [c.id, c.name]));
  const orderNo = Object.fromEntries(orders.map((o) => [o.id, o.order_number]));

  const inPeriod = all.filter((d) => (!from || d.date >= from) && (!to || d.date <= to));
  const voidedCount = inPeriod.filter((d) => d.status === 'void').length;
  const notes = inPeriod.filter((d) => showsInList(d, hideVoided));

  const columns: Column<DeliveryNoteRow>[] = [
    { key: 'no', header: t('orders.delivery_number'), sortValue: (d) => d.delivery_number, render: (d) => <bdi dir="ltr" className="sb-inv-no">{d.delivery_number}</bdi> },
    { key: 'cust', header: t('sales.customer'), sortValue: (d) => nameOf[d.contact_id], render: (d) => <span style={{ fontWeight: 600 }}>{nameOf[d.contact_id] ?? '—'}</span> },
    { key: 'order', header: t('orders.order'), sortValue: (d) => orderNo[d.sales_order_id], render: (d) => <DocLink type="sales_order" id={d.sales_order_id} label={orderNo[d.sales_order_id] ?? '—'} /> },
    { key: 'date', header: t('sales.date'), sortValue: (d) => d.date, render: (d) => <bdi dir="ltr">{formatDate(d.date)}</bdi> },
    { key: 'by', header: t('orders.received_by'), sortValue: (d) => d.received_by, render: (d) => d.received_by || '—' },
    { key: 'status', header: '', sortLabel: t('common.status'), sortKind: 'rank', sortValue: (d) => statusRank(d.status), render: (d) => <StatusBadge status={d.status} /> },
  ];

  return (
    <OceanPage
      testid="delivery-notes-ocean"
      title={t('orders.deliveries_title')}
      subtitle={t('orders.deliveries_count', { count: notes.length })}
      actions={<>
        <PeriodPicker mode="range" allowAllTime preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
        <VoidedToggle hideVoided={hideVoided} onChange={setHideVoided} count={voidedCount} />
      </>}
    >
      {isLoading
        ? <LoadingSkeleton />
        : <OceanTable columns={columns} rows={notes} keyFn={(d) => d.id} cardTitleKey="cust" sortId="delivery_notes"
            onRowClick={(d) => navigate(`/sales/deliveries/${d.id}`)} rowMuted={(d) => d.status === 'void'} emptyMessage={t('orders.deliveries_empty')} emptyHint={t('emptyHint.deliveries')} />}
    </OceanPage>
  );
}
