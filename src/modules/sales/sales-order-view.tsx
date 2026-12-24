/** A saved sales order: the printed page, how far it is, and what to do next. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, FileText, Lock, Pencil, Printer, RotateCcw, Trash2, Truck } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { ProductRow, SalesOrderItemRow, SalesOrderProgress, SalesOrderRow } from '@/data/adapter';
import { DocumentActivity } from '@/components/document-activity';
import { VoidDocument, VoidedNote } from '@/components/void-document';
import { remainingLines } from '@/core/sales/order-remaining';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { fmtQty, linePackOf } from '@/lib/packs';
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { salesOrderToDocumentData } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import { useAuthStore } from '@/store/auth';
import { BackButton } from '@/ui/back-button';
import { Button } from '@/ui/button';
import { DocLink } from '@/ui/doc-link';
import { Modal } from '@/ui/modal';
import { StatusBadge } from '@/ui/status-badge';

interface Props { order: SalesOrderRow; items: SalesOrderItemRow[]; notice: string | null; onEdit: () => void }

export function SalesOrderView({ order, items, notice, onEdit }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();
  const { company_id } = useAuthStore();
  const template = useResolvedPrintTemplate('quotation');
  const [asking, setAsking] = useState<'closed' | 'delete' | null>(null);

  const list = { enabled: !!company_id };
  const { data: customers = [] } = useQuery({ queryKey: ['contacts', company_id, 'customer'], queryFn: () => getAdapter().contacts.list(company_id!, 'customer'), ...list });
  const { data: products = [] } = useQuery({ queryKey: ['products', company_id], queryFn: () => getAdapter().products.list(company_id!), ...list });
  const { data: warehouses = [] } = useQuery({ queryKey: ['warehouses', company_id], queryFn: () => getAdapter().warehouses.list(company_id!), ...list });
  const { data: salespeople = [] } = useQuery({ queryKey: ['salespeople', company_id], queryFn: () => getAdapter().salespeople.list(company_id!), ...list });
  const { data: company = null } = useQuery({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), ...list });
  const { data: progress } = useQuery({ queryKey: ['sales_order_progress', order.id], queryFn: () => getAdapter().salesOrders.progress(order.id) });

  const refresh = async () => {
    await invalidateBooks();
    await Promise.all([['sales_orders'], ['sales_order', order.id], ['sales_quotes'], ['sales_quote'], ['document_activity']].map((queryKey) => qc.invalidateQueries({ queryKey })));
  };
  const status = useMutation({
    mutationFn: (to: 'confirmed' | 'closed') => getAdapter().salesOrders.setStatus(order.id, to),
    onSuccess: async () => { setAsking(null); await refresh(); },
  });
  const remove = useMutation({
    mutationFn: () => getAdapter().salesOrders.remove(order.id),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['sales_orders'] }); navigate('/sales/orders'); },
  });

  const rows = progress ?? [];
  const open = order.status === 'confirmed' && !!progress;
  const toDeliver = open && rows.some((r) => !r.is_service && r.ordered > r.delivered);
  const started = rows.some((r) => r.invoiced + r.on_draft_invoice > 0);
  const rest = open ? remainingLines(
    items.map((it) => ({ ...linePackOf(it), product_id: it.product_id, quantity: Number(it.quantity), unit_price: Number(it.unit_price),
      description: it.description ?? '', discount_percent: String(it.discount_percent ?? 0), tax_rate: String(it.tax_rate ?? 0) })),
    Object.fromEntries(rows.map((r) => [r.product_id, r.invoiced + r.on_draft_invoice])), !started) : [];

  const makeInvoice = () => navigate('/sales/invoices/new', { state: { cloneFrom: {
    source_order_id: order.id,
    prices_inclusive: order.prices_inclusive,
    header: { contact_id: order.contact_id, salesperson_id: order.salesperson_id ?? '', project_id: order.project_id ?? '', warehouse_id: order.warehouse_id ?? '',
              reference: order.reference ?? order.order_number, notes: order.notes ?? '', currency: order.currency },
    lines: rest.map((l) => ({ ...l, quantity: String(l.quantity), unit_price: String(l.unit_price) })),
  } } });

  const doc = salesOrderToDocumentData({
    order, items, products, company, contact: customers.find((c) => c.id === order.contact_id) ?? null,
    salespersonName: salespeople.find((p) => p.id === order.salesperson_id)?.name ?? null,
    warehouseName: warehouses.find((w) => w.id === order.warehouse_id)?.name ?? null,
  });
  const problem = (status.error ?? remove.error)?.message ?? (order.status === 'draft' ? notice : null);

  return (
    <div className="signature-print-scope sb-ocean sb-docx" data-testid="order-view">
      <div data-print-hide className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/sales/orders" label={t('orders.title')} />
          <bdi dir="ltr" className="sb-doc-bar-no">{order.order_number}</bdi>
          <StatusBadge status={order.status} />
        </div>
        <div className="sb-doc-bar-actions">
          {order.status === 'draft' && (
            <Button size="sm" disabled={status.isPending} data-testid="order-confirm" onClick={() => status.mutate('confirmed')}>
              <CheckCircle2 size={15} aria-hidden="true" /> {t('orders.confirm')}
            </Button>
          )}
          {toDeliver && (
            <Button size="sm" data-testid="order-deliver" onClick={() => navigate(`/sales/deliveries/new?order=${order.id}`)}>
              <Truck size={15} aria-hidden="true" /> {t('orders.deliver')}
            </Button>
          )}
          {rest.length > 0 && (
            <Button size="sm" data-testid="order-invoice" onClick={makeInvoice}>
              <FileText size={15} aria-hidden="true" /> {t('orders.make_invoice')}
            </Button>
          )}
          {['draft', 'confirmed'].includes(order.status) && (
            <Button variant="ghost" size="sm" onClick={onEdit}><Pencil size={15} aria-hidden="true" /> {t('common.edit')}</Button>
          )}
          {order.status === 'confirmed' && (
            <Button variant="ghost" size="sm" data-testid="order-close" onClick={() => setAsking('closed')}><Lock size={15} aria-hidden="true" /> {t('orders.close')}</Button>
          )}
          {order.status === 'closed' && (
            <Button variant="ghost" size="sm" disabled={status.isPending} onClick={() => status.mutate('confirmed')}><RotateCcw size={15} aria-hidden="true" /> {t('orders.reopen')}</Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => window.print()}><Printer size={15} aria-hidden="true" /> {t('print.print')}</Button>
          {order.status === 'draft' && <Button variant="ghost" size="sm" onClick={() => setAsking('delete')}><Trash2 size={15} aria-hidden="true" /> {t('common.delete')}</Button>}
          {order.status === 'confirmed' && !started && rows.every((r) => r.delivered === 0) && (
            <VoidDocument number={order.order_number} hint={t('orders.void_hint')} onVoid={(reason) => getAdapter().salesOrders.setStatus(order.id, 'void', reason)}
              refresh={[['sales_orders'], ['sales_order', order.id]]} />
          )}
        </div>
      </div>
      <VoidedNote doc={order} />
      {problem && <p data-print-hide className="sb-alert sb-alert-danger" role="alert">{problem}</p>}
      {order.source_quote_id && <p data-print-hide className="sb-info-note">{t('orders.from_quote')} <DocLink type="quote" id={order.source_quote_id} /></p>}
      {['confirmed', 'closed'].includes(order.status) && rows.length > 0 && <ProgressTable rows={rows} products={products} closed={order.status === 'closed'} />}
      <div className="signature-canvas sb-doc-canvas"><ConfigurableDocTemplate links data={doc} template={template} /></div>
      <DocumentActivity kind="sales_order" id={order.id} />

      <Modal size="dialog" open={!!asking} onClose={() => setAsking(null)} title={asking === 'delete' ? t('orders.delete_title') : t('orders.close_title')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="sb-form-hint">{asking === 'delete' ? t('orders.delete_hint') : t('orders.close_hint')}</p>
          {problem && <p className="sb-alert sb-alert-danger" role="alert">{problem}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setAsking(null)}>{t('common.cancel')}</Button>
            {asking === 'delete'
              ? <Button variant="danger" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>{t('common.delete')}</Button>
              : <Button size="sm" disabled={status.isPending} data-testid="order-close-go" onClick={() => status.mutate('closed')}>{t('orders.close')}</Button>}
          </div>
        </div>
      </Modal>
    </div>
  );
}

/** Ordered, delivered, invoiced and still held, per product. */
function ProgressTable({ rows, products, closed }: { rows: SalesOrderProgress[]; products: ProductRow[]; closed: boolean }) {
  const { t } = useTranslation();
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? '—';
  const cell = 'px-3 py-2 text-end font-mono';
  return (
    <div data-print-hide className="sb-card sb-doc-card overflow-x-auto" data-testid="order-progress">
      <h2 className="sb-doc-card-title">{t('orders.progress')}</h2>
      <table className="w-full text-sm" style={{ minWidth: 520 }}>
        <thead>
          <tr className="border-b border-border-subtle text-ink-tertiary">
            <th className="px-3 py-2 text-start font-medium">{t('sales.product')}</th>
            <th className="px-3 py-2 text-end font-medium">{t('orders.ordered')}</th>
            <th className="px-3 py-2 text-end font-medium">{t('orders.delivered')}</th>
            <th className="px-3 py-2 text-end font-medium">{t('orders.invoiced')}</th>
            <th className="px-3 py-2 text-end font-medium">{t('orders.held')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.product_id} className="border-b border-border-subtle last:border-0">
              <td className="px-3 py-2 font-medium text-ink-primary">{name(r.product_id)}</td>
              <td className={cell}>{fmtQty(r.ordered)}</td>
              <td className={cell}>{r.is_service ? '—' : fmtQty(r.delivered)}</td>
              <td className={cell}>{fmtQty(r.invoiced)}{r.on_draft_invoice > 0 && <span className="block font-sans text-[11px] text-ink-tertiary">{t('orders.on_draft', { qty: fmtQty(r.on_draft_invoice) })}</span>}</td>
              <td className={cell}>{r.is_service || closed ? '—' : fmtQty(Math.max(r.ordered - r.invoiced, 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
