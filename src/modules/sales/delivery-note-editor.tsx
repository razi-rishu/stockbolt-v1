/**
 * Delivery note (phase219) — /sales/deliveries/:id and
 * /sales/deliveries/new?order=<id>.
 *
 * Says what was handed over for a sales order, and to whom. It posts nothing:
 * stock leaves at the invoice. The server refuses more than was ordered.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Pencil, Printer } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { getAdapter } from '@/data/index';
import type { DeliveryNoteItemRow, DeliveryNoteRow, SalesOrderItemRow, SalesOrderProgress, SalesOrderRow } from '@/data/adapter';
import { DocumentActivity } from '@/components/document-activity';
import { VoidDocument, VoidedNote } from '@/components/void-document';
import { remainingLines } from '@/core/sales/order-remaining';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { fmtQty, linePackOf, packColumn, packLabel, type LinePack } from '@/lib/packs';
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { deliveryNoteToDocumentData } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import { useAuthStore } from '@/store/auth';
import { BackButton } from '@/ui/back-button';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { StatusBadge } from '@/ui/status-badge';

export default function DeliveryNotePage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  return <DeliveryScreen key={id} id={id!} order_param={params.get('order')} />;
}

function DeliveryScreen({ id, order_param }: { id: string; order_param: string | null }) {
  const { t } = useTranslation();
  const isNew = id === 'new';
  const [editing, setEditing] = useState(isNew);
  const { data: note, isLoading } = useQuery({ queryKey: ['delivery_note', id], queryFn: () => getAdapter().deliveryNotes.getById(id), enabled: !isNew });
  const { data: items } = useQuery({ queryKey: ['delivery_note_items', id], queryFn: () => getAdapter().deliveryNotes.getItems(id), enabled: !isNew });
  const order_id = note?.sales_order_id ?? order_param;
  const { data: order, isLoading: orderLoading } = useQuery({ queryKey: ['sales_order', order_id], queryFn: () => getAdapter().salesOrders.getById(order_id!), enabled: !!order_id });
  const { data: orderItems } = useQuery({ queryKey: ['sales_order_items', order_id], queryFn: () => getAdapter().salesOrders.getItems(order_id!), enabled: !!order_id });
  const { data: progress } = useQuery({ queryKey: ['sales_order_progress', order_id], queryFn: () => getAdapter().salesOrders.progress(order_id!), enabled: !!order_id });

  if (isLoading || orderLoading) return <div className="sb-ocean"><div className="sb-card sb-empty">{t('common.loading')}</div></div>;
  if (!order || (!isNew && !note)) return <div className="sb-ocean"><div className="sb-card sb-empty">{t('orders.not_found')}</div></div>;
  if (!orderItems || !progress || (!isNew && !items)) return <div className="sb-ocean"><div className="sb-card sb-empty">{t('common.loading')}</div></div>;
  return editing
    ? <DeliveryForm note={note ?? null} items={items ?? []} order={order} orderItems={orderItems} progress={progress} onDone={() => setEditing(false)} />
    : <DeliveryView note={note!} items={items ?? []} order={order} onEdit={() => setEditing(true)} />;
}

function useRefresh(order_id: string) {
  const qc = useQueryClient();
  return () => Promise.all([['delivery_notes'], ['delivery_note'], ['delivery_note_items'], ['sales_orders_state'], ['sales_order_progress', order_id], ['document_activity']]
    .map((queryKey) => qc.invalidateQueries({ queryKey })));
}

// ── Form ────────────────────────────────────────────────────────────────────
interface FormLine extends LinePack { key: string; product_id: string; description: string; left: number; quantity: string }

/** Every line still to deliver; a draft's own quantities on top. */
function startLines(note: DeliveryNoteRow | null, items: DeliveryNoteItemRow[], orderItems: SalesOrderItemRow[], progress: SalesOrderProgress[]): FormLine[] {
  const services = new Set(progress.filter((p) => p.is_service).map((p) => p.product_id));
  const delivered = Object.fromEntries(progress.map((p) => [p.product_id, p.delivered]));
  const left = remainingLines(orderItems.filter((i) => i.product_id && !services.has(i.product_id)).map((i) => ({
    ...linePackOf(i), product_id: i.product_id, quantity: Number(i.quantity), unit_price: 0, description: i.description ?? '' })), delivered, false);
  const mine = items.map((i) => ({ ...linePackOf(i), product_id: i.product_id, quantity: Number(i.quantity), description: i.description ?? '' }));
  const lines = left.map((l, n): FormLine => {
    const own = mine.findIndex((m) => m.product_id === l.product_id && m.product_unit_id === l.product_unit_id);
    const quantity = !note ? l.quantity : own >= 0 ? mine.splice(own, 1)[0]!.quantity : 0;
    return { ...l, product_id: l.product_id!, key: `l${n}`, left: l.quantity, quantity: String(quantity) };
  });
  return [...lines, ...mine.map((m, n): FormLine => ({ ...m, key: `m${n}`, left: 0, quantity: String(m.quantity) }))];
}

function DeliveryForm({ note, items, order, orderItems, progress, onDone }: {
  note: DeliveryNoteRow | null; items: DeliveryNoteItemRow[]; order: SalesOrderRow; orderItems: SalesOrderItemRow[]; progress: SalesOrderProgress[]; onDone: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const refresh = useRefresh(order.id);
  const [header, setHeader] = useState({ date: note?.date ?? new Date().toISOString().slice(0, 10), delivered_by: note?.delivered_by ?? '', received_by: note?.received_by ?? '', notes: note?.notes ?? '' });
  const [lines, setLines] = useState(() => startLines(note, items, orderItems, progress));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmLeave = useUnsavedChangesGuard(dirty);
  const set = (patch: Partial<typeof header>) => { setHeader((h) => ({ ...h, ...patch })); setDirty(true); };
  const back = note ? '/sales/deliveries' : `/sales/orders/${order.id}`;

  const save = useMutation({
    mutationFn: async (deliver: boolean) => {
      const id = await getAdapter().deliveryNotes.save(note?.id ?? null, {
        sales_order_id: order.id, date: header.date, delivered_by: header.delivered_by || null, received_by: header.received_by || null, notes: header.notes || null, updated_at: note?.updated_at,
      }, lines.filter((l) => (parseFloat(l.quantity) || 0) > 0).map((l) => ({
        product_id: l.product_id, description: l.description || null, quantity: parseFloat(l.quantity), ...packColumn(l) })));
      if (!deliver) return { id, refused: null };
      try { await getAdapter().deliveryNotes.setStatus(id, 'delivered'); return { id, refused: null }; }
      catch (e) { return { id, refused: e as Error }; }
    },
    onSuccess: async ({ id, refused }) => {
      setDirty(false);
      await refresh();
      // Saved as a draft but not delivered: stay, so the quantity can be put right.
      if (refused) { setError(refused.message); if (!note) navigate(`/sales/deliveries/${id}`, { replace: true }); return; }
      if (note) onDone(); else navigate(`/sales/deliveries/${id}`, { replace: true });
    },
    onError: (e: Error) => setError(e.message),
  });
  const ask = (deliver: boolean) => {
    if (!lines.some((l) => (parseFloat(l.quantity) || 0) > 0)) return setError(t('orders.need_quantity'));
    // Checked here too, so a typing slip is caught before anything is saved.
    if (lines.some((l) => (parseFloat(l.quantity) || 0) > l.left)) return setError(t('orders.too_much'));
    setError(null);
    save.mutate(deliver);
  };

  return (
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="delivery-edit">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to={back} label={note ? t('orders.deliveries_title') : order.order_number} confirm={confirmLeave} />
          {note ? <bdi dir="ltr" className="sb-doc-bar-no">{note.delivery_number}</bdi> : <h1 className="sb-doc-bar-no">{t('orders.new_delivery')}</h1>}
        </div>
        <div className="sb-doc-bar-actions">
          <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) { if (note) onDone(); else navigate(back); } }}>{t('common.cancel')}</Button>
          <Button variant="secondary" size="sm" disabled={save.isPending} data-testid="delivery-save" onClick={() => ask(false)}>{t('orders.save_draft')}</Button>
          <Button size="sm" disabled={save.isPending} data-testid="delivery-go" onClick={() => ask(true)}><CheckCircle2 size={15} aria-hidden="true" /> {t('orders.mark_delivered')}</Button>
        </div>
      </div>
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('orders.delivery_for', { number: order.order_number })}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input label={t('sales.date')} type="date" required value={header.date} onChange={(e) => set({ date: e.target.value })} />
          <Input label={t('orders.delivered_by')} value={header.delivered_by} onChange={(e) => set({ delivered_by: e.target.value })} />
          <Input label={t('orders.received_by')} value={header.received_by} onChange={(e) => set({ received_by: e.target.value })} />
        </div>
        <div className="mt-3"><Input label={t('sales.notes')} value={header.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
        <p className="sb-form-hint mt-3">{t('orders.no_stock_hint')}</p>
      </div>
      <div className="sb-card sb-doc-card overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth: 420 }}>
          <thead>
            <tr className="border-b border-border-subtle text-ink-tertiary">
              <th className="px-3 py-2 text-start font-medium">{t('sales.product')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('orders.to_deliver')}</th>
              <th className="px-3 py-2 text-end font-medium" style={{ width: 140 }}>{t('orders.this_delivery')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const over = (parseFloat(l.quantity) || 0) > l.left;
              return (
                <tr key={l.key} className="border-b border-border-subtle last:border-0" data-testid="delivery-line">
                  <td className="px-3 py-2 text-ink-primary">{l.description}</td>
                  <td className="px-3 py-2 text-end font-mono">{fmtQty(l.left)} {l.unit_label ? packLabel(l.unit_label) : ''}</td>
                  <td className="px-3 py-2">
                    <input type="number" min="0" step="any" aria-label={t('orders.this_delivery')} aria-invalid={over} data-testid="delivery-qty"
                      className={`w-full rounded border bg-surface-subtle px-2 py-1 text-end text-sm text-ink-primary ${over ? 'border-danger-500' : 'border-border-strong'}`}
                      value={l.quantity} onChange={(e) => { const quantity = e.target.value; setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity } : x))); setDirty(true); }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {lines.length === 0 && <p className="sb-empty">{t('orders.all_delivered')}</p>}
      </div>
    </div>
  );
}

// ── View ────────────────────────────────────────────────────────────────────
function DeliveryView({ note, items, order, onEdit }: { note: DeliveryNoteRow; items: DeliveryNoteItemRow[]; order: SalesOrderRow; onEdit: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh(order.id);
  const { company_id } = useAuthStore();
  const template = useResolvedPrintTemplate('delivery_note');
  const on = { enabled: !!company_id };
  const { data: customers = [] } = useQuery({ queryKey: ['contacts', company_id, 'customer'], queryFn: () => getAdapter().contacts.list(company_id!, 'customer'), ...on });
  const { data: products = [] } = useQuery({ queryKey: ['products', company_id], queryFn: () => getAdapter().products.list(company_id!), ...on });
  const { data: warehouses = [] } = useQuery({ queryKey: ['warehouses', company_id], queryFn: () => getAdapter().warehouses.list(company_id!), ...on });
  const { data: company = null } = useQuery({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), ...on });
  const deliver = useMutation({ mutationFn: () => getAdapter().deliveryNotes.setStatus(note.id, 'delivered'), onSuccess: refresh });

  const doc = deliveryNoteToDocumentData({
    note, items, products, company, contact: customers.find((c) => c.id === note.contact_id) ?? null,
    orderNumber: order.order_number, warehouseName: warehouses.find((w) => w.id === note.warehouse_id)?.name ?? null,
  });
  return (
    <div className="signature-print-scope sb-ocean sb-docx" data-testid="delivery-view">
      <div data-print-hide className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to={`/sales/orders/${order.id}`} label={order.order_number} />
          <bdi dir="ltr" className="sb-doc-bar-no">{note.delivery_number}</bdi>
          <StatusBadge status={note.status} />
        </div>
        <div className="sb-doc-bar-actions">
          {note.status === 'draft' && <>
            <Button size="sm" disabled={deliver.isPending} onClick={() => deliver.mutate()}><CheckCircle2 size={15} aria-hidden="true" /> {t('orders.mark_delivered')}</Button>
            <Button variant="ghost" size="sm" onClick={onEdit}><Pencil size={15} aria-hidden="true" /> {t('common.edit')}</Button>
          </>}
          <Button variant="ghost" size="sm" onClick={() => window.print()}><Printer size={15} aria-hidden="true" /> {t('print.print')}</Button>
          {note.status !== 'void' && (
            <VoidDocument number={note.delivery_number} hint={t('orders.void_delivery_hint')} onVoid={(reason) => getAdapter().deliveryNotes.setStatus(note.id, 'void', reason)}
              refresh={[['delivery_notes'], ['delivery_note', note.id], ['sales_orders_state'], ['sales_order_progress', order.id]]} />
          )}
        </div>
      </div>
      <VoidedNote doc={note} />
      {deliver.error && <p data-print-hide className="sb-alert sb-alert-danger" role="alert">{deliver.error.message}</p>}
      <div className="signature-canvas sb-doc-canvas"><ConfigurableDocTemplate data={doc} template={template} /></div>
      <DocumentActivity kind="delivery_note" id={note.id} />
    </div>
  );
}
