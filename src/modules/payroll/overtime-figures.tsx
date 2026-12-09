/**
 * phase184 — overtime rates, editable per company (Payroll settings → Pay
 * rules). The country's standard figures come from the database
 * (overtime_settings); only what the company changes is saved, in
 * hr_settings.overtime_params. The database works out every overtime amount
 * from these (one calculation, _overtime_amount).
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { OvertimeParams } from '@/data/adapter';

type Key = keyof OvertimeParams;
const RATES: Key[] = ['rate_normal', 'rate_rest', 'rate_holiday'];
const pct = (m: number) => Math.round(m * 10000) / 100;

export function OvertimeFigures({ overrides, canWrite, onChange }: {
  overrides: Partial<OvertimeParams> | null | undefined; canWrite: boolean;
  onChange: (next: Partial<OvertimeParams> | null) => void;
}) {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['overtime-defaults'], queryFn: () => getAdapter().payroll.overtimeDefaults() });
  const defaults = q.data;
  if (!defaults) return null;
  const eff: OvertimeParams = { ...defaults, ...(overrides ?? {}) };
  const changed = Object.keys(overrides ?? {}).length > 0;

  // Keep only what differs from the standard figures.
  const set = (k: Key, v: unknown) => {
    const next: Record<string, unknown> = { ...(overrides ?? {}), [k]: v };
    if (JSON.stringify(v) === JSON.stringify(defaults[k])) delete next[k];
    onChange(Object.keys(next).length ? (next as Partial<OvertimeParams>) : null);
  };
  const hourly = (Number(eff.days_per_month) || 1) * (Number(eff.hours_per_day) || 1);

  return (
    <div className="sb-eos-figures" data-testid="ot-figures">
      <div className="flex items-center gap-3">
        <p className="sb-e360-sec" style={{ margin: 0 }}>{t('payOt.figures')}</p>
        {changed && <span className="sb-e360-muted" style={{ fontSize: 12 }}>{t('payEos.changed')}</span>}
        {changed && canWrite && (
          <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => onChange(null)} data-testid="ot-reset">
            <RotateCcw size={13} aria-hidden="true" /> {t('payEos.reset')}
          </button>
        )}
      </div>
      <p className="sb-e360-muted" style={{ margin: '4px 0 10px', fontSize: 13 }}>
        {t('payOt.figures_hint', { wage: t(`payEos.wb_${eff.wage_basis}`), n: hourly })}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select label={t('payEos.f_wage_basis')} disabled={!canWrite} value={eff.wage_basis} data-testid="ot-wage_basis"
          onChange={(e) => set('wage_basis', e.target.value)}
          options={(['basic', 'basic_housing', 'gross'] as const).map((k) => ({ value: k, label: t(`payEos.wb_${k}`) }))} />
        {(['days_per_month', 'hours_per_day'] as const).map((k) => (
          <Input key={k} label={t(`payOt.f_${k}`)} dir="ltr" type="number" min="1" step="any" disabled={!canWrite}
            value={String(eff[k])} data-testid={`ot-${k}`}
            onChange={(e) => set(k, Math.max(Number(e.target.value) || 1, 1))} />
        ))}
        {RATES.map((k) => (
          <Input key={k} label={t(`payOt.f_${k}`)} dir="ltr" type="number" min="100" step="any" disabled={!canWrite}
            value={String(pct(Number(eff[k])))} data-testid={`ot-${k}`}
            onChange={(e) => set(k, Math.max(Number(e.target.value) || 0, 0) / 100)} />
        ))}
      </div>
    </div>
  );
}
