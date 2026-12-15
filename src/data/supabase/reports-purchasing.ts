/** Purchase reports. */
import { roundMoneyPlain } from '@/lib/money';
import { fetchAllPages } from '@/lib/paging';
import type { DebitNoteRaw, PurchaseReturnRaw } from '@/lib/returns-analysis';
import { foldDebitNotesByReason, foldPurchaseReturnsByReason, mergePurchaseReasonLines } from '@/lib/returns-analysis';
import type { DataAdapter, OutstandingPOLine, PurchasesByProductLine, PurchasesBySupplierLine } from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

export function purchasingReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getPurchasesBySupplier' | 'getPurchasesByProduct' | 'getOutstandingPOs' | 'getPurchaseReturnsByReason'> {
  const { client, getBaseCol, rest, docNet } = ctx;
  return {
    async getPurchasesBySupplier(company_id, from, to): Promise<PurchasesBySupplierLine[]> {
      // RPT-02/04 — amounts before VAT (total − VAT − round-off), opening
      // balances left out, debit notes taken off as returns. Paged.
      type Doc = { supplier_id: string; total_amount: number | null; tax_amount: number | null; round_off_amount: number | null; contacts: { name: string } | null };
      const [bills, notes] = await Promise.all([
        fetchAllPages<Doc>('getPurchasesBySupplier bills', (f, t) => rest('vendor_bills')
          .select('supplier_id, total_amount, tax_amount, round_off_amount, contacts!vendor_bills_supplier_id_fkey(name)')
          .eq('company_id', company_id).eq('status', 'confirmed').eq('is_opening', false)
          .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError),
        fetchAllPages<Doc>('getPurchasesBySupplier debit notes', (f, t) => rest('debit_notes')
          .select('supplier_id, total_amount, tax_amount, round_off_amount, contacts!debit_notes_supplier_id_fkey(name)')
          .eq('company_id', company_id).eq('status', 'confirmed')
          .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError),
      ]);
      const by: Record<string, { name: string; count: number; gross: number; returns: number }> = {};
      const bucket = (d: Doc) => (by[d.supplier_id] ??= { name: d.contacts?.name ?? '', count: 0, gross: 0, returns: 0 });
      for (const b of bills) { const x = bucket(b); x.count += 1; x.gross += docNet(b); }
      for (const n of notes) bucket(n).returns += docNet(n);
      const grandNet = Object.values(by).reduce((s, x) => s + x.gross - x.returns, 0);
      return Object.entries(by).map(([id, x]) => {
        const net = x.gross - x.returns;
        return {
          contact_id: id, contact_name: x.name, bill_count: x.count,
          gross_purchases: roundMoneyPlain(x.gross), returns: roundMoneyPlain(x.returns), net_purchases: roundMoneyPlain(net),
          pct_of_total: grandNet > 0 ? Math.round(net / grandNet * 1000) / 10 : 0,
        };
      }).sort((a, b) => b.net_purchases - a.net_purchases);
    },

    async getPurchasesByProduct(company_id, from, to): Promise<PurchasesByProductLine[]> {
      // Every purchase into stock, from the stock ledger: goods receipts and
      // direct bills alike, landed cost included, voided and edited documents
      // already out. (It used to read receipts still waiting for a bill only,
      // so a purchase vanished once billed and direct bills never appeared.)
      type Row = { product_id: string; quantity: number; total_cost: number; products: { sku: string; name: string } | null };
      const rows = await fetchAllPages<Row>(
        'getPurchasesByProduct',
        (f, t) => client.from('stock_active' as 'stock_ledger')
          .select('product_id, quantity, total_cost, products(sku, name)')
          .eq('company_id', company_id)
          .eq('type', 'purchase')
          .eq('direction', 1)
          .gte('date', from).lte('date', to)
          .order('id')
          .range(f, t),
        assertNoError,
      );
      const by: Record<string, { sku: string; name: string; qty: number; cost: number }> = {};
      for (const row of rows) {
        const id = row.product_id ?? 'none';
        if (!by[id]) by[id] = { sku: row.products?.sku ?? '', name: row.products?.name ?? '', qty: 0, cost: 0 };
        by[id].qty += Number(row.quantity);
        by[id].cost += Number(row.total_cost ?? 0);
      }
      return Object.entries(by).map(([id, b]) => ({
        product_id: id, sku: b.sku, product_name: b.name, qty_purchased: b.qty, total_cost: b.cost, avg_unit_cost: b.qty > 0 ? roundMoneyPlain(b.cost / b.qty) : 0,
      })).sort((a, b) => b.total_cost - a.total_cost);
    },

    async getOutstandingPOs(company_id): Promise<OutstandingPOLine[]> {
      // A goods receipt has no stored total: its value is the sum of its lines.
      const { data, error } = await client
        .from('purchase_orders')
        .select('id, po_number, supplier_id, date, expected_delivery_date, total_amount, contacts(name), goods_receipts(status, goods_receipt_items(total_cost))')
        .eq('company_id', company_id)
        .in('status', ['draft', 'sent', 'partially_received'])
        .order('date', { ascending: false });
      assertNoError(error, 'getOutstandingPOs');
      return (data ?? []).map(po => {
        const contact = po.contacts as unknown as { name: string } | null;
        const grns = (po.goods_receipts as unknown as { status: string; goods_receipt_items: { total_cost: number | null }[] | null }[] | null) ?? [];
        const received = grns
          .filter(g => g.status === 'received' || g.status === 'billed')
          .reduce((s, g) => s + (g.goods_receipt_items ?? []).reduce((x, it) => x + Number(it.total_cost ?? 0), 0), 0);
        const total = Number(po.total_amount ?? 0);
        return { po_id: po.id, po_number: po.po_number, supplier_name: contact?.name ?? '', date: po.date as string, expected_delivery: po.expected_delivery_date as string | null, total, received_value: received, pending_value: Math.max(0, total - received) };
      });
    },


    // Z6 — reads BOTH sources, as the sales side does. A return raised
    // before the debit note became the document is a purchase_returns row;
    // one raised after is a debit note.
    async getPurchaseReturnsByReason(company_id, from, to): Promise<import('../adapter').PurchaseReturnReasonLine[]> {
      const { data, error } = await client.from('purchase_returns')
        .select('id, debit_note_id, reason, debit_notes(total_amount), purchase_return_items(qty_returned, unit_cost)')
        .eq('company_id', company_id)
        .eq('status', 'confirmed')
        .gte('date', from).lte('date', to);
      assertNoError(error as Error | null, 'getPurchaseReturnsByReason');
      const returns = (data ?? []) as (PurchaseReturnRaw & { debit_note_id: string | null })[];

      const { data: dnData, error: dnErr } = await client.from('debit_notes')
        .select(`id, reason, total_amount, debit_note_items(quantity, unit_cost${await getBaseCol()})`)
        .eq('company_id', company_id)
        .eq('status', 'confirmed')
        .gte('date', from).lte('date', to);
      assertNoError(dnErr as Error | null, 'getPurchaseReturnsByReason/debitNotes');

      // A note generated BY one of those returns is already counted on the
      // return side; counting it here too would double every historic figure.
      const fromReturn = new Set(returns.map(r => r.debit_note_id).filter(Boolean));
      const notes = ((dnData ?? []) as unknown as ({ id: string } & DebitNoteRaw)[])
        .filter(n => !fromReturn.has(n.id));

      return mergePurchaseReasonLines(
        foldPurchaseReturnsByReason(returns),
        foldDebitNotesByReason(notes),
      );
    },
  };
}
