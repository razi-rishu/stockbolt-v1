import { errorText } from '@/lib/plain-error';
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Textarea } from '@/ui/textarea';
import { Select } from '@/ui/select';
import { Modal } from '@/ui/modal';
import type { Column } from '@/ui/table';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { Plus, Search, Merge } from 'lucide-react';
import ImportExportButton from '@/modules/settings/import-export/ImportExportButton';
import type { BrandRow } from '@/data/adapter';
import { useFormInvalidBanner } from '@/hooks/use-form-invalid-banner';
import { FormErrorBanner } from '@/ui/form-error-banner';
import { usePartRules } from '@/hooks/use-part-rules';
import { BRAND_CODE_MAX, brandCode } from '@/lib/part-rules';
import { useArabicEnabled } from '@/hooks/use-arabic-enabled';
import { LoadingSkeleton } from '@/ui/states';

const schema = z.object({
  name:         z.string().min(1),
  name_ar:      z.string(),
  sku_code:     z.string(),
  country:      z.string(),
  manufacturer: z.string(),
  website:      z.string(),
  description:  z.string(),
});
type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = { name: '', name_ar: '', sku_code: '', country: '', manufacturer: '', website: '', description: '' };

export default function BrandsPage() {
  const { t } = useTranslation();
  const arabicOn = useArabicEnabled();   // India companies: English only
  const { company_id } = useAuthStore();
  const partRules = usePartRules();      // phase222 — SKU code per brand
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BrandRow | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [keepId, setKeepId] = useState('');
  const [dupId, setDupId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: brands = [], isLoading } = useQuery({
    queryKey: ['brands', company_id],
    queryFn: () => getAdapter().brands.list(company_id!),
    enabled: !!company_id,
  });

  const { onInvalid, bannerMessage, clearBanner } = useFormInvalidBanner('brands');
  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  function openAdd() {
    setEditing(null);
    reset(EMPTY);
    setOpen(true);
  }

  function openEdit(row: BrandRow) {
    setEditing(row);
    reset({
      name: row.name, name_ar: row.name_ar ?? '', sku_code: row.sku_code ?? '',
      country: row.country ?? '', manufacturer: row.manufacturer ?? '',
      website: row.website ?? '', description: row.description ?? '',
    });
    setOpen(true);
  }

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async (values: FormValues) => {
      // Every field is sent, filled or not: leaving the empty ones out meant a
      // cleared country or website was never removed.
      const row = {
        company_id: company_id!, name: values.name, name_ar: values.name_ar || null,
        country: values.country || null, manufacturer: values.manufacturer || null,
        website: values.website || null, description: values.description || null,
        ...(partRules ? { sku_code: brandCode(values.sku_code) } : {}),
      };
      if (editing) {
        await getAdapter().brands.update(editing.id, row);
      } else {
        await getAdapter().brands.create(row);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['brands', company_id] });
      setOpen(false);
    },
  });

  // phase222 — the code is required and used by one brand only. The database
  // keeps it unique as well; this says which brand has it.
  function checkCode(v: FormValues): boolean {
    if (!partRules) return true;
    const code = brandCode(v.sku_code);
    const other = brands.find((b) => b.id !== editing?.id && b.sku_code === code);
    const message = !code ? t('partRules.code_required')
      : code.length > BRAND_CODE_MAX ? t('partRules.code_hint')
      : other ? t('partRules.code_taken', { brand: other.name }) : null;
    if (message) setError('sku_code', { message });
    return !message;
  }

  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: (id: string) => getAdapter().brands.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brands', company_id] }),
  });

  const mergeMutation = useMutation({
    mutationFn: () => getAdapter().brands.merge(keepId, dupId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['brands', company_id] });
      qc.invalidateQueries({ queryKey: ['products', company_id] });
      setMergeOpen(false);
      setKeepId(''); setDupId('');
    },
  });

  async function handleLogoUpload(brandId: string, file: File) {
    setUploading(brandId);
    try {
      const url = await getAdapter().brands.uploadLogo(company_id!, brandId, file);
      await getAdapter().brands.update(brandId, { logo_url: url });
      qc.invalidateQueries({ queryKey: ['brands', company_id] });
    } finally {
      setUploading(null);
    }
  }

  const q = search.trim().toLowerCase();
  const filtered = q
    ? brands.filter((b) => {
        return [b.name, b.sku_code, b.manufacturer, b.country].some((s) => s?.toLowerCase().includes(q));
      })
    : brands;

  const columns: Column<BrandRow>[] = [
    {
      key: 'logo', header: '', width: '56px',
      render: (r) => (
        <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-card border border-border-subtle bg-surface-muted">
          {r.logo_url
            ? <img src={r.logo_url} alt={r.name} className="h-full w-full object-contain" />
            : <span className="text-xs font-semibold text-ink-tertiary">{r.name[0]}</span>}
        </div>
      ),
    },
    {
      key: 'name', sortValue: (r) => r.name, header: t('catalog.brands.name'),
      render: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          {r.name_ar && <div className="text-xs text-ink-tertiary" dir="rtl">{r.name_ar}</div>}
        </div>
      ),
    },
    ...(partRules ? [{
      key: 'sku_code', sortValue: (r: BrandRow) => r.sku_code, header: t('partRules.code'),
      render: (r: BrandRow) => r.sku_code ? <bdi dir="ltr" className="font-medium">{r.sku_code}</bdi> : <span className="sb-pill sb-pill-warn" style={{ marginTop: 0 }}>{t('partRules.code_missing')}</span>,
    }] : []),
    { key: 'manufacturer', sortValue: (r) => r.manufacturer, header: t('catalog.brands.manufacturer'), render: (r) => r.manufacturer ?? '—' },
    { key: 'country', sortValue: (r) => r.country, header: t('catalog.brands.country'), render: (r) => r.country ?? '—' },
    {
      key: 'actions', header: '', width: '170px', align: 'end',
      render: (r) => (
        <div className="flex justify-end gap-2">
          <button
            onClick={(e) => { e.stopPropagation(); fileRef.current?.setAttribute('data-brand-id', r.id); fileRef.current?.click(); }}
            disabled={uploading === r.id}
            className="text-xs text-ink-secondary hover:underline disabled:opacity-50"
          >
            {uploading === r.id ? t('common.loading') : t('catalog.brands.upload_logo')}
          </button>
          <button onClick={(e) => { e.stopPropagation(); openEdit(r); }} className="text-xs text-brand-600 hover:underline">{t('common.edit')}</button>
          <button onClick={(e) => { e.stopPropagation(); if (confirm(t('common.confirm_delete'))) deleteMutation.mutate(r.id); }} className="text-xs text-danger-500 hover:underline">{t('common.delete')}</button>
        </div>
      ),
    },
  ];

  const brandOptions = [{ value: '', label: t('common.select') }, ...brands.map((b) => ({ value: b.id, label: b.name }))];

  // Ocean Teal (UI v1.1): look only — same search, logo upload, add / edit,
  // delete and merge as before.
  return (
    <OceanPage
      testid="brands-ocean"
      title={t('settingsNav.items.brands.title')}
      subtitle={t('settingsPages.brands.count', { count: brands.length })}
      actions={<>
        <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => { setKeepId(''); setDupId(''); setMergeOpen(true); }}><Merge size={18} aria-hidden="true" />{t('catalog.brands.merge')}</button>
        <span className="sb-clist-io"><ImportExportButton moduleKey="brands" /></span>
        <button type="button" className="sb-primary-btn sb-btn-inline" onClick={openAdd}><Plus size={18} aria-hidden="true" />{t('catalog.brands.add')}</button>
      </>}
      below={
        <label className="sb-search">
          <Search size={18} className="sb-icon" aria-hidden="true" />
          <span className="sr-only">{t('catalog.brands.search')}</span>
          <input type="search" placeholder={t('catalog.brands.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      }
    >

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const brandId = fileRef.current?.getAttribute('data-brand-id');
          if (file && brandId) handleLogoUpload(brandId, file);
          e.target.value = '';
        }}
      />

      {isLoading
        ? <LoadingSkeleton />
        : <OceanTable search={false} columns={columns} rows={filtered} keyFn={(r) => r.id} emptyMessage={t('catalog.brands.empty')} sortId="brands" />
      }

      {/* Add / Edit modal */}
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? t('catalog.brands.edit') : t('catalog.brands.add')}>
        <form onSubmit={handleSubmit((v) => { clearBanner(); return checkCode(v) ? saveMutation.mutateAsync(v).catch(() => undefined) : undefined; }, onInvalid)} className="sb-ocean sb-form sb-modal-form">
          <FormErrorBanner message={bannerMessage} onDismiss={clearBanner} />
          <Input label={t('catalog.brands.name')} required error={errors.name?.message} {...register('name')} />
          {partRules && <Input label={t('partRules.code')} required dir="ltr" placeholder={t('partRules.code_ph')} hint={t('partRules.code_hint')} error={errors.sku_code?.message} {...register('sku_code')} />}
          {arabicOn && (
          <Input label={t('catalog.brands.name_ar')} dir="rtl" {...register('name_ar')} />
          )}
          <div className="grid grid-cols-2 gap-4">
            <Input label={t('catalog.brands.manufacturer')} {...register('manufacturer')} />
            <Input label={t('catalog.brands.country')} {...register('country')} />
          </div>
          <Input label={t('catalog.brands.website')} placeholder="https://" {...register('website')} />
          <Textarea label={t('catalog.brands.description')} rows={2} {...register('description')} />
          {saveMutation.error && <p className="text-xs text-danger-500">{errorText(saveMutation.error)}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" loading={isSubmitting}>{t('common.save')}</Button>
          </div>
        </form>
      </Modal>

      {/* Merge duplicates modal */}
      <Modal size="dialog" open={mergeOpen} onClose={() => setMergeOpen(false)} title={t('catalog.brands.merge_title')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <Select label={t('catalog.brands.merge_keep')} options={brandOptions} value={keepId} onChange={(e) => setKeepId(e.target.value)} />
          <Select label={t('catalog.brands.merge_dup')} options={brandOptions} value={dupId} onChange={(e) => setDupId(e.target.value)} />
          <p className="rounded-card border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">{t('catalog.brands.merge_warn')}</p>
          {keepId && dupId && keepId === dupId && <p className="text-xs text-danger-500">{t('catalog.brands.merge_same')}</p>}
          {mergeMutation.error && <p className="text-xs text-danger-500">{errorText(mergeMutation.error)}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMergeOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" loading={mergeMutation.isPending} disabled={!keepId || !dupId || keepId === dupId} onClick={() => mergeMutation.mutate()}>{t('catalog.brands.merge_cta')}</Button>
          </div>
        </div>
      </Modal>
    </OceanPage>
  );
}
