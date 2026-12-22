/** Customers, suppliers, salespeople and projects. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllPages } from '@/lib/paging';
import type { Database } from '@/types/database';
import type {
  ContactInsert, ContactRow, ContactUpdate, CustomerCreditStatus, DataAdapter, ProjectDocumentRow, ProjectInsert,
  ProjectRow, ProjectUpdate,
} from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError, listAllRows } from './shared';

export function contactsApi(ctx: AdapterContext): DataAdapter['contacts'] {
  const { client } = ctx;
  return {
    async listIdentities(company_id): Promise<import('../adapter').ContactIdentityRow[]> {
      // Narrow projection, no type filter - a customer sharing a supplier's
      // number is exactly the collision worth catching.
      return listAllRows<import('../adapter').ContactIdentityRow>('contacts.listIdentities', () => client
        .from('contacts')
        .select('id, name, phone, mobile, email, tax_id')
        .eq('company_id', company_id));
    },
    async list(company_id, type = null): Promise<ContactRow[]> {
      // A 'both' contact is a customer AND a supplier, so it belongs in either
      // list; 'both' or no type means every contact. Until 2026-12-03 this was
      // eq('type', type): customer pickers hid 'both' contacts, and the header
      // search, contact export and opening-balance import (which pass 'both'
      // meaning "all") saw ONLY 'both' contacts.
      const types = type === 'customer' ? ['customer', 'both']
                  : type === 'supplier' ? ['supplier', 'both']
                  : null;
      return listAllRows<ContactRow>('contacts.list', () => {
        const q = client.from('contacts').select('*').eq('company_id', company_id);
        return (types ? q.in('type', types) : q).order('name');
      });
    },
    async getById(id): Promise<ContactRow | null> {
      const { data, error } = await client.from('contacts').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'contacts.getById');
      return data;
    },
    async create(row: ContactInsert): Promise<ContactRow> {
      // country_code/region_id/area_id exist in the DB (Phase 16) but may not
      // be in the generated Insert type yet — cast through the row shape.
      const { data, error } = await client.from('contacts').insert(row as Database['public']['Tables']['contacts']['Insert']).select().single();
      assertNoError(error, 'contacts.create');
      return data!;
    },
    async update(id, row: ContactUpdate) {
      const { error } = await client.from('contacts').update(row as Database['public']['Tables']['contacts']['Update']).eq('id', id);
      assertNoError(error, 'contacts.update');
    },
    async remove(id) {
      const { error } = await client.from('contacts').delete().eq('id', id);
      assertNoError(error, 'contacts.remove');
    },
    async smartSearch(input): Promise<import('../adapter').ContactSearchRow[]> {
      // Calls Phase 12.18 search_contacts RPC.
      type Row = import('../adapter').ContactSearchRow;
      const limit = input.limit ?? 20;
      const call = async (p_type: string | null): Promise<Row[]> => {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('search_contacts', {
            p_company_id: input.company_id,
            p_q:          input.q ?? null,
            p_type,
            p_limit:      limit,
          });
        assertNoError(error as Error | null, 'contacts.smartSearch');
        return (data as Row[]) ?? [];
      };
      if (!input.type) return call(null);
      // The RPC matches type exactly, so a customer picker never offered a
      // 'both' contact (one who is a customer AND a supplier). Ask for both
      // kinds and merge by the RPC's own rank (2026-12-03, no DB change).
      const [own, both] = await Promise.all([call(input.type), call('both')]);
      return [...own, ...both]
        .sort((x, y) => (y.match_rank - x.match_rank) || x.name.localeCompare(y.name))
        .slice(0, limit);
    },
    async getCreditStatus(contact_id, except_invoice_id) {
      const { data, error } = await client.rpc('customer_credit_status', {
        p_contact_id: contact_id, ...(except_invoice_id ? { p_except_invoice_id: except_invoice_id } : {}),
      });
      assertNoError(error, 'contacts.getCreditStatus');
      const row = data as unknown as CustomerCreditStatus | null;
      return row && { ...row, credit_limit: Number(row.credit_limit), owed: Number(row.owed) };
    },
    async getAdvanceBalance(company_id, contact_id, account_code = '2400'): Promise<number> {
      // Phase 12.24 — sum of (credit - debit) on the contact-advance
      // GL account for this contact. Positive = customer has paid in
      // advance / overpaid (we owe them); zero = no credit on file.
      // Works for both customer (2400) and supplier (1400) sides.
      // Paged: this balance is the CEILING on a refund, so a truncated sum
      // would understate what a customer is owed and hide the banner that
      // offers it back. The database enforces the real ceiling, but a short
      // read here would silently refuse money that is genuinely theirs.
      const data = await fetchAllPages<{ debit: number; credit: number }>(
        'contacts.getAdvanceBalance',
        (f, t) => client
          .from('general_ledger')
          .select('debit, credit')
          .eq('company_id',  company_id)
          .eq('contact_id',  contact_id)
          .eq('account_code', account_code)
          .range(f, t),
        assertNoError,
      );
      let credit = 0, debit = 0;
      for (const r of data) {
        credit += Number(r.credit ?? 0);
        debit  += Number(r.debit  ?? 0);
      }
      // For 2400 (liability) the natural balance is CR > DR. We return
      // (credit - debit) so a positive number means "customer has credit".
      // For 1400 (asset) the natural balance is DR > CR, so we flip the
      // sign — positive still means "supplier holds OUR money".
      // P4 — 2100 flips for the same reason 1400 does. AP is a liability, so
      // its natural balance is CR > DR (we owe them). A DEBIT balance means
      // the opposite: they owe US, typically a debit note against a bill that
      // was already paid. Flipping keeps one meaning across every account
      // this helper serves — positive always means "they hold our money".
      if (account_code === '1400' || account_code === '2100') return debit - credit;
      return credit - debit;
    },
  };
}

// ── Phase 2: Contacts ──────────────────────────────────────────────────
// ── Geography (Phase 16) ──
export function geographyApi(ctx: AdapterContext): DataAdapter['geography'] {
  const { client } = ctx;
  const db = client as unknown as SupabaseClient;
  type Region = import('../adapter').GeographicRegion;
  return {
    async listRegions(company_id: string, country_code: string): Promise<Region[]> {
      const { data, error } = await db.from('geographic_regions')
        .select('*')
        .eq('country_code', country_code)
        .eq('is_active', true)
        .or(`company_id.is.null,company_id.eq.${company_id}`)
        .order('region_name', { ascending: true });
      assertNoError(error, 'geography.listRegions');
      return (data ?? []) as Region[];
    },
    async createRegion(company_id: string, input): Promise<Region> {
      const { data, error } = await db.from('geographic_regions')
        .insert({
          company_id,
          country_code: input.country_code,
          region_name:  input.region_name,
          region_type:  input.region_type ?? 'region',
          is_system:    false,
        })
        .select('*').single();
      assertNoError(error, 'geography.createRegion');
      return data as Region;
    },
    async listAreas(company_id, region_id) {
      const { data, error } = await db.from('geographic_areas')
        .select('*')
        .eq('region_id', region_id)
        .eq('is_active', true)
        .or(`company_id.is.null,company_id.eq.${company_id}`)
        .order('area_name', { ascending: true });
      assertNoError(error, 'geography.listAreas');
      return (data ?? []) as import('../adapter').GeographicArea[];
    },
    async createArea(company_id, input) {
      const { data, error } = await db.from('geographic_areas')
        .insert({ company_id, region_id: input.region_id, area_name: input.area_name, is_system: false })
        .select('*').single();
      assertNoError(error, 'geography.createArea');
      return data as import('../adapter').GeographicArea;
    },
    async contactPlaces(company_id) {
      type Row = { id: string; name: string; country_code: string | null; address_country: string | null; address_city: string | null;
        region_id: string | null; area_id: string | null; geographic_regions: { region_name: string } | null; geographic_areas: { area_name: string } | null };
      const rows = await listAllRows<Row>('geography.contactPlaces', () => db.from('contacts')
        .select('id, name, country_code, address_country, address_city, region_id, area_id, geographic_regions(region_name), geographic_areas(area_name)')
        .eq('company_id', company_id) as never);
      return rows.map((r) => ({
        id: r.id, name: r.name,
        // Older contacts kept the country only as text ('AE' or 'United Arab Emirates').
        country_code: r.country_code || (r.address_country && r.address_country.length === 2 ? r.address_country.toUpperCase() : null),
        address_city: r.address_city, region_id: r.region_id, region_name: r.geographic_regions?.region_name ?? null,
        area_id: r.area_id, area_name: r.geographic_areas?.area_name ?? null,
      }));
    },
  };
}

// ── Exchange rates (Phase 17) ──
export function exchangeRatesApi(ctx: AdapterContext): DataAdapter['exchangeRates'] {
  const { client } = ctx;
  const db = client as unknown as SupabaseClient;
  type Rate = import('../adapter').ExchangeRate;
  return {
    async list(company_id: string): Promise<Rate[]> {
      const { data, error } = await db.from('exchange_rates')
        .select('*').eq('company_id', company_id)
        .order('effective_date', { ascending: false });
      assertNoError(error, 'exchangeRates.list');
      return (data ?? []) as Rate[];
    },
    async upsert(company_id: string, input): Promise<Rate> {
      const { data, error } = await db.from('exchange_rates')
        .upsert({ company_id, ...input }, { onConflict: 'company_id,from_currency,to_currency,effective_date' })
        .select('*').single();
      assertNoError(error, 'exchangeRates.upsert');
      return data as Rate;
    },
    async remove(id: string): Promise<void> {
      const { error } = await db.from('exchange_rates').delete().eq('id', id);
      assertNoError(error, 'exchangeRates.remove');
    },
    async getRate(company_id: string, from: string, to: string, onDate: string): Promise<number> {
      if (from === to) return 1;
      const { data } = await db.from('exchange_rates')
        .select('exchange_rate')
        .eq('company_id', company_id).eq('from_currency', from).eq('to_currency', to)
        .lte('effective_date', onDate)
        .order('effective_date', { ascending: false }).limit(1).maybeSingle();
      return data?.exchange_rate ? Number(data.exchange_rate) : 1;
    },
  };
}

// ── Phase 12.16: Salespeople master ───────────────────────────────────
export function salespeopleApi(ctx: AdapterContext): DataAdapter['salespeople'] {
  const { client } = ctx;
  return {
    async list(company_id, opts) {
      const c = client as unknown as {
        from: (t: string) => {
          select: (cols: string) => {
            eq: (k: string, v: unknown) => {
              eq: (k: string, v: unknown) => { order: (col: string) => Promise<{ data: unknown; error: unknown }> };
              order: (col: string) => Promise<{ data: unknown; error: unknown }>;
            };
          };
        };
      };
      const base = c.from('salespeople').select('*').eq('company_id', company_id);
      const q = opts?.include_inactive ? base : base.eq('is_active', true);
      const { data, error } = await q.order('name');
      assertNoError(error as Error | null, 'salespeople.list');
      return (data as import('../adapter').SalespersonRow[]) ?? [];
    },
    async getById(id) {
      const { data, error } = await (client.from as unknown as (t: string) => { select: (c: string) => { eq: (k: string, v: unknown) => { single: () => Promise<{ data: unknown; error: { code?: string } | null }> } } })('salespeople')
        .select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error as Error | null, 'salespeople.getById');
      return data as import('../adapter').SalespersonRow;
    },
    async create(row) {
      const { data, error } = await (client.from as unknown as (t: string) => { insert: (r: unknown) => { select: () => { single: () => Promise<{ data: unknown; error: unknown }> } } })('salespeople')
        .insert(row).select().single();
      assertNoError(error as Error | null, 'salespeople.create');
      return data as import('../adapter').SalespersonRow;
    },
    async update(id, row) {
      const { error } = await (client.from as unknown as (t: string) => { update: (r: unknown) => { eq: (k: string, v: unknown) => Promise<{ error: unknown }> } })('salespeople')
        .update(row).eq('id', id);
      assertNoError(error as Error | null, 'salespeople.update');
    },
    async deactivate(id) {
      const { error } = await (client.from as unknown as (t: string) => { update: (r: unknown) => { eq: (k: string, v: unknown) => Promise<{ error: unknown }> } })('salespeople')
        .update({ is_active: false }).eq('id', id);
      assertNoError(error as Error | null, 'salespeople.deactivate');
    },
    async activate(id) {
      const { error } = await (client.from as unknown as (t: string) => { update: (r: unknown) => { eq: (k: string, v: unknown) => Promise<{ error: unknown }> } })('salespeople')
        .update({ is_active: true }).eq('id', id);
      assertNoError(error as Error | null, 'salespeople.activate');
    },
  };
}

export function projectsApi(ctx: AdapterContext): DataAdapter['projects'] {
  const { client } = ctx;
  return {
    // RLS scopes by company; the explicit eq states the intent and lets the
    // (company_id, status) index be used.
    async list(company_id): Promise<ProjectRow[]> {
      const { data, error } = await client.from('projects').select('*')
        .eq('company_id', company_id).order('created_at', { ascending: false });
      assertNoError(error, 'projects.list');
      return (data ?? []) as ProjectRow[];
    },
    async getById(id): Promise<ProjectRow | null> {
      const { data, error } = await client.from('projects')
        .select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'projects.getById');
      return (data ?? null) as ProjectRow | null;
    },
    // The four tables that carry project_id (phase104). Each read uses the
    // partial project_id index; the explicit company_id states the intent
    // (RLS enforces it). Totals here are for display only — the project's
    // revenue and cost come from the ledger.
    async listDocuments(company_id, project_id): Promise<ProjectDocumentRow[]> {
      const sel = (table: string, cols: string) => (client as unknown as SupabaseClient).from(table).select(cols)
        .eq('company_id', company_id).eq('project_id', project_id);
      const [q, inv, bill, exp] = await Promise.all([
        sel('sales_quotes', 'id, quote_number, date, contact_id, status, currency, total_amount'),
        sel('invoices', 'id, invoice_number, date, contact_id, status, currency, total_amount'),
        sel('vendor_bills', 'id, bill_number, date, supplier_id, status, currency, total_amount'),
        sel('expenses', 'id, expense_number, date, supplier_id, status, total_amount'),
      ]);
      assertNoError(q.error, 'projects.listDocuments.quotes');
      assertNoError(inv.error, 'projects.listDocuments.invoices');
      assertNoError(bill.error, 'projects.listDocuments.bills');
      assertNoError(exp.error, 'projects.listDocuments.expenses');
      type Raw = Record<string, unknown>;
      const map = (rows: unknown, kind: ProjectDocumentRow['kind'], numKey: string, contactKey: string) =>
        ((rows ?? []) as Raw[]).map((r): ProjectDocumentRow => ({
          kind, id: r.id as string, number: (r[numKey] as string) ?? '', date: r.date as string,
          contact_id: (r[contactKey] as string | null) ?? null, status: r.status as string,
          currency: (r.currency as string | undefined) ?? null, total_amount: Number(r.total_amount ?? 0),
        }));
      return [
        ...map(q.data, 'quote', 'quote_number', 'contact_id'),
        ...map(inv.data, 'invoice', 'invoice_number', 'contact_id'),
        ...map(bill.data, 'vendor_bill', 'bill_number', 'supplier_id'),
        ...map(exp.data, 'expense', 'expense_number', 'supplier_id'),
      ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    },
    async create(row: ProjectInsert): Promise<ProjectRow> {
      const { data, error } = await client.from('projects')
        .insert(row).select().single();
      assertNoError(error, 'projects.create');
      return data! as ProjectRow;
    },
    async update(id, row: ProjectUpdate) {
      const { error } = await client.from('projects').update(row).eq('id', id);
      assertNoError(error, 'projects.update');
    },
    async remove(id) {
      const { error } = await client.from('projects').delete().eq('id', id);
      assertNoError(error, 'projects.remove');
    },
  };
}
