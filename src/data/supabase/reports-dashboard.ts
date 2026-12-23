/** Dashboard figures. */
import { lineBaseQty } from '@/lib/line-cost';
import { fetchAllPages } from '@/lib/paging';
import type { DataAdapter, OwnerDashboard } from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

export function dashboardReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getDashboardCards' | 'getOwnerDashboard'> {
  const { client, getBaseCol, rest } = ctx;
  return {

    // Phase 13.03 — dashboard cards via single RPC. Returns the four
    // datasets the React dashboard renders below the KPI tiles. The
    // RPC isn't in the generated Database['Functions'] union yet (next
    // supabase gen types run will pick it up); the cast bypasses that.
    //
    // CRITICAL — must call rpc as a method on `client` so `this` stays
    // bound. Assigning client.rpc to a local const detaches `this`
    // and supabase-js then throws "Cannot read properties of undefined
    // (reading 'rest')" because it tries to read this.rest (the REST
    // config) inside the call. Mirror the inline-cast pattern used by
    // bankReconciliations.save.
    async getDashboardCards(company_id, range): Promise<import('../adapter').DashboardCards> {
      // The picker sends '' for an unbounded end. NULL already means
      // "no window asked for" to the function, so All time is sent as an
      // explicit 1900/9999 pair rather than as NULL - otherwise the cards
      // would silently fall back to their own defaults on the one preset
      // that means "do not bound me".
      const p_from = range ? (range.from || '1900-01-01') : null;
      const p_to   = range ? (range.to   || '9999-12-31') : null;
      const call = (args: Record<string, unknown>) => (
        client.rpc as unknown as (fn: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('get_dashboard_cards', args);

      let { data, error } = await call({ p_company_id: company_id, p_from, p_to });
      // Soft until phase100 is applied. The deployed bundle is ahead of the
      // database for as long as it takes to run the migration, and during
      // that window the three-argument signature does not exist - PostgREST
      // answers PGRST202, not a date error. Falling back keeps the cards
      // working (on their own defaults) instead of showing an error panel.
      const msg = (error as { message?: string } | null)?.message ?? '';
      const code = (error as { code?: string } | null)?.code ?? '';
      if (error && (code === 'PGRST202' || /p_from|p_to|function.*does not exist|could not find the function/i.test(msg))) {
        console.warn('[getDashboardCards] phase100 not applied yet — cards keep their default periods.');
        ({ data, error } = await call({ p_company_id: company_id }));
      }
      assertNoError(error as Error | null, 'reports.getDashboardCards');
      return data as import('../adapter').DashboardCards;
    },

    async getOwnerDashboard(company_id, range): Promise<OwnerDashboard> {
      const baseCol = await getBaseCol();
      // Date helpers
      const todayDate = new Date();
      const today = todayDate.toISOString().slice(0, 10);
      const yesterday = new Date(todayDate.getTime() - 86_400_000).toISOString().slice(0, 10);
      const monthStart = today.slice(0, 7) + '-01';
      const last30 = new Date(todayDate.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);

      // Phase 40 — Today / This Month / This Year period anchors. Comparison
      // periods are the same length: MTD vs same days last month, YTD vs
      // same dates last year (day clamped, e.g. Jul 31 → Jun 30).
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const clampDay = (y: number, m: number, d: number) => {
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); // day 0 of next month = last day of m
        return `${y}-${pad2(m)}-${pad2(Math.min(d, last))}`;
      };
      const curY = Number(today.slice(0, 4));
      const curM = Number(today.slice(5, 7));
      const curD = Number(today.slice(8, 10));
      const yearStart         = `${curY}-01-01`;
      const prevYearStart     = `${curY - 1}-01-01`;
      const prevYearSameDate  = clampDay(curY - 1, curM, curD);
      const prevMonthY        = curM === 1 ? curY - 1 : curY;
      const prevMonthM        = curM === 1 ? 12 : curM - 1;
      const prevMonthStart    = `${prevMonthY}-${pad2(prevMonthM)}-01`;
      const prevMonthSameDay  = clampDay(prevMonthY, prevMonthM, curD);

      // Phase 97 - the dropdown can ask for a window older than last
      // January, and All time asks for everything. The fetch floor has to
      // follow it or the total silently under-reports: the rows are summed
      // client-side, so a row that was never fetched is simply missing from
      // the answer, with nothing to show that it is.
      const ALL_TIME_FLOOR   = '1900-01-01';
      const ALL_TIME_CEILING = '9999-12-31';
      // All time is BOTH ends unbounded. The picker sends '' for each.
      const isAllTime = !!range && range.from === '' && range.to === '';
      const wantFrom = range ? (range.from || ALL_TIME_FLOOR) : prevYearStart;
      const flowFrom = wantFrom < prevYearStart ? wantFrom : prevYearStart;
      // Phase 99 - the ceiling used to be today even for All time, so a
      // post-dated invoice (ordinary in trade) was excluded from a total
      // labelled "all time". Nothing errors; the figure is just quietly
      // short, which is the worst way for a number to be wrong.
      const flowTo = isAllTime        ? ALL_TIME_CEILING
                   : range && range.to > today ? range.to
                   : today;

      // One paged fetch per document type covers every KPI period AND all
      // three trend charts (7-day, daily-this-month, monthly-this-year).
      // Amounts are net of VAT (total − tax) so "Revenue (excl. VAT)" is true.
      type FlowRow = { date: string; total_amount: number; tax_amount: number | null; round_off_amount?: number | null };
      const fetchFlows = async (table: 'invoices' | 'vendor_bills'): Promise<FlowRow[]> => {
        const out: FlowRow[] = [];
        const page = 1000;
        // Phase 46 — round_off_amount arrives with the phase46 migration;
        // fall back to the old column list so the dashboard keeps working
        // until it's applied.
        let cols = 'date, total_amount, tax_amount, round_off_amount';
        for (let i = 0; i < 25; i++) {
          let { data, error } = await client
            .from(table)
            .select(cols)
            .eq('company_id', company_id)
            .eq('status', 'confirmed')
            .gte('date', flowFrom)
            .lte('date', flowTo)
            .order('date', { ascending: true })
            .range(i * page, (i + 1) * page - 1);
          if (error && /round_off_amount/i.test(error.message ?? '')) {
            cols = 'date, total_amount, tax_amount';
            ({ data, error } = await client
              .from(table)
              .select(cols)
              .eq('company_id', company_id)
              .eq('status', 'confirmed')
              .gte('date', flowFrom)
              .lte('date', flowTo)
              .order('date', { ascending: true })
              .range(i * page, (i + 1) * page - 1));
          }
          assertNoError(error, 'reports.getOwnerDashboard');
          out.push(...((data ?? []) as unknown as FlowRow[]));
          if ((data ?? []).length < page) return out;
        }
        console.warn(`getOwnerDashboard: ${table} fetch capped at 25k rows — period totals may be understated`);
        return out;
      };

      // Helper: GL balance for a single account code up to a given date (inclusive).
      // normalDebit=true for asset/expense (DR-CR), false for liability/revenue (CR-DR).
      const balanceAsOf = async (code: string, asOf: string, normalDebit: boolean): Promise<number> => {
        const { data } = await client
          .from('general_ledger')
          .select('debit, credit')
          .eq('company_id', company_id)
          .eq('account_code', code)
          .lte('date', asOf);
        const net = (data ?? []).reduce((s, r) => s + (Number(r.debit) - Number(r.credit)), 0);
        return normalDebit ? net : -net;
      };
      // Same as above but matches code prefix (e.g. "11" matches 1100, 1110).
      const balanceLikeAsOf = async (prefix: string, asOf: string): Promise<number> => {
        const { data } = await client
          .from('general_ledger')
          .select('debit, credit')
          .eq('company_id', company_id)
          .like('account_code', prefix + '%')
          .lte('date', asOf);
        return (data ?? []).reduce((s, r) => s + (Number(r.debit) - Number(r.credit)), 0);
      };

      const [
        flowInvs, flowBills,
        arNow, arPrev,
        apNow, apPrev,
        invNow, invPrev,
        cashNow,
        { count: skuCountNow },
        { count: skuCountPrev },
        { data: topProds },
        { data: lowStock },
        { data: overdueInvs },
        { data: recentProds },
      ] = await Promise.all([
        fetchFlows('invoices'),
        fetchFlows('vendor_bills'),

        balanceAsOf('1200', today,  true),
        balanceAsOf('1200', last30, true),
        (async () => (await balanceAsOf('2100', today,  false)) + (await balanceAsOf('2110', today,  false)) + (await balanceAsOf('2120', today,  false)))(),
        (async () => (await balanceAsOf('2100', last30, false)) + (await balanceAsOf('2110', last30, false)) + (await balanceAsOf('2120', last30, false)))(),
        balanceAsOf('1300', today,  true),
        balanceAsOf('1300', last30, true),
        balanceLikeAsOf('11', today),

        client.from('products').select('*', { count: 'exact', head: true })
          .eq('company_id', company_id).eq('is_active', true),
        client.from('products').select('*', { count: 'exact', head: true })
          .eq('company_id', company_id).eq('is_active', true)
          .lt('created_at', last30 + 'T00:00:00'),

        rest('invoice_items').select(`product_id, quantity, unit_price, discount_percent, products(name), invoices!inner(company_id, status, date)${baseCol}`).eq('invoices.company_id', company_id).eq('invoices.status', 'confirmed').gte('invoices.date', monthStart).lte('invoices.date', today).limit(500),

        // Current stock per (product, warehouse) — pulled directly from
        // stock_ledger via SUM(direction × quantity). We used to read
        // the latest running_qty by created_at, but multiple rows in
        // one transaction (e.g. a void that reverses 4 sales at once)
        // share identical created_at, so Postgres returned them in
        // undefined order and the dedup could pick an intermediate row.
        // SUM is deterministic and self-corrects against any historical
        // chaos in the ledger.
        fetchAllPages<Record<string, unknown>>('getOwnerDashboard stock', (f, t) =>
          client.from('stock_ledger').select('product_id, warehouse_id, direction, quantity, products(min_stock_level)').eq('company_id', company_id).order('seq' as never).range(f, t) as never,
        assertNoError).then((data) => ({ data, error: null })),

        client.from('invoices').select('id, total_amount').eq('company_id', company_id).eq('status', 'confirmed')
          // phase225 — cash and card sales at the till were paid there.
          .not('sale_channel', 'in', '(pos_cash,pos_card)').lt('due_date', today).limit(500),

        // Recent inventory: latest 5 active products + a unit code (best-effort)
        client.from('products').select('id, name, oe_number, sku, unit_id, units_of_measure(code)')
          .eq('company_id', company_id).eq('is_active', true)
          .order('created_at', { ascending: false }).limit(5),
      ]);

      // Net revenue / purchases per period (total − tax − round-off so
      // figures are excl. VAT and exclude the 5900 rounding difference).
      const net = (r: FlowRow) => Number(r.total_amount ?? 0) - Number(r.tax_amount ?? 0) - Number(r.round_off_amount ?? 0);
      const sumRange = (rows: FlowRow[], from: string, to: string) =>
        rows.reduce((s, r) => (r.date >= from && r.date <= to ? s + net(r) : s), 0);

      const todayCount     = flowInvs.filter(r => r.date === today).length;
      const todayAmount    = sumRange(flowInvs,  today, today);
      const yestAmount     = sumRange(flowInvs,  yesterday, yesterday);
      const todayPurchases = sumRange(flowBills, today, today);
      const yestPurchases  = sumRange(flowBills, yesterday, yesterday);

      const periodStats = {
        today: {
          sales: todayAmount, sales_prev: yestAmount,
          purchases: todayPurchases, purchases_prev: yestPurchases,
        },
        month: {
          sales:          sumRange(flowInvs,  monthStart, today),
          sales_prev:     sumRange(flowInvs,  prevMonthStart, prevMonthSameDay),
          purchases:      sumRange(flowBills, monthStart, today),
          purchases_prev: sumRange(flowBills, prevMonthStart, prevMonthSameDay),
        },
        year: {
          sales:          sumRange(flowInvs,  yearStart, today),
          sales_prev:     sumRange(flowInvs,  prevYearStart, prevYearSameDate),
          purchases:      sumRange(flowBills, yearStart, today),
          purchases_prev: sumRange(flowBills, prevYearStart, prevYearSameDate),
        },
      };

      // ── Phase 97 - the range the dropdown resolved to ─────────────────
      // Bounds: an empty `from` means All time, so fall back to the earliest
      // row we actually hold rather than inventing a date.
      const allDates = [...flowInvs, ...flowBills].map(r => r.date).sort();
      const selFrom = range
        ? (range.from || allDates[0] || today)
        : today;
      // Same at the top end: All time runs to the last document there is,
      // which may be later than today.
      const lastDate = allDates[allDates.length - 1];
      const selTo = isAllTime
        ? (lastDate && lastDate > today ? lastDate : today)
        : (range ? (range.to || today) : today);

      // The comparison window is the SAME LENGTH, immediately before. That
      // is the only comparison that means anything for an arbitrary range -
      // last month vs the month before it, a custom fortnight vs the
      // fortnight before it.
      const dayMs = 86_400_000;
      const spanDays = Math.max(
        0,
        Math.round((Date.parse(selTo) - Date.parse(selFrom)) / dayMs),
      );
      const shift = (iso: string, days: number) =>
        new Date(Date.parse(iso) + days * dayMs).toISOString().slice(0, 10);
      const prevTo   = shift(selFrom, -1);
      const prevFrom = shift(prevTo, -spanDays);
      // All time has nothing before it, so there is no honest delta to show.
      const hasPrev = !(range && range.from === '');

      const selectedStats = {
        sales:          sumRange(flowInvs,  selFrom, selTo),
        sales_prev:     hasPrev ? sumRange(flowInvs,  prevFrom, prevTo) : 0,
        purchases:      sumRange(flowBills, selFrom, selTo),
        purchases_prev: hasPrev ? sumRange(flowBills, prevFrom, prevTo) : 0,
      };

      // Trend buckets sized to the span: days for a short window, months
      // for a long one. A 2-year range bucketed daily is 730 unreadable
      // bars; a one-week range bucketed monthly is a single bar.
      const bucketMonthly = spanDays > 62;
      const trendMode: 'week' | 'month' | 'year' | 'range' =
        spanDays <= 8      ? 'week'
        : !bucketMonthly   ? 'month'
        : spanDays <= 370  ? 'year'
        :                    'range';
      const buckets = new Map<string, { sales: number; purchases: number }>();
      const bucketKey = (d: string) => bucketMonthly ? d.slice(0, 7) + '-01' : d;
      const addTo = (rows: FlowRow[], field: 'sales' | 'purchases') => {
        for (const r of rows) {
          if (r.date < selFrom || r.date > selTo) continue;
          const k = bucketKey(r.date);
          const cur = buckets.get(k) ?? { sales: 0, purchases: 0 };
          cur[field] += net(r);
          buckets.set(k, cur);
        }
      };
    addTo(flowInvs, 'sales');
    addTo(flowBills, 'purchases');
      const trendSelected = [...buckets.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, v]) => ({ date, sales: v.sales, purchases: v.purchases }));

      // Top products by revenue this month
      const prodRevenue: Record<string, { name: string; qty: number; rev: number }> = {};
      for (const r of (topProds ?? []) as unknown as { product_id: string | null; quantity: number; unit_price: number; discount_percent: number; products: { name: string } | null }[]) {
        const id = r.product_id ?? 'none';
        if (!prodRevenue[id]) prodRevenue[id] = { name: r.products?.name ?? '', qty: 0, rev: 0 };
        prodRevenue[id].qty += lineBaseQty(r);
        prodRevenue[id].rev += Number(r.quantity) * Number(r.unit_price) * (1 - Number(r.discount_percent ?? 0) / 100);
      }
      const topProducts = Object.entries(prodRevenue).sort(([, a], [, b]) => b.rev - a.rev).slice(0, 5).map(([id, v]) => ({ product_id: id, name: v.name, qty: v.qty, revenue: v.rev }));

      // Sum direction × quantity over all stock_ledger rows per
      // (product, warehouse). Result = current on-hand quantity. Then
      // collapse to per-product totals and apply min_stock_level for
      // the low-stock count. Authoritative and order-independent.
      type LowStockRow = {
        product_id: string | null;
        warehouse_id: string | null;
        direction: number | null;
        quantity: number | null;
        products: { min_stock_level: number | null } | null;
      };
      const perPwh: Record<string, { product_id: string; qty: number; min: number }> = {};
      for (const r of (lowStock ?? []) as LowStockRow[]) {
        if (!r.product_id) continue;
        const key = `${r.product_id}::${r.warehouse_id ?? ''}`;
        if (!perPwh[key]) {
          perPwh[key] = {
            product_id: r.product_id,
            qty:        0,
            min:        Number(r.products?.min_stock_level ?? 0),
          };
        }
        perPwh[key].qty += Number(r.direction ?? 0) * Number(r.quantity ?? 0);
      }
      const latestQtyByProduct: Record<string, number> = {};
      let lowStockCount = 0;
      for (const row of Object.values(perPwh)) {
        latestQtyByProduct[row.product_id] = (latestQtyByProduct[row.product_id] ?? 0) + row.qty;
        if (row.min > 0 && row.qty <= row.min) lowStockCount++;
      }

      // Trends — date-keyed (daily) and month-keyed maps from the same rows,
      // then iterate the calendar so every series is gap-free.
      const salesByDate: Record<string, number> = {};
      const salesByMonth: Record<string, number> = {};
      for (const r of flowInvs) {
        salesByDate[r.date] = (salesByDate[r.date] ?? 0) + net(r);
        if (r.date >= yearStart) {
          const m = r.date.slice(0, 7);
          salesByMonth[m] = (salesByMonth[m] ?? 0) + net(r);
        }
      }
      const purchasesByDate: Record<string, number> = {};
      const purchasesByMonth: Record<string, number> = {};
      for (const r of flowBills) {
        purchasesByDate[r.date] = (purchasesByDate[r.date] ?? 0) + net(r);
        if (r.date >= yearStart) {
          const m = r.date.slice(0, 7);
          purchasesByMonth[m] = (purchasesByMonth[m] ?? 0) + net(r);
        }
      }
      const trend7d: { date: string; sales: number; purchases: number }[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(todayDate.getTime() - i * 86_400_000).toISOString().slice(0, 10);
        trend7d.push({ date: d, sales: salesByDate[d] ?? 0, purchases: purchasesByDate[d] ?? 0 });
      }
      // Daily series for the current month (1st → today).
      const trendMonth: { date: string; sales: number; purchases: number }[] = [];
      for (let d = 1; d <= curD; d++) {
        const key = `${today.slice(0, 7)}-${pad2(d)}`;
        trendMonth.push({ date: key, sales: salesByDate[key] ?? 0, purchases: purchasesByDate[key] ?? 0 });
      }
      // Monthly series for the current year (Jan → current month).
      const trendYear: { date: string; sales: number; purchases: number }[] = [];
      for (let m = 1; m <= curM; m++) {
        const key = `${curY}-${pad2(m)}`;
        trendYear.push({ date: `${key}-01`, sales: salesByMonth[key] ?? 0, purchases: purchasesByMonth[key] ?? 0 });
      }

      // Overdue: confirmed invoices past due AND with positive outstanding
      let overdueCount = 0;
      const overdueRows = (overdueInvs ?? []) as { id: string; total_amount: number }[];
      if (overdueRows.length > 0) {
        const ids = overdueRows.map((i) => i.id);
        const { data: allocs } = await client
          .from('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .in('doc_id', ids)
          .eq('doc_type', 'invoice');
        const paidByInv: Record<string, number> = {};
        for (const a of (allocs ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
          paidByInv[a.doc_id] = (paidByInv[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
        }
        overdueCount = overdueRows.filter(
          (i) => Number(i.total_amount) - (paidByInv[i.id] ?? 0) > 0.01,
        ).length;
      }

      // Recent inventory: map latest products + their current stock total
      const recentInventory = ((recentProds ?? []) as unknown as { id: string; name: string; oe_number: string | null; sku: string; units_of_measure: { code: string } | null }[]).map((p) => ({
        product_id: p.id,
        name: p.name,
        oe_number: p.oe_number,
        sku: p.sku,
        unit_code: p.units_of_measure?.code ?? 'PCS',
        quantity: latestQtyByProduct[p.id] ?? 0,
      }));

      return {
        today_sales_count: todayCount,
        today_sales_amount: todayAmount,
        today_sales_amount_prev: yestAmount,
        today_purchases_amount: todayPurchases,
        today_purchases_amount_prev: yestPurchases,
        period_stats: { ...periodStats, selected: selectedStats },
        selected_meta: {
          from: range ? range.from : today,
          to: selTo,
          prev_from: prevFrom,
          prev_to: prevTo,
          has_prev: hasPrev,
        },
        trend_selected: trendSelected,
        trend_selected_mode: trendMode,
        inventory_value: Math.max(0, invNow),
        inventory_value_prev: Math.max(0, invPrev),
        sku_count: skuCountNow ?? 0,
        sku_count_prev: skuCountPrev ?? 0,
        outstanding_ar: Math.max(0, arNow),
        outstanding_ar_prev: Math.max(0, arPrev),
        outstanding_ap: Math.max(0, apNow),
        outstanding_ap_prev: Math.max(0, apPrev),
        cash_and_bank: cashNow,
        top_products: topProducts,
        top_customers: [],
        low_stock_count: lowStockCount,
        overdue_invoices_count: overdueCount,
        trend_7d: trend7d,
        trend_month: trendMonth,
        trend_year: trendYear,
        recent_inventory: recentInventory,
      };
    },
  };
}
