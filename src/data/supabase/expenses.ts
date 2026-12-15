/** Expenses. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DataAdapter, ExpenseConfirmResult, ExpenseItemRow, ExpenseRow } from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError, listAllRows } from './shared';

/**
 * True when the error is "this table/relation doesn't exist yet" — i.e. an
 * additive migration hasn't been hand-applied. Lets read paths degrade to an
 * empty result instead of white-screening a page whose backing table is
 * pending apply (e.g. AC-1.2's fiscal_year_closes before phase56). Postgres
 * reports 42P01; PostgREST reports PGRST205 ("... in the schema cache").
 */
/** A column the running database does not have yet (migration not applied). */
function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST200'
    || /column .* does not exist|could not find .* column|relationship/i.test(error.message || '');
}

// ── Phase 8: Expenses ─────────────────────────────────────────────────────
export function expensesApi(ctx: AdapterContext): DataAdapter['expenses'] {
  const { client, rpcAny } = ctx;
  return {
    async list(company_id, params) {
      return listAllRows<ExpenseRow>('expenses.list', () => {
        let q = client.from('expenses').select('*').eq('company_id', company_id);
        if (params?.status)    q = q.eq('status', params.status);
        if (params?.date_from) q = q.gte('date', params.date_from);
        if (params?.date_to)   q = q.lte('date', params.date_to);
        return q.order('date', { ascending: false });
      });
    },
    async getById(id) {
      const { data, error } = await client.from('expenses').select('*').eq('id', id).single();
      assertNoError(error, 'expenses.getById');
      return data as ExpenseRow;
    },
    async create(data) {
      const { data: row, error } = await client.from('expenses').insert(data).select().single();
      assertNoError(error, 'expenses.create');
      return row as ExpenseRow;
    },
    async update(id, data) {
      const { data: row, error } = await client.from('expenses').update(data).eq('id', id).select().single();
      assertNoError(error, 'expenses.update');
      return row as ExpenseRow;
    },
    async confirm(id) {
      const { data, error } = await client.rpc('confirm_expense', { p_expense_id: id });
      assertNoError(error, 'expenses.confirm');
      return data as unknown as ExpenseConfirmResult;
    },
    async void(id, reason) {
      const { error } = await client.rpc('void_expense', { p_expense_id: id, p_void_reason: reason ?? undefined });
      assertNoError(error, 'expenses.void');
      return;
    },
    async reopen(id) {
      const { error } = await rpcAny('reopen_expense', { p_expense_id: id });
      assertNoError(error as Error | null, 'expenses.reopen');
    },
    async getNextNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'EXP' });
      assertNoError(error, 'expenses.getNextNumber');
      return data as string;
    },
    // ── Phase 13.01 — multi-line item I/O ──
    async getItems(expense_id) {
      const raw = client as unknown as {
        from: (t: string) => { select: (c: string) => {
          eq: (col: string, val: string) => {
            order: (col: string) => Promise<{ data: unknown; error: unknown }>
          }
        } }
      };
      const { data, error } = await raw
        .from('expense_items')
        .select('*')
        .eq('expense_id', expense_id)
        .order('sort_order');
      assertNoError(error as Error | null, 'expenses.getItems');
      return (data ?? []) as ExpenseItemRow[];
    },
    async replaceItems(expense_id, items) {
      // Delete-then-insert. Single round trip each; the inner expense
      // total is already updated by the caller so the JE postings on
      // confirm read the correct sum.
      const raw = client as unknown as {
        from: (t: string) => {
          delete: () => { eq: (col: string, val: string) => Promise<{ error: unknown }> };
          insert: (rows: unknown[]) => Promise<{ error: unknown }>;
        };
      };
      const { error: delErr } = await raw.from('expense_items').delete().eq('expense_id', expense_id);
      assertNoError(delErr as Error | null, 'expenses.replaceItems/delete');
      if (items.length === 0) return;
      const rows = items.map((i, idx) => ({ ...i, expense_id, sort_order: idx }));
      const { error: insErr } = await raw.from('expense_items').insert(rows);
      assertNoError(insErr as Error | null, 'expenses.replaceItems/insert');
    },
    async saveWithItems({ id, header, items }) {
      // Phase 14.14q — atomic header + items via single RPC. If the items
      // re-insert fails, the header insert/update rolls back too.
      const { data, error } = await (
        client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
      )('save_expense_with_items', {
        p_id:     id,
        p_header: header as unknown as Record<string, unknown>,
        p_items:  items as unknown as Record<string, unknown>[],
      });
      assertNoError(error as Error | null, 'expenses.saveWithItems');
      return data as string;
    },
    // ── phase204 — related contact + charge to customer ──────────────────
    // Charged or not is derived from invoice_items.source_expense_item_id on
    // a live invoice; nothing is stored on the expense (Rule 1).
    async chargedOn(expense_item_ids) {
      const out: Record<string, { invoice_id: string; invoice_number: string }> = {};
      if (expense_item_ids.length === 0) return out;
      const db = client as unknown as SupabaseClient;
      const { data, error } = await db.from('invoice_items')
        .select('source_expense_item_id, invoice_id, invoices!inner(invoice_number, status)')
        .in('source_expense_item_id', expense_item_ids)
        .neq('invoices.status', 'void');
      if (error && isMissingColumn(error)) return out;   // phase204 not applied yet
      assertNoError(error, 'expenses.chargedOn');
      for (const r of (data ?? []) as unknown as { source_expense_item_id: string; invoice_id: string; invoices: { invoice_number: string } }[]) {
        out[r.source_expense_item_id] = { invoice_id: r.invoice_id, invoice_number: r.invoices.invoice_number };
      }
      return out;
    },
    async listChargeable(company_id, customer_id) {
      const db = client as unknown as SupabaseClient;
      const { data, error } = await db.from('expense_items')
        .select('id, expense_id, description, line_subtotal, chart_of_accounts(name), expenses!inner(company_id, expense_number, date, status)')
        .eq('expenses.company_id', company_id)
        .eq('expenses.status', 'confirmed')
        .eq('is_billable', true)
        .eq('customer_id', customer_id);
      assertNoError(error, 'expenses.listChargeable');
      type Row = { id: string; expense_id: string; description: string | null; line_subtotal: number;
        chart_of_accounts: { name: string } | null; expenses: { expense_number: string; date: string } };
      const rows = (data ?? []) as unknown as Row[];
      const charged = await this.chargedOn(rows.map(r => r.id));
      return rows.filter(r => !charged[r.id]).map(r => ({
        expense_item_id: r.id, expense_id: r.expense_id,
        expense_number: r.expenses.expense_number, date: r.expenses.date,
        description: r.description, account_name: r.chart_of_accounts?.name ?? null,
        line_subtotal: Number(r.line_subtotal) || 0,
      })).sort((a, b) => a.date.localeCompare(b.date));
    },
    async listRelated(company_id, contact_id) {
      const db = client as unknown as SupabaseClient;
      const cols = 'id, expense_number, date, status, description, total_amount, supplier_id, related_contact_id';
      const first = await db.from('expenses').select(cols)
        .eq('company_id', company_id)
        .or(`related_contact_id.eq.${contact_id},supplier_id.eq.${contact_id}`)
        .order('date', { ascending: false }).limit(200);
      let data: unknown = first.data;
      let error = first.error;
      if (error && isMissingColumn(error)) {
        // phase204 not applied yet: paid-to only.
        const second = await db.from('expenses').select('id, expense_number, date, status, description, total_amount, supplier_id')
          .eq('company_id', company_id).eq('supplier_id', contact_id)
          .order('date', { ascending: false }).limit(200);
        data = second.data; error = second.error;
      }
      assertNoError(error, 'expenses.listRelated');
      type Row = { id: string; expense_number: string; date: string; status: string; description: string | null;
        total_amount: number; supplier_id: string | null; related_contact_id?: string | null };
      const rows = (data ?? []) as unknown as Row[];
      if (rows.length === 0) return [];
      const { data: lines, error: lErr } = await db.from('expense_items')
        .select('id, expense_id, line_subtotal')
        .in('expense_id', rows.map(r => r.id))
        .eq('is_billable', true).eq('customer_id', contact_id);
      assertNoError(lErr, 'expenses.listRelated lines');
      const chargeLines = (lines ?? []) as { id: string; expense_id: string; line_subtotal: number }[];
      const charged = await this.chargedOn(chargeLines.map(l => l.id));
      return rows.map(r => {
        const mine = chargeLines.filter(l => l.expense_id === r.id);
        return {
          id: r.id, expense_number: r.expense_number, date: r.date, status: r.status,
          description: r.description, total_amount: Number(r.total_amount) || 0,
          link: r.related_contact_id === contact_id ? 'related' as const : 'supplier' as const,
          charge_amount: mine.reduce((s, l) => s + (Number(l.line_subtotal) || 0), 0),
          charged_on: [...new Set(mine.map(l => charged[l.id]?.invoice_number).filter((n): n is string => !!n))],
        };
      });
    },
    async byRelatedContact(company_id, from, to) {
      const db = client as unknown as SupabaseClient;
      const { data, error } = await db.from('expenses')
        .select('id, amount, related_contact_id, contacts:related_contact_id(name, type), expense_items(id, is_billable, customer_id, line_subtotal)')
        .eq('company_id', company_id).eq('status', 'confirmed')
        .not('related_contact_id', 'is', null)
        .gte('date', from).lte('date', to);
      if (error && isMissingColumn(error)) return [];   // phase204 not applied yet
      assertNoError(error, 'expenses.byRelatedContact');
      type Row = { id: string; amount: number; related_contact_id: string; contacts: { name: string; type: string } | null;
        expense_items: { id: string; is_billable: boolean; customer_id: string | null; line_subtotal: number }[] };
      const rows = (data ?? []) as unknown as Row[];
      const chargeLines = rows.flatMap(r => r.expense_items.filter(l => l.is_billable && l.customer_id === r.related_contact_id));
      const charged = await this.chargedOn(chargeLines.map(l => l.id));
      const by = new Map<string, import('../adapter').ExpensesByContactLine>();
      for (const r of rows) {
        const g = by.get(r.related_contact_id) ?? {
          contact_id: r.related_contact_id, contact_name: r.contacts?.name ?? '—', contact_type: r.contacts?.type ?? '',
          expense_count: 0, cost: 0, charged: 0, to_charge: 0,
        };
        g.expense_count += 1;
        g.cost += Number(r.amount) || 0;
        for (const l of r.expense_items) {
          if (!l.is_billable || l.customer_id !== r.related_contact_id) continue;
          if (charged[l.id]) g.charged += Number(l.line_subtotal) || 0;
          else g.to_charge += Number(l.line_subtotal) || 0;
        }
        by.set(r.related_contact_id, g);
      }
      return [...by.values()].sort((a, b) => b.cost - a.cost);
    },
    async categoryBreakdown(company_id) {
      // Phase 21b — spend by expense account for confirmed expenses only.
      // Inner-join filter on the parent expense (company + status); RLS also
      // scopes to the tenant.
      const raw = client as unknown as {
        from: (t: string) => { select: (c: string) => {
          eq: (col: string, val: string) => {
            eq: (col: string, val: string) => Promise<{ data: unknown; error: unknown }>
          }
        } }
      };
      const { data, error } = await raw
        .from('expense_items')
        .select('expense_account_id, line_subtotal, expenses!inner(company_id,status)')
        .eq('expenses.company_id', company_id)
        .eq('expenses.status', 'confirmed');
      assertNoError(error as Error | null, 'expenses.categoryBreakdown');
      const rows = (data ?? []) as Array<{ expense_account_id: string; line_subtotal: number }>;
      const map = new Map<string, number>();
      for (const r of rows) {
        if (!r.expense_account_id) continue;
        map.set(r.expense_account_id, (map.get(r.expense_account_id) ?? 0) + (Number(r.line_subtotal) || 0));
      }
      return [...map.entries()]
        .map(([account_id, amount]) => ({ account_id, amount }))
        .sort((a, b) => b.amount - a.amount);
    },
  };
}
