/** Products, units, brands, categories and vehicles. */
import type { Database } from '@/types/database';
import type {
  BrandInsert, BrandRow, BrandUpdate, CategoryInsert, CategoryRow, CategoryUpdate, DataAdapter,
  PriceLevelInsert, PriceLevelRow, PriceLevelUpdate, ProductCompatibilityInsert,
  ProductCompatibilityRow, ProductInsert, ProductPriceLevelInsert, ProductPriceLevelRow,
  ProductRow, ProductSupplierCodeInsert, ProductSupplierCodeRow, ProductUpdate, UnitInsert,
  UnitRow, VehicleMakeInsert, VehicleMakeRow, VehicleModelInsert, VehicleModelRow,
} from '../adapter';
import type { PartMatch } from '@/lib/part-rules';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation, listAllRows } from './shared';
import { toWebp } from '@/lib/image-webp';

export function categoriesApi(ctx: AdapterContext): DataAdapter['categories'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<CategoryRow[]> {
      const { data, error } = await client.from('categories').select('*').eq('company_id', company_id).order('sort_order').order('name');
      assertNoError(error, 'categories.list');
      return data ?? [];
    },
    async create(row: CategoryInsert): Promise<CategoryRow> {
      const { data, error } = await client.from('categories').insert(row).select().single();
      assertNoError(error, 'categories.create');
      return data!;
    },
    async update(id, row: CategoryUpdate) {
      const { error } = await client.from('categories').update(row).eq('id', id);
      assertNoError(error, 'categories.update');
    },
    async remove(id) {
      const { error } = await client.from('categories').delete().eq('id', id);
      assertNoError(error, 'categories.remove');
    },
  };
}

// ── Phase 2: Brands ────────────────────────────────────────────────────
export function brandsApi(ctx: AdapterContext): DataAdapter['brands'] {
  const { client, rpcAny } = ctx;
  return {
    async list(company_id): Promise<BrandRow[]> {
      const { data, error } = await client.from('brands').select('*').eq('company_id', company_id).order('name');
      assertNoError(error, 'brands.list');
      return data ?? [];
    },
    async create(row: BrandInsert): Promise<BrandRow> {
      const { data, error } = await client.from('brands').insert(row).select().single();
      assertNoError(error, 'brands.create');
      return data!;
    },
    async update(id, row: BrandUpdate) {
      const { error } = await client.from('brands').update(row).eq('id', id);
      assertNoError(error, 'brands.update');
    },
    async remove(id) {
      const { error } = await client.from('brands').delete().eq('id', id);
      assertNoError(error, 'brands.remove');
    },
    async uploadLogo(company_id, brand_id, file) {
      const ext = file.name.split('.').pop() ?? 'png';
      const path = `${company_id}/brands/${brand_id}/logo.${ext}`;
      const { error } = await client.storage.from('logos').upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw new SupabaseDataError(`brands.uploadLogo: ${error.message}`);
      const { data } = client.storage.from('logos').getPublicUrl(path);
      return data.publicUrl;
    },
    async merge(keep_id, dup_id) {
      const { error } = await rpcAny('merge_brands', { p_keep_id: keep_id, p_dup_id: dup_id });
      assertNoError(error as Error | null, 'brands.merge');
    },
  };
}

// ── Phase 2: Units of Measure (management) ─────────────────────────────
export function unitsApi(ctx: AdapterContext): DataAdapter['units'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<UnitRow[]> {
      const { data, error } = await client.from('units_of_measure').select('*').eq('company_id', company_id).order('code');
      assertNoError(error, 'units.list');
      return data ?? [];
    },
    async create(row: UnitInsert): Promise<UnitRow> {
      const { data, error } = await client.from('units_of_measure').insert(row).select().single();
      assertNoError(error, 'units.create');
      return data!;
    },
    async update(id, row) {
      const { error } = await client.from('units_of_measure').update(row).eq('id', id);
      assertNoError(error, 'units.update');
    },
    async remove(id) {
      const { error } = await client.from('units_of_measure').delete().eq('id', id);
      assertNoError(error, 'units.remove');
    },
  };
}

// ── Phase 2: Categories ────────────────────────────────────────────────
export function productUnitsApi(ctx: AdapterContext): DataAdapter['productUnits'] {
  const { rpcAny, rest } = ctx;
  return {
    // phase155 — a database without it has no packs.
    async list(company_id) {
      const out: import('@/lib/packs').ProductUnitRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await rest('product_units').select('*').eq('company_id', company_id)
          .order('product_id').order('sort_order').order('id').range(from, from + 999);
        if (error && isMissingRelation(error)) return [];
        assertNoError(error, 'productUnits.list');
        out.push(...(data ?? []));
        if ((data ?? []).length < 1000) return out;
      }
    },
    async listForProduct(product_id) {
      const { data, error } = await rest('product_units').select('*').eq('product_id', product_id).order('sort_order').order('created_at');
      if (error && isMissingRelation(error)) return [];
      assertNoError(error, 'productUnits.listForProduct');
      return data ?? [];
    },
    async create(row) {
      const { data, error } = await rest('product_units').insert(row).select().single();
      assertNoError(error, 'productUnits.create');
      return data;
    },
    async update(id, row) {
      const { error } = await rest('product_units').update(row).eq('id', id);
      assertNoError(error, 'productUnits.update');
    },
    async remove(id) {
      const { error } = await rest('product_units').delete().eq('id', id);
      assertNoError(error, 'productUnits.remove');
    },
    async recordAcceptance(doc_type, doc_id) {
      const { error } = await rpcAny('record_pack_acceptance', { p_doc_type: doc_type, p_doc_id: doc_id });
      assertNoError(error as Error | null, 'productUnits.recordAcceptance');
    },
  };
}

// ── Phase 2: Vehicle Makes & Models ────────────────────────────────────
export function vehicleMakesApi(ctx: AdapterContext): DataAdapter['vehicleMakes'] {
  const { client, rpcAny } = ctx;
  return {
    async list(company_id): Promise<VehicleMakeRow[]> {
      const { data, error } = await client.from('vehicle_makes').select('*').eq('company_id', company_id).order('name');
      assertNoError(error, 'vehicleMakes.list');
      return data ?? [];
    },
    async create(row: VehicleMakeInsert): Promise<VehicleMakeRow> {
      const { data, error } = await client.from('vehicle_makes').insert(row).select().single();
      assertNoError(error, 'vehicleMakes.create');
      return data!;
    },
    async update(id, name) {
      const { error } = await client.from('vehicle_makes').update({ name }).eq('id', id);
      assertNoError(error, 'vehicleMakes.update');
    },
    async remove(id) {
      const { error } = await client.from('vehicle_makes').delete().eq('id', id);
      assertNoError(error, 'vehicleMakes.remove');
    },
    async listModels(make_id): Promise<VehicleModelRow[]> {
      const { data, error } = await client.from('vehicle_models').select('*').eq('make_id', make_id).order('name');
      assertNoError(error, 'vehicleMakes.listModels');
      return data ?? [];
    },
    async createModel(row: VehicleModelInsert): Promise<VehicleModelRow> {
      const { data, error } = await client.from('vehicle_models').insert(row).select().single();
      assertNoError(error, 'vehicleMakes.createModel');
      return data!;
    },
    async updateModel(id, row) {
      const { error } = await client.from('vehicle_models').update(row).eq('id', id);
      assertNoError(error, 'vehicleMakes.updateModel');
    },
    async removeModel(id) {
      const { error } = await client.from('vehicle_models').delete().eq('id', id);
      assertNoError(error, 'vehicleMakes.removeModel');
    },
    // ── Phase 32 — deep hierarchy ──
    async listGenerations(model_id: string) {
      const { data, error } = await client.from('vehicle_generations').select('*').eq('model_id', model_id).order('year_from', { nullsFirst: true });
      assertNoError(error, 'vehicleMakes.listGenerations');
      return (data ?? []);
    },
    async createGeneration(row) {
      const { data, error } = await client.from('vehicle_generations').insert(row).select().single();
      assertNoError(error, 'vehicleMakes.createGeneration');
      return data!;
    },
    async updateGeneration(id, row) {
      const { error } = await client.from('vehicle_generations').update(row).eq('id', id);
      assertNoError(error, 'vehicleMakes.updateGeneration');
    },
    async removeGeneration(id: string) {
      const { error } = await client.from('vehicle_generations').delete().eq('id', id);
      assertNoError(error, 'vehicleMakes.removeGeneration');
    },
    async listVariants(generation_id: string) {
      const { data, error } = await client.from('vehicle_variants').select('*').eq('generation_id', generation_id).order('label', { nullsFirst: true });
      assertNoError(error, 'vehicleMakes.listVariants');
      return (data ?? []);
    },
    async createVariant(row) {
      const { data, error } = await client.from('vehicle_variants').insert(row).select().single();
      assertNoError(error, 'vehicleMakes.createVariant');
      return data!;
    },
    async updateVariant(id, row) {
      const { error } = await client.from('vehicle_variants').update(row).eq('id', id);
      assertNoError(error, 'vehicleMakes.updateVariant');
    },
    async removeVariant(id: string) {
      const { error } = await client.from('vehicle_variants').delete().eq('id', id);
      assertNoError(error, 'vehicleMakes.removeVariant');
    },
    async listEngines(_company_id: string) {
      // RLS returns own + system (company_id NULL) engines.
      const { data, error } = await client.from('vehicle_engines').select('*').order('engine_code');
      assertNoError(error, 'vehicleMakes.listEngines');
      return (data ?? []);
    },
    async createEngine(row) {
      const { data, error } = await client.from('vehicle_engines').insert(row).select().single();
      assertNoError(error, 'vehicleMakes.createEngine');
      return data!;
    },
    async updateEngine(id, row) {
      const { error } = await client.from('vehicle_engines').update(row).eq('id', id);
      assertNoError(error, 'vehicleMakes.updateEngine');
    },
    async removeEngine(id: string) {
      const { error } = await client.from('vehicle_engines').delete().eq('id', id);
      assertNoError(error, 'vehicleMakes.removeEngine');
    },
    async importVehicles(rows) {
      const { data, error } = await rpcAny('import_vehicles', { p_rows: rows });
      assertNoError(error as Error | null, 'vehicleMakes.importVehicles');
      return data as import('../adapter').VehicleImportResult;
    },
  };
}

// ── Phase 2: Products ──────────────────────────────────────────────────
export function productsApi(ctx: AdapterContext): DataAdapter['products'] {
  const { client } = ctx;
  return {
    // phase222 — a database without it has no part rules.
    async partRulesOn(): Promise<boolean> {
      const { data, error } = await client.rpc('my_part_rules');
      return !error && data === true;
    },
    async checkPart(input): Promise<PartMatch[]> {
      const { data, error } = await client.rpc('check_part', {
        p_sku: input.sku || null, p_brand_id: input.brand_id, p_numbers: input.numbers, p_exclude_id: input.exclude_id ?? null,
      });
      assertNoError(error, 'products.checkPart');
      return (data ?? []) as unknown as PartMatch[];
    },
    async listIdentities(company_id): Promise<import('../adapter').ProductIdentityRow[]> {
      return listAllRows<import('../adapter').ProductIdentityRow>('products.listIdentities', () => client
        .from('products')
        .select('id, name, sku, oe_number, barcode')
        .eq('company_id', company_id));
    },
    async list(company_id): Promise<ProductRow[]> {
      // The brand is embedded and then FLATTENED to brand_name: products holds
      // only brand_id, and a printed document needs the name. Flattening keeps
      // the row shape a plain products row — several callers pass these rows
      // around and one nested object would travel with them.
      const rows = await listAllRows<ProductRow & { brands?: { name: string | null } | null }>(
        'products.list',
        () => client.from('products').select('*, brands(name)').eq('company_id', company_id).order('name'));
      return rows.map(({ brands, ...p }) => ({ ...p, brand_name: brands?.name ?? null } as ProductRow));
    },
    async search(company_id, query): Promise<ProductRow[]> {
      if (!query.trim()) return [];
      const q = query.trim();

      // Direct column search
      const { data: direct, error: e1 } = await client
        .from('products')
        .select('*')
        .eq('company_id', company_id)
        .or(`sku.ilike.%${q}%,name.ilike.%${q}%,name_ar.ilike.%${q}%,oe_number.ilike.%${q}%`);
      assertNoError(e1, 'products.search.direct');

      // Supplier code search
      const { data: codehits, error: e2 } = await client
        .from('product_supplier_codes')
        .select('product_id')
        .eq('company_id', company_id)
        .ilike('supplier_sku', `%${q}%`);
      assertNoError(e2, 'products.search.supplierCodes');

      // Cross-reference (replacement) number match. PostgREST can't
      // substring-match an array column, so this is an exact-element hit —
      // a full cross-ref number finds the part. The POS/invoice pickers get
      // full substring matching via the search_products RPC.
      const { data: refhits, error: eRef } = await client
        .from('products')
        .select('id')
        .eq('company_id', company_id)
        .contains('replacement_numbers', [q]);
      assertNoError(eRef, 'products.search.replacementNumbers');

      const extraIds = [
        ...((codehits ?? []).map((r) => r.product_id)),
        ...((refhits ?? []).map((r) => (r as { id: string }).id)),
      ].filter(Boolean) as string[];
      const directIds = new Set((direct ?? []).map((r) => r.id));
      const newIds = extraIds.filter((id) => !directIds.has(id));

      let extra: ProductRow[] = [];
      if (newIds.length > 0) {
        const { data: extraRows, error: e3 } = await client.from('products').select('*').in('id', newIds);
        assertNoError(e3, 'products.search.extraRows');
        extra = (extraRows ?? []) as ProductRow[];
      }

      return [...((direct ?? []) as ProductRow[]), ...extra];
    },
    async smartSearch(input): Promise<import('../adapter').ProductSearchRow[]> {
      // Calls Phase 12.18 search_products RPC. Server-side trigram +
      // exact match; hard-capped at 100 rows.
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('search_products', {
          p_company_id:        input.company_id,
          p_q:                 input.q ?? null,
          p_limit:             input.limit ?? 20,
          p_brand_id:          input.brand_id ?? null,
          p_category_id:       input.category_id ?? null,
          p_include_inactive:  input.include_inactive ?? false,
        });
      assertNoError(error as Error | null, 'products.smartSearch');
      return (data as import('../adapter').ProductSearchRow[]) ?? [];
    },
    async listByModel(company_id, model_id, year?): Promise<ProductRow[]> {
      let q = client
        .from('product_compatibility')
        .select('product_id')
        .eq('model_id', model_id);
      if (year) {
        q = (q)
          .or(`year_from.is.null,year_from.lte.${year}`)
          .or(`year_to.is.null,year_to.gte.${year}`);
      }
      const { data: compat, error: e1 } = await q;
      assertNoError(e1, 'products.listByModel.compat');
      const ids = [...new Set((compat ?? []).map((r) => r.product_id))];
      if (ids.length === 0) return [];
      const { data, error } = await client.from('products').select('*').eq('company_id', company_id).in('id', ids).order('name');
      assertNoError(error, 'products.listByModel');
      return (data ?? []) as ProductRow[];
    },
    async listByVehicle(company_id, opts): Promise<ProductRow[]> {
      // `select('*')` (not specific columns) keeps this working before the Phase 32
      // generation_id/variant_id columns exist; we narrow client-side with null-fallback
      // semantics — a model/generation-level row fits every generation/variant below it.
      let q = client.from('product_compatibility').select('*').eq('model_id', opts.model_id);
      if (opts.year) {
        q = (q)
          .or(`year_from.is.null,year_from.lte.${opts.year}`)
          .or(`year_to.is.null,year_to.gte.${opts.year}`);
      }
      const { data: compat, error: e1 } = await q;
      assertNoError(e1, 'products.listByVehicle.compat');
      let rows = (compat ?? []);
      if (opts.generation_id) rows = rows.filter((r) => !r.generation_id || r.generation_id === opts.generation_id);
      if (opts.variant_id) rows = rows.filter((r) => !r.variant_id || r.variant_id === opts.variant_id);
      const ids = [...new Set(rows.map((r) => r.product_id as string))];
      if (ids.length === 0) return [];
      const { data, error } = await client.from('products').select('*').eq('company_id', company_id).in('id', ids).order('name');
      assertNoError(error, 'products.listByVehicle');
      return (data ?? []) as ProductRow[];
    },
    async getById(id): Promise<ProductRow | null> {
      const { data, error } = await client.from('products').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'products.getById');
      return data as ProductRow | null;
    },
    async create(row: ProductInsert): Promise<ProductRow> {
      // default_tax_treatment (Phase 58) is live but may not be in the
      // generated Insert type yet — cast through the row shape.
      const { data, error } = await client.from('products').insert(row as Database['public']['Tables']['products']['Insert']).select().single();
      assertNoError(error, 'products.create');
      return data as ProductRow;
    },
    async update(id, row: ProductUpdate) {
      const { error } = await client.from('products').update(row as Database['public']['Tables']['products']['Update']).eq('id', id);
      assertNoError(error, 'products.update');
    },
    async remove(id) {
      // Master-data children go first — they're attributes of the product,
      // not transaction history. Transaction tables (invoice_items, stock
      // ledger, bills…) reference products ON DELETE RESTRICT, so the DB
      // itself refuses to delete a product that has ever been used.
      await client.from('product_compatibility').delete().eq('product_id', id);
      await client.from('product_supplier_codes').delete().eq('product_id', id);
      await client.from('product_price_levels').delete().eq('product_id', id);
      const { error } = await client.from('products').delete().eq('id', id);
      if (error) {
        if ((error as { code?: string }).code === '23503') {
          throw new SupabaseDataError('PRODUCT_IN_USE');
        }
        assertNoError(error, 'products.remove');
      }
    },
    async uploadImage(company_id, product_id, original) {
      const file = await toWebp(original);
      const ext = file.name.split('.').pop() ?? 'jpg';
      const path = `${company_id}/${product_id}/${Date.now()}.${ext}`;
      const { error } = await client.storage.from('products').upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw new SupabaseDataError(`products.uploadImage: ${error.message}`);
      const { data } = client.storage.from('products').getPublicUrl(path);
      return data.publicUrl;
    },
    async listCompatibility(product_id): Promise<ProductCompatibilityRow[]> {
      const { data, error } = await client.from('product_compatibility').select('*').eq('product_id', product_id);
      assertNoError(error, 'products.listCompatibility');
      return data ?? [];
    },
    async addCompatibility(row: ProductCompatibilityInsert): Promise<ProductCompatibilityRow> {
      // `as any` — generation_id/variant_id aren't in the generated insert type yet (Phase 32).
      const { data, error } = await client.from('product_compatibility').insert(row).select().single();
      assertNoError(error, 'products.addCompatibility');
      return data!;
    },
    async removeCompatibility(id) {
      const { error } = await client.from('product_compatibility').delete().eq('id', id);
      assertNoError(error, 'products.removeCompatibility');
    },
    async listSupplierCodes(product_id): Promise<ProductSupplierCodeRow[]> {
      const { data, error } = await client.from('product_supplier_codes').select('*').eq('product_id', product_id);
      assertNoError(error, 'products.listSupplierCodes');
      return data ?? [];
    },
    async upsertSupplierCode(row: ProductSupplierCodeInsert) {
      const { error } = await client.from('product_supplier_codes').upsert(row, { onConflict: 'product_id,supplier_id' });
      assertNoError(error, 'products.upsertSupplierCode');
    },
    async removeSupplierCode(id) {
      const { error } = await client.from('product_supplier_codes').delete().eq('id', id);
      assertNoError(error, 'products.removeSupplierCode');
    },
    async listPriceOverrides(product_id): Promise<ProductPriceLevelRow[]> {
      const { data, error } = await client.from('product_price_levels').select('*').eq('product_id', product_id);
      assertNoError(error, 'products.listPriceOverrides');
      return data ?? [];
    },
    async upsertPriceOverride(row: ProductPriceLevelInsert) {
      const { error } = await client.from('product_price_levels').upsert(row, { onConflict: 'product_id,price_level_id' });
      assertNoError(error, 'products.upsertPriceOverride');
    },
    async removePriceOverride(id) {
      const { error } = await client.from('product_price_levels').delete().eq('id', id);
      assertNoError(error, 'products.removePriceOverride');
    },
  };
}

// ── Phase 2: Price Levels ──────────────────────────────────────────────
export function priceLevelsApi(ctx: AdapterContext): DataAdapter['priceLevels'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<PriceLevelRow[]> {
      const { data, error } = await client.from('price_levels').select('*').eq('company_id', company_id).order('sort_order').order('name');
      assertNoError(error, 'priceLevels.list');
      return data ?? [];
    },
    async create(row: PriceLevelInsert): Promise<PriceLevelRow> {
      const { data, error } = await client.from('price_levels').insert(row).select().single();
      assertNoError(error, 'priceLevels.create');
      return data!;
    },
    async update(id, row: PriceLevelUpdate) {
      const { error } = await client.from('price_levels').update(row).eq('id', id);
      assertNoError(error, 'priceLevels.update');
    },
    async remove(id) {
      const { error } = await client.from('price_levels').delete().eq('id', id);
      assertNoError(error, 'priceLevels.remove');
    },
  };
}
