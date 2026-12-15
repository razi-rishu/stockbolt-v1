/** Tax rates and India TDS. */
import type {
  DataAdapter, RecordTdsInput, RecordTdsResult, ReverseTdsResult, TaxRateRow, TdsDeductionRow,
  TdsSectionInsert, TdsSectionRow, TdsSectionUpdate,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

// ── Phase 4: Tax Rates ────────────────────────────────────────────────
export function taxRatesApi(ctx: AdapterContext): DataAdapter['taxRates'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<TaxRateRow[]> {
      const { data, error } = await client.from('tax_rates').select('*')
        .eq('company_id', company_id).eq('is_active', true).order('name');
      assertNoError(error, 'taxRates.list');
      return data ?? [];
    },
    async listAll(company_id): Promise<TaxRateRow[]> {
      const { data, error } = await client.from('tax_rates').select('*')
        .eq('company_id', company_id).order('name');
      assertNoError(error, 'taxRates.listAll');
      return data ?? [];
    },
    async create(row): Promise<TaxRateRow> {
      const { data, error } = await client.from('tax_rates').insert(row).select().single();
      assertNoError(error, 'taxRates.create');
      return data!;
    },
    async update(id, patch): Promise<void> {
      const { error } = await client.from('tax_rates').update(patch).eq('id', id);
      assertNoError(error, 'taxRates.update');
    },
    async seedDefaults(company_id): Promise<void> {
      const DEFAULTS = [
        { name: 'VAT 5%',          tax_type: 'standard',  rate: 5.00,  is_active: true },
        { name: 'Zero-rated (0%)', tax_type: 'zero_rated', rate: 0.00, is_active: true },
        { name: 'Exempt',          tax_type: 'exempt',     rate: 0.00, is_active: true },
      ];
      // Check which tax_types already exist for this company
      const { data: existing } = await client.from('tax_rates').select('tax_type')
        .eq('company_id', company_id);
      const existingTypes = new Set((existing ?? []).map(r => r.tax_type));
      const toInsert = DEFAULTS.filter(d => !existingTypes.has(d.tax_type))
        .map(d => ({ ...d, company_id }));
      if (toInsert.length === 0) return;
      const { error } = await client.from('tax_rates').insert(toInsert);
      assertNoError(error, 'taxRates.seedDefaults');
    },
  };
}

// ── AC-7A: India TDS (withholding) ────────────────────────────────────
// Section master CRUD via RLS (accounting.write); deductions post through
// SECURITY DEFINER RPCs. Reads degrade gracefully until phase62 is applied.
export function tdsApi(ctx: AdapterContext): DataAdapter['tds'] {
  const { client, tdsWithheldByBill } = ctx;
  return {
    async listSections(company_id): Promise<TdsSectionRow[]> {
      const { data, error } = await client
        .from('tds_sections')
        .select('*')
        .eq('company_id', company_id)
        .order('code', { ascending: true });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`tds.listSections: ${error.message}`);
      }
      return (data ?? []) as unknown as TdsSectionRow[];
    },

    async createSection(company_id, row: TdsSectionInsert): Promise<TdsSectionRow> {
      const { data, error } = await client
        .from('tds_sections')
        .insert({ company_id, ...row })
        .select().single();
      assertNoError(error, 'tds.createSection');
      return data as unknown as TdsSectionRow;
    },

    async updateSection(id, row: TdsSectionUpdate): Promise<void> {
      const { error } = await client.from('tds_sections').update(row).eq('id', id);
      assertNoError(error, 'tds.updateSection');
    },

    async removeSection(id): Promise<void> {
      const { error } = await client.from('tds_sections').delete().eq('id', id);
      assertNoError(error, 'tds.removeSection');
    },

    async listDeductions(company_id, from, to): Promise<TdsDeductionRow[]> {
      // `as any` — a reassigned PostgREST builder collapses its generics.
      let q = client.from('tds_deductions')
        .select('*').eq('company_id', company_id);
      if (from) q = q.gte('deduction_date', from);
      if (to)   q = q.lte('deduction_date', to);
      const { data, error } = await q.order('deduction_date', { ascending: false });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`tds.listDeductions: ${error.message}`);
      }
      return (data ?? []) as unknown as TdsDeductionRow[];
    },

    async listDeductionsForBill(vendor_bill_id): Promise<TdsDeductionRow[]> {
      const { data, error } = await client
        .from('tds_deductions')
        .select('*')
        .eq('vendor_bill_id', vendor_bill_id)
        .order('deduction_date', { ascending: true });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`tds.listDeductionsForBill: ${error.message}`);
      }
      return (data ?? []) as unknown as TdsDeductionRow[];
    },

    async getWithheldMap(company_id): Promise<Record<string, number>> {
      return tdsWithheldByBill(company_id);
    },

    async ytdBaseForContact(company_id, contact_id, from, to): Promise<number> {
      const { data, error } = await client.from('tds_deductions')
        .select('base_amount')
        .eq('company_id', company_id).eq('contact_id', contact_id).eq('status', 'posted')
        .gte('deduction_date', from).lte('deduction_date', to);
      if (error) {
        if (isMissingRelation(error)) return 0;
        throw new SupabaseDataError(`tds.ytdBaseForContact: ${error.message}`);
      }
      return (data ?? []).reduce((s, r) => s + Number(r.base_amount), 0);
    },

    async record(input: RecordTdsInput): Promise<RecordTdsResult> {
      const { data, error } = await client.rpc('record_tds_deduction', {
        p_vendor_bill_id: input.vendor_bill_id,
        p_section_code: input.section_code,
        p_base_amount: input.base_amount,
        p_rate: input.rate,
        p_deduction_date: input.deduction_date,
        p_rate_reason: input.rate_reason ?? 'section',
      });
      if (error) throw new SupabaseDataError(`tds.record: ${error.message}`);
      return data as unknown as RecordTdsResult;
    },

    async reverse(deduction_id): Promise<ReverseTdsResult> {
      const { data, error } = await client.rpc('reverse_tds_deduction', {
        p_deduction_id: deduction_id,
      });
      if (error) throw new SupabaseDataError(`tds.reverse: ${error.message}`);
      return data as unknown as ReverseTdsResult;
    },
  };
}
