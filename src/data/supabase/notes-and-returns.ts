/** Credit notes, debit notes and returns. */
import { announceConfirmed } from '@/lib/document-events';
import type { Database } from '@/types/database';
import type {
  CreditNoteConfirmResult, CreditNoteInsert, CreditNoteItemInsert, CreditNoteItemRow,
  CreditNoteRow, CreditNoteUpdate, DataAdapter, DebitNoteConfirmResult, DebitNoteInsert,
  DebitNoteItemInsert, DebitNoteItemRow, DebitNoteRow, DebitNoteUpdate, SalesReturnInsert,
  SalesReturnItemInsert, SalesReturnItemRow, SalesReturnRow, SalesReturnUpdate,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, listAllRows } from './shared';

// ── Phase 9: Credit Notes ─────────────────────────────────────────────────
export function creditNotesApi(ctx: AdapterContext): DataAdapter['creditNotes'] {
  const { client, rpcAny } = ctx;
  return {
    async list(company_id, params): Promise<CreditNoteRow[]> {
      return listAllRows<CreditNoteRow>('creditNotes.list', () => {
        let q = client.from('credit_notes').select('*').eq('company_id', company_id);
        if (params?.status)     q = q.eq('status', params.status);
        if (params?.contact_id) q = q.eq('contact_id', params.contact_id);
        if (params?.date_from)  q = q.gte('date', params.date_from);
        if (params?.date_to)    q = q.lte('date', params.date_to);
        return q.order('date', { ascending: false });
      });
    },
    async getById(id): Promise<CreditNoteRow | null> {
      const { data, error } = await client.from('credit_notes').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'creditNotes.getById');
      return data as CreditNoteRow;
    },
    async getItems(credit_note_id): Promise<CreditNoteItemRow[]> {
      const { data, error } = await client.from('credit_note_items').select('*')
        .eq('credit_note_id', credit_note_id).order('sort_order');
      assertNoError(error, 'creditNotes.getItems');
      return (data ?? []) as CreditNoteItemRow[];
    },
    // Z1 — the credit note absorbs the sales return, so it needs the same
    // over-return cap. The view already counts credit_note_items rather than
    // sales returns, so this is the identical read the return page used.
    async getReturnableLines(invoice_id: string): Promise<import('../adapter').ReturnableLine[]> {
      const { data, error } = await client.from('v_invoice_line_returnable')
        .select('*').eq('invoice_id', invoice_id);
      assertNoError(error as Error | null, 'creditNotes.getReturnableLines');
      return (data ?? []) as import('../adapter').ReturnableLine[];
    },
    async create(row: CreditNoteInsert, items: CreditNoteItemInsert[]): Promise<CreditNoteRow> {
      const { data: cn, error: hErr } = await client.from('credit_notes')
        .insert(row as Database['public']['Tables']['credit_notes']['Insert'])
        .select().single();
      assertNoError(hErr, 'creditNotes.create header');
      const itemsWithId = items.map((it, i) => ({ ...it, credit_note_id: cn!.id, sort_order: i }));
      const { error: iErr } = await client.from('credit_note_items')
        .insert(itemsWithId as Database['public']['Tables']['credit_note_items']['Insert'][]);
      assertNoError(iErr, 'creditNotes.create items');
      return cn as CreditNoteRow;
    },
    async update(id, row: CreditNoteUpdate, items: CreditNoteItemInsert[]): Promise<void> {
      const { error: hErr } = await client.from('credit_notes')
        .update(row as Database['public']['Tables']['credit_notes']['Update']).eq('id', id);
      assertNoError(hErr, 'creditNotes.update header');
      // A refused delete must stop here: inserting anyway would double the lines.
      const { error: dErr } = await client.from('credit_note_items').delete().eq('credit_note_id', id);
      assertNoError(dErr, 'creditNotes.update delete items');
      const itemsWithId = items.map((it, i) => ({ ...it, credit_note_id: id, sort_order: i }));
      const { error: iErr } = await client.from('credit_note_items')
        .insert(itemsWithId as Database['public']['Tables']['credit_note_items']['Insert'][]);
      assertNoError(iErr, 'creditNotes.update items');
    },
    async confirm(id): Promise<CreditNoteConfirmResult> {
      const { data, error } = await client.rpc('confirm_credit_note', { p_credit_note_id: id });
      assertNoError(error, 'creditNotes.confirm');
      announceConfirmed('credit_note', id);
      return data as unknown as CreditNoteConfirmResult;
    },
    async reopen(id) {
      const { error } = await rpcAny('reopen_credit_note', { p_credit_note_id: id });
      assertNoError(error as Error | null, 'creditNotes.reopen');
    },
    async void(id, reason?): Promise<void> {
      const { error } = await client.rpc('void_credit_note', {
        p_credit_note_id: id,
        p_reason: reason ?? undefined,
      });
      assertNoError(error, 'creditNotes.void');
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id,
        p_prefix: 'CN',
      });
      assertNoError(error, 'creditNotes.getNextNumber');
      return data as string;
    },
  };
}

export function debitNotesApi(ctx: AdapterContext): DataAdapter['debitNotes'] {
  const { client, rpcAny } = ctx;
  return {
    // R2c — what is still returnable on each line of a vendor bill. Reads the
    // same view confirm_debit_note checks, so screen and server agree.
    async getReturnableBillLines(bill_id: string): Promise<import('../adapter').ReturnableBillLine[]> {
      const { data, error } = await client.from('v_bill_line_returnable')
        .select('*').eq('bill_id', bill_id);
      assertNoError(error as Error | null, 'debitNotes.getReturnableBillLines');
      return (data ?? []) as import('../adapter').ReturnableBillLine[];
    },
    async list(company_id, params): Promise<DebitNoteRow[]> {
      return listAllRows<DebitNoteRow>('debitNotes.list', () => {
        let q = client.from('debit_notes').select('*').eq('company_id', company_id);
        if (params?.status)      q = q.eq('status', params.status);
        if (params?.supplier_id) q = q.eq('supplier_id', params.supplier_id);
        if (params?.date_from)   q = q.gte('date', params.date_from);
        if (params?.date_to)     q = q.lte('date', params.date_to);
        return q.order('date', { ascending: false });
      });
    },
    async getById(id): Promise<DebitNoteRow | null> {
      const { data, error } = await client.from('debit_notes').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'debitNotes.getById');
      return data as DebitNoteRow;
    },
    async getItems(debit_note_id): Promise<DebitNoteItemRow[]> {
      const { data, error } = await client.from('debit_note_items').select('*')
        .eq('debit_note_id', debit_note_id).order('sort_order');
      assertNoError(error, 'debitNotes.getItems');
      return (data ?? []) as DebitNoteItemRow[];
    },
    async create(row: DebitNoteInsert, items: DebitNoteItemInsert[]): Promise<DebitNoteRow> {
      const { data: dn, error: hErr } = await client.from('debit_notes').insert(row).select().single();
      assertNoError(hErr, 'debitNotes.create header');
      const itemsWithId = items.map((it, i) => ({ ...it, debit_note_id: dn!.id, sort_order: i }));
      const { error: iErr } = await client.from('debit_note_items')
        .insert(itemsWithId as Database['public']['Tables']['debit_note_items']['Insert'][]);
      assertNoError(iErr, 'debitNotes.create items');
      return dn as DebitNoteRow;
    },
    async update(id, row: DebitNoteUpdate, items: DebitNoteItemInsert[]): Promise<void> {
      const { error: hErr } = await client.from('debit_notes').update(row).eq('id', id);
      assertNoError(hErr, 'debitNotes.update header');
      // A refused delete must stop here: inserting anyway would double the lines.
      const { error: dErr } = await client.from('debit_note_items').delete().eq('debit_note_id', id);
      assertNoError(dErr, 'debitNotes.update delete items');
      const itemsWithId = items.map((it, i) => ({ ...it, debit_note_id: id, sort_order: i }));
      const { error: iErr } = await client.from('debit_note_items')
        .insert(itemsWithId as Database['public']['Tables']['debit_note_items']['Insert'][]);
      assertNoError(iErr, 'debitNotes.update items');
    },
    async confirm(id): Promise<DebitNoteConfirmResult> {
      const { data, error } = await client.rpc('confirm_debit_note', { p_debit_note_id: id });
      assertNoError(error, 'debitNotes.confirm');
      return data as unknown as DebitNoteConfirmResult;
    },
    async reopen(id) {
      const { error } = await rpcAny('reopen_debit_note', { p_debit_note_id: id });
      assertNoError(error as Error | null, 'debitNotes.reopen');
    },
    async void(id, reason?): Promise<void> {
      const { error } = await client.rpc('void_debit_note', {
        p_debit_note_id: id,
        p_reason: reason ?? undefined,
      });
      assertNoError(error, 'debitNotes.void');
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id,
        p_prefix: 'DN',
      });
      assertNoError(error, 'debitNotes.getNextNumber');
      return data as string;
    },
  };
}

// ── Phase 9: Sales Returns ────────────────────────────────────────────────
export function salesReturnsApi(ctx: AdapterContext): DataAdapter['salesReturns'] {
  const { client, rpcAny } = ctx;
  return {
    async list(company_id, params): Promise<SalesReturnRow[]> {
      return listAllRows<SalesReturnRow>('salesReturns.list', () => {
        let q = client.from('sales_returns').select('*').eq('company_id', company_id);
        if (params?.status)    q = q.eq('status', params.status);
        if (params?.date_from) q = q.gte('date', params.date_from);
        if (params?.date_to)   q = q.lte('date', params.date_to);
        return q.order('date', { ascending: false });
      });
    },
    async getById(id): Promise<SalesReturnRow | null> {
      const { data, error } = await client.from('sales_returns').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'salesReturns.getById');
      return data as SalesReturnRow;
    },
    async getItems(sales_return_id): Promise<SalesReturnItemRow[]> {
      const { data, error } = await client.from('sales_return_items').select('*')
        .eq('sales_return_id', sales_return_id);
      assertNoError(error, 'salesReturns.getItems');
      return (data ?? []) as SalesReturnItemRow[];
    },
    async create(row: SalesReturnInsert, items: SalesReturnItemInsert[]): Promise<SalesReturnRow> {
      const { data: sr, error: hErr } = await client.from('sales_returns')
        .insert(row as Database['public']['Tables']['sales_returns']['Insert'])
        .select().single();
      assertNoError(hErr, 'salesReturns.create header');
      const itemsWithId = items.map(it => ({ ...it, sales_return_id: sr!.id }));
      const { error: iErr } = await client.from('sales_return_items')
        .insert(itemsWithId as Database['public']['Tables']['sales_return_items']['Insert'][]);
      assertNoError(iErr, 'salesReturns.create items');
      return sr as SalesReturnRow;
    },
    // R5 — edit a saved draft in place. The editor had only create(), so
    // re-saving a draft minted a second return_number and orphaned the
    // first row at its old values. return_number is deliberately NOT part
    // of the update: the document keeps the identity it was saved with.
    async update(id, row: SalesReturnUpdate, items: SalesReturnItemInsert[]): Promise<void> {
      const { data: cur, error: sErr } = await client.from('sales_returns')
        .select('status').eq('id', id).single();
      assertNoError(sErr, 'salesReturns.update status');
      if ((cur as { status?: string } | null)?.status !== 'draft') {
        throw new SupabaseDataError('Only draft sales returns can be edited. Re-open a confirmed return first.');
      }
      // The status filter repeats the check inside the write itself, so a
      // return confirmed between the read and the update is not overwritten.
      const { error: hErr } = await client.from('sales_returns')
        .update(row as Database['public']['Tables']['sales_returns']['Update'])
        .eq('id', id).eq('status', 'draft');
      assertNoError(hErr, 'salesReturns.update header');
      const { error: dErr } = await client.from('sales_return_items')
        .delete().eq('sales_return_id', id);
      assertNoError(dErr, 'salesReturns.update clear items');
      const itemsWithId = items.map(it => ({ ...it, sales_return_id: id }));
      const { error: iErr } = await client.from('sales_return_items')
        .insert(itemsWithId as Database['public']['Tables']['sales_return_items']['Insert'][]);
      assertNoError(iErr, 'salesReturns.update items');
    },
    async confirm(id) {
      const { data, error } = await rpcAny('confirm_sales_return', { p_sales_return_id: id });
      assertNoError(error as Error | null, 'salesReturns.confirm');
      return data as { credit_note_id: string; credit_note_number: string };
    },
    async void(id, reason) {
      const { error } = await rpcAny('void_sales_return', { p_sales_return_id: id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'salesReturns.void');
    },
    async reopen(id) {
      const { error } = await rpcAny('reopen_sales_return', { p_sales_return_id: id });
      assertNoError(error as Error | null, 'salesReturns.reopen');
    },
    async deleteDraft(id): Promise<void> {
      // Drafts only — a draft return has never produced a credit note, so a
      // hard delete posts nothing and reverses nothing. Guard on status so a
      // confirmed return can never be wiped: that one has a credit note
      // behind it and must go through void_sales_return, which reverses the
      // GL and the restock at the voucher date.
      const { data: row, error: fErr } = await client
        .from('sales_returns').select('status').eq('id', id).single();
      assertNoError(fErr, 'salesReturns.deleteDraft fetch');
      if ((row as { status?: string } | null)?.status !== 'draft') {
        throw new SupabaseDataError('Only draft returns can be deleted. Void a confirmed return instead.');
      }
      const { error: itErr } = await client
        .from('sales_return_items').delete().eq('sales_return_id', id);
      assertNoError(itErr, 'salesReturns.deleteDraft items');
      const { error } = await client
        .from('sales_returns').delete().eq('id', id).eq('status', 'draft');
      assertNoError(error, 'salesReturns.deleteDraft');
    },
    // R2a — what is still returnable on each line of an invoice. Reads the
    // view rather than recomputing, so the UI and the confirm-time guard can
    // never disagree about what is left.
    async getReturnableLines(invoice_id: string): Promise<import('../adapter').ReturnableLine[]> {
      const { data, error } = await client.from('v_invoice_line_returnable')
        .select('*').eq('invoice_id', invoice_id);
      assertNoError(error as Error | null, 'salesReturns.getReturnableLines');
      return (data ?? []) as import('../adapter').ReturnableLine[];
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id,
        p_prefix: 'SR',
      });
      assertNoError(error, 'salesReturns.getNextNumber');
      return data as string;
    },
  };
}

// ── Phase 9: Debit Notes ──────────────────────────────────────────────────
// ── R3 — Purchase Returns ───────────────────────────────────────────────
// purchase_returns is a phase-75 table, so it is absent from the generated
// types; `as any` on the builder is the same pattern used for every other
// post-generation table here.
export function purchaseReturnsApi(ctx: AdapterContext): DataAdapter['purchaseReturns'] {
  const { client } = ctx;
  return {
    async deleteDraft(id): Promise<void> {
      // Mirror of the sales side. Drafts only: a draft purchase return has
      // never produced a debit note, so nothing was posted and nothing needs
      // reversing. A confirmed one must go through void_purchase_return,
      // which unwinds the debit note and the stock movement.
      const { data: row, error: fErr } = await client.from('purchase_returns')
        .select('status').eq('id', id).single();
      assertNoError(fErr as Error | null, 'purchaseReturns.deleteDraft fetch');
      if ((row as { status?: string } | null)?.status !== 'draft') {
        throw new SupabaseDataError('Only draft returns can be deleted. Void a confirmed return instead.');
      }
      const { error: itErr } = await client.from('purchase_return_items')
        .delete().eq('purchase_return_id', id);
      assertNoError(itErr as Error | null, 'purchaseReturns.deleteDraft items');
      const { error } = await client.from('purchase_returns')
        .delete().eq('id', id).eq('status', 'draft');
      assertNoError(error as Error | null, 'purchaseReturns.deleteDraft');
    },
    async list(company_id): Promise<import('../adapter').PurchaseReturnRow[]> {
      const { data, error } = await client.from('purchase_returns')
        .select('*').eq('company_id', company_id).order('date', { ascending: false });
      assertNoError(error as Error | null, 'purchaseReturns.list');
      return (data ?? []) as import('../adapter').PurchaseReturnRow[];
    },
    async getById(id): Promise<import('../adapter').PurchaseReturnRow | null> {
      const { data, error } = await client.from('purchase_returns')
        .select('*').eq('id', id).single();
      if ((error as { code?: string } | null)?.code === 'PGRST116') return null;
      assertNoError(error as Error | null, 'purchaseReturns.getById');
      return data as import('../adapter').PurchaseReturnRow;
    },
    async getItems(purchase_return_id): Promise<import('../adapter').PurchaseReturnItemRow[]> {
      const { data, error } = await client.from('purchase_return_items')
        .select('*').eq('purchase_return_id', purchase_return_id).order('created_at');
      assertNoError(error as Error | null, 'purchaseReturns.getItems');
      return (data ?? []) as import('../adapter').PurchaseReturnItemRow[];
    },
    async create(row, items): Promise<import('../adapter').PurchaseReturnRow> {
      const { data: pr, error: hErr } = await client.from('purchase_returns')
        .insert(row).select().single();
      assertNoError(hErr as Error | null, 'purchaseReturns.create header');
      const withId = items.map(it => ({ ...it, purchase_return_id: (pr as { id: string }).id }));
      const { error: iErr } = await client.from('purchase_return_items').insert(withId);
      assertNoError(iErr as Error | null, 'purchaseReturns.create items');
      return pr as import('../adapter').PurchaseReturnRow;
    },
    async confirm(id): Promise<{ debit_note_id: string; debit_note_number: string }> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('confirm_purchase_return', { p_purchase_return_id: id });
      assertNoError(error as Error | null, 'purchaseReturns.confirm');
      return data as { debit_note_id: string; debit_note_number: string };
    },
    async void(id, reason): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
        ('void_purchase_return', { p_purchase_return_id: id, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'purchaseReturns.void');
    },
    async reopen(id): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
        ('reopen_purchase_return', { p_purchase_return_id: id });
      assertNoError(error as Error | null, 'purchaseReturns.reopen');
    },
    async getNextNumber(company_id): Promise<string> {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id, p_prefix: 'PR',
      });
      assertNoError(error, 'purchaseReturns.getNextNumber');
      return data as string;
    },
  };
}
