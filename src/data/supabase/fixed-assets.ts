/** Fixed assets and amortization. */
import type { Database } from '@/types/database';
import type {
  AmortizationEntryRow, AmortizationScheduleInsert, AmortizationScheduleRow,
  AmortizationScheduleUpdate, CancelAmortizationResult, DataAdapter, DepreciationEntryRow,
  DisposeAssetInput, DisposeAssetResult, FixedAssetInsert, FixedAssetRow, FixedAssetUpdate,
  ReverseAmortizationResult, ReverseDepreciationResult, RunAmortizationResult,
  RunDepreciationResult,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

// ── AC-5A: Fixed assets + depreciation ────────────────────────────────
// Register CRUD via RLS (accounting.write); posting via SECURITY DEFINER
// RPCs. Reads degrade gracefully until phase60 is applied.
export function fixedAssetsApi(ctx: AdapterContext): DataAdapter['fixedAssets'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<FixedAssetRow[]> {
      const { data, error } = await client
        .from('fixed_assets')
        .select('*')
        .eq('company_id', company_id)
        .order('acquisition_date', { ascending: false });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`fixedAssets.list: ${error.message}`);
      }
      return (data ?? []) as unknown as FixedAssetRow[];
    },

    async getById(id): Promise<FixedAssetRow | null> {
      const { data, error } = await client.from('fixed_assets').select('*').eq('id', id).maybeSingle();
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`fixedAssets.getById: ${error.message}`);
      }
      return (data ?? null) as unknown as FixedAssetRow | null;
    },

    async create(company_id, row: FixedAssetInsert): Promise<FixedAssetRow> {
      const { data, error } = await client
        .from('fixed_assets')
        .insert({ company_id, ...row })
        .select().single();
      assertNoError(error, 'fixedAssets.create');
      return data as unknown as FixedAssetRow;
    },

    async update(id, row: FixedAssetUpdate): Promise<void> {
      const { error } = await client.from('fixed_assets').update(row).eq('id', id);
      assertNoError(error, 'fixedAssets.update');
    },

    async remove(id): Promise<void> {
      const { error } = await client.from('fixed_assets').delete().eq('id', id);
      assertNoError(error, 'fixedAssets.remove');
    },

    async listEntries(asset_id): Promise<DepreciationEntryRow[]> {
      const { data, error } = await client
        .from('depreciation_entries')
        .select('*')
        .eq('asset_id', asset_id)
        .order('period_end', { ascending: true });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`fixedAssets.listEntries: ${error.message}`);
      }
      return (data ?? []) as unknown as DepreciationEntryRow[];
    },

    async listEntriesForPeriod(company_id, from, to): Promise<DepreciationEntryRow[]> {
      const { data, error } = await client
        .from('depreciation_entries')
        .select('*')
        .eq('company_id', company_id)
        .gte('period_end', from)
        .lte('period_end', to)
        .order('period_end', { ascending: true });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`fixedAssets.listEntriesForPeriod: ${error.message}`);
      }
      return (data ?? []) as unknown as DepreciationEntryRow[];
    },

    // ── phase126 — fixed asset purchase ──────────────────────────────────
    async listPurchases(company_id) {
      const { data, error } = await client.from('fixed_asset_purchases')
        .select('*').eq('company_id', company_id).order('created_at', { ascending: false });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`fixedAssets.listPurchases: ${error.message}`);
      }
      return (data ?? []) as unknown as import('../adapter').FixedAssetPurchaseRow[];
    },

    async getPurchase(id) {
      const { data, error } = await client.from('fixed_asset_purchases').select('*').eq('id', id).maybeSingle();
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`fixedAssets.getPurchase: ${error.message}`);
      }
      return (data ?? null) as unknown as import('../adapter').FixedAssetPurchaseRow | null;
    },

    async createPurchase(row) {
      const { data, error } = await client.from('fixed_asset_purchases').insert(row as unknown as Database['public']['Tables']['fixed_asset_purchases']['Insert']).select().single();
      assertNoError(error, 'fixedAssets.createPurchase');
      return data as unknown as import('../adapter').FixedAssetPurchaseRow;
    },

    async updatePurchase(id, patch) {
      const { error } = await client.from('fixed_asset_purchases').update(patch as unknown as Database['public']['Tables']['fixed_asset_purchases']['Update']).eq('id', id);
      assertNoError(error, 'fixedAssets.updatePurchase');
    },

    async postPurchase(id) {
      const { data, error } = await client.rpc('post_fixed_asset_purchase', { p_purchase_id: id });
      if (error) throw new SupabaseDataError(`fixedAssets.postPurchase: ${error.message}`);
      return data as unknown as import('../adapter').PostAssetPurchaseResult;
    },

    async reopenPurchase(id) {
      const { error } = await client.rpc('reopen_fixed_asset_purchase', { p_purchase_id: id });
      if (error) throw new SupabaseDataError(`fixedAssets.reopenPurchase: ${error.message}`);
    },

    async deletePurchaseDraft(id) {
      const { error } = await client.rpc('delete_fixed_asset_purchase_draft', { p_purchase_id: id });
      if (error) throw new SupabaseDataError(`fixedAssets.deletePurchaseDraft: ${error.message}`);
    },

    async runDepreciation(period_end): Promise<RunDepreciationResult> {
      const { data, error } = await client.rpc('run_depreciation', { p_period_end: period_end });
      if (error) throw new SupabaseDataError(`fixedAssets.runDepreciation: ${error.message}`);
      return data as unknown as RunDepreciationResult;
    },

    async dispose(input: DisposeAssetInput): Promise<DisposeAssetResult> {
      const { data, error } = await client.rpc('dispose_fixed_asset', {
        p_asset_id: input.asset_id,
        p_disposal_date: input.disposal_date,
        p_proceeds: input.proceeds,
        p_proceeds_account_code: input.proceeds_account_code,
      });
      if (error) throw new SupabaseDataError(`fixedAssets.dispose: ${error.message}`);
      return data as unknown as DisposeAssetResult;
    },

    async disposePartial(input): Promise<DisposeAssetResult> {
      const { data, error } = await client.rpc('dispose_fixed_asset_partial', {
        p_asset_id: input.asset_id,
        p_quantity: input.quantity,
        p_disposal_date: input.disposal_date,
        p_proceeds: input.proceeds,
        p_proceeds_account_code: (input.proceeds_account_code || null) as string, // the function takes NULL: no proceeds account
      });
      if (error) throw new SupabaseDataError(`fixedAssets.disposePartial: ${error.message}`);
      return data as unknown as DisposeAssetResult;
    },

    async voidAsset(asset_id, reason): Promise<void> {
      const { error } = await client.rpc('void_fixed_asset', { p_asset_id: asset_id, p_reason: reason });
      if (error) throw new SupabaseDataError(`fixedAssets.voidAsset: ${error.message}`);
    },

    async reverseLast(asset_id): Promise<ReverseDepreciationResult> {
      const { data, error } = await client.rpc('reverse_last_depreciation', { p_asset_id: asset_id });
      if (error) throw new SupabaseDataError(`fixedAssets.reverseLast: ${error.message}`);
      return data as unknown as ReverseDepreciationResult;
    },
  };
}

// ── AC-6A: Prepaid / deferred-revenue / accrual schedules ─────────────
// Schedule CRUD via RLS (accounting.write); posting via SECURITY DEFINER
// RPCs. Reads degrade gracefully until phase61 is applied.
export function amortizationApi(ctx: AdapterContext): DataAdapter['amortization'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<AmortizationScheduleRow[]> {
      const { data, error } = await client
        .from('amortization_schedules')
        .select('*')
        .eq('company_id', company_id)
        .order('start_date', { ascending: false });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`amortization.list: ${error.message}`);
      }
      return (data ?? []) as unknown as AmortizationScheduleRow[];
    },

    async getById(id): Promise<AmortizationScheduleRow | null> {
      const { data, error } = await client.from('amortization_schedules').select('*').eq('id', id).maybeSingle();
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`amortization.getById: ${error.message}`);
      }
      return (data ?? null) as unknown as AmortizationScheduleRow | null;
    },

    async create(company_id, row: AmortizationScheduleInsert): Promise<AmortizationScheduleRow> {
      const { data, error } = await client
        .from('amortization_schedules')
        .insert({ company_id, ...row })
        .select().single();
      assertNoError(error, 'amortization.create');
      return data as unknown as AmortizationScheduleRow;
    },

    async update(id, row: AmortizationScheduleUpdate): Promise<void> {
      const { error } = await client.from('amortization_schedules').update(row).eq('id', id);
      assertNoError(error, 'amortization.update');
    },

    async remove(id): Promise<void> {
      const { error } = await client.from('amortization_schedules').delete().eq('id', id);
      assertNoError(error, 'amortization.remove');
    },

    async listEntries(schedule_id): Promise<AmortizationEntryRow[]> {
      const { data, error } = await client
        .from('amortization_entries')
        .select('*')
        .eq('schedule_id', schedule_id)
        .order('period_index', { ascending: true });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`amortization.listEntries: ${error.message}`);
      }
      return (data ?? []) as unknown as AmortizationEntryRow[];
    },

    async run(period_end): Promise<RunAmortizationResult> {
      const { data, error } = await client.rpc('run_amortization', { p_period_end: period_end });
      if (error) throw new SupabaseDataError(`amortization.run: ${error.message}`);
      return data as unknown as RunAmortizationResult;
    },

    async reverseLast(schedule_id): Promise<ReverseAmortizationResult> {
      const { data, error } = await client.rpc('reverse_last_amortization', { p_schedule_id: schedule_id });
      if (error) throw new SupabaseDataError(`amortization.reverseLast: ${error.message}`);
      return data as unknown as ReverseAmortizationResult;
    },

    async cancel(schedule_id, reason): Promise<CancelAmortizationResult> {
      const { data, error } = await client.rpc('cancel_amortization_schedule', {
        p_schedule_id: schedule_id, p_reason: reason ?? null,
      });
      if (error) throw new SupabaseDataError(`amortization.cancel: ${error.message}`);
      return data as unknown as CancelAmortizationResult;
    },
  };
}
