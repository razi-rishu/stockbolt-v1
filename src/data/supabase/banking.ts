/** Bank accounts, transfers, cheques and reconciliation. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BankAccountInsert, BankAccountRow, BankTransferConfirmResult, BankTransferRow, CreatePDCResult,
  DataAdapter, PDCActionResult, PDCChequeRow, PDCCreateParams,
} from '../adapter';
import { docDetailsText, docKey, loadDocInfo } from '../doc-details';
import type { AdapterContext } from './context';
import { assertNoError, listAllRows } from './shared';

export function bankAccountsApi(ctx: AdapterContext): DataAdapter['bankAccounts'] {
  const { client } = ctx;
  return {
    async list(company_id, opts): Promise<BankAccountRow[]> {
      let q = client.from('bank_accounts').select('*').eq('company_id', company_id);
      if (!opts?.includeInactive) q = q.eq('is_active', true);
      const { data, error } = await q.order('name');
      assertNoError(error, 'bankAccounts.list');
      return data ?? [];
    },
    async listActivity(company_id, accounts): Promise<Record<string, import('../adapter').BankAccountActivity>> {
      // Derived at read time from gl_active - there is deliberately no
      // last_transaction column on bank_accounts to drift (Rule 1).
      const withCoa = accounts.filter(a => !!a.coa_account_id);
      const results = await Promise.all(withCoa.map(async (acct) => {
        const { data, error } = await client
          .from('gl_active')
          .select('date, debit, related_doc_type, related_doc_id, description')
          .eq('company_id', company_id)
          .eq('account_id', acct.coa_account_id!)
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1);
        assertNoError(error, 'bankAccounts.listActivity');
        const row = (data ?? [])[0];
        if (!row) return null;
        return [acct.id, {
          last_date:        row.date as string | null,
          related_doc_type: row.related_doc_type as string | null,
          related_doc_id:   row.related_doc_id as string | null,
          description:      row.description as string | null,
          debit:            Number(row.debit ?? 0),
        }] as const;
      }));
      // Who / reference / note of each last document (doc-details).
      const lastDocs = await loadDocInfo(client as unknown as SupabaseClient, results
        .filter((r): r is NonNullable<typeof r> => !!r)
        .map((r) => ({ type: r[1].related_doc_type ?? '', id: r[1].related_doc_id ?? '' })));
      const out: Record<string, import('../adapter').BankAccountActivity> = {};
      for (const r of results) if (r) out[r[0]] = {
        ...r[1],
        details: r[1].related_doc_id
          ? docDetailsText(lastDocs.get(docKey(r[1].related_doc_type ?? '', r[1].related_doc_id)), r[1].debit > 0 ? 'debit' : 'credit')
          : null,
      };
      return out;
    },

    async getById(id): Promise<BankAccountRow | null> {
      const { data, error } = await client.from('bank_accounts').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'bankAccounts.getById');
      return data;
    },
    async create(row: BankAccountInsert): Promise<BankAccountRow> {
      const { data, error } = await client.from('bank_accounts').insert(row).select().single();
      assertNoError(error, 'bankAccounts.create');
      return data!;
    },
    async update(id, row) {
      const { error } = await client.from('bank_accounts').update(row).eq('id', id);
      assertNoError(error, 'bankAccounts.update');
    },
    async remove(id) {
      // Hard delete. Postgres will raise a foreign-key violation if any
      // payment / expense / bank_transfer / pdc / reconciliation references
      // this row — caller's onError surfaces the message to the operator.
      const { error } = await client.from('bank_accounts').delete().eq('id', id);
      assertNoError(error, 'bankAccounts.remove');
    },
  };
}

// ── Phase 8: Bank Transfers ───────────────────────────────────────────────
export function bankTransfersApi(ctx: AdapterContext): DataAdapter['bankTransfers'] {
  const { client, rpcAny } = ctx;
  return {
    async list(company_id, params) {
      return listAllRows<BankTransferRow>('bankTransfers.list', () => {
        let q = client.from('bank_transfers').select('*').eq('company_id', company_id);
        if (params?.status)    q = q.eq('status', params.status);
        if (params?.date_from) q = q.gte('date', params.date_from);
        if (params?.date_to)   q = q.lte('date', params.date_to);
        return q.order('date', { ascending: false });
      });
    },
    async getById(id) {
      const { data, error } = await client.from('bank_transfers').select('*').eq('id', id).single();
      assertNoError(error, 'bankTransfers.getById');
      return data as BankTransferRow;
    },
    async create(data) {
      const { data: row, error } = await client.from('bank_transfers').insert(data).select().single();
      assertNoError(error, 'bankTransfers.create');
      return row as BankTransferRow;
    },
    async update(id, data) {
      const { data: row, error } = await client.from('bank_transfers').update(data).eq('id', id).select().single();
      assertNoError(error, 'bankTransfers.update');
      return row as BankTransferRow;
    },
    async confirm(id) {
      const { data, error } = await client.rpc('confirm_bank_transfer', { p_transfer_id: id });
      assertNoError(error, 'bankTransfers.confirm');
      return data as unknown as BankTransferConfirmResult;
    },
    async void(id, reason) {
      const { error } = await client.rpc('void_bank_transfer', { p_transfer_id: id, p_void_reason: reason ?? undefined });
      assertNoError(error, 'bankTransfers.void');
      return;
    },
    async reopen(id) {
      const { error } = await rpcAny('reopen_bank_transfer', { p_transfer_id: id });
      assertNoError(error as Error | null, 'bankTransfers.reopen');
      return;
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'TRF' });
      assertNoError(error, 'bankTransfers.getNextNumber');
      return data as string;
    },
  };
}

// ── Phase 8: PDC Cheques ──────────────────────────────────────────────────
export function pdcChequesApi(ctx: AdapterContext): DataAdapter['pdcCheques'] {
  const { client } = ctx;
  return {
    async list(company_id, params) {
      return listAllRows<PDCChequeRow>('pdcCheques.list', () => {
        let q = client.from('pdc_cheques').select('*').eq('company_id', company_id);
        if (params?.type)      q = q.eq('type', params.type);
        if (params?.status)    q = q.eq('status', params.status);
        if (params?.date_from) q = q.gte('due_date', params.date_from);
        if (params?.date_to)   q = q.lte('due_date', params.date_to);
        return q.order('due_date', { ascending: false });
      });
    },
    async getById(id) {
      const { data, error } = await client.from('pdc_cheques').select('*').eq('id', id).single();
      assertNoError(error, 'pdcCheques.getById');
      return data as PDCChequeRow;
    },
    async create(params: PDCCreateParams) {
      const { data, error } = await client.rpc('create_pdc', {
        p_type:               params.type,
        p_contact_id:         params.contact_id,
        p_cheque_number:      params.cheque_number,
        p_amount:             params.amount,
        p_issue_date:         params.issue_date,
        p_due_date:           params.due_date,
        p_bank_name:          params.bank_name ?? undefined,
        p_currency:           params.currency,
        p_deposit_account_id: params.deposit_account_id ?? undefined,
        p_linked_payment_id:  params.linked_payment_id ?? undefined,
        p_is_advance:         params.is_advance ?? false,
        p_notes:              params.notes ?? undefined,
      });
      assertNoError(error, 'pdcCheques.create');
      return data as unknown as CreatePDCResult;
    },
    async deposit(pdc_id) {
      const { data, error } = await client.rpc('deposit_pdc', { p_pdc_id: pdc_id });
      assertNoError(error, 'pdcCheques.deposit');
      return data as unknown as PDCActionResult;
    },
    async clear(pdc_id, deposit_account_id) {
      const { data, error } = await client.rpc('clear_pdc', {
        p_pdc_id:             pdc_id,
        p_deposit_account_id: deposit_account_id ?? undefined,
      });
      assertNoError(error, 'pdcCheques.clear');
      return data as unknown as PDCActionResult;
    },
    async bounce(pdc_id) {
      const { data, error } = await client.rpc('bounce_pdc', { p_pdc_id: pdc_id });
      assertNoError(error, 'pdcCheques.bounce');
      return data as unknown as PDCActionResult;
    },
    async cancel(pdc_id) {
      const { data, error } = await client.rpc('cancel_pdc', { p_pdc_id: pdc_id });
      assertNoError(error, 'pdcCheques.cancel');
      return data as unknown as PDCActionResult;
    },
  };
}

// ── Phase 12.12: Bank Reconciliation ──────────────────────────────────────
export function bankReconciliationsApi(ctx: AdapterContext): DataAdapter['bankReconciliations'] {
  const { client } = ctx;
  return {
    async list(company_id, bank_account_id): Promise<import('../adapter').BankReconciliationRow[]> {
      // Reached by name: the rows are read in the shape this screen uses.
      const c = client as unknown as {
        from: (t: string) => {
          select: (c: string) => {
            eq: (k: string, v: unknown) => {
              eq: (k: string, v: unknown) => { order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }> };
              order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }>;
            };
          };
        };
      };
      const base = c.from('bank_reconciliations').select('*').eq('company_id', company_id);
      const q = bank_account_id ? base.eq('bank_account_id', bank_account_id) : base;
      const { data, error } = await q.order('statement_end_date', { ascending: false });
      assertNoError(error as Error | null, 'bankReconciliations.list');
      return (data as import('../adapter').BankReconciliationRow[]) ?? [];
    },

    async getById(id): Promise<import('../adapter').BankReconciliationRow | null> {
      const { data, error } = await (client.from as unknown as (t: string) => { select: (c: string) => { eq: (col: string, val: unknown) => { single: () => Promise<{ data: unknown; error: { code?: string } | null }> } } })('bank_reconciliations')
        .select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error as Error | null, 'bankReconciliations.getById');
      return data as import('../adapter').BankReconciliationRow;
    },

    async listGlLines(company_id, bank_account_id, up_to_date, opts): Promise<import('../adapter').ReconGlLine[]> {
      // Read general_ledger joined to journal_entries for je_number +
      // source_type, filtered to the bank account's COA, dated <=
      // statement end. By default we exclude lines reconciled under
      // OTHER recons; lines reconciled under THIS recon (if editing)
      // are included so the user sees their existing matches.
      // The bank-account-to-COA lookup is done with a sub-select.
      const includeAll = opts?.include_all_reconciled === true;
      const reconId    = opts?.reconciliation_id ?? null;

      // Step 1: get bank's COA id.
      const { data: ba, error: baErr } = await (client.from as unknown as (t: string) => { select: (c: string) => { eq: (col: string, val: unknown) => { single: () => Promise<{ data: unknown; error: unknown }> } } })('bank_accounts')
        .select('coa_account_id').eq('id', bank_account_id).single();
      assertNoError(baErr as Error | null, 'bankReconciliations.listGlLines/bank lookup');
      const coa = (ba as { coa_account_id: string } | null)?.coa_account_id;
      if (!coa) throw new Error('Bank account has no GL account mapped');

      // Step 2: pull GL lines on that COA up to the statement date.
      const filters: Record<string, unknown> = {
        company_id,
        account_id: coa,
      };
      // We can't easily express "lte date" + optional "reconciliation_id IS NULL OR = X"
      // through the typed client, so this one query names its own shape.
      const rawClient = client as unknown as {
        from: (t: string) => {
          select: (c: string) => {
            match: (m: Record<string, unknown>) => {
              lte: (col: string, val: string) => {
                order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }>;
              };
            };
          };
        };
      };
      // Phase 12.53 — DO NOT select `source_type` at the top level here.
      // That column lives on `journal_entries`, NOT on `general_ledger`,
      // so PostgREST 400's the entire query and the user sees no rows
      // (the "cannot find the data" symptom on the Bank Reconciliation
      // page). The nested `journal_entries(...source_type, source_id)`
      // is the correct source; the mapper below already prefers it.
      const { data, error } = await rawClient
        .from('general_ledger')
        .select(`
            id, date, debit, credit, description,
            related_doc_type, related_doc_id, reconciliation_id,
            journal_entries:journal_entry_id ( entry_number, source_type, source_id )
          `)
        .match(filters)
        .lte('date', up_to_date)
        .order('date', { ascending: true });
      assertNoError(error as Error | null, 'bankReconciliations.listGlLines/gl select');

      const rows = (data ?? []) as Array<{
        id: string; date: string; debit: number; credit: number;
        description: string | null;
        related_doc_type: string | null;
        related_doc_id: string | null;
        reconciliation_id: string | null;
        journal_entries: { entry_number: string; source_type: string; source_id: string | null } | null;
      }>;

      // Who / reference / note of each source document (doc-details).
      const reconDocs = await loadDocInfo(client as unknown as SupabaseClient, rows.map(r => ({
        type: r.related_doc_type || r.journal_entries?.source_type || '',
        id: r.related_doc_id || r.journal_entries?.source_id || '',
      })));

      return rows
        .filter(r => {
          if (includeAll) return true;
          if (r.reconciliation_id === null) return true;
          if (reconId && r.reconciliation_id === reconId) return true;
          return false;
        })
        .map(r => ({
          id:                 r.id,
          date:               r.date,
          je_number:          r.journal_entries?.entry_number ?? '',
          // source_type / source_id come from the nested journal_entries
          // join only (they don't exist on general_ledger).
          source_type:        r.journal_entries?.source_type ?? '',
          source_id:          r.journal_entries?.source_id ?? null,
          related_doc_type:   r.related_doc_type,
          related_doc_id:     r.related_doc_id,
          description:        r.description,
          details:            docDetailsText(reconDocs.get(docKey(
            r.related_doc_type || r.journal_entries?.source_type || '',
            r.related_doc_id || r.journal_entries?.source_id || '')), Number(r.debit) > 0 ? 'debit' : 'credit'),
          debit:              Number(r.debit),
          credit:             Number(r.credit),
          reconciliation_id:  r.reconciliation_id,
        }));
    },

    async save(input): Promise<import('../adapter').BankReconciliationRow> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('save_bank_reconciliation', {
          p_company_id:                input.company_id,
          p_bank_account_id:           input.bank_account_id,
          p_statement_end_date:        input.statement_end_date,
          p_statement_closing_balance: input.statement_closing_balance,
          p_gl_line_ids:               input.gl_line_ids,
          p_notes:                     input.notes ?? null,
          p_lock:                      input.lock ?? false,
        });
      assertNoError(error as Error | null, 'bankReconciliations.save');
      return data as import('../adapter').BankReconciliationRow;
    },

    async delete(id): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('delete_bank_reconciliation', { p_id: id });
      assertNoError(error as Error | null, 'bankReconciliations.delete');
    },

    async listReconciledPaymentIds(company_id): Promise<string[]> {
      // Pulls the set of payment IDs that have at least one
      // general_ledger line stamped with a reconciliation_id.
      // related_doc_type='payment' covers BOTH customer (inbound)
      // and vendor (outbound) payments since they share the
      // payments table and the confirm_* RPCs both write
      // related_doc_type='payment' on the bank-account GL line.
      const c = client as unknown as {
        from: (t: string) => {
          select: (c: string) => {
            eq: (k: string, v: unknown) => {
              eq: (k: string, v: unknown) => {
                not: (k: string, op: string, v: unknown) => Promise<{ data: unknown; error: unknown }>;
              };
            };
          };
        };
      };
      const { data, error } = await c
        .from('general_ledger')
        .select('related_doc_id')
        .eq('company_id', company_id)
        .eq('related_doc_type', 'payment')
        .not('reconciliation_id', 'is', null);
      assertNoError(error as Error | null, 'bankReconciliations.listReconciledPaymentIds');
      const ids = ((data ?? []) as Array<{ related_doc_id: string | null }>)
        .map(r => r.related_doc_id)
        .filter((id): id is string => !!id);
      return Array.from(new Set(ids));
    },
  };
}
