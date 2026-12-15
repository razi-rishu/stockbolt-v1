/** The Supabase client and shared reads, handed to every part of the adapter. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isCompanyReadOnly } from '@/lib/company-access';
import { fetchAllPages } from '@/lib/paging';
import type { Database } from '@/types/database';
import { EMPLOYEE_FILE_MAX_BYTES, EMPLOYEE_FILE_TYPES } from '../adapter';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

// phase151 — tables a read-only company may still write: team management,
// billing details, the user's own profile and their setup draft. Everything
// else is the company's books.
const WRITABLE_WHEN_READ_ONLY = new Set([
  'billing_addresses', 'profiles', 'company_invites', 'user_permission_overrides',
  'roles', 'role_permissions', 'setup_drafts',
]);

/**
 * phase151 — while the company is read-only, refuse direct table writes before
 * they leave the browser. The server refuses them too, but a refused UPDATE or
 * DELETE under row-level security matches zero rows WITHOUT an error, so the
 * screen would say "Saved" when nothing was saved. RPCs are left alone: they
 * raise on the server and the error is translated in SupabaseDataError.
 */
function guardReadOnlyWrites(c: SupabaseClient<Database>): SupabaseClient<Database> {
  const WRITES = new Set(['insert', 'update', 'upsert', 'delete']);
  return new Proxy(c, {
    get(target, prop, receiver) {
      if (prop === 'from') {
        return (table: string) => {
          const qb = (target.from as unknown as (t: string) => object)(table);
          if (WRITABLE_WHEN_READ_ONLY.has(table)) return qb;
          return new Proxy(qb, {
            get(t, p, r) {
              if (typeof p === 'string' && WRITES.has(p) && isCompanyReadOnly()) {
                return () => { throw new SupabaseDataError('subscription_read_only'); };
              }
              const v = Reflect.get(t, p, r);
              return typeof v === 'function' ? v.bind(t) : v;
            },
          });
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** A stock row as the reorder, slow-moving and aging reports read it. */
export type StockRow = { product_id: string; warehouse_id: string; running_qty: number; running_avg_cost: number | null; date: string; products: unknown; warehouses: unknown };

/** An invoice line as the sales reports read it. */
export type SalesLine = { product_id: string | null; quantity: number; unit_price: number; discount_percent: number | null;
  cost_at_sale: number | null; cost_total?: number | null; base_quantity?: number | null; products?: unknown };

/** A confirmed invoice or credit note as the sales reports read it. */
export type SalesDoc = {
  id: string; date: string; contact_id: string | null; salesperson_id?: string | null;
  total_amount: number | null; tax_amount: number | null; round_off_amount?: number | null;
  contacts?: { name: string } | null; salespeople?: unknown;
  invoice_items?: SalesLine[]; credit_note_items?: SalesLine[];
};

/**
 * The client and the helpers more than one part of the adapter needs. Made
 * once per adapter; each part takes from it what it uses.
 */
export function createAdapterContext(rawClient: SupabaseClient<Database>) {
  const client = guardReadOnlyWrites(rawClient);

  // phase154/155 — ', cost_total' and ', base_quantity' once the database has
  // them, '' before. Reports must not break if the website is published before
  // the migrations.
  let costColKnown: string | null = null;
  const getCostCol = async (): Promise<string> => {
    if (costColKnown !== null) return costColKnown;
    const probe = async (col: string) => (await (client.from('invoice_items') as unknown as {
      select: (c: string) => { limit: (n: number) => Promise<{ error: { code?: string } | null }> };
    }).select(col).limit(1)).error;
    const e155 = await probe('cost_total, base_quantity');
    if (!e155) return (costColKnown = ', cost_total, base_quantity');
    if (e155.code !== '42703' && e155.code !== 'PGRST204') return '';
    const e154 = await probe('cost_total');
    if (!e154) return (costColKnown = ', cost_total');
    if (e154.code === '42703' || e154.code === 'PGRST204') costColKnown = '';
    return '';
  };
  /** phase155 — ', base_quantity' for the note lines (added by the same migration). */
  const getBaseCol = async (): Promise<string> => ((await getCostCol()).includes('base_quantity') ? ', base_quantity' : '');
  // Call an RPC by name; each caller casts the result to its own row type.
  const rpcAny = (fn: string, args: Record<string, unknown>) =>
    (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(fn, args);
  // phase169 — the photo goes through hr_save_employee so HR officers (who
  // cannot update the employees table) can change it too. Before phase169
  // the function does not exist: update the row as before.
  const setEmployeePhoto = async (employee_id: string, path: string | null, ctx: string) => {
    const r = await rpcAny('hr_save_employee', { p_id: employee_id, p_fields: { photo_path: path } });
    if (!r.error) return;
    const msg = String((r.error as { message?: string }).message ?? '');
    if (!/hr_save_employee|PGRST202|schema cache/i.test(msg + String((r.error as { code?: string }).code ?? ''))) throw new SupabaseDataError(`${ctx}: ${msg}`);
    const { error } = await client.from('employees').update({ photo_path: path, updated_at: new Date().toISOString() }).eq('id', employee_id);
    assertNoError(error, ctx);
  };
  // A table picked at run time, for selects whose columns are built as text.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rest = (table: string) => (client as any).from(table);
  /** A line's amount before VAT, line price less its discount. */
  const lineNet = (l: SalesLine) => Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount_percent ?? 0) / 100);
  /** Amount before VAT, as posted to revenue: total − VAT − round-off (phase38). */
  const docNet = (d: { total_amount: number | null; tax_amount: number | null; round_off_amount?: number | null }) =>
    Number(d.total_amount ?? 0) - Number(d.tax_amount ?? 0) - Number(d.round_off_amount ?? 0);
  /** RPT-02 — confirmed invoices of the period, opening balances left out. */
  const salesDocs = async (company_id: string, from: string, to: string): Promise<SalesDoc[]> => {
    const costCol = await getCostCol();
    return fetchAllPages<SalesDoc>('sales report invoices', (f, t) => rest('invoices')
      .select(`id, date, contact_id, salesperson_id, total_amount, tax_amount, round_off_amount, contacts(name), salespeople(name, commission_pct), invoice_items(quantity, cost_at_sale${costCol})`)
      .eq('company_id', company_id).eq('status', 'confirmed').eq('is_opening', false)
      .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError);
  };
  /** RPT-03 — confirmed credit notes of the period, with the cost they took back. */
  const returnDocs = async (company_id: string, from: string, to: string): Promise<SalesDoc[]> => {
    const baseCol = await getBaseCol();
    return fetchAllPages<SalesDoc>('sales report credit notes', (f, t) => rest('credit_notes')
      .select(`id, date, contact_id, salesperson_id, total_amount, tax_amount, round_off_amount, contacts!credit_notes_contact_id_fkey(name), salespeople(name, commission_pct), credit_note_items(quantity, cost_at_sale${baseCol})`)
      .eq('company_id', company_id).eq('status', 'confirmed')
      .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError);
  };
  /** RPT-03 — credit note lines of the period, for the product / brand / vehicle reports. */
  const returnLines = async (company_id: string, from: string, to: string, productCols: string): Promise<SalesLine[]> => {
    const baseCol = await getBaseCol();
    return fetchAllPages<SalesLine>('sales report credit note lines', (f, t) => rest('credit_note_items')
      .select(`product_id, quantity, unit_price, discount_percent, cost_at_sale${baseCol}${productCols}, credit_notes!inner(company_id, status, date)`)
      .eq('credit_notes.company_id', company_id).eq('credit_notes.status', 'confirmed')
      .gte('credit_notes.date', from).lte('credit_notes.date', to)
      .order('id').range(f, t), assertNoError);
  };
  // phase114 — TDS withheld per bill. A posted deduction settles part of the
  // bill (Dr 2100) exactly like a payment; a reversed one never counts. The
  // same rule as verify_invariants B2 and record_tds_deduction's ceiling.
  const tdsWithheldByBill = async (company_id: string, bill_ids?: string[]): Promise<Record<string, number>> => {
    if (bill_ids && bill_ids.length === 0) return {};
    let q = client.from('tds_deductions')
      .select('vendor_bill_id, amount').eq('company_id', company_id).eq('status', 'posted');
    if (bill_ids) q = q.in('vendor_bill_id', bill_ids);
    const { data, error } = await q;
    if (error) {
      if (isMissingRelation(error)) return {};
      throw new SupabaseDataError(`tds.withheldByBill: ${error.message}`);
    }
    const map: Record<string, number> = {};
    for (const r of (data ?? []) as { vendor_bill_id: string; amount: number }[]) {
      map[r.vendor_bill_id] = (map[r.vendor_bill_id] ?? 0) + Number(r.amount);
    }
    return map;
  };
  /**
   * phase213 (RPT-06) — per customer / supplier, what cheques recorded on
   * their own (not through a receipt or payment) took off 1200 or 2100: money
   * paid on account, like an advance. The net of the cheque journals' own
   * lines, so a cancelled cheque comes to nothing. Same rule as B1 / B2.
   */
  const chequesOnAccount = async (company_id: string, as_of_date: string, side: 'customer' | 'supplier'): Promise<Record<string, number>> => {
    const cheques = await fetchAllPages<{ id: string }>('chequesOnAccount cheques', (f, t) => rest('pdc_cheques')
      .select('id').eq('company_id', company_id).eq('type', side === 'customer' ? 'received' : 'issued')
      .is('linked_payment_id', null).order('id').range(f, t), assertNoError);
    if (cheques.length === 0) return {};
    const ids = new Set(cheques.map((c) => c.id));
    type Line = { contact_id: string | null; debit: number; credit: number; journal_entries: { source_id: string | null } | null };
    const lines = await fetchAllPages<Line>('chequesOnAccount lines', (f, t) => rest('general_ledger')
      .select('contact_id, debit, credit, journal_entries!inner(source_type, source_id)')
      .eq('company_id', company_id).eq('account_code', side === 'customer' ? '1200' : '2100')
      .like('journal_entries.source_type', 'pdc_%').lte('date', as_of_date)
      .order('id').range(f, t), assertNoError);
    const out: Record<string, number> = {};
    for (const l of lines) {
      if (!l.contact_id || !l.journal_entries?.source_id || !ids.has(l.journal_entries.source_id)) continue;
      const amt = side === 'customer' ? Number(l.credit) - Number(l.debit) : Number(l.debit) - Number(l.credit);
      out[l.contact_id] = (out[l.contact_id] ?? 0) + amt;
    }
    return out;
  };
  /** phase163 — upload a photo or document to the private employee bucket. */
  const uploadEmployeeFile = async (company_id: string, employee_id: string, file: File, kind: 'photo' | 'doc' | 'leave'): Promise<string> => {
    const mime = file.type;
    if (!(EMPLOYEE_FILE_TYPES as readonly string[]).includes(mime) || (kind === 'photo' && mime === 'application/pdf'))
      throw new SupabaseDataError('employee_file_type');
    if (file.size > EMPLOYEE_FILE_MAX_BYTES) throw new SupabaseDataError('employee_file_size');
    const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const path = `${company_id}/${employee_id}/${kind}-${crypto.randomUUID()}.${ext}`;
    const up = await client.storage.from('employee-files').upload(path, file, { contentType: mime, upsert: false });
    if (up.error) throw new SupabaseDataError(`employees.upload: ${up.error.message}`);
    return path;
  };
  return {
    client, getCostCol, getBaseCol, rpcAny, setEmployeePhoto, rest, lineNet, docNet, salesDocs, returnDocs, returnLines, tdsWithheldByBill, chequesOnAccount, uploadEmployeeFile,
  };
}
export type AdapterContext = ReturnType<typeof createAdapterContext>;
