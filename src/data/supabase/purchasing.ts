/** Purchase orders, goods receipts, bills and supplier payments. */
import { moneyEpsilon } from '@/lib/money';
import type { Database } from '@/types/database';
import type {
  ApplyVendorAdvanceResult, BillConfirmResult, DataAdapter, GRNConfirmResult, GoodsReceiptItemRow,
  GoodsReceiptRow, PaymentAllocationRow, PaymentRow, PurchaseOrderItemRow, PurchaseOrderRow,
  VendorBillItemRow, VendorBillRow, VendorPaymentConfirmResult,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, listAllRows } from './shared';

// ── Purchase Orders ───────────────────────────────────────────────────────
export function purchaseOrdersApi(ctx: AdapterContext): DataAdapter['purchaseOrders'] {
  const { client } = ctx;
  return {
    async list(company_id, status) {
      return listAllRows<PurchaseOrderRow>('purchaseOrders.list', () => {
        let q = client.from('purchase_orders').select('*').eq('company_id', company_id).order('date', { ascending: false });
        if (status) q = q.eq('status', status);
        return q;
      });
    },
    async getById(id) {
      const { data, error } = await client.from('purchase_orders').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'purchaseOrders.getById');
      return data as PurchaseOrderRow;
    },
    async getItems(po_id) {
      const { data, error } = await client.from('purchase_order_items').select('*').eq('po_id', po_id).order('sort_order');
      assertNoError(error, 'purchaseOrders.getItems');
      return (data ?? []) as PurchaseOrderItemRow[];
    },
    async create(row, items) {
      const { data, error } = await client.from('purchase_orders').insert(row).select().single();
      assertNoError(error, 'purchaseOrders.create');
      const po = data as PurchaseOrderRow;
      if (items.length > 0) {
        const { error: iErr } = await client.from('purchase_order_items').insert(items.map(i => ({ ...i, po_id: po.id })) as Database['public']['Tables']['purchase_order_items']['Insert'][]);
        assertNoError(iErr, 'purchaseOrders.create items');
      }
      return po;
    },
    async update(id, row, items) {
      const { error } = await client.from('purchase_orders').update(row).eq('id', id);
      assertNoError(error, 'purchaseOrders.update');
      // A refused delete must stop here: inserting anyway would double the lines.
      const { error: dErr } = await client.from('purchase_order_items').delete().eq('po_id', id);
      assertNoError(dErr, 'purchaseOrders.update delete items');
      if (items.length > 0) {
        const { error: iErr } = await client.from('purchase_order_items').insert(items.map(i => ({ ...i, po_id: id })) as Database['public']['Tables']['purchase_order_items']['Insert'][]);
        assertNoError(iErr, 'purchaseOrders.update items');
      }
    },
    async send(id) {
      const { error } = await client.from('purchase_orders').update({ status: 'sent' }).eq('id', id);
      assertNoError(error, 'purchaseOrders.send');
    },
    async close(id) {
      const { error } = await client.from('purchase_orders').update({ status: 'closed' }).eq('id', id);
      assertNoError(error, 'purchaseOrders.close');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'PO' });
      assertNoError(error, 'purchaseOrders.getNextNumber');
      return data as string;
    },

    // ── Phase 12.47 — convert PO to draft Vendor Bill ────────────────────
    async convertToBill(po_id): Promise<VendorBillRow> {
      // 1. Fetch the source PO + items.
      const { data: po, error: poErr } = await client
        .from('purchase_orders').select('*').eq('id', po_id).single();
      assertNoError(poErr, 'purchaseOrders.convertToBill fetch PO');
      if (!po) throw new SupabaseDataError('Purchase order not found');
      if (po.status === 'received') {
        throw new SupabaseDataError('These goods are already received. Create the bill from the goods receipt, so the stock is not counted twice.');
      }
      if (po.status === 'closed' || po.status === 'void') {
        throw new Error(`Cannot convert a ${po.status} purchase order to a bill.`);
      }

      const { data: poItems, error: piErr } = await client
        .from('purchase_order_items').select('*')
        .eq('po_id', po_id).order('sort_order');
      assertNoError(piErr, 'purchaseOrders.convertToBill fetch items');

      // 2. Allocate a fresh BILL- number.
      const { data: numData, error: numErr } = await client
        .rpc('get_next_document_number', { p_company_id: po.company_id, p_prefix: 'BILL' });
      assertNoError(numErr, 'purchaseOrders.convertToBill number');

      // 3. Insert the draft bill. Stays draft so the user can review
      //    supplier_bill_number, due_date, warehouse before confirming
      //    (which is when GL + stock posting happens via confirm_vendor_bill).
      const billRow = {
        company_id:           po.company_id,
        bill_number:          numData as string,
        supplier_id:          po.supplier_id,
        supplier_bill_number: null,
        date:                 new Date().toISOString().slice(0, 10),
        due_date:             null,
        reference:            po.reference ?? po.po_number,
        currency:             po.currency,
        exchange_rate:        po.exchange_rate,
        subtotal:             po.subtotal,
        discount_amount:      po.discount_amount,
        tax_amount:           po.tax_amount,
        total_amount:         po.total_amount,
        status:               'draft' as const,
        linked_grn_id:        null,
        notes:                po.notes ?? null,
      };
      const { data: bill, error: billErr } = await client
        .from('vendor_bills').insert(billRow).select().single();
      assertNoError(billErr, 'purchaseOrders.convertToBill insert bill');

      // 4. Copy line items 1:1 (preserves discount/tax math from the PO).
      const billItems = (poItems ?? []).map((pi, i) => ({
        bill_id:          bill!.id,
        product_id:       pi.product_id,
        description:      pi.description,
        description_ar:   pi.description_ar,
        quantity:         pi.quantity,
        unit_id:          pi.unit_id,
        unit_cost:        pi.unit_cost,
        discount_percent: pi.discount_percent,
        discount_amount:  pi.discount_amount,
        tax_category:     pi.tax_category,
        tax_rate:         pi.tax_rate,
        tax_amount:       pi.tax_amount,
        line_subtotal:    pi.line_subtotal,
        line_total:       pi.line_total,
        sort_order:       i,
        coa_account_id:   null,
        linked_grn_item_id: null,
        // phase155 — the pack comes along; 10 BOX must not become 10 PCS.
        ...((pi as { product_unit_id?: string | null }).product_unit_id
          ? { product_unit_id: (pi as { product_unit_id?: string | null }).product_unit_id } : {}),
      }));
      if (billItems.length > 0) {
        const { error: biErr } = await client.from('vendor_bill_items').insert(billItems as Database['public']['Tables']['vendor_bill_items']['Insert'][]);
        // Nothing points at the new draft yet: do not leave it behind without lines.
        if (biErr) await client.from('vendor_bills').delete().eq('id', bill!.id).eq('status', 'draft');
        assertNoError(biErr, 'purchaseOrders.convertToBill insert items');
      }

      // 5. Close the source PO so it leaves the open list. The CHECK
      //    constraint allows: draft / sent / partially_received /
      //    received / closed / void — closed is the right terminal
      //    state once the bill side is live.
      const { error: updErr } = await client
        .from('purchase_orders').update({ status: 'closed' }).eq('id', po_id);
      assertNoError(updErr, 'purchaseOrders.convertToBill close PO');

      return bill!;
    },
  };
}

// ── Goods Receipts ────────────────────────────────────────────────────────
export function goodsReceiptsApi(ctx: AdapterContext): DataAdapter['goodsReceipts'] {
  const { client } = ctx;
  return {
    async list(company_id, status) {
      return listAllRows<GoodsReceiptRow>('goodsReceipts.list', () => {
        let q = client.from('goods_receipts').select('*').eq('company_id', company_id).order('date', { ascending: false });
        if (status) q = q.eq('status', status);
        return q;
      });
    },
    async getById(id) {
      const { data, error } = await client.from('goods_receipts').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'goodsReceipts.getById');
      return data as GoodsReceiptRow;
    },
    async getItems(grn_id) {
      const { data, error } = await client.from('goods_receipt_items').select('*').eq('grn_id', grn_id);
      assertNoError(error, 'goodsReceipts.getItems');
      return (data ?? []) as GoodsReceiptItemRow[];
    },
    async create(row, items) {
      const { data, error } = await client.from('goods_receipts').insert(row).select().single();
      assertNoError(error, 'goodsReceipts.create');
      const grn = data as GoodsReceiptRow;
      if (items.length > 0) {
        const { error: iErr } = await client.from('goods_receipt_items').insert(items.map(i => ({ ...i, grn_id: grn.id })) as Database['public']['Tables']['goods_receipt_items']['Insert'][]);
        assertNoError(iErr, 'goodsReceipts.create items');
      }
      return grn;
    },
    async update(id, row, items) {
      const { error } = await client.from('goods_receipts').update(row).eq('id', id);
      assertNoError(error, 'goodsReceipts.update');
      // A refused delete must stop here: inserting anyway would double the lines.
      const { error: dErr } = await client.from('goods_receipt_items').delete().eq('grn_id', id);
      assertNoError(dErr, 'goodsReceipts.update delete items');
      if (items.length > 0) {
        const { error: iErr } = await client.from('goods_receipt_items').insert(items.map(i => ({ ...i, grn_id: id })) as Database['public']['Tables']['goods_receipt_items']['Insert'][]);
        assertNoError(iErr, 'goodsReceipts.update items');
      }
    },
    async confirm(grn_id) {
      const { data, error } = await client.rpc('confirm_grn', { p_grn_id: grn_id });
      assertNoError(error, 'goodsReceipts.confirm');
      return data as unknown as GRNConfirmResult;
    },
    async void(id, reason) {
      const { error } = await client.rpc('void_goods_receipt', { p_grn_id: id, p_reason: reason });
      assertNoError(error, 'goodsReceipts.void');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'GRN' });
      assertNoError(error, 'goodsReceipts.getNextNumber');
      return data as string;
    },
  };
}

// ── Vendor Bills ──────────────────────────────────────────────────────────
export function vendorBillsApi(ctx: AdapterContext): DataAdapter['vendorBills'] {
  const { client, tdsWithheldByBill } = ctx;
  return {
    async list(company_id, status) {
      return listAllRows<VendorBillRow>('vendorBills.list', () => {
        let q = client.from('vendor_bills').select('*').eq('company_id', company_id).order('date', { ascending: false });
        if (status) q = q.eq('status', status);
        return q;
      });
    },
    async getById(id) {
      const { data, error } = await client.from('vendor_bills').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'vendorBills.getById');
      return data as VendorBillRow;
    },
    async getItems(bill_id) {
      const { data, error } = await client.from('vendor_bill_items').select('*').eq('bill_id', bill_id).order('sort_order');
      assertNoError(error, 'vendorBills.getItems');
      return (data ?? []) as VendorBillItemRow[];
    },
    async getLandedCosts(bill_id) {
      // Table arrives with the phase47 migration — degrade to empty until then.
      const { data, error } = await client.from('vendor_bill_landed_costs')
        .select('*').eq('bill_id', bill_id).order('sort_order');
      if (error) return [];
      return (data ?? []);
    },
    async create(row, items, landedCosts) {
      const { data, error } = await client.from('vendor_bills').insert(row).select().single();
      assertNoError(error, 'vendorBills.create');
      const bill = data as VendorBillRow;
      if (items.length > 0) {
        const { error: iErr } = await client.from('vendor_bill_items').insert(items.map(i => ({ ...i, bill_id: bill.id })) as Database['public']['Tables']['vendor_bill_items']['Insert'][]);
        assertNoError(iErr, 'vendorBills.create items');
      }
      if (landedCosts && landedCosts.length > 0) {
        const { error: lErr } = await client.from('vendor_bill_landed_costs')
          .insert(landedCosts.map((l, i) => ({ ...l, bill_id: bill.id, sort_order: l.sort_order ?? i })));
        assertNoError(lErr, 'vendorBills.create landedCosts');
      }
      return bill;
    },
    async update(id, row, items, landedCosts) {
      const { error } = await client.from('vendor_bills').update(row).eq('id', id);
      assertNoError(error, 'vendorBills.update');
      // A refused delete must stop here: inserting anyway would double the lines.
      const { error: dErr } = await client.from('vendor_bill_items').delete().eq('bill_id', id);
      assertNoError(dErr, 'vendorBills.update delete items');
      if (items.length > 0) {
        const { error: iErr } = await client.from('vendor_bill_items').insert(items.map(i => ({ ...i, bill_id: id })) as Database['public']['Tables']['vendor_bill_items']['Insert'][]);
        assertNoError(iErr, 'vendorBills.update items');
      }
      // Landed costs: replace wholesale (same pattern as items).
      await client.from('vendor_bill_landed_costs').delete().eq('bill_id', id);
      if (landedCosts && landedCosts.length > 0) {
        const { error: lErr } = await client.from('vendor_bill_landed_costs')
          .insert(landedCosts.map((l, i) => ({ ...l, bill_id: id, sort_order: l.sort_order ?? i })));
        assertNoError(lErr, 'vendorBills.update landedCosts');
      }
    },
    async confirm(bill_id) {
      const { data, error } = await client.rpc('confirm_vendor_bill', { p_bill_id: bill_id });
      assertNoError(error, 'vendorBills.confirm');
      return data as unknown as BillConfirmResult;
    },
    async void(id, reason) {
      const { error } = await client.rpc('void_vendor_bill', { p_bill_id: id, p_reason: reason });
      assertNoError(error, 'vendorBills.void');
    },
    async edit(bill_id) {
      const { error } = await client.rpc('edit_vendor_bill' as never, { p_bill_id: bill_id } as never);
      assertNoError(error, 'vendorBills.edit');
    },
    async deleteDraft(bill_id) {
      // Drafts only — a draft bill has never posted to the GL or stock, so a
      // hard delete is safe. Guard on status so a confirmed bill is never wiped.
      const { data: bill, error: fErr } = await client.from('vendor_bills').select('status').eq('id', bill_id).single();
      assertNoError(fErr, 'vendorBills.deleteDraft fetch');
      if ((bill as { status?: string } | null)?.status !== 'draft') {
        throw new SupabaseDataError('Only draft bills can be deleted. Re-open a confirmed bill to a draft first.');
      }
      // A refused delete must stop here: inserting anyway would double the lines.
      const { error: dErr } = await client.from('vendor_bill_items').delete().eq('bill_id', bill_id);
      assertNoError(dErr, 'vendorBills.deleteDraft items');
      const { error } = await client.from('vendor_bills').delete().eq('id', bill_id).eq('status', 'draft');
      assertNoError(error, 'vendorBills.deleteDraft');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'BILL' });
      assertNoError(error, 'vendorBills.getNextNumber');
      return data as string;
    },

    async listOpenForSupplier(company_id, supplier_id): Promise<import('../adapter').OpenVendorBill[]> {
      const { data: bills, error: bErr } = await client
        .from('vendor_bills')
        .select('*')
        .eq('company_id', company_id)
        .eq('supplier_id', supplier_id)
        .eq('status', 'confirmed')
        .order('date', { ascending: true });
      assertNoError(bErr, 'vendorBills.listOpenForSupplier bills');

      const rows = (bills ?? []) as VendorBillRow[];
      if (rows.length === 0) return [];

      const ids = rows.map(r => r.id);
      const { data: allocs, error: aErr } = await client
        .from('payment_allocations')
        .select('doc_id, amount_applied, discount_amount')
        .eq('company_id', company_id)
        .eq('doc_type', 'vendor_bill')
        .in('doc_id', ids);
      assertNoError(aErr, 'vendorBills.listOpenForSupplier allocations');

      const appliedById: Record<string, number> = {};
      for (const a of (allocs ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
        appliedById[a.doc_id] = (appliedById[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
      }
      const tdsById = await tdsWithheldByBill(company_id, ids);

      return rows
        .map(r => ({
          ...r,
          tds_withheld: tdsById[r.id] ?? 0,
          outstanding: Number(r.total_amount) - (appliedById[r.id] ?? 0) - (tdsById[r.id] ?? 0),
        }))
        .filter(r => r.outstanding > moneyEpsilon());
    },
  };
}

// ── Vendor Payments ───────────────────────────────────────────────────────
export function vendorPaymentsApi(ctx: AdapterContext): DataAdapter['vendorPayments'] {
  const { client } = ctx;
  return {
    async list(company_id) {
      // S3 — an outbound row can be a vendor payment OR a customer refund.
      // Without the party join a customer refund would surface here and could
      // be confirmed through the vendor engine, posting Dr 1400 for a customer.
      const data = await listAllRows<PaymentRow & { contacts?: unknown }>('vendorPayments.list', () => client.from('payments')
        .select('*, contacts!inner(type)')
        .eq('company_id', company_id)
        .eq('type', 'outbound')
        .in('contacts.type', ['supplier', 'both'])
        .order('date', { ascending: false }));
      return data
        .map(({ contacts: _drop, ...row }) => row as PaymentRow);
    },
    async getById(id) {
      const { data, error } = await client.from('payments').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'vendorPayments.getById');
      return data as PaymentRow;
    },
    async getAllocations(payment_id) {
      const { data, error } = await client.from('payment_allocations').select('*').eq('payment_id', payment_id);
      assertNoError(error, 'vendorPayments.getAllocations');
      return (data ?? []) as PaymentAllocationRow[];
    },
    async create(row, allocations) {
      const { data, error } = await client.from('payments').insert(row).select().single();
      assertNoError(error, 'vendorPayments.create');
      const pmt = data as PaymentRow;
      if (allocations && allocations.length > 0) {
        const { error: aErr } = await client.from('payment_allocations').insert(
          allocations.map(a => ({ ...a, payment_id: pmt.id, company_id: pmt.company_id }))
        );
        assertNoError(aErr, 'vendorPayments.create allocations');
      }
      return pmt;
    },
    async update(id, row, allocations) {
      // Same RPC as customer side — the RPC checks payment.type
      // internally and validates doc_type accordingly.
      // undefined → don't touch existing allocations.
      // []        → clear all allocations.
      // [...]     → replace.
      const allocPayload =
        allocations === undefined
          ? null
          : allocations.map(a => ({
              doc_type:       a.doc_type,
              doc_id:         a.doc_id,
              amount_applied: a.amount_applied,
            }));
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('update_payment_draft', {
          p_payment_id:  id,
          p_row:         row as Record<string, unknown>,
          p_allocations: allocPayload,
        });
      assertNoError(error as Error | null, 'vendorPayments.update');
      return data as PaymentRow;
    },
    async confirm(payment_id) {
      const { data, error } = await client.rpc('confirm_vendor_payment', { p_payment_id: payment_id });
      assertNoError(error, 'vendorPayments.confirm');
      return data as unknown as VendorPaymentConfirmResult;
    },
    async confirmAsPdc(payment_id, cheque) {
      // Phase 19 — route the payment to 2450 PDC Payable (not bank) and
      // create a linked issued-cheque record for the PDC lifecycle.
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('confirm_pdc_vendor_payment', {
          p_payment_id: payment_id,
          p_cheque_number: cheque.cheque_number,
          p_bank_name: cheque.bank_name,
          p_due_date: cheque.due_date,
        });
      assertNoError(error as Error | null, 'vendorPayments.confirmAsPdc');
      return data as unknown as import('../adapter').ConfirmPdcResult;
    },
    async applyAdvance(payment_id, bill_id, amount) {
      const { data, error } = await client.rpc('apply_vendor_advance', { p_payment_id: payment_id, p_bill_id: bill_id, p_amount: amount });
      assertNoError(error, 'vendorPayments.applyAdvance');
      return data as unknown as ApplyVendorAdvanceResult;
    },
    async reopen(payment_id): Promise<void> {
      // Phase 18 — reverse the posting + reopen as draft so a confirmed
      // vendor payment can be edited, then re-confirmed via the draft path.
      const { error } = await client.rpc('reopen_vendor_payment' as never, {
        p_payment_id: payment_id,
      } as never);
      assertNoError(error, 'vendorPayments.reopen');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'VP' });
      assertNoError(error, 'vendorPayments.getNextNumber');
      return data as string;
    },
  };
}
