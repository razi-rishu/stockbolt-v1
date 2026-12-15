/** Sales orders, delivery notes and reserved stock (phase219). None of them post. */
import type { Json } from '@/types/database';
import { isCompanyReadOnly } from '@/lib/company-access';
import type { DataAdapter, DeliveryNoteRow, ReservedStock, SalesOrderRow, SalesOrderState } from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, listAllRows } from './shared';

/** A refused change under row-level security touches no row and gives no error. */
function assertTouched(rows: unknown[] | null, context: string): void {
  if (!rows?.length) throw new SupabaseDataError(`${context}: not saved. You may not have permission for this.`);
}
const assertWritable = () => { if (isCompanyReadOnly()) throw new SupabaseDataError('subscription_read_only'); };

export function salesOrdersApi(ctx: AdapterContext): DataAdapter['salesOrders'] {
  const { client } = ctx;
  return {
    async list(company_id) {
      return listAllRows<SalesOrderRow>('salesOrders.list', () => client.from('sales_orders').select('*')
        .eq('company_id', company_id).order('date', { ascending: false }));
    },
    async getById(id) {
      const { data, error } = await client.from('sales_orders').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'salesOrders.getById');
      return data;
    },
    async getItems(order_id) {
      const { data, error } = await client.from('sales_order_items').select('*').eq('order_id', order_id).order('sort_order');
      assertNoError(error, 'salesOrders.getItems');
      return data ?? [];
    },
    async save(id, header, items) {
      assertWritable();
      const { data, error } = await client.rpc('save_sales_order', {
        p_id: id as string, p_header: header as Json, p_items: items as unknown as Json,   // null id = a new order
      });
      assertNoError(error, 'salesOrders.save');
      return data as string;
    },
    async setStatus(id, status, reason) {
      const { data, error } = await client.from('sales_orders')
        .update({ status, ...(status === 'void' ? { void_reason: reason ?? null } : {}) }).eq('id', id).select('id');
      assertNoError(error, 'salesOrders.setStatus');
      assertTouched(data, 'salesOrders.setStatus');
    },
    async remove(id) {
      const { data, error } = await client.from('sales_orders').delete().eq('id', id).select('id');
      assertNoError(error, 'salesOrders.remove');
      assertTouched(data, 'salesOrders.remove');
    },
    async progress(order_id) {
      const { data, error } = await client.rpc('sales_order_progress', { p_order_id: order_id });
      assertNoError(error, 'salesOrders.progress');
      return (data ?? []).map((r) => ({
        product_id: r.product_id, is_service: r.is_service, ordered: Number(r.ordered), delivered: Number(r.delivered),
        invoiced: Number(r.invoiced), on_draft_invoice: Number(r.on_draft_invoice),
      }));
    },
    async states() {
      const { data, error } = await client.rpc('sales_orders_state');
      assertNoError(error, 'salesOrders.states');
      return (data ?? {}) as unknown as Record<string, SalesOrderState>;
    },
    async reserved() {
      const { data, error } = await client.rpc('reserved_stock');
      assertNoError(error, 'salesOrders.reserved');
      return (data ?? {}) as unknown as ReservedStock;
    },
  };
}

export function deliveryNotesApi(ctx: AdapterContext): DataAdapter['deliveryNotes'] {
  const { client } = ctx;
  return {
    async list(company_id) {
      return listAllRows<DeliveryNoteRow>('deliveryNotes.list', () => client.from('delivery_notes').select('*')
        .eq('company_id', company_id).order('date', { ascending: false }));
    },
    async getById(id) {
      const { data, error } = await client.from('delivery_notes').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'deliveryNotes.getById');
      return data;
    },
    async getItems(delivery_note_id) {
      const { data, error } = await client.from('delivery_note_items').select('*').eq('delivery_note_id', delivery_note_id).order('sort_order');
      assertNoError(error, 'deliveryNotes.getItems');
      return data ?? [];
    },
    async save(id, header, items) {
      assertWritable();
      const { data, error } = await client.rpc('save_delivery_note', {
        p_id: id as string, p_header: header as Json, p_items: items as unknown as Json,
      });
      assertNoError(error, 'deliveryNotes.save');
      return data as string;
    },
    async setStatus(id, status, reason) {
      const { data, error } = await client.from('delivery_notes')
        .update({ status, ...(status === 'void' ? { void_reason: reason ?? null } : {}) }).eq('id', id).select('id');
      assertNoError(error, 'deliveryNotes.setStatus');
      assertTouched(data, 'deliveryNotes.setStatus');
    },
    async remove(id) {
      const { data, error } = await client.from('delivery_notes').delete().eq('id', id).select('id');
      assertNoError(error, 'deliveryNotes.remove');
      assertTouched(data, 'deliveryNotes.remove');
    },
  };
}
