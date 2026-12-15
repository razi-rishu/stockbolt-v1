/** Stock reports. */
import { stockAgingBucket, stockAgingDays } from '@/core/inventory/inventory-calc';
import { fetchAllPages } from '@/lib/paging';
import type {
  DataAdapter, GRNReconciliationLine, GRNReconciliationReport, InventoryAdjustmentReportLine,
  ReorderLine, SlowMovingLine, StockAgingLine, StockMovementLine, StockValuationLine,
  StockValuationReport,
} from '../adapter';
import type { AdapterContext, StockRow } from './context';
import { assertNoError } from './shared';

export function stockReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getGRNReconciliation' | 'getStockValuation' | 'getStockMovement' | 'getSlowMoving' | 'getReorderReport' | 'getStockAging' | 'getInventoryAdjustmentReport'> {
  const { client, rest } = ctx;
  return {
    async getGRNReconciliation(company_id, as_of_date): Promise<GRNReconciliationReport> {
      const { data: grns, error } = await client
        .from('goods_receipts')
        .select('id, grn_number, supplier_id, date, contacts(name), goods_receipt_items(total_cost)')
        .eq('company_id', company_id)
        .eq('status', 'received')
        .lte('date', as_of_date);
      assertNoError(error, 'reports.getGRNReconciliation');

      const lines: GRNReconciliationLine[] = (grns ?? []).map(grn => {
        const contact = grn.contacts as unknown as { name: string } | null;
        const items = grn.goods_receipt_items as unknown as { total_cost: number }[] | null;
        const totalCost = (items ?? []).reduce((s, i) => s + Number(i.total_cost), 0);
        return {
          grn_id: grn.id, grn_number: grn.grn_number,
          supplier_id: grn.supplier_id, supplier_name: contact?.name ?? '',
          date: grn.date as string,
          total_cost: totalCost, billed_amount: 0, unbilled_amount: totalCost,
        };
      });

      return {
        as_of_date, lines,
        total_accrual:  lines.reduce((s, l) => s + l.total_cost, 0),
        total_billed:   0,
        total_unbilled: lines.reduce((s, l) => s + l.unbilled_amount, 0),
      };
    },

    async getStockValuation(company_id, as_of_date): Promise<StockValuationReport> {
      // Phase 12.16 fix: sum direction × quantity per (product, warehouse)
      // to get current on-hand qty. Previous version used "latest row by
      // created_at" but rows from the same transaction (e.g. void
      // reversing multiple sales at once) share identical created_at
      // and Postgres's tiebreaker is undefined — leading to wrong qty.
      const data = await fetchAllPages<unknown>(
        'reports.getStockValuation',
        (f, t) => client.from('stock_ledger')
          .select('product_id, warehouse_id, direction, quantity, running_avg_cost, products(sku, name, unit_id), warehouses(name)')
          .eq('company_id', company_id)
          .lte('date', as_of_date)
          .order('seq' as never)
          .range(f, t),
        assertNoError);

      type Row = {
        product_id: string;
        warehouse_id: string;
        direction: number | null;
        quantity: number | null;
        running_avg_cost: number | null;
        products: { sku: string; name: string; unit_id: string | null } | null;
        warehouses: { name: string } | null;
      };
      const agg: Record<string, {
        product_id: string;
        warehouse_id: string;
        product_code: string;
        product_name: string;
        warehouse_name: string;
        unit_id: string | null;
        qty: number;
      }> = {};
      // One company-wide average per product (Document 3), as E1 uses.
      const average: Record<string, number> = {};

      for (const row of data as Row[]) {
        if (!row.product_id || !row.warehouse_id) continue;
        const key = `${row.product_id}::${row.warehouse_id}`;
        if (!agg[key]) {
          agg[key] = {
            product_id:     row.product_id,
            warehouse_id:   row.warehouse_id,
            product_code:   row.products?.sku ?? '',
            product_name:   row.products?.name ?? '',
            warehouse_name: row.warehouses?.name ?? '',
            unit_id:        row.products?.unit_id ?? null,
            qty:            0,
          };
        }
        agg[key].qty += Number(row.direction ?? 0) * Number(row.quantity ?? 0);
        // Latest non-zero wins.
        const cost = Number(row.running_avg_cost ?? 0);
        if (cost > 0) average[row.product_id] = cost;
      }

      const lines: StockValuationLine[] = Object.values(agg)
        .filter(a => a.qty > 0)
        .map(a => ({
          product_id:     a.product_id,
          unit_id:        a.unit_id,
          product_code:   a.product_code,
          product_name:   a.product_name,
          warehouse_id:   a.warehouse_id,
          warehouse_name: a.warehouse_name,
          quantity:       a.qty,
          unit_cost:      average[a.product_id] ?? 0,
          total_value:    a.qty * (average[a.product_id] ?? 0),
        }));

      return {
        as_of_date,
        lines,
        total_value: lines.reduce((s, l) => s + l.total_value, 0),
      };
    },


    // Phase 6 reports ──────────────────────────────────────────────────────
    async getStockMovement(company_id, params): Promise<StockMovementLine[]> {
      // We fetch `id` + `reversal_of_id` so we can collapse reversal
      // pairs when the caller asks for a "clean" view. The stock_ledger
      // is an audit log — every void / edit_reversal leaves both the
      // original row AND its reversal row in place. When hide_reversed
      // is true we drop BOTH halves of each cancelled pair so the user
      // sees only the entries that actually contribute to the current
      // on-hand quantity.
      const data = await fetchAllPages<unknown>('reports.getStockMovement', (f, t) => {
        let q = client
          .from('stock_ledger')
          .select('id, reversal_of_id, product_id, warehouse_id, date, type, direction, quantity, unit_cost, running_qty, running_avg_cost, related_doc_type, related_doc_id, products(name, sku), warehouses(name)')
          .eq('company_id', company_id)
          .gte('date', params.date_from)
          .lte('date', params.date_to);
        if (params.product_id)   q = q.eq('product_id',   params.product_id);
        if (params.warehouse_id) q = q.eq('warehouse_id', params.warehouse_id);
        // seq breaks ties: rows of one transaction share created_at.
        return q.order('created_at').order('seq' as never).range(f, t);
      }, assertNoError);

      type Row = {
        id: string;
        reversal_of_id: string | null;
        product_id: string;
        warehouse_id: string;
        date: string;
        type: string | null;
        direction: number;
        quantity: number;
        unit_cost: number;
        running_qty: number;
        running_avg_cost: number | null;
        related_doc_type: string | null;
        related_doc_id: string | null;
        products: { name: string; sku: string } | null;
        warehouses: { name: string } | null;
      };
      let rows = data as Row[];

      if (params.hide_reversed) {
        // Step 1: collect ids of original rows that have been reversed.
        //         A reversal row carries reversal_of_id = original.id.
        const reversedOriginalIds = new Set<string>();
        for (const r of rows) {
          if (r.reversal_of_id) reversedOriginalIds.add(r.reversal_of_id);
        }
        // Step 2: keep only rows that are neither a reversal entry
        //         themselves nor an original that has been reversed.
        rows = rows.filter(r =>
          r.reversal_of_id === null && !reversedOriginalIds.has(r.id),
        );
      }

      return rows.map(r => {
        const qty  = Number(r.running_qty);
        const cost = Number(r.unit_cost);
        return {
          product_id: r.product_id, product_name: r.products?.name ?? '', sku: r.products?.sku ?? '',
          warehouse_id: r.warehouse_id, warehouse_name: r.warehouses?.name ?? '',
          date: r.date, movement_type: r.type ?? '', direction: Number(r.direction),
          quantity: Number(r.quantity), unit_cost: cost,
          running_qty: qty, running_value: qty * Number(r.running_avg_cost ?? 0),
          related_doc_type: r.related_doc_type, related_doc_id: r.related_doc_id,
        };
      });
    },

    async getSlowMoving(company_id, params): Promise<SlowMovingLine[]> {
      const today = new Date().toISOString().slice(0, 10);
      const data = await fetchAllPages<StockRow>('reports.getSlowMoving', (f, t) => rest('stock_ledger')
        .select('product_id, warehouse_id, running_qty, running_avg_cost, date, products(name, sku), warehouses(name)')
        .eq('company_id', company_id)
        .order('seq', { ascending: false }).range(f, t), assertNoError);

      const seen = new Set<string>();
      // Newest row first: its average is the product's, company-wide (Document 3).
      const average: Record<string, number> = {};
      const lines: SlowMovingLine[] = [];
      for (const row of data ?? []) {
        average[row.product_id] ??= Number(row.running_avg_cost ?? 0);
        const key = `${row.product_id}::${row.warehouse_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const qty = Number(row.running_qty);
        if (qty <= 0) continue;
        const days = stockAgingDays(row.date as string, today);
        if (days < params.threshold_days) continue;
        const cost = average[row.product_id];
        const p = row.products as unknown as { name: string; sku: string } | null;
        const w = row.warehouses as unknown as { name: string } | null;
        lines.push({
          product_id: row.product_id, product_name: p?.name ?? '', sku: p?.sku ?? '',
          warehouse_id: row.warehouse_id, warehouse_name: w?.name ?? '',
          qty_on_hand: qty, unit_cost: cost, stock_value: qty * cost,
          last_movement_date: row.date as string,
          days_idle: days, aging_bucket: stockAgingBucket(days),
        });
      }
      return lines.sort((a, b) => b.days_idle - a.days_idle);
    },

    async getReorderReport(company_id): Promise<ReorderLine[]> {
      const data = await fetchAllPages<StockRow>('reports.getReorderReport', (f, t) => rest('stock_ledger')
        .select('product_id, warehouse_id, running_qty, running_avg_cost, products(name, sku, min_stock_level), warehouses(name)')
        .eq('company_id', company_id)
        .order('seq', { ascending: false }).range(f, t), assertNoError);

      const seen = new Set<string>();
      // Newest row first: its average is the product's, company-wide (Document 3).
      const average: Record<string, number> = {};
      const lines: ReorderLine[] = [];
      for (const row of data ?? []) {
        average[row.product_id] ??= Number(row.running_avg_cost ?? 0);
        const key = `${row.product_id}::${row.warehouse_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const p = row.products as unknown as { name: string; sku: string; min_stock_level: number } | null;
        const w = row.warehouses as unknown as { name: string } | null;
        const qty = Number(row.running_qty);
        const min = Number(p?.min_stock_level ?? 0);
        if (qty > min) continue;
        lines.push({
          product_id: row.product_id, product_name: p?.name ?? '', sku: p?.sku ?? '',
          warehouse_id: row.warehouse_id, warehouse_name: w?.name ?? '',
          qty_on_hand: qty, unit_cost: average[row.product_id],
          min_stock_level: min, shortage: min - qty,
        });
      }
      return lines.sort((a, b) => b.shortage - a.shortage);
    },

    async getStockAging(company_id): Promise<StockAgingLine[]> {
      const today = new Date().toISOString().slice(0, 10);
      const data = await fetchAllPages<StockRow>('reports.getStockAging', (f, t) => rest('stock_ledger')
        .select('product_id, warehouse_id, running_qty, running_avg_cost, date, products(name, sku), warehouses(name)')
        .eq('company_id', company_id)
        .order('seq', { ascending: false }).range(f, t), assertNoError);

      const seen = new Set<string>();
      // Newest row first: its average is the product's, company-wide (Document 3).
      const average: Record<string, number> = {};
      const lines: StockAgingLine[] = [];
      for (const row of data ?? []) {
        average[row.product_id] ??= Number(row.running_avg_cost ?? 0);
        const key = `${row.product_id}::${row.warehouse_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const qty = Number(row.running_qty);
        if (qty <= 0) continue;
        const cost = average[row.product_id];
        const days = stockAgingDays(row.date as string, today);
        const p = row.products as unknown as { name: string; sku: string } | null;
        const w = row.warehouses as unknown as { name: string } | null;
        lines.push({
          product_id: row.product_id, product_name: p?.name ?? '', sku: p?.sku ?? '',
          warehouse_id: row.warehouse_id, warehouse_name: w?.name ?? '',
          qty_on_hand: qty, unit_cost: cost, stock_value: qty * cost,
          last_movement_date: row.date as string,
          days_idle: days, aging_bucket: stockAgingBucket(days),
        });
      }
      return lines;
    },

    async getInventoryAdjustmentReport(company_id, params): Promise<InventoryAdjustmentReportLine[]> {
      const { data, error } = await client
        .from('inventory_adjustments')
        .select('id, adjustment_number, date, reason, warehouse_id, inventory_adjustment_items(difference, unit_cost)')
        .eq('company_id', company_id)
        .eq('status', 'confirmed')
        .gte('date', params.date_from)
        .lte('date', params.date_to)
        .order('date');
      assertNoError(error, 'reports.getInventoryAdjustmentReport');
      return (data ?? []).map(adj => {
        const items = adj.inventory_adjustment_items as unknown as { difference: number; unit_cost: number | null }[] | null ?? [];
        const totalGain = items.filter(i => Number(i.difference) > 0)
          .reduce((s, i) => s + Number(i.difference) * Number(i.unit_cost ?? 0), 0);
        const totalLoss = items.filter(i => Number(i.difference) < 0)
          .reduce((s, i) => s + Math.abs(Number(i.difference)) * Number(i.unit_cost ?? 0), 0);
        return {
          adjustment_id: adj.id,
          adjustment_number: adj.adjustment_number,
          date: adj.date as string,
          warehouse_id: adj.warehouse_id ?? '',
          reason: adj.reason,
          total_gain: totalGain,
          total_loss: totalLoss,
          net: totalGain - totalLoss,
        };
      });
    },
  };
}
