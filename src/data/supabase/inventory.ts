/** Warehouses and stock movements. */
import { fetchAllPages } from '@/lib/paging';
import type { Database } from '@/types/database';
import type {
  AdjustmentConfirmResult, AdjustmentItemRow, DataAdapter, InventoryAdjustmentRow,
  ProductSerialRow, StockBalance, StockLedgerRow, StockMovementPayload, StockTransferItemRow,
  StockTransferRow, TransferConfirmResult, WarehouseInsert, WarehouseRow,
} from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError, isMissingRelation, listAllRows } from './shared';

// ── Phase 2: Warehouses (management) ──────────────────────────────────
export function warehousesApi(ctx: AdapterContext): DataAdapter['warehouses'] {
  const { client } = ctx;
  // One default warehouse per company: choosing a new one releases the old.
  // Ticking Default on a second warehouse (screen or import) left two.
  async function onlyDefault(company_id: string, id: string) {
    const { error } = await client.from('warehouses').update({ is_default: false })
      .eq('company_id', company_id).eq('is_default', true).neq('id', id);
    assertNoError(error, 'warehouses.default');
  }
  return {
    async list(company_id): Promise<WarehouseRow[]> {
      const { data, error } = await client.from('warehouses').select('*').eq('company_id', company_id).order('name');
      assertNoError(error, 'warehouses.list');
      return data ?? [];
    },
    async create(row: WarehouseInsert): Promise<WarehouseRow> {
      const { data, error } = await client.from('warehouses').insert(row as Database['public']['Tables']['warehouses']['Insert']).select().single();
      assertNoError(error, 'warehouses.create');
      if (data!.is_default) await onlyDefault(data!.company_id, data!.id);
      return data!;
    },
    async update(id, row) {
      const { data, error } = await client.from('warehouses').update(row).eq('id', id).select('company_id, is_default').single();
      assertNoError(error, 'warehouses.update');
      if (data?.is_default) await onlyDefault(data.company_id, id);
    },
    async remove(id) {
      const { error } = await client.from('warehouses').delete().eq('id', id);
      assertNoError(error, 'warehouses.remove');
    },
  };
}

// ── Phase 3: Stock Ledger ──────────────────────────────────────────────
export function stockLedgerApi(ctx: AdapterContext): DataAdapter['stockLedger'] {
  const { client } = ctx;
  return {
    async postMovement(payload: StockMovementPayload): Promise<StockLedgerRow> {
      // Compute running_qty and running_avg_cost
      const balance = await this.getBalance(payload.company_id, payload.product_id, payload.warehouse_id);
      const old_qty  = balance.quantity;
      const old_mac  = balance.unit_cost;
      const new_qty  = old_qty + payload.direction * payload.quantity;

      let new_mac = old_mac;
      if (payload.direction === 1) {
        new_mac = old_qty + payload.quantity > 0
          ? (old_mac * old_qty + payload.unit_cost * payload.quantity) / (old_qty + payload.quantity)
          : payload.unit_cost;
      }

      const row = {
        company_id:       payload.company_id,
        product_id:       payload.product_id,
        warehouse_id:     payload.warehouse_id,
        date:             payload.date,
        type:             payload.type,
        direction:        payload.direction,
        quantity:         payload.quantity,
        unit_cost:        payload.unit_cost,
        total_cost:       payload.quantity * payload.unit_cost,
        running_qty:      new_qty,
        running_avg_cost: new_mac,
        related_doc_type: payload.related_doc_type ?? null,
        related_doc_id:   payload.related_doc_id ?? null,
        notes:            payload.notes ?? null,
      };
      const { data, error } = await client.from('stock_ledger').insert(row).select().single();
      assertNoError(error, 'stockLedger.postMovement');
      return data!;
    },
    async getBalance(company_id, product_id, warehouse_id): Promise<StockBalance> {
      const data = await fetchAllPages<{ warehouse_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }>(
        'stockLedger.getBalance',
        (f, t) => client.from('stock_ledger')
          .select('warehouse_id, direction, quantity, running_avg_cost')
          .eq('company_id', company_id).eq('product_id', product_id)
          .order('seq' as never).range(f, t),
        assertNoError);
      // Sum direction × quantity over ALL rows (including reversals).
      // Previously we picked latest row by created_at + excluded
      // reversals — wrong because (a) reversal rows are legitimate
      // movements that should net out, and (b) multiple rows in one
      // transaction share created_at, making the "latest" non-deterministic.
      let qty = 0;
      let mac = 0;
      for (const r of (data ?? []) as { warehouse_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }[]) {
        if (r.warehouse_id === warehouse_id) qty += Number(r.direction ?? 0) * Number(r.quantity ?? 0);
        // The average is company-wide (Document 3): the product's latest
        // non-zero value, whichever warehouse moved last.
        const c = Number(r.running_avg_cost ?? 0);
        if (c > 0) mac = c;
      }
      return { product_id, warehouse_id, quantity: qty, unit_cost: mac, total_value: qty * mac };
    },
    async getMAC(company_id, product_id): Promise<number> {
      // MAC is company-wide: take the most recent running_avg_cost across all warehouses
      const { data, error } = await client
        .from('stock_ledger')
        .select('running_avg_cost')
        .eq('company_id', company_id)
        .eq('product_id', product_id)
        .is('reversal_of_id', null)
        .order('seq' as never, { ascending: false })
        .limit(1);
      assertNoError(error, 'stockLedger.getMAC');
      return (data?.[0]?.running_avg_cost as unknown as number) ?? 0;
    },
    async getLedger(company_id, product_id, warehouse_id?): Promise<StockLedgerRow[]> {
      let q = client.from('stock_ledger').select('*')
        .eq('company_id', company_id).eq('product_id', product_id);
      if (warehouse_id) q = q.eq('warehouse_id', warehouse_id);
      const { data, error } = await q.order('date').order('created_at');
      assertNoError(error, 'stockLedger.getLedger');
      return data ?? [];
    },
    async postOpeningStock(input): Promise<{ stock_ledger_id: string; journal_entry_id: string; entry_number: string; total_value: number }> {
      // Phase 12.28 — wizard-driven one-shot opening balance.
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('post_opening_stock', {
          p_product_id:   input.product_id,
          p_warehouse_id: input.warehouse_id,
          p_quantity:     input.quantity,
          p_unit_cost:    input.unit_cost,
          p_date:         input.date ?? null,
        });
      assertNoError(error as Error | null, 'stockLedger.postOpeningStock');
      return data as { stock_ledger_id: string; journal_entry_id: string; entry_number: string; total_value: number };
    },
    // Phase 14.15 — list all opening-stock rows for the Opening Inventory wizard.
    async listOpeningStock(company_id) {
      const { data, error } = await client.from('stock_ledger')
        .select(`
            id,
            product_id,
            warehouse_id,
            quantity,
            unit_cost,
            total_cost,
            date,
            products ( sku, name ),
            warehouses ( name )
          `)
        .eq('company_id', company_id)
        .eq('type', 'opening_balance')
        .order('date', { ascending: false });
      assertNoError(error as Error | null, 'stockLedger.listOpeningStock');
      return ((data ?? [])).map((r) => ({
        stock_ledger_id: r.id as string,
        product_id:      r.product_id as string,
        sku:             (r.products?.sku ?? '') as string,
        product_name:    (r.products?.name ?? '') as string,
        warehouse_id:    r.warehouse_id as string,
        warehouse_name:  (r.warehouses?.name ?? '') as string,
        quantity:        Number(r.quantity),
        unit_cost:       Number(r.unit_cost),
        total_cost:      Number(r.total_cost),
        date:            r.date as string,
      }));
    },
    // Phase 14.16b — void an opening stock entry (reverses GL JE + removes stock_ledger row).
    async voidOpeningStock(stock_ledger_id) {
      const { error } = await client.rpc('void_opening_stock', {
        p_stock_ledger_id: stock_ledger_id,
      });
      assertNoError(error as Error | null, 'stockLedger.voidOpeningStock');
    },
    async getCurrentStockMap(company_id): Promise<Record<string, { qty: number; mac: number }>> {
      // Single query, then SUM(direction × quantity) per product across
      // all warehouses + take latest non-zero running_avg_cost as MAC.
      // Matches the dashboard / valuation approach so numbers stay
      // consistent app-wide.
      // Paged: the server returns at most 1,000 rows per request, so a single
      // query silently lost every newer movement once there were more.
      const data = await fetchAllPages<{ product_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }>(
        'stockLedger.getCurrentStockMap',
        (f, t) => client.from('stock_ledger')
          .select('product_id, direction, quantity, running_avg_cost')
          .eq('company_id', company_id)
          .order('seq' as never)   // "latest" below means latest by seq
          .range(f, t),
        assertNoError);
      const map: Record<string, { qty: number; mac: number }> = {};
      for (const r of (data ?? []) as { product_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }[]) {
        if (!r.product_id) continue;
        if (!map[r.product_id]) map[r.product_id] = { qty: 0, mac: 0 };
        map[r.product_id].qty += Number(r.direction ?? 0) * Number(r.quantity ?? 0);
        const c = Number(r.running_avg_cost ?? 0);
        // MAC is constant within a transaction; keep last non-zero.
        if (c > 0) map[r.product_id].mac = c;
      }
      return map;
    },
  };
}

// ── Stock Transfers ───────────────────────────────────────────────────────
export function stockRepacksApi(ctx: AdapterContext): DataAdapter['stockRepacks'] {
  const { client, rpcAny, rest } = ctx;
  return {
    async list(company_id) {
      const { data, error } = await rest('stock_repacks').select('*').eq('company_id', company_id)
        .order('date', { ascending: false }).order('created_at', { ascending: false });
      if (error && isMissingRelation(error)) return [];
      assertNoError(error, 'stockRepacks.list');
      return data ?? [];
    },
    async getById(id) {
      const { data, error } = await rest('stock_repacks').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'stockRepacks.getById');
      return data ?? null;
    },
    async getItems(repack_id) {
      const { data, error } = await rest('stock_repack_items').select('*').eq('repack_id', repack_id).order('sort_order');
      assertNoError(error, 'stockRepacks.getItems');
      return data ?? [];
    },
    async getMovements(repack_id) {
      const { data, error } = await rest('stock_ledger')
        .select('product_id, type, direction, quantity, total_cost, reversal_of_id')
        .eq('related_doc_type', 'stock_repack').eq('related_doc_id', repack_id).order('seq');
      assertNoError(error, 'stockRepacks.getMovements');
      return data ?? [];
    },
    async create(row, items) {
      const { data, error } = await rest('stock_repacks').insert(row).select().single();
      assertNoError(error, 'stockRepacks.create');
      if (items.length > 0) {
        const { error: iErr } = await rest('stock_repack_items').insert(items.map(i => ({ ...i, company_id: row.company_id, repack_id: data.id })));
        if (iErr) await rest('stock_repacks').delete().eq('id', data.id);   // a draft nothing points at
        assertNoError(iErr, 'stockRepacks.create items');
      }
      return data;
    },
    async update(id, row, items) {
      const { error } = await rest('stock_repacks').update(row).eq('id', id);
      assertNoError(error, 'stockRepacks.update');
      const { error: dErr } = await rest('stock_repack_items').delete().eq('repack_id', id);
      assertNoError(dErr, 'stockRepacks.update delete items');
      if (items.length > 0) {
        const { error: iErr } = await rest('stock_repack_items').insert(items.map(i => ({ ...i, company_id: row.company_id, repack_id: id })));
        assertNoError(iErr, 'stockRepacks.update items');
      }
    },
    async deleteDraft(id) {
      const { error } = await rest('stock_repacks').delete().eq('id', id).eq('status', 'draft');
      assertNoError(error, 'stockRepacks.deleteDraft');
    },
    async confirm(id) {
      const { error } = await rpcAny('confirm_stock_repack', { p_repack_id: id });
      assertNoError(error as Error | null, 'stockRepacks.confirm');
    },
    async void(id, reason) {
      const { error } = await rpcAny('void_stock_repack', { p_repack_id: id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'stockRepacks.void');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'RPK' });
      assertNoError(error, 'stockRepacks.getNextNumber');
      return data as string;
    },
  };
}

export function stockTransfersApi(ctx: AdapterContext): DataAdapter['stockTransfers'] {
  const { client } = ctx;
  return {
    async list(company_id, status) {
      return listAllRows<StockTransferRow>('stockTransfers.list', () => {
        let q = client.from('stock_transfers').select('*').eq('company_id', company_id).order('date', { ascending: false });
        if (status) q = q.eq('status', status);
        return q;
      });
    },
    async getById(id) {
      const { data, error } = await client.from('stock_transfers').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'stockTransfers.getById');
      return data as StockTransferRow;
    },
    async getItems(transfer_id) {
      const { data, error } = await client.from('stock_transfer_items').select('*').eq('transfer_id', transfer_id);
      assertNoError(error, 'stockTransfers.getItems');
      return (data ?? []) as StockTransferItemRow[];
    },
    async create(row, items) {
      const { data, error } = await client.from('stock_transfers').insert(row).select().single();
      assertNoError(error, 'stockTransfers.create');
      const transfer = data as StockTransferRow;
      if (items.length > 0) {
        const { error: iErr } = await client.from('stock_transfer_items').insert(items.map(i => ({ ...i, transfer_id: transfer.id })));
        assertNoError(iErr, 'stockTransfers.create items');
      }
      return transfer;
    },
    async update(id, row, items) {
      const { error } = await client.from('stock_transfers').update(row).eq('id', id);
      assertNoError(error, 'stockTransfers.update');
      const { error: dErr } = await client.from('stock_transfer_items').delete().eq('transfer_id', id);
      assertNoError(dErr, 'stockTransfers.update delete items');
      if (items.length > 0) {
        const { error: iErr } = await client.from('stock_transfer_items').insert(items.map(i => ({ ...i, transfer_id: id })));
        assertNoError(iErr, 'stockTransfers.update items');
      }
    },
    async confirm(transfer_id) {
      const { data, error } = await client.rpc('confirm_stock_transfer', { p_transfer_id: transfer_id });
      assertNoError(error, 'stockTransfers.confirm');
      return data as unknown as TransferConfirmResult;
    },
    async void(id, reason) {
      const { error } = await client.rpc('void_stock_transfer', { p_transfer_id: id, p_reason: reason });
      assertNoError(error, 'stockTransfers.void');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'TRF' });
      assertNoError(error, 'stockTransfers.getNextNumber');
      return data as string;
    },
  };
}

// ── Inventory Adjustments ─────────────────────────────────────────────────
export function inventoryAdjustmentsApi(ctx: AdapterContext): DataAdapter['inventoryAdjustments'] {
  const { client } = ctx;
  return {
    async list(company_id, status) {
      return listAllRows<InventoryAdjustmentRow>('inventoryAdjustments.list', () => {
        let q = client.from('inventory_adjustments').select('*').eq('company_id', company_id).order('date', { ascending: false });
        if (status) q = q.eq('status', status);
        return q;
      });
    },
    async getById(id) {
      const { data, error } = await client.from('inventory_adjustments').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'inventoryAdjustments.getById');
      return data as InventoryAdjustmentRow;
    },
    async getItems(adjustment_id) {
      const { data, error } = await client.from('inventory_adjustment_items').select('*').eq('adjustment_id', adjustment_id);
      assertNoError(error, 'inventoryAdjustments.getItems');
      return (data ?? []) as AdjustmentItemRow[];
    },
    async create(row, items) {
      const { data, error } = await client.from('inventory_adjustments').insert(row).select().single();
      assertNoError(error, 'inventoryAdjustments.create');
      const adj = data as InventoryAdjustmentRow;
      if (items.length > 0) {
        const { error: iErr } = await client.from('inventory_adjustment_items').insert(items.map(i => ({ ...i, adjustment_id: adj.id })));
        assertNoError(iErr, 'inventoryAdjustments.create items');
      }
      return adj;
    },
    // Saving an edited draft used to create a second adjustment with the same
    // number, which the database refuses.
    async update(id, row, items) {
      const { error } = await client.from('inventory_adjustments').update(row).eq('id', id).eq('status', 'draft');
      assertNoError(error, 'inventoryAdjustments.update');
      const { error: dErr } = await client.from('inventory_adjustment_items').delete().eq('adjustment_id', id);
      assertNoError(dErr, 'inventoryAdjustments.update delete items');
      if (items.length > 0) {
        const { error: iErr } = await client.from('inventory_adjustment_items').insert(items.map(i => ({ ...i, adjustment_id: id })));
        assertNoError(iErr, 'inventoryAdjustments.update items');
      }
    },
    async confirm(adjustment_id) {
      const { data, error } = await client.rpc('confirm_inventory_adjustment', { p_adjustment_id: adjustment_id });
      assertNoError(error, 'inventoryAdjustments.confirm');
      return data as unknown as AdjustmentConfirmResult;
    },
    async void(id, reason) {
      const { error } = await client.rpc('void_inventory_adjustment', { p_adjustment_id: id, p_reason: reason });
      assertNoError(error, 'inventoryAdjustments.void');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'ADJ' });
      assertNoError(error, 'inventoryAdjustments.getNextNumber');
      return data as string;
    },
  };
}

// ── Product Serials ───────────────────────────────────────────────────────
export function productSerialsApi(ctx: AdapterContext): DataAdapter['productSerials'] {
  const { client } = ctx;
  return {
    async listByProduct(company_id, product_id) {
      const { data, error } = await client.from('product_serials').select('*')
        .eq('company_id', company_id).eq('product_id', product_id).order('created_at', { ascending: false });
      assertNoError(error, 'productSerials.listByProduct');
      return (data ?? []) as ProductSerialRow[];
    },
    async listByWarehouse(company_id, warehouse_id, status) {
      let q = client.from('product_serials').select('*')
        .eq('company_id', company_id).eq('warehouse_id', warehouse_id);
      if (status) q = q.eq('status', status);
      const { data, error } = await q.order('created_at', { ascending: false });
      assertNoError(error, 'productSerials.listByWarehouse');
      return (data ?? []) as ProductSerialRow[];
    },
    async create(row) {
      const { data, error } = await client.from('product_serials').insert(row).select().single();
      assertNoError(error, 'productSerials.create');
      return data as ProductSerialRow;
    },
    async updateStatus(id, status) {
      const { error } = await client.from('product_serials').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
      assertNoError(error, 'productSerials.updateStatus');
    },
  };
}
