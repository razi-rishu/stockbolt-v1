/** Journal entries, the general ledger, periods and the chart of accounts. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { moneyDp, moneyEpsilon, roundMoneyPlain } from '@/lib/money';
import { fetchAllPages } from '@/lib/paging';
import type { TaxFileResult, TaxFiling, TaxReopenResult } from '@/lib/tax-return';
import type { Json } from '@/types/database';
import type {
  CoaInsert, CoaRow, DataAdapter, FileTaxReturnInput, FiscalYearClose, GeneralLedgerRow,
  JEPayload, JEPostResult, JournalEntryRow, LedgerEntry, TrialBalance, YearEndCloseLine,
  YearEndClosePreview, YearEndCloseResult, YearEndReopenResult,
} from '../adapter';
import { docDetailsText, docKey, loadDocInfo } from '../doc-details';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

// ── Phase 3: Accounting ────────────────────────────────────────────────
export function accountingApi(ctx: AdapterContext): DataAdapter['accounting'] {
  const { client } = ctx;
  return {
    async postJE(payload: JEPayload): Promise<JEPostResult> {
      const { data, error } = await client.rpc('post_journal_entry', { p_data: payload as unknown as Json });
      if (error) throw new SupabaseDataError(`accounting.postJE: ${error.message}`);
      const result = data as unknown as JEPostResult;
      return result;
    },
    async reverseJE(je_id, description?): Promise<JEPostResult> {
      const { data, error } = await client.rpc('reverse_journal_entry', {
        p_je_id: je_id, p_description: description ?? null,
      });
      if (error) throw new SupabaseDataError(`accounting.reverseJE: ${error.message}`);
      return data as unknown as JEPostResult;
    },
    async listJEs(company_id, limit = 200): Promise<JournalEntryRow[]> {
      const { data, error } = await client.from('journal_entries').select('*')
        .eq('company_id', company_id).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(limit);
      assertNoError(error, 'accounting.listJEs');
      // Who / reference / note of each entry's source document (doc-details).
      // The document is named on the GL lines (related_doc_*), not the JE.
      const sourced = (data ?? []).filter((je) => je.source_id);
      if (sourced.length === 0) return data ?? [];
      const { data: links } = await client.from('general_ledger')
        .select('journal_entry_id, related_doc_type, related_doc_id')
        .in('journal_entry_id', sourced.map((je) => je.id))
        .not('related_doc_id', 'is', null);
      const docOf = new Map<string, { type: string; id: string }>();
      for (const l of links ?? []) {
        if (!docOf.has(l.journal_entry_id) && l.related_doc_type && l.related_doc_id) {
          docOf.set(l.journal_entry_id, { type: l.related_doc_type, id: l.related_doc_id });
        }
      }
      const jeDocs = await loadDocInfo(client as unknown as SupabaseClient, [...docOf.values()]);
      return (data ?? []).map((je) => {
        const d = docOf.get(je.id);
        return { ...je, details: d ? docDetailsText(jeDocs.get(docKey(d.type, d.id)), 'both') : null };
      });
    },
    async getJEById(id): Promise<JournalEntryRow | null> {
      const { data, error } = await client.from('journal_entries').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'accounting.getJEById');
      return data;
    },
    async getGLLines(je_id): Promise<GeneralLedgerRow[]> {
      const { data, error } = await client.from('general_ledger').select('*').eq('journal_entry_id', je_id).order('debit', { ascending: false });
      assertNoError(error, 'accounting.getGLLines');
      return data ?? [];
    },
    async getTrialBalance(company_id, as_of_date): Promise<TrialBalance> {
      // Every GL row up to as_of_date, paged. A truncated Trial Balance stops
      // netting to zero, which at least looks wrong — the statements below
      // fail less visibly.
      const rows = await fetchAllPages<{ account_code: string; debit: number; credit: number }>(
        'accounting.getTrialBalance',
        (f, t) => client
          .from('general_ledger')
          .select('account_code, debit, credit')
          .eq('company_id', company_id)
          .lte('date', as_of_date)
          .range(f, t),
        assertNoError,
      );

      // Fetch CoA for names and types
      const { data: coa } = await client.from('chart_of_accounts').select('code, name, name_ar, type').eq('company_id', company_id);
      const coaMap = Object.fromEntries((coa ?? []).map((a) => [a.code, a]));

      // Aggregate gross debit + credit per account
      const map: Record<string, { debit: number; credit: number }> = {};
      for (const row of rows ?? []) {
        if (!map[row.account_code]) map[row.account_code] = { debit: 0, credit: 0 };
        map[row.account_code].debit  += row.debit;
        map[row.account_code].credit += row.credit;
      }

      // A proper Trial Balance shows the NET balance per account on
      // whichever side is normal for that account. Accounts whose net
      // is exactly zero (e.g. fully-reversed JEs after a void) are
      // hidden — otherwise the user sees big gross numbers and
      // mistakenly thinks the void didn't work.
      //
      // Net = debit - credit.
      //   net > 0   → show in debit column,  credit = 0
      //   net < 0   → show in credit column, debit  = 0
      //   net ≈ 0   → drop the row entirely
      const EPS = moneyEpsilon();
      const lines: import('../adapter').TrialBalanceLine[] = Object.entries(map)
        .map(([code, v]) => {
          const net = +(v.debit - v.credit).toFixed(moneyDp());
          return {
            account_code: code,
            account_name: coaMap[code]?.name ?? code,
            account_type: coaMap[code]?.type ?? '',
            debit:  net >  EPS ? net      : 0,
            credit: net < -EPS ? -net     : 0,
          };
        })
        .filter(l => l.debit !== 0 || l.credit !== 0)
        .sort((a, b) => a.account_code.localeCompare(b.account_code));

      const total_debit  = lines.reduce((s, l) => s + l.debit,  0);
      const total_credit = lines.reduce((s, l) => s + l.credit, 0);
      return { lines, total_debit, total_credit, as_of_date };
    },
    async getLedgerEntries(company_id, account_code, from, to): Promise<LedgerEntry[]> {
      const { data: glRows, error: e1 } = await client
        .from('general_ledger')
        .select('id, date, debit, credit, description, journal_entry_id, related_doc_type, related_doc_id')
        .eq('company_id', company_id)
        .eq('account_code', account_code)
        .gte('date', from)
        .lte('date', to)
        .order('date')
        .order('created_at');
      assertNoError(e1, 'accounting.getLedgerEntries.gl');

      // Fetch entry numbers + reversal links + JE-level source for JE ids
      const jeIds = [...new Set((glRows ?? []).map((r) => r.journal_entry_id))];
      const jeMap: Record<string, {
        entry_number: string;
        reversed_by_id: string | null;
        reversal_of_id: string | null;
        source_type: string;
        source_id: string | null;
      }> = {};
      if (jeIds.length > 0) {
        const { data: jes } = await client
          .from('journal_entries')
          .select('id, entry_number, reversed_by_id, reversal_of_id, source_type, source_id')
          .in('id', jeIds);
        for (const je of jes ?? []) {
          jeMap[je.id] = {
            entry_number:   je.entry_number,
            reversed_by_id: je.reversed_by_id ?? null,
            reversal_of_id: je.reversal_of_id ?? null,
            source_type:    je.source_type ?? '',
            source_id:      je.source_id ?? null,
          };
        }
      }

      // Source documents — number plus who / reference / note (doc-details),
      // one batch query per document type present.
      const docInfo = await loadDocInfo(client as unknown as SupabaseClient, (glRows ?? []).map((r) => {
        const je = jeMap[r.journal_entry_id];
        return { type: r.related_doc_type || je?.source_type || '', id: r.related_doc_id || je?.source_id || '' };
      }));

      let running = 0;
      return (glRows ?? []).map((r) => {
        running += r.debit - r.credit;
        const jeInfo = jeMap[r.journal_entry_id];
        const srcType = r.related_doc_type || jeInfo?.source_type || '';
        const srcId   = r.related_doc_id || jeInfo?.source_id || null;
        return {
          id: r.id,
          journal_entry_id: r.journal_entry_id ?? null,
          date: r.date,
          entry_number: jeInfo?.entry_number ?? '',
          description: r.description ?? '',
          debit: r.debit,
          credit: r.credit,
          running_balance: running,
          source_type: srcType,
          source_id: srcId,
          source_number: srcId ? (docInfo.get(docKey(srcType, srcId))?.number ?? null) : null,
          details: srcId ? docDetailsText(docInfo.get(docKey(srcType, srcId)), r.debit > 0 ? 'debit' : 'credit') : null,
          reversed_by_id: jeInfo?.reversed_by_id ?? null,
          reversal_of_id: jeInfo?.reversal_of_id ?? null,
        };
      });
    },
    async setPeriodLock(company_id, lock_date): Promise<void> {
      const { error } = await client.from('companies').update({ period_lock_date: lock_date }).eq('id', company_id);
      assertNoError(error, 'accounting.setPeriodLock');
    },

    // ── AC-1.2: Year-End Close ───────────────────────────────────────────
    async listFiscalYearCloses(company_id): Promise<FiscalYearClose[]> {
      const { data, error } = await client
        .from('fiscal_year_closes')
        .select('*')
        .eq('company_id', company_id)
        .order('fiscal_year', { ascending: false });
      if (error) {
        // phase56 migration not yet applied → no closes to show, not a crash.
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`accounting.listFiscalYearCloses: ${error.message}`);
      }
      return (data ?? []) as unknown as FiscalYearClose[];
    },

    async getNextCloseableFiscalYear(company_id): Promise<number | null> {
      // Fiscal-year boundary (month/day) comes from companies.fiscal_year_start.
      const { data: company, error: cErr } = await client
        .from('companies').select('fiscal_year_start').eq('id', company_id).maybeSingle();
      assertNoError(cErr, 'accounting.getNextCloseableFiscalYear:company');
      const fyStartRaw = company?.fiscal_year_start as string | null | undefined;
      if (!fyStartRaw) return null;
      const boundary = new Date(fyStartRaw);
      const month = boundary.getUTCMonth();   // 0-based
      const day   = boundary.getUTCDate();

      // Earliest GL activity → the earliest fiscal year that could ever close.
      const { data: firstRows, error: gErr } = await client
        .from('general_ledger').select('date').eq('company_id', company_id)
        .order('date', { ascending: true }).limit(1);
      assertNoError(gErr, 'accounting.getNextCloseableFiscalYear:firstGL');
      const firstDate = firstRows?.[0]?.date as string | undefined;
      if (!firstDate) return null;   // no activity → nothing to close

      const fyOf = (isoDate: string): number => {
        const d = new Date(isoDate);
        const boundaryThisYear = Date.UTC(d.getUTCFullYear(), month, day);
        return d.getTime() >= boundaryThisYear ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
      };
      const fyEnd = (fy: number): string => {
        const end = new Date(Date.UTC(fy + 1, month, day));
        end.setUTCDate(end.getUTCDate() - 1);
        return end.toISOString().slice(0, 10);
      };

      // Which years are already closed (empty set if the table isn't applied yet).
      const { data: closesData, error: clErr } = await client
        .from('fiscal_year_closes').select('fiscal_year, status').eq('company_id', company_id);
      const closed = new Set<number>();
      if (clErr) {
        if (!isMissingRelation(clErr)) throw new SupabaseDataError(`accounting.getNextCloseableFiscalYear:closes: ${clErr.message}`);
      } else {
        for (const r of (closesData ?? [])) if (r.status === 'closed') closed.add(Number(r.fiscal_year));
      }

      const earliestFY = fyOf(firstDate);
      const today = new Date().toISOString().slice(0, 10);
      // Walk forward from the earliest active year; the first ended, un-closed
      // year is the next to close (its priors are already closed because we
      // skip closed years in order). Matches the RPC's sequential guard.
      for (let fy = earliestFY; fyEnd(fy) <= today; fy++) {
        if (!closed.has(fy)) return fy;
      }
      return null;   // every ended year already closed
    },

    async previewYearEndClose(company_id, fiscal_year): Promise<YearEndClosePreview> {
      const { data: company, error: cErr } = await client
        .from('companies').select('fiscal_year_start, period_lock_date').eq('id', company_id).maybeSingle();
      assertNoError(cErr, 'accounting.previewYearEndClose:company');
      const fyStartRaw = company?.fiscal_year_start as string | null | undefined;
      const currentLock = (company?.period_lock_date as string | null | undefined) ?? null;
      const boundary = new Date(fyStartRaw ?? `${fiscal_year}-01-01`);
      const month = boundary.getUTCMonth();
      const day   = boundary.getUTCDate();
      const fyStart = new Date(Date.UTC(fiscal_year, month, day)).toISOString().slice(0, 10);
      const fyEndDate = new Date(Date.UTC(fiscal_year + 1, month, day));
      fyEndDate.setUTCDate(fyEndDate.getUTCDate() - 1);
      const fyEnd = fyEndDate.toISOString().slice(0, 10);

      // Same aggregation as both the P&L report and the close RPC: income +
      // expense GL in the window, EXCLUDING prior year-end-close legs. Parity
      // by construction — the preview total equals the P&L net profit, and
      // the legs equal what close_fiscal_year() will post.
      const { data, error } = await client
        .from('general_ledger')
        .select('account_code, debit, credit, chart_of_accounts!inner(name, type), journal_entries(source_type)')
        .eq('company_id', company_id)
        .gte('date', fyStart)
        .lte('date', fyEnd);
      assertNoError(error, 'accounting.previewYearEndClose');

      const byCode: Record<string, { name: string; type: string; debit: number; credit: number }> = {};
      for (const row of data ?? []) {
        const je = row.journal_entries as unknown as { source_type: string } | null;
        if (je?.source_type === 'year_end_close') continue;
        const coa = row.chart_of_accounts as unknown as { name: string; type: string };
        if (!['income', 'expense'].includes(coa.type)) continue;
        if (!byCode[row.account_code]) byCode[row.account_code] = { name: coa.name, type: coa.type, debit: 0, credit: 0 };
        byCode[row.account_code].debit  += Number(row.debit);
        byCode[row.account_code].credit += Number(row.credit);
      }

      const round2 = (n: number) => roundMoneyPlain(n);
      const lines: YearEndCloseLine[] = [];
      let totalIncome = 0, totalExpenses = 0, incomeCount = 0, expenseCount = 0;
      for (const [code, v] of Object.entries(byCode)) {
        if (v.type === 'income') totalIncome  += (v.credit - v.debit);   // income normal = credit
        else                     totalExpenses += (v.debit - v.credit);   // expense normal = debit
        // Close leg zeroes the account by reversing its net balance.
        const dr = round2(Math.max(v.credit - v.debit, 0));   // clear a credit balance (income)
        const cr = round2(Math.max(v.debit - v.credit, 0));   // clear a debit balance (expense)
        if (dr === 0 && cr === 0) continue;                    // net-zero account → no leg
        if (v.type === 'income') incomeCount++; else expenseCount++;
        lines.push({ account_code: code, account_name: v.name, account_type: v.type, debit: dr, credit: cr });
      }
      totalIncome = round2(totalIncome);
      totalExpenses = round2(totalExpenses);
      const netIncome = round2(totalIncome - totalExpenses);

      // Retained Earnings (3100) — the receiving equity account.
      const { data: reAcct } = await client
        .from('chart_of_accounts').select('name').eq('company_id', company_id).eq('code', '3100').maybeSingle();
      const reName = reAcct?.name ?? null;

      const hasActivity = lines.length > 0;
      // RE leg: profit → credit RE; loss → debit RE; exactly zero → no leg.
      if (hasActivity && netIncome > 0) {
        lines.push({ account_code: '3100', account_name: reName ?? 'Retained Earnings', account_type: 'equity', debit: 0, credit: netIncome });
      } else if (hasActivity && netIncome < 0) {
        lines.push({ account_code: '3100', account_name: reName ?? 'Retained Earnings', account_type: 'equity', debit: round2(-netIncome), credit: 0 });
      }

      const periodLockAfter = currentLock && currentLock > fyEnd ? currentLock : fyEnd;

      return {
        fiscal_year,
        fiscal_year_start: fyStart,
        fiscal_year_end: fyEnd,
        total_income: totalIncome,
        total_expenses: totalExpenses,
        net_income: netIncome,
        income_account_count: incomeCount,
        expense_account_count: expenseCount,
        journal_line_count: hasActivity ? lines.length : 0,
        retained_earnings_code: '3100',
        retained_earnings_name: reName,
        period_lock_after: periodLockAfter,
        current_lock_date: currentLock,
        has_activity: hasActivity,
        lines,
      };
    },

    async closeFiscalYear(fiscal_year): Promise<YearEndCloseResult> {
      const { data, error } = await client.rpc('close_fiscal_year', { p_fiscal_year: fiscal_year });
      if (error) throw new SupabaseDataError(`accounting.closeFiscalYear: ${error.message}`);
      return data as unknown as YearEndCloseResult;
    },

    async reopenFiscalYear(fiscal_year): Promise<YearEndReopenResult> {
      const { data, error } = await client.rpc('reopen_fiscal_year', { p_fiscal_year: fiscal_year });
      if (error) throw new SupabaseDataError(`accounting.reopenFiscalYear: ${error.message}`);
      return data as unknown as YearEndReopenResult;
    },

    // ── AC-3: VAT/GST filing register ────────────────────────────────────
    async listTaxFilings(company_id): Promise<TaxFiling[]> {
      const { data, error } = await client
        .from('tax_filings')
        .select('*')
        .eq('company_id', company_id)
        .order('period_start', { ascending: false });
      if (error) {
        // phase57 not applied yet → no filings, not a crash.
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`accounting.listTaxFilings: ${error.message}`);
      }
      return (data ?? []) as unknown as TaxFiling[];
    },

    async fileTaxReturn(input: FileTaxReturnInput): Promise<TaxFileResult> {
      const { data, error } = await client.rpc('file_tax_return', {
        p_jurisdiction: input.jurisdiction,
        p_period_type: input.period_type,
        p_period_start: input.period_start,
        p_period_end: input.period_end,
        p_output_tax: input.output_tax,
        p_input_tax: input.input_tax,
        p_net_payable: input.net_payable,
        p_boxes: input.boxes as Json,
        p_reconciliation: input.reconciliation as Json,
        p_reference: input.reference ?? null,
      });
      if (error) throw new SupabaseDataError(`accounting.fileTaxReturn: ${error.message}`);
      return data as unknown as TaxFileResult;
    },

    async reopenTaxReturn(filing_id): Promise<TaxReopenResult> {
      const { data, error } = await client.rpc('reopen_tax_return', { p_filing_id: filing_id });
      if (error) throw new SupabaseDataError(`accounting.reopenTaxReturn: ${error.message}`);
      return data as unknown as TaxReopenResult;
    },
  };
}

// ── Phase 3: Chart of Accounts ────────────────────────────────────────
export function coaApi(ctx: AdapterContext): DataAdapter['coa'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<CoaRow[]> {
      const { data, error } = await client.from('chart_of_accounts').select('*').eq('company_id', company_id).order('code');
      assertNoError(error, 'coa.list');
      return data ?? [];
    },
    async create(row: CoaInsert): Promise<CoaRow> {
      const { data, error } = await client.from('chart_of_accounts').insert(row).select().single();
      assertNoError(error, 'coa.create');
      return data!;
    },
    // Phase 14.10 — edit CoA row. Client-side gating decides which
    // fields to send for system accounts; the DB itself accepts any
    // column so a future migration could harden if needed.
    async update(id, row): Promise<CoaRow> {
      const { data, error } = await client.from('chart_of_accounts').update(row).eq('id', id).select().single();
      assertNoError(error, 'coa.update');
      return data!;
    },
    // Phase 14.10 — soft-delete (is_active=false). Guards:
    //   - refuse if is_system=true
    //   - refuse if any general_ledger row references this account
    //     (we don't want orphaned history with no visible parent)
    async deactivate(id) {
      // Read the row first so we can guard system accounts.
      const { data: row, error: readErr } = await client
        .from('chart_of_accounts').select('id, is_system, code, name')
        .eq('id', id).single();
      assertNoError(readErr, 'coa.deactivate/read');
      if (row?.is_system) {
        throw new Error(`Cannot deactivate system account ${row.code} ${row.name} — it's used by built-in RPCs.`);
      }
      // Balance guard. History alone is no reason to refuse: the ledger
      // keeps every line forever, so "reverse the entries first" could
      // never succeed. What must not happen is hiding an account that
      // still carries money. Sum EVERY line (reversals included) — that is
      // the true balance however long a reversal chain is. Paged so the
      // PostgREST 1000-row cap can never truncate the sum.
      let net = 0;
      for (let from = 0; ; from += 1000) {
        const { data: page, error: glErr } = await client
          .from('general_ledger').select('debit, credit')
          .eq('account_id', id).order('id').range(from, from + 999);
        assertNoError(glErr, 'coa.deactivate/balance');
        for (const r of (page ?? []) as { debit: number | null; credit: number | null }[]) {
          net += Number(r.debit ?? 0) - Number(r.credit ?? 0);
        }
        if (!page || page.length < 1000) break;
      }
      if (Math.abs(net) > moneyEpsilon()) {
        throw new Error(
          `Cannot deactivate ${row?.code} ${row?.name} — it still has a balance of ${net.toFixed(moneyDp())}. ` +
          `Post an entry that brings it to zero first.`
        );
      }
      // A bank/cash account still pointing here would post to a hidden account.
      const { data: banks, error: bankErr } = await client
        .from('bank_accounts').select('name').eq('coa_account_id', id).eq('is_active', true);
      assertNoError(bankErr, 'coa.deactivate/banks');
      if (banks && banks.length > 0) {
        throw new Error(
          `Cannot deactivate ${row?.code} ${row?.name} — bank account "${banks.map((b) => b.name).join('", "')}" ` +
          `uses it. Delete or deactivate that bank account first (Banking → Bank Accounts).`
        );
      }
      const { error } = await client.from('chart_of_accounts').update({ is_active: false }).eq('id', id);
      assertNoError(error, 'coa.deactivate');
    },
    async activate(id) {
      const { error } = await client.from('chart_of_accounts').update({ is_active: true }).eq('id', id);
      assertNoError(error, 'coa.activate');
    },
    async createWithOptionalBank(input) {
      // Phase 14.14p — atomic CoA + bank insert. The RPC wraps both in one
      // transaction; if the bank insert fails, the CoA insert rolls back.
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('create_coa_with_optional_bank', {
        p_coa:  input.coa as unknown as Record<string, unknown>,
        p_bank: input.bank as unknown as Record<string, unknown> | null,
      });
      assertNoError(error as Error | null, 'coa.createWithOptionalBank');
      const out = data as { coa_id: string; bank_id: string | null };
      return { coa_id: out.coa_id, bank_id: out.bank_id ?? null };
    },
  };
}
