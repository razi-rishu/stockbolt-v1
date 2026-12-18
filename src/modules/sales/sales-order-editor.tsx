/**
 * Sales order (phase219) — /sales/orders/:id, /sales/orders/new,
 * /sales/orders/new?quote=<id> (filled in from a quote).
 *
 * A saved order opens as a view; Edit switches to the form. An order posts
 * nothing: it holds its goods back until they are invoiced.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import '@/styles/stockbolt-ocean-teal.css';
import { getAdapter } from '@/data/index';
import { SalesOrderForm, type OrderSeed } from './sales-order-form';
import { SalesOrderView } from './sales-order-view';
import { LoadingSkeleton } from '@/ui/states';

export default function SalesOrderPage() {
  const { id } = useParams<{ id: string }>();
  // A new key per record: the form starts from that record, never from the last one.
  return <OrderScreen key={id} id={id!} />;
}

function OrderScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const isNew = id === 'new';
  const [params] = useSearchParams();
  const quote_id = isNew ? params.get('quote') : null;
  const [editing, setEditing] = useState(isNew);
  // Saved, but confirming was refused: the view says why.
  const location = useLocation();
  const [refused, setRefused] = useState<string | null>((location.state as { refused?: string } | null)?.refused ?? null);

  const { data: order, isLoading } = useQuery({
    queryKey: ['sales_order', id],
    queryFn: () => getAdapter().salesOrders.getById(id),
    enabled: !isNew,
  });
  const { data: items } = useQuery({
    queryKey: ['sales_order_items', id],
    queryFn: () => getAdapter().salesOrders.getItems(id),
    enabled: !isNew,
  });
  const { data: seed, isLoading: seedLoading } = useQuery<OrderSeed | null>({
    queryKey: ['sales_order_seed', quote_id],
    queryFn: async () => {
      const [quote, lines] = await Promise.all([getAdapter().salesQuotes.getById(quote_id!), getAdapter().salesQuotes.getItems(quote_id!)]);
      return quote ? { quote, lines } : null;
    },
    enabled: !!quote_id,
  });

  if (isLoading || seedLoading || (!isNew && order && !items)) return <div className="sb-ocean"><LoadingSkeleton /></div>;
  if (!isNew && !order) return <div className="sb-ocean"><div className="sb-card sb-empty">{t('orders.not_found')}</div></div>;
  if (!editing && order) return <SalesOrderView order={order} items={items ?? []} notice={refused} onEdit={() => { setRefused(null); setEditing(true); }} />;
  return <SalesOrderForm order={order ?? null} items={items ?? []} seed={seed ?? null} presetContact={params.get('contact')} presetProject={params.get('project')} onDone={(why) => { setRefused(why ?? null); setEditing(false); }} />;
}
