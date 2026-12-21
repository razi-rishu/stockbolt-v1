import { rawMessage } from '@/lib/plain-error';
import React, { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { getAdapter } from '@/data/index';
import { TAX_TREATMENTS } from '@/lib/einvoice-metadata';
import { useAuthStore } from '@/store/auth';
import { useInventorySettings } from '@/hooks/use-inventory-settings';
import { Button } from '@/ui/button';
import { BackButton } from '@/ui/back-button';
import { Input } from '@/ui/input';
import { Textarea } from '@/ui/textarea';
import { Select } from '@/ui/select';
import { Modal } from '@/ui/modal';
import type { ProductCompatibilityRow, ProductSupplierCodeRow, ContactRow, VehicleMakeRow, VehicleModelRow, VehicleGenerationRow, VehicleVariantRow, VehicleEngineRow, CoaRow } from '@/data/adapter';
import { ProductStockTab } from './_stock-tab';
import { ProductWizard } from './_wizard';
import { ProductPacksCard } from './_packs-card';
import { packError } from '@/lib/pack-errors';
import { useFormInvalidBanner } from '@/hooks/use-form-invalid-banner';
import { DuplicateWarning } from '@/ui/duplicate-warning';
import { findProductDuplicates } from '@/lib/duplicate-check';
import { FormErrorBanner } from '@/ui/form-error-banner';
import { Pencil, Trash2, Plus } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { useArabicEnabled } from '@/hooks/use-arabic-enabled';
import { useAutoPartsFields } from '@/hooks/use-auto-parts-fields';
import { PartFields } from '@/components/parts/part-fields';
import { usePartCheck, usePartRules } from '@/hooks/use-part-rules';
import { splitNumbers, type PartValues } from '@/lib/part-rules';
import { useProductAttributeFields } from '@/hooks/use-product-attribute-fields';
import { attributesForSave, attributesToForm } from '@/lib/product-attributes';
import { useCompanyCountry } from '@/hooks/use-company-currency';
import { EXEMPTION_REASONS } from '@/lib/uae-einvoice';
import { omanReasonCodes } from '@/lib/einvoice/pint-om';

import { moneyDp, moneyStep } from '@/lib/money';
const schema = z.object({
  sku:                z.string().min(1),
  name:               z.string().min(1),
  name_ar:            z.string(),
  description:        z.string(),
  description_ar:     z.string(),
  oe_number:          z.string(),
  replacement_numbers:z.string(),
  country_of_origin:  z.string(),
  no_part_number:     z.boolean(),   // phase222
  shared_number_ok:   z.boolean(),   // phase222 — kept as a separate item
  brand_id:           z.string().nullable(),
  category_id:        z.string().nullable(),
  unit_id:            z.string().nullable(),
  purchase_account_id:z.string().nullable(),
  quality_tier:       z.string().nullable(),
  type:               z.enum(['goods', 'service']),
  selling_price:      z.coerce.number().min(0),
  tax_category:       z.enum(['standard', 'zero_rated', 'exempt']),
  default_tax_treatment: z.string(),   // Phase 58 (AC-4A) — e-invoice supply treatment
  default_exemption_reason_code: z.string(),   // phase172 — UAE AE-Exempt reason
  hsn_code:           z.string(),       // Phase 58 (AC-4A) — India HSN/SAC classification
  min_stock_level:    z.coerce.number().min(0),
  requires_serial:    z.boolean(),
  is_active:          z.boolean(),
  barcode:            z.string(),
  attributes:         z.record(z.string(), z.string()),   // phase203 — industry extra details
});
type FormValues = z.infer<typeof schema>;

const QUALITY_OPTIONS = ['', 'genuine', 'oem', 'premium', 'economy'];
const TAX_OPTIONS = ['standard', 'zero_rated', 'exempt'];

// ── Design tokens (inline) ──────────────────────────────────────────
// Ocean Teal (UI v1.1) — section cards use the shared Ocean tokens.
const S = {
  card: {
    background: 'var(--sb-surface)',
    border: '1px solid var(--sb-border)',
    borderRadius: 'var(--sb-radius-lg)',
    overflow: 'hidden',
    boxShadow: 'var(--sb-shadow)',
  } as React.CSSProperties,
  head: {
    padding: '12px 18px',
    background: 'var(--sb-background)',
    borderBottom: '1px solid var(--sb-border)',
    fontSize: '15px',
    fontWeight: 600,
    color: 'var(--sb-text)',
  } as React.CSSProperties,
  body: {
    padding: '18px',
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '14px',
  } as React.CSSProperties,
  row2: {
    display: 'grid',
    // min(100%, 280px) lets the pair stack to one column on narrow screens
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
    gap: '12px',
  } as React.CSSProperties,
};

export default function ProductDetailPage() {
  const { t } = useTranslation();
  const arabicOn = useArabicEnabled();   // India companies: English only
  // OE / replacement numbers, quality tier and the Compatibility tab: automotive only.
  const autoParts = useAutoPartsFields();
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const { company_id } = useAuthStore();
  const qc = useQueryClient();
  const imgRef = useRef<HTMLInputElement>(null);

  const [searchParams] = useSearchParams();
  const initialTab =
    (searchParams.get('tab') as 'details' | 'stock' | 'compat' | 'suppliers' | 'images' | null)
    ?? 'details';
  const [activeTab, setActiveTab] = useState<'details' | 'stock' | 'compat' | 'suppliers' | 'images'>(initialTab);
  const [editMode, setEditMode] = useState(isNew);
  const [compatModal, setCompatModal] = useState(false);
  const [supplierModal, setSupplierModal] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  const [compatMakeId, setCompatMakeId] = useState('');
  const [compatModelId, setCompatModelId] = useState('');
  const [compatGenId, setCompatGenId] = useState('');
  const [compatVarId, setCompatVarId] = useState('');
  const [compatYearFrom, setCompatYearFrom] = useState('');
  const [compatYearTo, setCompatYearTo] = useState('');
  const [compatEngine, setCompatEngine] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [supplierSku, setSupplierSku] = useState('');

  const { data: product } = useQuery({
    queryKey: ['product', id],
    queryFn: () => getAdapter().products.getById(id!),
    enabled: !isNew && !!id,
  });

  const { data: brands = [] } = useQuery({ queryKey: ['brands', company_id], queryFn: () => getAdapter().brands.list(company_id!), enabled: !!company_id });
  const { data: categories = [] } = useQuery({ queryKey: ['categories', company_id], queryFn: () => getAdapter().categories.list(company_id!), enabled: !!company_id });
  const { data: units = [] } = useQuery({ queryKey: ['units', company_id], queryFn: () => getAdapter().units.list(company_id!), enabled: !!company_id });
  const { data: coaAccounts = [] } = useQuery<CoaRow[]>({ queryKey: ['coa', company_id], queryFn: () => getAdapter().coa.list(company_id!), enabled: !!company_id });
  const { data: makes = [] } = useQuery<VehicleMakeRow[]>({ queryKey: ['vehicle_makes', company_id], queryFn: () => getAdapter().vehicleMakes.list(company_id!), enabled: !!company_id && autoParts });
  const { data: models = [] } = useQuery<VehicleModelRow[]>({ queryKey: ['vehicle_models', compatMakeId], queryFn: () => getAdapter().vehicleMakes.listModels(compatMakeId), enabled: !!compatMakeId });
  const { data: compatGenerations = [] } = useQuery<VehicleGenerationRow[]>({ queryKey: ['vehicle_generations', compatModelId], queryFn: () => getAdapter().vehicleMakes.listGenerations(compatModelId), enabled: !!compatModelId });
  const { data: compatVariants = [] } = useQuery<VehicleVariantRow[]>({ queryKey: ['vehicle_variants', compatGenId], queryFn: () => getAdapter().vehicleMakes.listVariants(compatGenId), enabled: !!compatGenId });
  const { data: compatEngines = [] } = useQuery<VehicleEngineRow[]>({ queryKey: ['vehicle_engines', company_id], queryFn: () => getAdapter().vehicleMakes.listEngines(company_id!), enabled: !!company_id && autoParts });
  const { data: suppliers = [] } = useQuery<ContactRow[]>({ queryKey: ['contacts', company_id, 'supplier'], queryFn: () => getAdapter().contacts.list(company_id!, 'supplier'), enabled: !!company_id });
  const { data: compat = [] } = useQuery<ProductCompatibilityRow[]>({ queryKey: ['compat', id], queryFn: () => getAdapter().products.listCompatibility(id!), enabled: !isNew && !!id && autoParts });
  const { data: supplierCodes = [] } = useQuery<ProductSupplierCodeRow[]>({ queryKey: ['supplier_codes', id], queryFn: () => getAdapter().products.listSupplierCodes(id!), enabled: !isNew && !!id });
  const { data: images } = useQuery({ queryKey: ['product', id], queryFn: () => getAdapter().products.getById(id!), enabled: !isNew && !!id, select: (p) => p?.image_urls ?? [] });

  // Duplicate detection across the catalogue. SKU is unique in the database
  // (products_company_id_sku_key), so a SKU hit is a preview of a refusal
  // rather than advice; OE number and barcode are advisory, because two
  // brands making the same part legitimately share an OE number.
  const { data: productIdentities = [] } = useQuery({
    queryKey: ['productIdentities', company_id],
    queryFn:  () => getAdapter().products.listIdentities(company_id!),
    enabled:  !!company_id,
  });

  const { onInvalid, bannerMessage, clearBanner } = useFormInvalidBanner('product-detail');
  const companyCountry = useCompanyCountry();   // phase172
  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<z.input<typeof schema>, unknown, FormValues>({
    resolver: zodResolver(schema),
    values: product ? {
      sku: product.sku, name: product.name, name_ar: product.name_ar ?? '',
      description: product.description ?? '', description_ar: product.description_ar ?? '',
      oe_number: product.oe_number ?? '', replacement_numbers: (product.replacement_numbers ?? []).join(', '),
      country_of_origin: product.country_of_origin ?? '', no_part_number: product.no_part_number ?? false, shared_number_ok: product.shared_number_ok ?? false,
      brand_id: product.brand_id ?? null, category_id: product.category_id ?? null, unit_id: product.unit_id ?? null,
      purchase_account_id: (product as { purchase_account_id?: string | null }).purchase_account_id ?? null,
      quality_tier: product.quality_tier ?? null,
      type: (((product as { type?: string }).type === 'service') ? 'service' : 'goods') as 'goods' | 'service',
      selling_price: Number(product.selling_price),
      tax_category: product.tax_category as 'standard' | 'zero_rated' | 'exempt',
      default_tax_treatment: product.default_tax_treatment ?? '',
      default_exemption_reason_code: product.default_exemption_reason_code ?? '',
      hsn_code: (product as { hsn_code?: string | null }).hsn_code ?? '',
      min_stock_level: Number(product.min_stock_level), requires_serial: product.requires_serial, is_active: product.is_active, barcode: product.barcode ?? '',
      attributes: attributesToForm(product.attributes),
    } : { sku: '', name: '', name_ar: '', description: '', description_ar: '', oe_number: '', replacement_numbers: '', country_of_origin: '', no_part_number: false, shared_number_ok: false, brand_id: null, category_id: null, unit_id: null, purchase_account_id: null, quality_tier: null, type: 'goods' as const, selling_price: 0, tax_category: 'standard', default_tax_treatment: '', default_exemption_reason_code: '', hsn_code: '', min_stock_level: 0, requires_serial: false, is_active: true, barcode: '', attributes: {} },
  });
  // phase222 — auto parts: the number, brand and SKU rules.
  const partRules = usePartRules();
  const original = useMemo<PartValues | null>(() => product ? {
    type: product.type === 'service' ? 'service' : 'goods', name: product.name, sku: product.sku,
    brand_id: product.brand_id, category_id: product.category_id, oe_number: product.oe_number ?? '',
    replacement_numbers: (product.replacement_numbers ?? []).join(', '), country_of_origin: product.country_of_origin ?? '',
    no_part_number: product.no_part_number ?? false, shared_number_ok: product.shared_number_ok ?? false,
  } : null, [product]);
  const partValues: PartValues = {
    type: watch('type'), name: watch('name'), sku: watch('sku'), brand_id: watch('brand_id') || null, category_id: watch('category_id') || null,
    oe_number: watch('oe_number'), replacement_numbers: watch('replacement_numbers'), country_of_origin: watch('country_of_origin'),
    no_part_number: watch('no_part_number'), shared_number_ok: watch('shared_number_ok'),
  };
  const partCheck = usePartCheck(partValues, brands, { enabled: partRules && editMode && !!original, original, exclude_id: id });
  const duplicateHits = findProductDuplicates(
    productIdentities,
    partRules ? { barcode: watch('barcode') } : { sku: watch('sku'), oe_number: watch('oe_number'), barcode: watch('barcode') },
    isNew ? undefined : id,
  );

  // phase153 — hidden fields keep their saved values: the form still holds
  // them and sends them back unchanged.
  const inv = useInventorySettings();
  const { fields: attrFields } = useProductAttributeFields();   // phase203

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async (values: FormValues) => {
      const replacements = splitNumbers(values.replacement_numbers, values.oe_number);
      const row = {
        company_id: company_id!, sku: values.sku, name: values.name, name_ar: values.name_ar || null,
        description: values.description || null, description_ar: values.description_ar || null,
        oe_number: values.oe_number || null, replacement_numbers: replacements.length ? replacements : null,
        brand_id: values.brand_id || null, category_id: values.category_id || null, unit_id: values.unit_id || null,
        purchase_account_id: values.purchase_account_id || null,
        quality_tier: (values.quality_tier as 'genuine' | 'oem' | 'premium' | 'economy' | null) || null,
        // Goods vs Service drives the posting engine (services never touch stock/COGS).
        type: values.type,
        selling_price: values.selling_price, tax_category: values.tax_category,
        default_tax_treatment: values.default_tax_treatment || null,
        default_exemption_reason_code: values.default_exemption_reason_code || null,
        hsn_code: values.hsn_code.trim() || null,
        min_stock_level: values.min_stock_level, requires_serial: values.requires_serial, is_active: values.is_active,
        barcode: values.barcode || null, image_urls: product?.image_urls ?? null,
        country_of_origin: values.country_of_origin.trim() || null,
        // phase222 — sent only under the rules, so a database without the columns still saves.
        ...(partRules ? { no_part_number: values.no_part_number, shared_number_ok: values.shared_number_ok } : {}),
      };
      // phase203 — values of fields not shown now are kept (attributesForSave),
      // and the column is sent only when it has something or had something,
      // so a database without it still saves every other product.
      const attributes = attributesForSave(values.type === 'goods' ? values.attributes ?? {} : {}, product?.attributes);
      if (Object.keys(attributes).length || Object.keys(attributesToForm(product?.attributes)).length) {
        Object.assign(row, { attributes });
      }
      if (isNew) {
        const p = await getAdapter().products.create(row);
        return p.id;
      } else {
        await getAdapter().products.update(id!, row);
        return id!;
      }
    },
    onSuccess: (newId) => {
      qc.invalidateQueries({ queryKey: ['products', company_id] });
      qc.invalidateQueries({ queryKey: ['product', newId] });
      if (isNew) navigate(`/products/${newId}`, { replace: true });
    },
  });

  // Delete: only possible for never-used products (DB RESTRICT enforces it).
  // A product with transactions keeps its history — we offer Deactivate instead.
  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: () => getAdapter().products.remove(id!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products', company_id] });
      navigate('/products');
    },
    onError: async (e: Error) => {
      if (rawMessage(e).includes('PRODUCT_IN_USE')) {
        if (window.confirm(t('products.in_use_deactivate'))) {
          await getAdapter().products.update(id!, { is_active: false });
          qc.invalidateQueries({ queryKey: ['products', company_id] });
          qc.invalidateQueries({ queryKey: ['product', id] });
        }
      } else {
        window.alert(e.message);
      }
    },
  });

  const addCompatMutation = useMutation({
    mutationFn: () => {
      const row = {
        product_id: id!, make_id: compatMakeId,
        model_id: compatModelId || null, year_from: compatYearFrom ? parseInt(compatYearFrom) : null,
        year_to: compatYearTo ? parseInt(compatYearTo) : null, engine: compatEngine || null, notes: null,
        generation_id: compatGenId || null, variant_id: compatVarId || null,
      };
      return getAdapter().products.addCompatibility(row);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['compat', id] }); setCompatModal(false); },
  });

  const removeCompatMutation = useMutation({
    mutationFn: (cid: string) => getAdapter().products.removeCompatibility(cid),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['compat', id] }),
  });

  const addSupplierMutation = useMutation({
    mutationFn: () => getAdapter().products.upsertSupplierCode({ company_id: company_id!, product_id: id!, supplier_id: supplierId, supplier_sku: supplierSku, last_purchase_price: null, last_purchase_date: null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['supplier_codes', id] }); setSupplierModal(false); },
  });

  const removeSupplierMutation = useMutation({
    mutationFn: (sid: string) => getAdapter().products.removeSupplierCode(sid),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['supplier_codes', id] }),
  });

  async function handleImageUpload(file: File) {
    if (!id || isNew) return;
    setUploadingImg(true);
    try {
      const url = await getAdapter().products.uploadImage(company_id!, id, file);
      const current = product?.image_urls ?? [];
      await getAdapter().products.update(id, { image_urls: [...current, url] });
      qc.invalidateQueries({ queryKey: ['product', id] });
    } finally { setUploadingImg(false); }
  }

  if (isNew) {
    return <ProductWizard />;
  }

  const makeMap = Object.fromEntries(makes.map((m) => [m.id, m.name]));
  const modelMap = Object.fromEntries((models as VehicleModelRow[]).map((m) => [m.id, m.name]));
  const supplierMap = Object.fromEntries(suppliers.map((s) => [s.id, s.name]));

  const tabs = (['details', 'stock', 'compat', 'suppliers', 'images'] as const).filter((tab) => autoParts || tab !== 'compat');

  return (
    // Ocean Teal (UI v1.1): look only — same tabs, form, save, delete,
    // compatibility, supplier codes and images as before.
    <div className="sb-ocean sb-docx sb-prod" data-testid="product-detail-ocean">

      {/* ── Page header ─────────────────────────────────────────────────── */}
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/products" label={t('products.back')} />
          <h1 className="sb-doc-bar-no">{product?.name ?? t('common.loading')}</h1>
          {product && (
            <span className={`sb-pill ${product.is_active ? 'sb-pill-good' : 'sb-pill-muted'}`} style={{ marginTop: 0 }}>
              {product.is_active ? t('common.active') : t('common.inactive')}
            </span>
          )}
          {product?.sku && <bdi dir="ltr" className="sb-prod-sku">{product.sku}</bdi>}
        </div>
        {!editMode && (
          <div className="sb-doc-bar-actions">
            <Button type="button" size="sm" onClick={() => setEditMode(true)}>
              <Pencil size={15} aria-hidden="true" /> {t('common.edit')}
            </Button>
            {!isNew && product && (
              <Button
                type="button"
                size="sm"
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => { if (window.confirm(t('products.delete_confirm'))) deleteMutation.mutate(); }}
              >
                <Trash2 size={15} aria-hidden="true" /> {t('common.delete')}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ── Tab nav ──────────────────────────────────────────────────────── */}
      <div className="sb-card sb-prod-tabs-card">
        <div className="sb-tabs sb-prod-tabs" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={`sb-tab ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {t(`products.tab_${tab}`)}
            </button>
          ))}
        </div>
      </div>

      {/* ── Details tab ──────────────────────────────────────────────────── */}
      {activeTab === 'details' && (
        <form
          onSubmit={handleSubmit(async (v) => {
            clearBanner();
            await saveMutation.mutateAsync(v);
            if (!isNew) setEditMode(false);
          }, onInvalid)}
          style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
        >
          <FormErrorBanner message={bannerMessage} onDismiss={clearBanner} />

          <fieldset
            disabled={!editMode}
            style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '14px', opacity: editMode ? 1 : 0.82 }}
          >

          {/* ── Section 1: Item Information ─────────────────────────── */}
          <div style={S.card}>
            <div style={S.head}>{t('prodOcean.sec_item')}</div>
            <div style={S.body}>
              <div style={S.row2}>
                <Input label={t('products.name')} required error={errors.name ? t('prodOcean.required') : undefined} {...register('name')} />
                {arabicOn && (
                <Input label={t('products.name_ar')} dir="rtl" {...register('name_ar')} />
                )}
              </div>
              <div style={S.row2}>
                <Textarea label={t('products.description')} {...register('description')} />
                {arabicOn && (
                <Textarea label={t('products.description_ar')} dir="rtl" {...register('description_ar')} />
                )}
              </div>
            </div>
          </div>

          {/* ── Section 2: Identifiers + Classification (2-col) ──────── */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '14px' }}>

            {/* phase203 — the industry's extra details (construction: grade,
                size…). Only for goods, only when the industry has any. */}
            {attrFields.length > 0 && watch('type') === 'goods' && (
              <div style={S.card} data-testid="product-attributes">
                <div style={S.head}>{t('productAttr.title')}</div>
                <div style={S.body}>
                  {attrFields.map((f) => f.kind === 'select' ? (
                    <Select key={f.key} label={t(`productAttr.${f.key}`)}
                      options={[{ value: '', label: t('common.none') }, ...f.options!.map((o) => ({ value: o, label: t(`productAttr.opt_${o}`) }))]}
                      {...register(`attributes.${f.key}`)} />
                  ) : (
                    <Input key={f.key} label={t(`productAttr.${f.key}`)} placeholder={t(`productAttr.${f.key}_ph`)}
                      type={f.kind === 'number' ? 'number' : 'text'} min={f.kind === 'number' ? 0 : undefined}
                      {...register(`attributes.${f.key}`)} />
                  ))}
                </div>
              </div>
            )}

            <div style={S.card}>
              <div style={S.head}>{t('prodOcean.sec_identifiers')}</div>
              <div style={S.body}>
                {/* Identifier collisions only - never the product NAME. Two
                    products really can both be called "Brake Pad Front". */}
                <DuplicateWarning hits={duplicateHits} docType="product" />
                {partRules
                  ? <PartFields values={partValues} brands={brands} check={partCheck} onCancel={() => { reset(); setEditMode(false); }}
                      onChange={(patch) => (Object.keys(patch) as (keyof typeof patch)[]).forEach((k) => setValue(k, patch[k] as never, { shouldDirty: true }))} />
                  : <Input label={t('products.sku')} required error={errors.sku ? t('prodOcean.required') : undefined} {...register('sku')} />}
                {inv.barcodes_enabled && <Input label={t('products.barcode')} {...register('barcode')} />}
                {autoParts && !partRules && <Input label={t('products.oe_number')} {...register('oe_number')} />}
                {autoParts && !partRules && <Input label={t('products.replacement_numbers')} hint={t('products.replacement_hint')} {...register('replacement_numbers')} />}
                {!partRules && watch('type') === 'goods' && <Input label={t('pwOcean.origin')} {...register('country_of_origin')} />}
              </div>
            </div>

            <div style={S.card}>
              <div style={S.head}>{t('prodOcean.sec_classification')}</div>
              <div style={S.body}>
                {inv.brands_enabled && !partRules && <Select label={t('products.brand')} options={[{ value: '', label: t('common.none') }, ...brands.map((b) => ({ value: b.id, label: b.name }))]} {...register('brand_id')} />}
                {inv.brands_enabled && <Select label={t('products.category')} options={[{ value: '', label: t('common.none') }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} {...register('category_id')} />}
                <Select label={t('products.unit')} options={[{ value: '', label: t('common.none') }, ...units.map((u) => ({ value: u.id, label: u.code }))]} {...register('unit_id')} />
                {autoParts && <Select label={t('products.quality_tier')} options={QUALITY_OPTIONS.map((q) => ({ value: q, label: q ? t(`products.quality_${q}`) : t('common.none') }))} {...register('quality_tier')} />}
                <Select
                  label={t('products.item_type')}
                  options={[
                    { value: 'goods', label: t('products.type_goods') },
                    { value: 'service', label: t('products.type_service') },
                  ]}
                  {...register('type')}
                />
              </div>
            </div>
          </div>

          {/* ── Section 3: Sales Information + Purchase Information ──── */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '14px' }}>

            {/* Sales */}
            <div style={S.card}>
              <div style={{ ...S.head, background: 'var(--sb-primary-soft)', color: 'var(--sb-primary-dark)' }}>
                {t('prodOcean.sec_sales')}
              </div>
              <div style={S.body}>
                <Input
                  label={t('products.selling_price')}
                  type="number"
                  step={moneyStep()}
                  required
                  error={errors.selling_price?.message}
                  {...register('selling_price')}
                />
                <Select
                  label={t('products.tax_category')}
                  options={TAX_OPTIONS.map((q) => ({ value: q, label: t(`products.tax_${q}`) }))}
                  {...register('tax_category')}
                />
                <Select
                  label={t('products.default_tax_treatment')}
                  options={[{ value: '', label: t('products.treatment_auto') }, ...TAX_TREATMENTS.map((tr) => ({ value: tr, label: t(`products.treatment_${tr}`) }))]}
                  {...register('default_tax_treatment')}
                />
                {/* phase172 — UAE e-invoice: why an exempt product is exempt. */}
                {companyCountry === 'AE' && (watch('tax_category') === 'exempt' || watch('default_tax_treatment') === 'exempt') && (
                  <Select
                    label={t('uaeEinv.exemption_reason')}
                    options={[{ value: '', label: t('uaeEinv.exemption_none') },
                      ...EXEMPTION_REASONS.map((r) => ({ value: r, label: t(`uaeEinv.exemptions.${r.toLowerCase().replace(/\./g, '_')}`) }))]}
                    {...register('default_exemption_reason_code')}
                  />
                )}
                {/* phase197 — Oman e-invoice: why an exempt or zero-rated product is so. */}
                {companyCountry === 'OM' && omanReasonCodes(watch('default_tax_treatment') || watch('tax_category')).length > 0 && (
                  <Select
                    label={t((watch('default_tax_treatment') || watch('tax_category')) === 'exempt' ? 'omEinv.exemption_reason' : 'omEinv.zero_rating_reason')}
                    options={[{ value: '', label: t('omEinv.reason_none') },
                      ...omanReasonCodes(watch('default_tax_treatment') || watch('tax_category')).map((r) => ({ value: r, label: `${r} · ${t(`omEinv.reasons.${r}`)}` }))]}
                    {...register('default_exemption_reason_code')}
                  />
                )}
                <Input
                  label={t(companyCountry === 'IN' ? 'products.hsn_code' : 'products.hs_code')}
                  placeholder={t(companyCountry === 'IN' ? 'prodOcean.hsn_ph' : 'prodOcean.hs_ph')}
                  {...register('hsn_code')}
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '2px' }}>
                  {/* phase153 — hidden until selling and buying check it; a product
                      already ticked keeps showing it so it can be unticked. */}
                  {product?.requires_serial && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', color: 'var(--sb-text)', userSelect: 'none' }}>
                    <input
                      type="checkbox"
                      style={{ width: '15px', height: '15px', accentColor: 'var(--sb-primary)', cursor: 'pointer' }}
                      {...register('requires_serial')}
                    />
                    {t('products.requires_serial')}
                  </label>
                  )}
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', color: 'var(--sb-text)', userSelect: 'none' }}>
                    <input
                      type="checkbox"
                      style={{ width: '15px', height: '15px', accentColor: 'var(--sb-primary)', cursor: 'pointer' }}
                      {...register('is_active')}
                    />
                    {t('common.active')}
                  </label>
                </div>
              </div>
            </div>

            {/* Purchase */}
            <div style={S.card}>
              <div style={{ ...S.head, background: 'var(--t-success-soft)', color: 'var(--sb-success)' }}>
                {t('prodOcean.sec_purchase')}
              </div>
              <div style={S.body}>
                <div>
                  <Select
                    label={t('prodOcean.purchase_account')}
                    options={[
                      { value: '', label: t('prodOcean.purchase_account_default') },
                      ...coaAccounts
                        .filter((a) => a.is_active && (a.type === 'asset' || a.type === 'cogs' || a.type === 'expense'))
                        .map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
                    ]}
                    {...register('purchase_account_id')}
                  />
                  <p className="sb-form-hint" style={{ marginTop: '4px', lineHeight: '1.5' }}>
                    {t('prodOcean.purchase_account_hint')}
                  </p>
                </div>
                {inv.reorder_enabled && <Input label={t('products.min_stock')} type="number" step="0.001" {...register('min_stock_level')} />}
              </div>
            </div>

          </div>
          </fieldset>

          {saveMutation.error && (
            <p className="sb-alert sb-alert-danger" role="alert">
              {packError(t, saveMutation.error)}
            </p>
          )}

          {editMode && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '4px' }}>
              <Button
                type="button"
                variant="secondary"
                onClick={() => { reset(); setEditMode(false); }}
              >
                {t('common.cancel')}
              </Button>
              {partCheck.problem && <span role="status" className="sb-form-hint" style={{ alignSelf: 'center', margin: 0 }}>{t(`partRules.problem_${partCheck.problem}`)}</span>}
              <Button type="submit" loading={isSubmitting} disabled={isSubmitting || !!partCheck.problem || partCheck.checking}>{t('common.save')}</Button>
            </div>
          )}
        </form>
      )}
      {/* phase155 — renders nothing unless the company uses packs. */}
      {activeTab === 'details' && product && <ProductPacksCard product={product} />}

      {/* ── Stock tab ────────────────────────────────────────────────────── */}
      {activeTab === 'stock' && !isNew && id && company_id && (
        <ProductStockTab companyId={company_id} productId={id} unitId={product?.unit_id ?? null} />
      )}

      {/* ── Compatibility tab ────────────────────────────────────────────── */}
      {activeTab === 'compat' && autoParts && !isNew && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => { setCompatMakeId(''); setCompatModelId(''); setCompatGenId(''); setCompatVarId(''); setCompatYearFrom(''); setCompatYearTo(''); setCompatEngine(''); setCompatModal(true); }}><Plus size={15} aria-hidden="true" /> {t('common.add')} {t('products.compatibility')}</Button>
          </div>
          {compat.length === 0
            ? <div className="sb-card sb-empty" style={{ textAlign: 'center' }}>{t('products.no_compat')}</div>
            : <div className="flex flex-col gap-2">
                {compat.map((c) => (
                  <div key={c.id} className="sb-card sb-prod-row">
                    <div className="text-sm">
                      <span className="font-medium">{makeMap[c.make_id] ?? c.make_id}</span>
                      {c.model_id && <span className="ms-2 text-ink-secondary">{modelMap[c.model_id] ?? c.model_id}</span>}
                      {(c.year_from || c.year_to) && <span className="ms-2 text-ink-tertiary">{c.year_from}–{c.year_to}</span>}
                      {c.engine && <span className="ms-2 text-ink-tertiary">{c.engine}</span>}
                      {c.variant_id
                        ? <span className="sb-pill ms-2" style={{ marginTop: 0 }}>{t('products.fits_variant')}</span>
                        : c.generation_id
                          ? <span className="sb-pill sb-pill-muted ms-2" style={{ marginTop: 0 }}>{t('products.fits_generation')}</span>
                          : null}
                    </div>
                    <button type="button" onClick={() => removeCompatMutation.mutate(c.id)} className="sb-doc-line-del" aria-label={t('common.delete')} title={t('common.delete')}><Trash2 size={15} aria-hidden="true" /></button>
                  </div>
                ))}
              </div>
          }
        </div>
      )}

      {/* ── Suppliers tab ────────────────────────────────────────────────── */}
      {activeTab === 'suppliers' && !isNew && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => { setSupplierId(''); setSupplierSku(''); setSupplierModal(true); }}><Plus size={15} aria-hidden="true" /> {t('common.add')} {t('products.supplier_code')}</Button>
          </div>
          {supplierCodes.length === 0
            ? <div className="sb-card sb-empty" style={{ textAlign: 'center' }}>{t('products.no_supplier_codes')}</div>
            : <div className="flex flex-col gap-2">
                {supplierCodes.map((sc) => (
                  <div key={sc.id} className="sb-card sb-prod-row">
                    <div className="text-sm">
                      <span className="font-medium">{supplierMap[sc.supplier_id] ?? sc.supplier_id}</span>
                      <bdi dir="ltr" className="ms-3 font-mono text-xs text-ink-secondary">{sc.supplier_sku}</bdi>
                      {sc.last_purchase_price && <span className="ms-3 text-ink-tertiary">{t('products.last_price')}: {Number(sc.last_purchase_price).toFixed(moneyDp())}</span>}
                    </div>
                    <button type="button" onClick={() => removeSupplierMutation.mutate(sc.id)} className="sb-doc-line-del" aria-label={t('common.delete')} title={t('common.delete')}><Trash2 size={15} aria-hidden="true" /></button>
                  </div>
                ))}
              </div>
          }
        </div>
      )}

      {/* ── Images tab ──────────────────────────────────────────────────── */}
      {activeTab === 'images' && !isNew && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <Button size="sm" loading={uploadingImg} onClick={() => imgRef.current?.click()}>{t('products.upload_image')}</Button>
            <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f); e.target.value = ''; }} />
          </div>
          {(images ?? []).length === 0
            ? <div className="sb-card sb-empty" style={{ textAlign: 'center' }}>{t('products.no_images')}</div>
            : <div className="grid grid-cols-3 gap-4 sm:grid-cols-4">
                {(images ?? []).map((url, i) => (
                  <div key={i} className="sb-card aspect-square overflow-hidden" style={{ padding: 0 }}>
                    <img src={url} alt={t('prodOcean.image_alt', { n: i + 1 })} className="h-full w-full object-cover" />
                  </div>
                ))}
              </div>
          }
        </div>
      )}

      {isNew && activeTab !== 'details' && (
        <p className="py-8 text-center text-sm text-ink-tertiary">{t('products.save_first')}</p>
      )}

      {/* ── Compatibility modal ─────────────────────────────────────────── */}
      <Modal open={compatModal} onClose={() => setCompatModal(false)} title={t('products.add_compat')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-ink-primary">{t('products.make')} <span className="text-danger-500">*</span></label>
            <select className="h-10 rounded-input border border-border-strong bg-surface-subtle px-4 text-sm focus:border-brand-500 focus:outline-none" value={compatMakeId} onChange={(e) => { setCompatMakeId(e.target.value); setCompatModelId(''); setCompatGenId(''); setCompatVarId(''); }}>
              <option value="">{t('common.select')}</option>
              {makes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          {compatMakeId && (
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-ink-primary">{t('products.model')}</label>
              <select className="h-10 rounded-input border border-border-strong bg-surface-subtle px-4 text-sm focus:border-brand-500 focus:outline-none" value={compatModelId} onChange={(e) => { setCompatModelId(e.target.value); setCompatGenId(''); setCompatVarId(''); }}>
                <option value="">{t('products.all_models')}</option>
                {(models as VehicleModelRow[]).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          )}
          {compatModelId && (
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-ink-primary">{t('products.generation')}</label>
              <select className="h-10 rounded-input border border-border-strong bg-surface-subtle px-4 text-sm focus:border-brand-500 focus:outline-none" value={compatGenId} onChange={(e) => { setCompatGenId(e.target.value); setCompatVarId(''); }}>
                <option value="">{t('products.all_generations')}</option>
                {compatGenerations.map((g) => <option key={g.id} value={g.id}>{g.name}{(g.year_from || g.year_to) ? ` (${g.year_from ?? '…'}–${g.year_to ?? t('prodOcean.now')})` : ''}</option>)}
              </select>
            </div>
          )}
          {compatGenId && (
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-ink-primary">{t('products.variant')}</label>
              <select
                className="h-10 rounded-input border border-border-strong bg-surface-subtle px-4 text-sm focus:border-brand-500 focus:outline-none"
                value={compatVarId}
                onChange={(e) => {
                  const vid = e.target.value;
                  setCompatVarId(vid);
                  const v = compatVariants.find((x) => x.id === vid);
                  if (v) {
                    // Denormalise the variant into the free-text engine/year fields so the
                    // saved row stays human-readable in the list without a join.
                    const eng = compatEngines.find((en) => en.id === v.engine_id);
                    const desc = v.label || [eng?.engine_code, v.fuel_type, v.transmission].filter(Boolean).join(' · ');
                    if (desc) setCompatEngine(desc);
                    if (v.year_from) setCompatYearFrom(String(v.year_from));
                    if (v.year_to) setCompatYearTo(String(v.year_to));
                  }
                }}
              >
                <option value="">{t('products.all_variants')}</option>
                {compatVariants.map((v) => {
                  const eng = compatEngines.find((en) => en.id === v.engine_id);
                  const lbl = v.label || [eng?.engine_code, v.fuel_type, v.transmission].filter(Boolean).join(' · ') || t('products.variant');
                  return <option key={v.id} value={v.id}>{lbl}</option>;
                })}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Input label={t('products.year_from')} type="number" value={compatYearFrom} onChange={(e) => setCompatYearFrom(e.target.value)} />
            <Input label={t('products.year_to')} type="number" value={compatYearTo} onChange={(e) => setCompatYearTo(e.target.value)} />
          </div>
          <Input label={t('products.engine')} value={compatEngine} onChange={(e) => setCompatEngine(e.target.value)} />
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCompatModal(false)}>{t('common.cancel')}</Button>
            <Button loading={addCompatMutation.isPending} disabled={!compatMakeId} onClick={() => addCompatMutation.mutate()}>{t('common.save')}</Button>
          </div>
        </div>
      </Modal>

      {/* ── Supplier code modal ─────────────────────────────────────────── */}
      <Modal open={supplierModal} onClose={() => setSupplierModal(false)} title={t('products.add_supplier_code')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-ink-primary">{t('products.supplier')} <span className="text-danger-500">*</span></label>
            <select className="h-10 rounded-input border border-border-strong bg-surface-subtle px-4 text-sm focus:border-brand-500 focus:outline-none" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">{t('common.select')}</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <Input label={t('products.supplier_sku')} required value={supplierSku} onChange={(e) => setSupplierSku(e.target.value)} />
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSupplierModal(false)}>{t('common.cancel')}</Button>
            <Button loading={addSupplierMutation.isPending} disabled={!supplierId || !supplierSku} onClick={() => addSupplierMutation.mutate()}>{t('common.save')}</Button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
