/**
 * phase222 — part number, cross-references, brand, make and SKU, with Generate
 * SKU and the duplicate alerts. The same block in the new-item form, the edit
 * form and quick-create, for companies the part rules are on for.
 */
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Wand2 } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Field, Input, Select } from '@/ui/primitives';
import { BRAND_CODE_MAX, brandCode, generateSku, type PartBrand, type PartValues } from '@/lib/part-rules';
import type { PartCheck } from '@/hooks/use-part-rules';
import { PartDuplicateAlert, SkuTakenAlert } from './part-duplicate-alert';

/** "Bosch has no SKU code" — and the box to add it without leaving the form. */
function BrandCodePrompt({ brand, brands }: { brand: PartBrand; brands: PartBrand[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const company_id = useAuthStore((s) => s.company_id);
  const [code, setCode] = useState('');
  const clean = brandCode(code);
  const taken = brands.find((b) => b.id !== brand.id && b.sku_code === clean && clean);
  const save = useMutation({
    mutationFn: () => getAdapter().brands.update(brand.id, { sku_code: clean }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brands', company_id] }),
  });
  return (
    <section role="alert" className="sb-part-alert" data-testid="part-brand-no-code">
      <p>{t('partRules.brand_no_code', { brand: brand.name })}</p>
      <div className="sb-part-inline">
        <div><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} dir="ltr" placeholder={t('partRules.code_ph')} ariaLabel={t('partRules.code')} /></div>
        <button type="button" className="sb-primary-btn sb-btn-inline sb-part-btn" disabled={!clean || clean.length > BRAND_CODE_MAX || !!taken || save.isPending} onClick={() => save.mutate()}>
          {t('partRules.save_code')}
        </button>
      </div>
      <p className="sb-form-hint">{taken ? t('partRules.code_taken', { brand: taken.name }) : t('partRules.code_hint')}</p>
      {save.error && <p>{save.error.message}</p>}
    </section>
  );
}

export type PartPatch = Partial<Pick<PartValues, 'sku' | 'brand_id' | 'oe_number' | 'replacement_numbers' | 'country_of_origin' | 'no_part_number' | 'shared_number_ok'>>;

export function PartFields({ values, onChange, brands, check, onCancel, brandAction }: {
  values: PartValues;
  onChange: (patch: PartPatch) => void;
  brands: PartBrand[];
  check: PartCheck;
  onCancel: () => void;
  /** The form's own "add a brand" button. */
  brandAction?: ReactNode;
}) {
  const { t } = useTranslation();
  const goods = values.type === 'goods';
  const brand = brands.find((b) => b.id === values.brand_id);
  const generated = generateSku(brand?.sku_code, values.oe_number);
  // "Keep separate" was said about the number and brand on screen then.
  const identity = (patch: PartPatch) => onChange({ ...patch, shared_number_ok: false });
  return (
    <div className="sb-part-fields" data-testid="part-fields">
      {goods && <>
        <div className="sb-part-grid">
          <div>
            <Field label={t('partRules.part_number')} required={!values.no_part_number}>
              <Input value={values.oe_number} dir="ltr" disabled={values.no_part_number} ariaLabel={t('partRules.part_number')}
                onChange={(e) => identity({ oe_number: e.target.value })} placeholder="4D0411327E" />
            </Field>
            <label className="sb-part-none">
              <input type="checkbox" checked={values.no_part_number} data-testid="part-none"
                onChange={(e) => identity(e.target.checked ? { no_part_number: true, oe_number: '' } : { no_part_number: false })} />
              {t('partRules.no_part_number')}
            </label>
          </div>
          <Field label={t('partRules.cross_refs')} hint={t('partRules.cross_refs_hint')}>
            <Input value={values.replacement_numbers} dir="ltr" ariaLabel={t('partRules.cross_refs')}
              onChange={(e) => identity({ replacement_numbers: e.target.value })} placeholder="4D0411327D, 4D0411327G" />
          </Field>
          <Field label={t('products.brand')} required>
            <div className="sb-part-inline">
              <div>
                <Select value={values.brand_id ?? ''} onChange={(e) => identity({ brand_id: e.target.value || null })}>
                  <option value="">{t('pwOcean.select')}</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}{b.sku_code ? ` (${b.sku_code})` : ''}</option>)}
                </Select>
              </div>
              {brandAction}
            </div>
          </Field>
          <Field label={t('partRules.make')} hint={t('partRules.make_hint')}>
            <Input value={values.country_of_origin} ariaLabel={t('partRules.make')} onChange={(e) => onChange({ country_of_origin: e.target.value })} placeholder={t('pwOcean.origin_ph')} />
          </Field>
        </div>
        {check.brand_without_code && <BrandCodePrompt key={check.brand_without_code.id} brand={check.brand_without_code} brands={brands} />}
        <PartDuplicateAlert hits={check.number_hits} separate={values.shared_number_ok} same_details={check.problem === 'same_details'}
          onSeparate={(v) => onChange({ shared_number_ok: v })} onCancel={onCancel} />
      </>}
      <Field label={t('products.sku')} required hint={goods && !generated ? t('partRules.generate_hint') : undefined}>
        <div className="sb-part-inline">
          <div><Input value={values.sku} dir="ltr" ariaLabel={t('products.sku')} onChange={(e) => onChange({ sku: e.target.value })} placeholder={t('pwOcean.sku_ph')} /></div>
          {goods && (
            <button type="button" className="sb-secondary-btn sb-btn-inline sb-part-btn" disabled={!generated}
              onClick={() => onChange({ sku: generated })} data-testid="part-generate-sku">
              <Wand2 size={15} aria-hidden="true" /> {t('partRules.generate')}
            </button>
          )}
        </div>
      </Field>
      {check.sku_hit && <SkuTakenAlert hit={check.sku_hit} />}
    </div>
  );
}
