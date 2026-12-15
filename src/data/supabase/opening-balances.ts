/** Opening balances. */
import type { DataAdapter } from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

// ── Phase 14.09 / 14.09b: Opening Balances ─────────────────────────────
export function openingBalancesApi(ctx: AdapterContext): DataAdapter['openingBalances'] {
  const { client } = ctx;
  return {
    async post(input) {
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('post_opening_balance', {
        p_type:       input.type,
        p_contact_id: input.contact_id,
        p_doc_number: input.doc_number,
        p_date:       input.date,
        p_due_date:   input.due_date ?? null,
        p_amount:     input.amount,
        p_currency:   input.currency ?? 'AED',
        p_notes:      input.notes ?? null,
      });
      assertNoError(error as Error | null, 'openingBalances.post');
      return data as unknown as import('../adapter').OpeningBalanceResult;
    },
    async postGl(input) {
      // Phase 14.09b — direct GL opening; Dr/Cr any CoA account.
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('post_gl_opening_balance', {
        p_account_id: input.account_id,
        p_direction:  input.direction,
        p_amount:     input.amount,
        p_date:       input.date,
        p_notes:      input.notes ?? null,
      });
      assertNoError(error as Error | null, 'openingBalances.postGl');
      return data as unknown as import('../adapter').GLOpeningBalanceResult;
    },
    async postBank(input) {
      // Phase 14.09c — bank-specific opening; resolves to bank's CoA +
      // updates bank_accounts.opening_balance for the recon report.
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('post_bank_opening_balance', {
        p_bank_account_id: input.bank_account_id,
        p_direction:       input.direction,
        p_amount:          input.amount,
        p_date:            input.date,
        p_notes:           input.notes ?? null,
      });
      assertNoError(error as Error | null, 'openingBalances.postBank');
      return data as unknown as import('../adapter').BankOpeningBalanceResult;
    },
    async void(doc_id, doc_type, reason) {
      // Phase 14.09c — reverse the opening JE + mark source doc void.
      const { error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('void_opening_balance', {
        p_doc_id:   doc_id,
        p_doc_type: doc_type,
        p_reason:   reason ?? null,
      });
      assertNoError(error as Error | null, 'openingBalances.void');
    },
    async edit(input) {
      // Phase 14.14n — atomic void + re-post under a single Postgres
      // transaction. Strips `kind` from the payload (it's a discriminant
      // for the frontend only; the RPC takes it as a separate parameter).
      const { kind, ...rest } = input.payload;
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('edit_opening_balance', {
        p_doc_id:        input.doc_id,
        p_void_doc_type: input.void_doc_type,
        p_kind:          kind,
        p_payload:       rest,
      });
      assertNoError(error as Error | null, 'openingBalances.edit');
      return data as import('../adapter').EditOpeningBalanceResult;
    },
    async get3010Balance(company_id) {
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('opening_balance_3010', { p_company_id: company_id });
      assertNoError(error as Error | null, 'openingBalances.get3010Balance');
      return Number(data ?? 0);
    },
    async getBankOpeningJE(bank_account_id) {
      // Phase 14.14p — targeted lookup by source_id so the bank-accounts
      // edit form can distinguish edit() vs postBank() without a full
      // listPosted() round-trip (avoids race conditions on slow connections).
      //
      // Two-step query: JE header first, then GL lines separately.
      // CRITICAL: must call client.from() as a method on `client` so `this`
      // stays bound. Extracting to a variable (const f = client.from; f(...))
      // detaches `this` and supabase-js throws "reading 'rest'".

      // Step 1: find the active (non-voided, non-reversal) opening JE for this bank account.
      // BOTH conditions required — matches the invariant in post_bank_opening_balance (14.14r):
      //   reversed_by_id IS NULL  → JE has NOT been voided
      //   reversal_of_id  IS NULL → JE IS NOT itself a void/reversal entry
      // reverse_journal_entry() copies source_type + source_id onto the void JE, so without
      // the second filter .maybeSingle() can see both the void entry and the active repost
      // and throw "multiple rows returned" → TanStack catches → existingBankOb=undefined → "Post" shown.
      const { data: jeData, error: jeError } = await client.from('journal_entries')
        .select('id, entry_number, date')
        .eq('source_type', 'opening_bank')
        .eq('source_id', bank_account_id)
        .is('reversed_by_id', null)
        .is('reversal_of_id', null)
        .maybeSingle();
      assertNoError(jeError as Error | null, 'openingBalances.getBankOpeningJE/je');
      if (!jeData) return null;

      const je = jeData as { id: string; entry_number: string; date: string };

      // Step 2: fetch the GL lines for that JE separately
      const { data: glData, error: glError } = await client.from('general_ledger')
        .select('account_code, debit, credit')
        .eq('journal_entry_id', je.id);
      assertNoError(glError as Error | null, 'openingBalances.getBankOpeningJE/lines');

      const lines = (glData ?? []) as Array<{ account_code: string; debit: number; credit: number }>;
      // The non-3010 line is the bank-account side (debit for positive OB).
      const target = lines.find((l) => l.account_code !== '3010');
      if (!target) return null;
      const isDebit = Number(target.debit ?? 0) > 0;
      const amount  = isDebit ? Number(target.debit) : Number(target.credit);
      return { doc_id: je.id, doc_number: je.entry_number, date: je.date, amount };
    },

    async listPosted(company_id) {
      // Union the three sources (opening invoices, opening bills, opening
      // payments) and enrich with the contact name. Each table carries
      // is_opening so the filter is cheap thanks to the partial indexes
      // from the 14.09 migration.
      // CRITICAL: call client.from() as a method (not detached to a variable)
      // so `this` stays bound inside supabase-js. Extracting to a local
      // const loses the binding and causes "Cannot read properties of undefined
      // (reading 'rest')" — see getDashboardCards comment for full explanation.
      const [invR, billR, payR] = await Promise.all([
        client.from('invoices')
          .select('id, invoice_number, contact_id, contacts:contact_id (name), date, due_date, total_amount, currency, status, created_at, is_opening')
          .eq('company_id', company_id).eq('is_opening', true),
        client.from('vendor_bills')
          .select('id, bill_number, supplier_id, contacts:supplier_id (name), date, due_date, total_amount, currency, status, created_at, is_opening')
          .eq('company_id', company_id).eq('is_opening', true),
        client.from('payments')
          .select('id, payment_number, contact_id, contacts:contact_id (name), date, amount, currency, status, created_at, type, is_opening')
          .eq('company_id', company_id).eq('is_opening', true),
      ]);
      assertNoError(invR.error  as Error | null, 'openingBalances.listPosted/invoices');
      assertNoError(billR.error as Error | null, 'openingBalances.listPosted/bills');
      assertNoError(payR.error  as Error | null, 'openingBalances.listPosted/payments');

      type RawInv  = { id: string; invoice_number: string; contact_id: string;
                       contacts?: { name: string } | null; date: string; due_date: string | null;
                       total_amount: number; currency: string; status: string; created_at: string };
      type RawBill = { id: string; bill_number: string; supplier_id: string;
                       contacts?: { name: string } | null; date: string; due_date: string | null;
                       total_amount: number; currency: string; status: string; created_at: string };
      type RawPay  = { id: string; payment_number: string; contact_id: string;
                       contacts?: { name: string } | null; date: string; amount: number;
                       currency: string; status: string; created_at: string; type: 'inbound' | 'outbound' };
      const out: import('../adapter').OpeningBalanceListed[] = [];
      // Phase 14.09c — listPosted now hides voided rows from the
      // wizard by default (status === 'void' means the operator has
      // already reversed it).
      for (const r of (invR.data as RawInv[] ?? [])) {
        if (r.status === 'void') continue;
        out.push({
          type: 'ar_owed', doc_id: r.id, void_doc_type: 'invoice',
          doc_number: r.invoice_number,
          contact_id: r.contact_id, contact_name: r.contacts?.name ?? '—',
          date: r.date, due_date: r.due_date,
          amount: Number(r.total_amount), currency: r.currency,
          outstanding: Number(r.total_amount),
          status: r.status, posted_at: r.created_at,
        });
      }
      for (const r of (billR.data as RawBill[] ?? [])) {
        if (r.status === 'void') continue;
        out.push({
          type: 'ap_owed', doc_id: r.id, void_doc_type: 'vendor_bill',
          doc_number: r.bill_number,
          contact_id: r.supplier_id, contact_name: r.contacts?.name ?? '—',
          date: r.date, due_date: r.due_date,
          amount: Number(r.total_amount), currency: r.currency,
          outstanding: Number(r.total_amount),
          status: r.status, posted_at: r.created_at,
        });
      }
      for (const r of (payR.data as RawPay[] ?? [])) {
        if (r.status === 'void') continue;
        out.push({
          type: r.type === 'outbound' ? 'vendor_credit' : 'customer_credit',
          doc_id: r.id, void_doc_type: 'payment',
          doc_number: r.payment_number,
          contact_id: r.contact_id, contact_name: r.contacts?.name ?? '—',
          date: r.date, due_date: null,
          amount: Number(r.amount), currency: r.currency,
          outstanding: Number(r.amount),
          status: r.status, posted_at: r.created_at,
        });
      }

      // Phase 14.09b + 14.09c — pure-GL + bank-specific openings.
      // Two-step query: JE headers first, then GL lines separately.
      // Avoids the PostgREST embedded-join syntax `table (cols)` which
      // silently returns null lines. reversed_by_id IS NULL filters voided JEs.
      // CRITICAL: client.from() called as a method (not extracted to a variable)
      // so `this` remains bound — see getDashboardCards comment.
      const jeQR = await client.from('journal_entries')
        .select('id, entry_number, date, description, source_type, source_id, currency, created_at')
        .eq('company_id', company_id)
        .in('source_type', ['opening_gl', 'opening_bank'])
        .is('reversed_by_id', null)
        .is('reversal_of_id', null);  // exclude void/reversal JEs (they copy source_type+source_id)
      assertNoError(jeQR.error as Error | null, 'openingBalances.listPosted/gl+bank/je');

      type RawOpenJE = {
        id: string; entry_number: string; date: string; description: string;
        source_type: 'opening_gl' | 'opening_bank';
        source_id: string | null; currency: string | null; created_at: string;
      };
      const openingJEs: RawOpenJE[] = (jeQR.data ?? []) as RawOpenJE[];

      if (openingJEs.length > 0) {
        const jeIds = openingJEs.map((j: RawOpenJE) => j.id);

        // Fetch GL lines for those JE IDs separately (avoids embedded join)
        const glQR = await client.from('general_ledger')
          .select('journal_entry_id, account_id, account_code, debit, credit')
          .in('journal_entry_id', jeIds);
        assertNoError(glQR.error as Error | null, 'openingBalances.listPosted/gl+bank/lines');

        type RawGLLine = {
          journal_entry_id: string; account_id: string;
          account_code: string; debit: number; credit: number;
        };
        const glByJeId: Record<string, RawGLLine[]> = {};
        for (const gl of (glQR.data ?? []) as RawGLLine[]) {
          if (!glByJeId[gl.journal_entry_id]) glByJeId[gl.journal_entry_id] = [];
          glByJeId[gl.journal_entry_id].push(gl);
        }

        // Bank names for bank-type openings
        const bankIds = openingJEs
          .filter((j: RawOpenJE) => j.source_type === 'opening_bank' && j.source_id)
          .map((j: RawOpenJE) => j.source_id as string);
        const bankNameById: Record<string, string> = {};
        if (bankIds.length > 0) {
          const bankR = await client.from('bank_accounts').select('id, name').in('id', bankIds);
          for (const b of (bankR.data ?? []) as Array<{ id: string; name: string }>) {
            bankNameById[b.id] = b.name;
          }
        }

        for (const je of openingJEs) {
          const lines = glByJeId[je.id] ?? [];
          const target = lines.find((l: RawGLLine) => l.account_code !== '3010');
          if (!target) continue;
          const isDebit = Number(target.debit ?? 0) > 0;
          const amount  = isDebit ? Number(target.debit) : Number(target.credit);

          if (je.source_type === 'opening_bank') {
            const bankName = je.source_id ? bankNameById[je.source_id] ?? '' : '';
            out.push({
              type: isDebit ? 'bank_debit' : 'bank_credit',
              doc_id: je.id, void_doc_type: 'opening_bank',
              doc_number: je.entry_number,
              contact_id: '', contact_name: '',
              account_code: target.account_code,
              account_name: bankName || target.account_code,
              date: je.date, due_date: null,
              amount, currency: je.currency ?? '',
              outstanding: amount,
              status: 'confirmed',
              posted_at: je.created_at,
            });
          } else {
            // opening_gl
            out.push({
              type: isDebit ? 'gl_debit' : 'gl_credit',
              doc_id: je.id, void_doc_type: 'opening_gl',
              doc_number: je.entry_number,
              contact_id: '', contact_name: '',
              account_code: target.account_code,
              account_name: (je.description ?? '').replace(/^Opening balance — \d+ /, '') || target.account_code,
              date: je.date, due_date: null,
              amount, currency: je.currency ?? '',
              outstanding: amount,
              status: 'confirmed',
              posted_at: je.created_at,
            });
          }
        }
      }

      return out.sort((a, b) => (b.posted_at ?? '').localeCompare(a.posted_at ?? ''));
    },
  };
}
