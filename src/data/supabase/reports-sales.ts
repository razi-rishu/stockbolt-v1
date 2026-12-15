/** Sales reports. */
import { lineBaseQty, lineCogs } from '@/lib/line-cost';
import { roundMoneyPlain } from '@/lib/money';
import { fetchAllPages } from '@/lib/paging';
import type { CreditNoteRaw, SalesReturnRaw } from '@/lib/returns-analysis';
import { foldCreditNotesByReason, foldSalesReturnsByReason, mergeReasonLines } from '@/lib/returns-analysis';
import type {
  DataAdapter, SalesByBrandLine, SalesByCustomerLine, SalesByProductLine, SalesBySalespersonLine,
  SalesByVehicleLine, SalesTrendLine,
} from '../adapter';
import type { AdapterContext, SalesLine } from './context';
import { assertNoError } from './shared';

export function salesReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getSalesByCustomer' | 'getSalesByProduct' | 'getSalesByBrand' | 'getSalesByVehicle' | 'getSalesBySalesperson' | 'getSalesTrend' | 'getSalesReturnsByReason'> {
  const { client, getCostCol, getBaseCol, rest, lineNet, docNet, salesDocs, returnDocs, returnLines } = ctx;
  return {

    // Phase 10 reports ─────────────────────────────────────────────────────
    async getSalesByCustomer(company_id, from, to): Promise<SalesByCustomerLine[]> {
      // RPT-02/03 — opening balances are not sales; returns take back both
      // the sale and its cost; net sales = total − VAT − round-off, the
      // amount posted to revenue (phase38). Paged past 1,000 documents.
      const [invRows, cnRows] = await Promise.all([salesDocs(company_id, from, to), returnDocs(company_id, from, to)]);
      const byContact: Record<string, { name: string; count: number; gross: number; cogs: number; returns: number }> = {};
      const bucket = (id: string, name: string | undefined) =>
        (byContact[id] ??= { name: name ?? '', count: 0, gross: 0, cogs: 0, returns: 0 });
      for (const inv of invRows) {
        const b = bucket(inv.contact_id ?? '', inv.contacts?.name);
        b.count += 1;
        b.gross += docNet(inv);
        for (const it of inv.invoice_items ?? []) b.cogs += lineCogs(it);
      }
      for (const cn of cnRows) {
        const b = bucket(cn.contact_id ?? '', cn.contacts?.name);
        b.returns += docNet(cn);
        for (const it of cn.credit_note_items ?? []) b.cogs -= lineCogs(it);
      }
      return Object.entries(byContact).map(([id, b]) => {
        const net = b.gross - b.returns;
        const gp = net - b.cogs;
        return { contact_id: id, contact_name: b.name, invoice_count: b.count, gross_sales: roundMoneyPlain(b.gross), returns: roundMoneyPlain(b.returns), net_sales: roundMoneyPlain(net), gross_profit: roundMoneyPlain(gp), gp_pct: net > 0 ? Math.round(gp / net * 1000) / 10 : 0 };
      }).sort((a, b) => b.net_sales - a.net_sales);
    },

    async getSalesByProduct(company_id, from, to): Promise<SalesByProductLine[]> {
      const costCol = await getCostCol();
      const data = await fetchAllPages<SalesLine>('getSalesByProduct', (f, t) => rest('invoice_items')
        .select(`product_id, quantity, unit_price, discount_percent, cost_at_sale${costCol}, products(sku, name, brands(name)), invoices!inner(company_id, status, date)`)
        .eq('invoices.company_id', company_id)
        .eq('invoices.status', 'confirmed').eq('invoices.is_opening', false)
        .gte('invoices.date', from).lte('invoices.date', to)
        .order('id').range(f, t), assertNoError);
      // RPT-03 — returned lines come off the product's quantity, sales and cost.
      const returned = await returnLines(company_id, from, to, ', products(sku, name, brands(name))');
      const byProduct: Record<string, { sku: string; name: string; brand: string; qty: number; sales: number; cogs: number }> = {};
      const addLine = (row: SalesLine, sign: 1 | -1) => {
        const p = row.products as unknown as { sku: string; name: string; brands: { name: string } | null } | null;
        const id = row.product_id ?? 'none';
        if (!byProduct[id]) byProduct[id] = { sku: p?.sku ?? '', name: p?.name ?? '', brand: p?.brands?.name ?? '', qty: 0, sales: 0, cogs: 0 };
        byProduct[id].qty += sign * lineBaseQty(row);
        byProduct[id].sales += sign * lineNet(row);
        byProduct[id].cogs += sign * lineCogs(row);
      };
      for (const row of data ?? []) addLine(row, 1);
      for (const row of returned) addLine(row, -1);
      return Object.entries(byProduct).map(([id, b]) => {
        const gp = b.sales - b.cogs;
        return { product_id: id, sku: b.sku, product_name: b.name, brand_name: b.brand, qty_sold: b.qty, net_sales: b.sales, gross_profit: gp, gp_pct: b.sales > 0 ? Math.round(gp / b.sales * 1000) / 10 : 0 };
      }).sort((a, b) => b.net_sales - a.net_sales);
    },

    async getSalesByBrand(company_id, from, to): Promise<SalesByBrandLine[]> {
      const costCol = await getCostCol();
      const data = await fetchAllPages<SalesLine>('getSalesByBrand', (f, t) => rest('invoice_items')
        .select(`quantity, unit_price, discount_percent, cost_at_sale${costCol}, products(brand_id, brands(name)), invoices!inner(company_id, status, date)`)
        .eq('invoices.company_id', company_id)
        .eq('invoices.status', 'confirmed').eq('invoices.is_opening', false)
        .gte('invoices.date', from).lte('invoices.date', to)
        .order('id').range(f, t), assertNoError);
      // RPT-03 — returned lines come off the brand's quantity, revenue and cost.
      const returned = await returnLines(company_id, from, to, ', products(brand_id, brands(name))');
      const byBrand: Record<string, { name: string; qty: number; revenue: number; cogs: number }> = {};
      const addLine = (row: SalesLine, sign: 1 | -1) => {
        const p = row.products as unknown as { brand_id: string | null; brands: { name: string } | null } | null;
        const id = p?.brand_id ?? 'none';
        if (!byBrand[id]) byBrand[id] = { name: p?.brands?.name ?? 'No Brand', qty: 0, revenue: 0, cogs: 0 };
        byBrand[id].qty += sign * lineBaseQty(row);
        byBrand[id].revenue += sign * lineNet(row);
        byBrand[id].cogs += sign * lineCogs(row);
      };
      for (const row of data ?? []) addLine(row, 1);
      for (const row of returned) addLine(row, -1);
      return Object.entries(byBrand).map(([id, b]) => {
        const gp = b.revenue - b.cogs;
        return { brand_id: id, brand_name: b.name, qty_sold: b.qty, revenue: b.revenue, gross_profit: gp, gp_pct: b.revenue > 0 ? Math.round(gp / b.revenue * 1000) / 10 : 0, stock_value: 0 };
      }).sort((a, b) => b.revenue - a.revenue);
    },

    async getSalesByVehicle(company_id, from, to): Promise<SalesByVehicleLine[]> {
      const costCol = await getCostCol();
      const data = await fetchAllPages<SalesLine>('getSalesByVehicle inv_items', (f, t) => rest('invoice_items')
        .select(`quantity, unit_price, discount_percent, cost_at_sale${costCol}, product_id, invoices!inner(company_id, status, date)`)
        .eq('invoices.company_id', company_id)
        .eq('invoices.status', 'confirmed').eq('invoices.is_opening', false)
        .gte('invoices.date', from).lte('invoices.date', to)
        .order('id').range(f, t), assertNoError);

      // RPT-03 — returned lines come off each product before the vehicle split.
      const returned = await returnLines(company_id, from, to, '');
      const productIds = [...new Set([...(data ?? []), ...returned].map(r => r.product_id).filter(Boolean) as string[])];
      if (productIds.length === 0) return [];

      const { data: compatData, error: cErr } = await client
        .from('product_compatibility')
        .select('product_id, make_id, model_id, vehicle_makes(name), vehicle_models(name)')
        .in('product_id', productIds);
      assertNoError(cErr, 'getSalesByVehicle compat');

      const itemMap: Record<string, { qty: number; sales: number; cogs: number }> = {};
      const addLine = (row: SalesLine, sign: 1 | -1) => {
        if (!row.product_id) return;
        if (!itemMap[row.product_id]) itemMap[row.product_id] = { qty: 0, sales: 0, cogs: 0 };
        itemMap[row.product_id].qty += sign * lineBaseQty(row);
        itemMap[row.product_id].sales += sign * lineNet(row);
        itemMap[row.product_id].cogs += sign * lineCogs(row);
      };
      for (const row of data ?? []) addLine(row, 1);
      for (const row of returned) addLine(row, -1);

      const byVehicle: Record<string, SalesByVehicleLine> = {};
      for (const c of compatData ?? []) {
        const make = c.vehicle_makes as unknown as { name: string } | null;
        const model = c.vehicle_models as unknown as { name: string } | null;
        const key = `${c.make_id}::${c.model_id ?? 'all'}`;
        if (!byVehicle[key]) byVehicle[key] = { make_id: c.make_id, make_name: make?.name ?? '', model_id: c.model_id, model_name: model?.name ?? null, qty: 0, revenue: 0, gross_profit: 0 };
        const m = itemMap[c.product_id];
        if (m) {
          byVehicle[key].qty += m.qty;
          byVehicle[key].revenue += m.sales;
          byVehicle[key].gross_profit += m.sales - m.cogs;
        }
      }
      return Object.values(byVehicle).sort((a, b) => b.revenue - a.revenue);
    },

    async getSalesBySalesperson(company_id, from, to): Promise<SalesBySalespersonLine[]> {
      // Phase 45 — salesperson ↔ commission wiring:
      //  • Net sales use the GL-authoritative header figure total − tax
      //    (correct for tax-inclusive pricing and header discounts, per
      //    the phase 38 doctrine) instead of re-deriving from line prices.
      //  • Confirmed credit notes are deducted from the salesperson's net
      //    sales, so returns shrink the commission base.
      //  • commission_pct from the salespeople master × the net-of-returns
      //    base = the commission column (floored at 0).
      // (Phase 12.16: salesperson_id FKs to salespeople, not profiles.)
      type SpJoin = { name: string; commission_pct: number | null } | null;
      // RPT-02/03 — no opening invoices; a return takes back its cost too.
      const [data, cns] = await Promise.all([salesDocs(company_id, from, to), returnDocs(company_id, from, to)]);

      type Acc = { name: string; pct: number | null; count: number; sales: number; returns: number; cogs: number };
      const by: Record<string, Acc> = {};
      const bucket = (spId: string | null, sp: SpJoin): Acc => {
        const key = spId ?? 'unassigned';
        if (!by[key]) {
          by[key] = {
            name: sp?.name ?? 'Unassigned',
            pct: sp ? Number(sp.commission_pct ?? 0) : null,
            count: 0, sales: 0, returns: 0, cogs: 0,
          };
        }
        return by[key];
      };

      for (const inv of data) {
        const b = bucket(inv.salesperson_id ?? null, inv.salespeople as SpJoin);
        b.count += 1;
        b.sales += docNet(inv);
        for (const it of inv.invoice_items ?? []) b.cogs += lineCogs(it);
      }
      for (const cn of cns) {
        const b = bucket(cn.salesperson_id ?? null, cn.salespeople as SpJoin);
        b.returns += docNet(cn);
        for (const it of cn.credit_note_items ?? []) b.cogs -= lineCogs(it);
      }

      return Object.entries(by).map(([id, b]) => {
        const net = b.sales - b.returns;
        const gp = net - b.cogs;
        return {
          salesperson_id: id === 'unassigned' ? null : id,
          salesperson_name: b.name,
          invoice_count: b.count,
          net_sales: roundMoneyPlain(net),
          returns_total: roundMoneyPlain(b.returns),
          gross_profit: roundMoneyPlain(gp),
          gp_pct: net > 0 ? Math.round(gp / net * 1000) / 10 : 0,
          avg_invoice_value: b.count > 0 ? roundMoneyPlain(b.sales / b.count) : 0,
          commission_pct: b.pct,
          commission: b.pct != null ? Math.max(0, Math.round(net * b.pct) / 100) : 0,
        };
      }).sort((a, b) => b.net_sales - a.net_sales);
    },

    async getSalesTrend(company_id, from, to, bucket): Promise<SalesTrendLine[]> {
      // RPT-02/03 — same rules as Sales by customer.
      const [data, cnRows] = await Promise.all([salesDocs(company_id, from, to), returnDocs(company_id, from, to)]);

      const bucketKey = (date: string) => {
        const d = new Date(date);
        if (bucket === 'day')   return date.slice(0, 10);
        if (bucket === 'week')  { const w = new Date(d); w.setDate(d.getDate() - d.getDay()); return w.toISOString().slice(0, 10); }
        return date.slice(0, 7);
      };
      const by: Record<string, { count: number; gross: number; cogs: number; returns: number }> = {};
      for (const inv of data) {
        const k = bucketKey(inv.date);
        if (!by[k]) by[k] = { count: 0, gross: 0, cogs: 0, returns: 0 };
        by[k].count += 1;
        by[k].gross += docNet(inv);
        for (const it of inv.invoice_items ?? []) by[k].cogs += lineCogs(it);
      }
      for (const cn of cnRows) {
        const k = bucketKey(cn.date);
        if (!by[k]) by[k] = { count: 0, gross: 0, cogs: 0, returns: 0 };
        by[k].returns += docNet(cn);
        for (const it of cn.credit_note_items ?? []) by[k].cogs -= lineCogs(it);
      }
      return Object.entries(by).sort(([a], [b]) => a.localeCompare(b)).map(([k, b]) => {
        const net = b.gross - b.returns;
        return { bucket: k, invoice_count: b.count, gross_sales: b.gross, returns: b.returns, net_sales: net, gross_profit: net - b.cogs };
      });
    },


    // R6a — Returns Analysis. Aggregated client-side like every other report
    // here; no RPC and no migration. Only CONFIRMED documents count: a
    // draft has returned nothing and a void has been reversed.
    //
    // Z3 — reads BOTH sources. A return raised before the credit note became
    // the document is a sales_returns row; one raised after is a credit
    // note. Reading only the new side would empty this report of every
    // historic return on the day of the switch.
    async getSalesReturnsByReason(company_id, from, to): Promise<import('../adapter').SalesReturnReasonLine[]> {
      const { data, error } = await client.from('sales_returns')
        .select('id, credit_note_id, reason, restocking_fee, credit_notes(total_amount), sales_return_items(qty_returned, condition, unit_cost)')
        .eq('company_id', company_id)
        .eq('status', 'confirmed')
        .gte('date', from).lte('date', to);
      assertNoError(error as Error | null, 'getSalesReturnsByReason');
      const returns = (data ?? []) as (SalesReturnRaw & { credit_note_id: string | null })[];

      const { data: cnData, error: cnErr } = await client.from('credit_notes')
        .select(`id, reason, restocking_fee, total_amount, credit_note_items(quantity, condition, cost_at_sale${await getBaseCol()})`)
        .eq('company_id', company_id)
        .eq('status', 'confirmed')
        .gte('date', from).lte('date', to);
      assertNoError(cnErr as Error | null, 'getSalesReturnsByReason/creditNotes');

      // A note generated BY one of those returns is already counted on the
      // return side. Counting it here too would double every historic
      // figure — the same guard phase89's triggers use, and it retires
      // itself once no sales return is left.
      const fromReturn = new Set(returns.map(r => r.credit_note_id).filter(Boolean));
      const notes = ((cnData ?? []) as unknown as ({ id: string } & CreditNoteRaw)[])
        .filter(n => !fromReturn.has(n.id));

      return mergeReasonLines(
        foldSalesReturnsByReason(returns),
        foldCreditNotesByReason(notes),
      );
    },
  };
}
