/** Quotes, invoices and customer payments. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { announceConfirmed } from '@/lib/document-events';
import { moneyEpsilon } from '@/lib/money';
import type { Database } from '@/types/database';
import type {
  ApplyAdvanceResult, DataAdapter, InvoiceConfirmResult, InvoiceInsert, InvoiceItemInsert,
  InvoiceItemRow, InvoiceRow, InvoiceUpdate, PaymentAllocationInsert, PaymentAllocationRow,
  PaymentConfirmResult, PaymentInsert, PaymentRow, SalesQuoteInsert, SalesQuoteItemInsert,
  SalesQuoteItemRow, SalesQuoteRow, SalesQuoteUpdate,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, listAllRows } from './shared';

/**
 * S2/S3 — create a refund draft and confirm it as one action.
 *
 * A refund is a payment row in the direction opposite to the advance it gives
 * back. The confirm RPC re-checks the party, the period lock and — the one that
 * matters — caps the amount at the contact's LEDGER balance, so the figure the
 * UI showed is never trusted. If it rejects, the draft is deleted rather than
 * left in a list as a half-made refund.
 *
 * CRF / VRF get their own number series so a refund is never mistaken for a
 * receipt (REC) or a vendor payment (VP) at a glance.
 * get_next_document_number creates the series on first use.
 */
async function postRefund(
  client: SupabaseClient<Database>,
  input: import('../adapter').RefundAdvanceInput,
  direction: 'inbound' | 'outbound',
  rpc: 'confirm_customer_refund' | 'confirm_vendor_refund' | 'confirm_customer_credit_refund'
     | 'confirm_vendor_credit_refund',
  prefix: 'CRF' | 'VRF' | 'CCR' | 'VCR',
  context: string,
  /** R5a — which pot is being emptied. 'advance' is 2400/1400; 'on_account'
   *  is a credit balance on 1200. The confirm RPCs check this too, so a
   *  document can never be handed to the wrong engine. */
  classification: 'advance' | 'on_account' = 'advance',
): Promise<import('../adapter').RefundResult> {
  // CRITICAL: an arrow that CALLS client.rpc, never client.rpc itself.
  // Assigning the method to a variable detaches `this`, and supabase-js
  // then throws "Cannot read properties of undefined (reading 'rest')"
  // from inside rpc(). Every refund in the app routes through here, so that
  // one const meant none of the four had ever been able to post.
  // The same hazard is called out on getBankOpeningJE below.
  const rpcCall = (fn: string, args: Record<string, unknown>) =>
    (client.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(fn, args);

  const { data: num, error: numErr } = await rpcCall('get_next_document_number', {
    p_company_id: input.company_id, p_prefix: prefix,
  });
  assertNoError(numErr as Error | null, `${context}.number`);

  const { data: draft, error: createErr } = await client.from('payments')
    .insert({
      company_id:        input.company_id,
      payment_number:    num as string,
      type:              direction,
      classification,
      contact_id:        input.contact_id,
      // Z5 — provenance, written at the moment the refund is raised, which
      // is the only moment the source document is known. Null for a refund
      // raised from a contact page, where there is no single document.
      source_doc_type:   input.source_doc_type ?? null,
      source_doc_id:     input.source_doc_id ?? null,
      date:              input.date,
      amount:            input.amount,
      currency:          input.currency,
      exchange_rate:     1,
      bank_account_id:   input.bank_account_id,
      reference:         input.reference ?? null,
      notes:             input.notes ?? null,
      status:            'draft',
      payment_method_id: null,
    })
    .select()
    .single();
  assertNoError(createErr as Error | null, `${context}.draft`);
  const draftId = (draft as { id: string }).id;
  // phase145 — approval needed: leave the draft for the approver to post.
  if (input.draft_only) {
    return { payment_id: draftId, payment_number: num as string, journal_entry_id: '', entry_number: '',
             amount: input.amount, advance_after: Number.NaN };
  }

  const { data, error } = await rpcCall(rpc, { p_payment_id: draftId });
  if (error) {
    // Roll the draft back so a rejected refund leaves nothing behind.
    await client.from('payments').delete().eq('id', draftId);
    assertNoError(error as Error | null, context);
  }
  return data as import('../adapter').RefundResult;
}

// ── Phase 4: Sales Quotes ─────────────────────────────────────────────
export function salesQuotesApi(ctx: AdapterContext): DataAdapter['salesQuotes'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<SalesQuoteRow[]> {
      return listAllRows<SalesQuoteRow>('salesQuotes.list', () => client.from('sales_quotes').select('*')
        .eq('company_id', company_id)
        .order('date', { ascending: false }));
    },
    async getById(id): Promise<SalesQuoteRow | null> {
      const { data, error } = await client.from('sales_quotes').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'salesQuotes.getById');
      return data;
    },
    async getItems(quote_id): Promise<SalesQuoteItemRow[]> {
      const { data, error } = await client.from('sales_quote_items').select('*')
        .eq('quote_id', quote_id).order('sort_order');
      assertNoError(error, 'salesQuotes.getItems');
      return data ?? [];
    },
    async create(row: SalesQuoteInsert, items: SalesQuoteItemInsert[]): Promise<SalesQuoteRow> {
      const { data: q, error: qErr } = await client.from('sales_quotes').insert(row).select().single();
      assertNoError(qErr, 'salesQuotes.create header');
      const itemsWithId = items.map((it, i) => ({ ...it, quote_id: q!.id, sort_order: i }));
      const { error: iErr } = await client.from('sales_quote_items').insert(itemsWithId as Database['public']['Tables']['sales_quote_items']['Insert'][]);
      assertNoError(iErr, 'salesQuotes.create items');
      return q!;
    },
    async update(id, row: SalesQuoteUpdate, items: SalesQuoteItemInsert[]): Promise<void> {
      const { error: hErr } = await client.from('sales_quotes').update(row).eq('id', id);
      assertNoError(hErr, 'salesQuotes.update header');
      const { error: dErr } = await client.from('sales_quote_items').delete().eq('quote_id', id);
      assertNoError(dErr, 'salesQuotes.update delete items');
      const itemsWithId = items.map((it, i) => ({ ...it, quote_id: id, sort_order: i }));
      const { error: iErr } = await client.from('sales_quote_items').insert(itemsWithId as Database['public']['Tables']['sales_quote_items']['Insert'][]);
      assertNoError(iErr, 'salesQuotes.update insert items');
    },
    async convertToInvoice(quote_id): Promise<InvoiceRow> {
      const { data: q, error: qErr } = await client.from('sales_quotes').select('*').eq('id', quote_id).single();
      assertNoError(qErr, 'salesQuotes.convertToInvoice fetch quote');
      const { data: qItems, error: qiErr } = await client.from('sales_quote_items').select('*')
        .eq('quote_id', quote_id).order('sort_order');
      assertNoError(qiErr, 'salesQuotes.convertToInvoice fetch items');

      const { data: numData, error: numErr } = await client.rpc('get_next_document_number', {
        p_company_id: q!.company_id, p_prefix: 'INV',
      });
      assertNoError(numErr, 'salesQuotes.convertToInvoice number');

      const invRow: InvoiceInsert = {
        company_id: q!.company_id,
        invoice_number: numData as string,
        contact_id: q!.contact_id,
        salesperson_id: q!.salesperson_id ?? null,
        warehouse_id: null,
        date: new Date().toISOString().slice(0, 10),
        due_date: null,
        reference: q!.reference ?? null,
        price_level_id: q!.price_level_id ?? null,
        currency: q!.currency,
        exchange_rate: q!.exchange_rate,
        prices_inclusive: q!.prices_inclusive,
        subtotal: q!.subtotal,
        discount_amount: q!.discount_amount,
        tax_amount: q!.tax_amount,
        total_amount: q!.total_amount,
        status: 'draft',
        source_quote_id: quote_id,
        source_order_id: null,
        sale_channel: 'standard',
        terms: q!.terms ?? null,
        terms_ar: q!.terms_ar ?? null,
        notes: q!.notes ?? null,
        void_reason: null,
        voided_at: null,
        voided_by: null,
      };
      const { data: inv, error: invErr } = await client.from('invoices').insert(invRow as Database['public']['Tables']['invoices']['Insert']).select().single();
      assertNoError(invErr, 'salesQuotes.convertToInvoice insert invoice');

      const invItems = (qItems ?? []).map((qi, i) => ({
        invoice_id: inv!.id,
        product_id: qi.product_id,
        description: qi.description,
        description_ar: qi.description_ar,
        quantity: qi.quantity,
        unit_id: qi.unit_id,
        unit_price: qi.unit_price,
        discount_percent: qi.discount_percent,
        discount_amount: qi.discount_amount,
        tax_category: qi.tax_category,
        tax_rate: qi.tax_rate,
        tax_amount: qi.tax_amount,
        line_subtotal: qi.line_subtotal,
        line_total: qi.line_total,
        sort_order: i,
        cost_at_sale: null,
        serial_id: null,
        // phase155 — the pack comes along; 2 BOX must not become 2 PCS.
        ...((qi as { product_unit_id?: string | null }).product_unit_id
          ? { product_unit_id: (qi as { product_unit_id?: string | null }).product_unit_id } : {}),
      }));
      const { error: iiErr } = await client.from('invoice_items').insert(invItems as Database['public']['Tables']['invoice_items']['Insert'][]);
      // Nothing points at the new draft yet: do not leave it behind without lines.
      if (iiErr) await client.from('invoices').delete().eq('id', inv!.id).eq('status', 'draft');
      assertNoError(iiErr, 'salesQuotes.convertToInvoice insert invoice items');

      const { error: updErr } = await client.from('sales_quotes')
        .update({ status: 'fully_invoiced', invoiced_amount: q!.total_amount })
        .eq('id', quote_id);
      assertNoError(updErr, 'salesQuotes.convertToInvoice update quote status');

      return inv!;
    },
    async remove(id): Promise<void> {
      const { error } = await client.from('sales_quotes').delete().eq('id', id);
      assertNoError(error, 'salesQuotes.remove');
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id,
        p_prefix: 'QT',
      });
      assertNoError(error, 'salesQuotes.getNextNumber');
      return data as string;
    },
  };
}

// ── Phase 4: Invoices ─────────────────────────────────────────────────
export function invoicesApi(ctx: AdapterContext): DataAdapter['invoices'] {
  const { client } = ctx;
  return {
    async list(company_id, status?): Promise<InvoiceRow[]> {
      return listAllRows<InvoiceRow>('invoices.list', () => {
        let q = client.from('invoices').select('*').eq('company_id', company_id);
        if (status) q = q.eq('status', status);
        return q.order('date', { ascending: false }).order('invoice_number', { ascending: false });
      });
    },
    async getById(id): Promise<InvoiceRow | null> {
      const { data, error } = await client.from('invoices').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'invoices.getById');
      return data;
    },
    async getItems(invoice_id): Promise<InvoiceItemRow[]> {
      const { data, error } = await client.from('invoice_items').select('*')
        .eq('invoice_id', invoice_id).order('sort_order');
      assertNoError(error, 'invoices.getItems');
      return data ?? [];
    },
    async create(row: InvoiceInsert, items: InvoiceItemInsert[]): Promise<InvoiceRow> {
      // is_export / place_of_supply_code / tax_treatment (Phase 58) are live
      // but may not be in the generated Insert types yet — cast through.
      const { data: inv, error: invErr } = await client.from('invoices').insert(row as Database['public']['Tables']['invoices']['Insert']).select().single();
      assertNoError(invErr, 'invoices.create header');
      const itemsWithId = items.map((it, i) => ({ ...it, invoice_id: inv!.id, sort_order: i }));
      const { error: itemsErr } = await client.from('invoice_items').insert(itemsWithId as Database['public']['Tables']['invoice_items']['Insert'][]);
      assertNoError(itemsErr, 'invoices.create items');
      return inv!;
    },
    async update(id, row: InvoiceUpdate, items: InvoiceItemInsert[]): Promise<void> {
      // 1. Update invoice header
      const { error: hErr } = await client.from('invoices').update(row as Database['public']['Tables']['invoices']['Update']).eq('id', id);
      assertNoError(hErr, 'invoices.update header');

      // 2. Clear deferred_cogs_queue rows for this invoice BEFORE deleting
      //    items. deferred_cogs_queue.invoice_item_id has ON DELETE RESTRICT
      //    (per Phase 0 §I), so any pending or flushed COGS rows pointing
      //    to the items would block the delete below. After edit_invoice
      //    runs (called by the editor's saveMutation), it will:
      //      - reverse the original JE incl. any flushed COGS JEs
      //      - re-queue deferred COGS for the new items if needed
      //    So the old queue entries are safely disposable here.
      //    phase121 — clients may no longer write deferred_cogs_queue (Finding C,
      //    phase119), and Postgres refuses a DELETE before looking at rows, so
      //    the old direct delete broke every save of an existing invoice. Read
      //    first (still allowed): drafts and fully-costed invoices have nothing
      //    queued and need no call at all. Otherwise the posting function
      //    clears this invoice's rows, checking sales.write and the company.
      const { count: queued, error: dcqReadErr } = await client.from('deferred_cogs_queue')
        .select('id', { count: 'exact', head: true }).eq('sale_invoice_id', id);
      assertNoError(dcqReadErr, 'invoices.update read deferred_cogs_queue');
      if ((queued ?? 0) > 0) {
        const { error: dcqErr } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: Error | null }>
        )('clear_invoice_deferred_cogs', { p_invoice_id: id });
        assertNoError(dcqErr, 'invoices.update clear deferred_cogs_queue');
      }

      // R1 — phase72 put ON DELETE RESTRICT on the return links, so replacing
      // items on an invoice that has been returned against is refused by the
      // database. That is the correct outcome (you should not re-price a line
      // someone has already sent back) but it surfaces as an opaque foreign-key
      // error. Check first and say what actually happened.
      //
      // NOTE: do NOT "fix" this by clearing the links the way deferred_cogs_queue
      // is cleared above. That queue is rebuilt by edit_invoice; these links are
      // not, and nulling them would reset returned-to-date to zero and re-open
      // unlimited over-return.
      const { data: returnedLines } = await client.from('credit_note_items')
        .select('invoice_item_id, credit_notes!inner(credit_note_number, status)')
        .in('invoice_item_id',
            (await client.from('invoice_items').select('id').eq('invoice_id', id))
              .data?.map(r => r.id) ?? ['00000000-0000-0000-0000-000000000000'])
        .eq('credit_notes.status', 'confirmed');
      if (returnedLines && returnedLines.length > 0) {
        const notes = [...new Set(returnedLines.map((r: { credit_notes?: { credit_note_number?: string } }) =>
          r.credit_notes?.credit_note_number).filter(Boolean))];
        throw new SupabaseDataError(
          `This invoice has already been returned against${notes.length ? ` (${notes.join(', ')})` : ''}, ` +
          `so its lines can no longer be edited. Void the credit note first if the return was wrong.`,
        );
      }

      // 3. Replace items
      const { error: dErr } = await client.from('invoice_items').delete().eq('invoice_id', id);
      assertNoError(dErr, 'invoices.update delete items');
      const itemsWithId = items.map((it, i) => ({ ...it, invoice_id: id, sort_order: i }));
      const { error: iErr } = await client.from('invoice_items').insert(itemsWithId as Database['public']['Tables']['invoice_items']['Insert'][]);
      assertNoError(iErr, 'invoices.update insert items');
    },
    async confirm(invoice_id): Promise<InvoiceConfirmResult> {
      const { data, error } = await client.rpc('confirm_invoice', { p_invoice_id: invoice_id });
      assertNoError(error, 'invoices.confirm');
      announceConfirmed('invoice', invoice_id);
      return data as unknown as InvoiceConfirmResult;
    },
    async void(invoice_id, reason?): Promise<void> {
      const { error } = await client.rpc('void_invoice', {
        p_invoice_id: invoice_id,
        p_reason: reason ?? undefined,
      });
      assertNoError(error, 'invoices.void');
    },
    async edit(invoice_id): Promise<void> {
      const { error } = await client.rpc('edit_invoice', { p_invoice_id: invoice_id });
      assertNoError(error, 'invoices.edit');
    },
    async setTransactionFlags(invoice_id, flags): Promise<void> {
      if (!/^[01]{8}$/.test(flags)) throw new SupabaseDataError('Invalid transaction type flags.');
      const { error } = await client.from('invoices')
        .update({ transaction_flags: flags } as Database['public']['Tables']['invoices']['Update'])
        .eq('id', invoice_id);
      assertNoError(error, 'invoices.setTransactionFlags');
    },
    async saveEdit(invoice_id, row: InvoiceUpdate, items: InvoiceItemInsert[]): Promise<void> {
      // phase159 — one transaction on the server: header, lines, deferred
      // cost queue and the edit_invoice re-post. The server keeps the number,
      // status, currency and links; it ignores them here.
      const lines = items.map(({ invoice_id: _drop, sort_order: _order, ...rest }) => rest);
      const { error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message: string } | null }>
      )('save_invoice_edit', { p_invoice_id: invoice_id, p_header: row, p_lines: lines });
      // Only while phase159 is not applied yet: the old two-step path.
      if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message))) {
        await this.update(invoice_id, row, items);
        await this.edit(invoice_id);
        return;
      }
      assertNoError(error, 'invoices.saveEdit');
    },
    async deleteDraft(invoice_id): Promise<void> {
      // Drafts only — a draft has never posted to the GL, so a hard delete
      // is safe. Guard on status so a confirmed invoice can never be wiped.
      const { data: inv, error: fErr } = await client.from('invoices').select('status').eq('id', invoice_id).single();
      assertNoError(fErr, 'invoices.deleteDraft fetch');
      if ((inv as { status?: string } | null)?.status !== 'draft') {
        throw new SupabaseDataError('Only draft invoices can be deleted. Void a confirmed invoice instead.');
      }
      const { error: itErr } = await client.from('invoice_items').delete().eq('invoice_id', invoice_id);
      assertNoError(itErr, 'invoices.deleteDraft items');
      const { error } = await client.from('invoices').delete().eq('id', invoice_id).eq('status', 'draft');
      assertNoError(error, 'invoices.deleteDraft');
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id,
        p_prefix: 'INV',
      });
      assertNoError(error, 'invoices.getNextNumber');
      return data as string;
    },

    async listOpenForContact(company_id, contact_id): Promise<import('../adapter').OpenInvoice[]> {
      // 1. Confirmed invoices for this contact, oldest first (FIFO)
      const { data: invs, error: invErr } = await client
        .from('invoices')
        .select('*')
        .eq('company_id', company_id)
        .eq('contact_id', contact_id)
        .eq('status', 'confirmed')
        // phase225 — cash and card sales at the till were paid there.
        .not('sale_channel', 'in', '(pos_cash,pos_card)')
        .order('date', { ascending: true });
      assertNoError(invErr, 'invoices.listOpenForContact invoices');

      const rows = (invs ?? []) as InvoiceRow[];
      if (rows.length === 0) return [];

      // 2. Allocations already applied to those invoices
      const ids = rows.map(r => r.id);
      const { data: allocs, error: aErr } = await client
        .from('payment_allocations')
        .select('doc_id, amount_applied, discount_amount')
        .eq('company_id', company_id)
        .eq('doc_type', 'invoice')
        .in('doc_id', ids);
      assertNoError(aErr, 'invoices.listOpenForContact allocations');

      const appliedById: Record<string, number> = {};
      for (const a of (allocs ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
        appliedById[a.doc_id] = (appliedById[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
      }

      // 3. Compute outstanding; drop fully-paid invoices
      return rows
        .map(r => ({
          ...r,
          outstanding: Number(r.total_amount) - (appliedById[r.id] ?? 0),
        }))
        .filter(r => r.outstanding > moneyEpsilon());
    },
  };
}

// ── Phase 4: Payments ─────────────────────────────────────────────────
export function paymentsApi(ctx: AdapterContext): DataAdapter['payments'] {
  const { client } = ctx;
  return {
    async list(company_id, type?): Promise<PaymentRow[]> {
      // S3 — direction alone no longer identifies the document. An inbound row
      // can be a customer receipt OR a vendor refund, so filtering on type
      // only would list supplier refunds among customer receipts. Join the
      // contact and keep the matching party.
      const party = type === 'inbound' ? ['customer', 'both']
                  : type === 'outbound' ? ['supplier', 'both']
                  : null;
      const data = await listAllRows<PaymentRow & { contacts?: unknown }>('payments.list', () => {
        let q = client.from('payments')
          .select(party ? '*, contacts!inner(type)' : '*')
          .eq('company_id', company_id);
        if (type)  q = q.eq('type', type);
        if (party) q = q.in('contacts.type', party);
        return q.order('date', { ascending: false });
      });
      // Drop the joined column so callers keep receiving a plain PaymentRow.
      return data
        .map(({ contacts: _drop, ...row }) => row as PaymentRow);
    },
    async getById(id): Promise<PaymentRow | null> {
      const { data, error } = await client.from('payments').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'payments.getById');
      return data;
    },
    async getAllocations(payment_id): Promise<PaymentAllocationRow[]> {
      const { data, error } = await client.from('payment_allocations').select('*')
        .eq('payment_id', payment_id).order('created_at');
      assertNoError(error, 'payments.getAllocations');
      return data ?? [];
    },
    async create(row: PaymentInsert, allocations?: PaymentAllocationInsert[]): Promise<PaymentRow> {
      const { data: pmt, error: pmtErr } = await client.from('payments').insert(row).select().single();
      assertNoError(pmtErr, 'payments.create');
      if (allocations && allocations.length > 0) {
        const allocsWithId = allocations.map(a => ({ ...a, payment_id: pmt!.id, company_id: row.company_id }));
        const { error: aErr } = await client.from('payment_allocations').insert(allocsWithId);
        assertNoError(aErr, 'payments.create allocations');
      }
      return pmt!;
    },
    async update(id, row, allocations): Promise<PaymentRow> {
      // Atomic update + allocation replace via update_payment_draft RPC.
      // RPC enforces status='draft', period-lock, doc/contact match,
      // doc_type/payment_type match, and total <= amount.
      // Semantics:
      //   allocations === undefined → do NOT touch existing allocations
      //   allocations === []        → clear all allocations
      //   allocations === [...]     → replace with this set
      const allocPayload =
        allocations === undefined
          ? null
          : allocations.map(a => ({
              doc_type:        a.doc_type,
              doc_id:          a.doc_id,
              amount_applied:  a.amount_applied,
              // phase178 — the post-sale discount (phase 12.23) was dropped
              // here, so re-saving a draft receipt lost it. Customer side
              // only: the RPC refuses discounts on vendor bills.
              discount_amount: a.discount_amount ?? 0,
            }));
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('update_payment_draft', {
          p_payment_id:  id,
          p_row:         row as Record<string, unknown>,
          p_allocations: allocPayload,
        });
      assertNoError(error as Error | null, 'payments.update');
      return data as PaymentRow;
    },
    async confirm(payment_id): Promise<PaymentConfirmResult> {
      const { data, error } = await client.rpc('confirm_payment', { p_payment_id: payment_id });
      assertNoError(error, 'payments.confirm');
      return data as unknown as PaymentConfirmResult;
    },
    async confirmAsPdc(payment_id, cheque) {
      // Phase 19 — route the receipt to 1250 PDC Receivable (not bank) and
      // create a linked pdc_cheques record for the Banking → PDC lifecycle.
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('confirm_pdc_payment', {
          p_payment_id: payment_id,
          p_cheque_number: cheque.cheque_number,
          p_bank_name: cheque.bank_name,
          p_due_date: cheque.due_date,
        });
      assertNoError(error as Error | null, 'payments.confirmAsPdc');
      return data as unknown as import('../adapter').ConfirmPdcResult;
    },
    async applyAdvance(payment_id, invoice_id, amount): Promise<ApplyAdvanceResult> {
      const { data, error } = await client.rpc('apply_advance', {
        p_payment_id: payment_id,
        p_invoice_id: invoice_id,
        p_amount: amount,
      });
      assertNoError(error, 'payments.applyAdvance');
      return data as unknown as ApplyAdvanceResult;
    },
    async void(payment_id, reason?): Promise<void> {
      // Phase 14 — proper GL-reversing void (mirrors void_invoice). Reverses
      // the receipt's JE, reopens any invoice it paid, marks status=void.
      const { error } = await client.rpc('void_payment' as never, {
        p_payment_id: payment_id, p_reason: reason ?? undefined,
      } as never);
      assertNoError(error, 'payments.void');
    },
    async reopen(payment_id): Promise<void> {
      // Phase 18 — reverse the posting + reopen as draft so a confirmed
      // receipt can be edited, then re-confirmed via the normal draft path.
      const { error } = await client.rpc('reopen_payment' as never, {
        p_payment_id: payment_id,
      } as never);
      assertNoError(error, 'payments.reopen');
    },
    async deleteDraft(payment_id): Promise<void> {
      // Drafts only — a draft payment has never posted to the GL, so a hard
      // delete is safe. Guard on status so a confirmed payment is never wiped.
      const { data: p, error: fErr } = await client.from('payments').select('status').eq('id', payment_id).single();
      assertNoError(fErr, 'payments.deleteDraft fetch');
      if ((p as { status?: string } | null)?.status !== 'draft') {
        throw new SupabaseDataError('Only draft payments can be deleted. Void a confirmed payment instead.');
      }
      await client.from('payment_allocations').delete().eq('payment_id', payment_id);
      const { error } = await client.from('payments').delete().eq('id', payment_id).eq('status', 'draft');
      assertNoError(error, 'payments.deleteDraft');
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id,
        p_prefix: 'REC',
      });
      assertNoError(error, 'payments.getNextNumber');
      return data as string;
    },
    async getAppliedMap(company_id, doc_type): Promise<Record<string, number>> {
      // Same semantics as listOpenForContact: applied = amount_applied
      // + discount (cash-discount counts as settled).
      // Every page: past 1,000 rows a short answer would show paid invoices as unpaid.
      const data = await listAllRows<{ doc_id: string; amount_applied: number; discount_amount: number }>(
        'payments.getAppliedMap', () => client
          .from('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .eq('company_id', company_id)
          .eq('doc_type', doc_type));
      const map: Record<string, number> = {};
      for (const a of data) {
        map[a.doc_id] = (map[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
      }
      // phase225 — a cash or card sale at the till was paid there, with no
      // receipt behind it (Doc 3 A2/A3): it shows as paid in full.
      if (doc_type === 'invoice') {
        const till = await listAllRows<{ id: string; total_amount: number }>(
          'payments.getAppliedMap till', () => client
            .from('invoices')
            .select('id, total_amount')
            .eq('company_id', company_id)
            .in('sale_channel', ['pos_cash', 'pos_card']));
        for (const i of till) map[i.id] = Number(i.total_amount);
      }
      return map;
    },

    // ── S2/S3 — advance refunds ───────────────────────────────────────────
    // Draft + confirm are one user action, so they are one call here.
    async listRefundedDocIds(company_id, doc_type): Promise<string[]> {
      const { data, error } = await client.from('payments')
        .select('source_doc_id')
        .eq('company_id', company_id)
        .eq('source_doc_type', doc_type)
        .neq('status', 'void');
      assertNoError(error as Error | null, 'payments.listRefundedDocIds');
      return ((data ?? []) as { source_doc_id: string }[]).map(r => r.source_doc_id);
    },
    async listForDocument(doc_type, doc_id): Promise<import('../adapter').DocumentRefund[]> {
      const { data, error } = await client.from('payments')
        .select('id, payment_number, date, amount, currency, status')
        .eq('source_doc_type', doc_type)
        .eq('source_doc_id', doc_id)
        .order('date', { ascending: false });
      assertNoError(error as Error | null, 'payments.listForDocument');
      return (data ?? []) as import('../adapter').DocumentRefund[];
    },
    async refundCustomerAdvance(input): Promise<import('../adapter').RefundResult> {
      return postRefund(client, input, 'outbound', 'confirm_customer_refund', 'CRF', 'payments.refundCustomerAdvance');
    },
    async refundVendorAdvance(input): Promise<import('../adapter').RefundResult> {
      return postRefund(client, input, 'inbound', 'confirm_vendor_refund', 'VRF', 'payments.refundVendorAdvance');
    },
    async refundCustomerCredit(input): Promise<import('../adapter').RefundResult> {
      // R5a — same helper, different pot: classification 'on_account' routes
      // it to the 1200 engine instead of the 2400 one.
      return postRefund(client, input, 'outbound', 'confirm_customer_credit_refund',
                        'CCR', 'payments.refundCustomerCredit', 'on_account');
    },
    async discardRefundDraft(payment_id): Promise<void> {
      const { error } = await client.from('payments').delete().eq('id', payment_id).eq('status', 'draft');
      assertNoError(error as Error | null, 'payments.discardRefundDraft');
    },
    async refundVendorCredit(input): Promise<import('../adapter').RefundResult> {
      // P4 — INBOUND: the money is coming back to us. classification
      // 'on_account' routes it to the 2100 engine rather than the 1400 one.
      return postRefund(client, input, 'inbound', 'confirm_vendor_credit_refund',
                        'VCR', 'payments.refundVendorCredit', 'on_account');
    },
    async voidVendorCreditRefund(payment_id, reason): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
        ('void_vendor_credit_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'payments.voidVendorCreditRefund');
    },
    async voidCustomerCreditRefund(payment_id, reason): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
        ('void_customer_credit_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'payments.voidCustomerCreditRefund');
    },
    async voidCustomerRefund(payment_id, reason): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
        ('void_customer_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'payments.voidCustomerRefund');
    },
    async voidVendorRefund(payment_id, reason): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
        ('void_vendor_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'payments.voidVendorRefund');
    },
  };
}
