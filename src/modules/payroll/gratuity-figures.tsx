/**
 * phase180 — the gratuity rule's figures, editable per company (Payroll
 * settings). The standard figures come from the database
 * (gratuity_rule_defaults); only what the company changes is saved, in
 * hr_settings.gratuity_params. The same figures drive the monthly accrual,
 * the employee list and the final settlement (one calculation, _gratuity_due).
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { GratuityParams, GratuityRule, SocialScheme } from '@/data/adapter';

type Key = keyof GratuityParams;
const NUM_KEYS: Key[] = ['days_first', 'first_years', 'days_after', 'month_days', 'min_years', 'contract_min_years', 'cap_months', 'cap_amount'];
// Fields a blank input turns off (no contract rule, no cap).
const NULLABLE: Key[] = ['contract_min_years', 'cap_months', 'cap_amount'];
// phase192 — rules whose law changed (Oman 2023, Bahrain SIO 2024): service up
// to old_until counts at these old rates.
const OLD_KEYS: Key[] = ['old_days_first', 'old_first_years', 'old_days_after'];

export function GratuityFigures({ rule, overrides, canWrite, onChange }: {
  rule: GratuityRule; overrides: Partial<GratuityParams> | null | undefined; canWrite: boolean;
  onChange: (next: Partial<GratuityParams> | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const q = useQuery({ queryKey: ['gratuity-defaults', rule], queryFn: () => getAdapter().payroll.gratuityRuleDefaults(rule), enabled: rule !== 'none' });
  const defaults = q.data;
  const schemes = useQuery<SocialScheme[]>({ queryKey: ['social-schemes'], queryFn: () => getAdapter().payroll.listSocialSchemes(),
    enabled: rule !== 'none' && !!defaults?.skip_schemes?.length });
  if (rule === 'none' || !defaults) return null;
  const eff: GratuityParams = { ...defaults, ...(overrides ?? {}) };
  const changed = Object.keys(overrides ?? {}).length > 0;

  // Keep only what differs from the standard figures.
  const set = (k: Key, v: unknown) => {
    const next: Record<string, unknown> = { ...(overrides ?? {}), [k]: v };
    if (JSON.stringify(v) === JSON.stringify(defaults[k])) delete next[k];
    onChange(Object.keys(next).length ? (next as Partial<GratuityParams>) : null);
  };
  const num = (k: Key) => (
    <Input key={k} label={t(`payEos.f_${k}`)} dir="ltr" type="number" min="0" step="any" disabled={!canWrite}
      value={eff[k] == null ? '' : String(eff[k])} data-testid={`eos-${k}`}
      onChange={(e) => set(k, e.target.value === '' ? (NULLABLE.includes(k) ? null : 0) : Number(e.target.value))} />
  );
  const bands = eff.resignation ?? [];
  const skip = (eff.skip_schemes ?? []).map((c) => {
    const sc = schemes.data?.find((x) => x.code === c);
    return sc ? (i18n.language === 'ar' && sc.name_ar ? sc.name_ar : sc.name) : t(`payEos.scheme_${c}`, { defaultValue: c });
  });

  return (
    <div className="sb-eos-figures" data-testid="eos-figures">
      <div className="flex items-center gap-3">
        <p className="sb-e360-sec" style={{ margin: 0 }}>{t('payEos.figures')}</p>
        {changed && <span className="sb-e360-muted" style={{ fontSize: 12 }}>{t('payEos.changed')}</span>}
        {changed && canWrite && (
          <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => onChange(null)} data-testid="eos-reset">
            <RotateCcw size={13} aria-hidden="true" /> {t('payEos.reset')}
          </button>
        )}
      </div>
      <p className="sb-e360-muted" style={{ margin: '4px 0 10px', fontSize: 13 }}>{t('payEos.figures_hint')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
        {NUM_KEYS.map(num)}
        <Select label={t('payEos.f_wage_basis')} disabled={!canWrite} value={eff.wage_basis}
          onChange={(e) => set('wage_basis', e.target.value)}
          options={(['basic', 'basic_housing', 'gross'] as const).map((k) => ({ value: k, label: t(`payEos.wb_${k}`) }))} />
        <Select label={t('payEos.f_part_year')} disabled={!canWrite} value={eff.part_year}
          onChange={(e) => set('part_year', e.target.value)}
          options={(['prorata', 'over_half'] as const).map((k) => ({ value: k, label: t(`payEos.py_${k}`) }))} />
        <label className="flex items-center gap-2 md:col-span-2" style={{ fontSize: 13, alignSelf: 'end', paddingBottom: 8 }}>
          <input type="checkbox" disabled={!canWrite} checked={!!eff.exclude_unpaid} onChange={(e) => set('exclude_unpaid', e.target.checked)} />
          <span>{t('payEos.f_exclude_unpaid')}</span>
        </label>
      </div>
      {defaults.min_wage_share != null && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4" style={{ marginTop: 12 }}>
          <Input label={t('payEos.f_min_wage_share')} dir="ltr" type="number" min="0" max="100" step="any" disabled={!canWrite}
            value={eff.min_wage_share == null ? '' : String(Math.round(eff.min_wage_share * 10000) / 100)} data-testid="eos-min_wage_share"
            onChange={(e) => set('min_wage_share', e.target.value === '' ? 0 : Math.min(Math.max(Number(e.target.value) || 0, 0), 100) / 100)} />
          <p className="sb-e360-muted sm:col-span-1 md:col-span-3" style={{ margin: 0, fontSize: 13, alignSelf: 'end', paddingBottom: 8 }}>{t('payEos.min_wage_share_hint')}</p>
        </div>
      )}
      {defaults.old_until != null && (
        <>
          <p className="sb-e360-sec" style={{ margin: '14px 0 6px', fontSize: 13 }}>{t('payEos.old_rates')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
            <Input label={t('payEos.f_old_until')} dir="ltr" type="date" disabled={!canWrite} value={eff.old_until ?? ''} data-testid="eos-old_until"
              onChange={(e) => set('old_until', e.target.value || defaults.old_until)} />
            {OLD_KEYS.map(num)}
          </div>
        </>
      )}
      {skip.length > 0 && <p className="sb-e360-muted" style={{ margin: '10px 0 0', fontSize: 13 }} data-testid="eos-skip">{t('payEos.skip_schemes', { schemes: skip.join(', ') })}</p>}
      <p className="sb-e360-sec" style={{ margin: '14px 0 6px', fontSize: 13 }}>{t('payEos.resignation')}</p>
      {bands.length === 0 ? <p className="sb-e360-muted" style={{ margin: 0, fontSize: 13 }}>{t('payEos.resign_full')}</p> : (
        <ul className="sb-eos-bands">
          {bands.map((b, i) => (
            <li key={i}>
              <span>{t('payEos.band_under', { years: b.under })}</span>
              <Input aria-label={t('payEos.band_share')} dir="ltr" type="number" min="0" max="100" step="any" disabled={!canWrite}
                value={String(Math.round(b.share * 10000) / 100)}
                onChange={(e) => set('resignation', bands.map((x, j) => (j === i ? { ...x, share: Math.min(Math.max(Number(e.target.value) || 0, 0), 100) / 100 } : x)))} />
              <span>%</span>
            </li>
          ))}
          <li className="sb-e360-muted">{t('payEos.band_rest', { years: bands[bands.length - 1].under })}</li>
        </ul>
      )}
    </div>
  );
}
