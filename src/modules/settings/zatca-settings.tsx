/**
 * Settings → ZATCA e-invoicing (Saudi Arabia, phase 2, Z3 / phase195).
 *
 * The company connects StockBolt to ZATCA once: it gets a one-time code
 * (OTP) from its Fatoora portal and types it here. The server makes the
 * signing key, gets ZATCA's certificate, passes ZATCA's six compliance checks
 * and keeps the key in Vault — it never reaches the browser. This page shows
 * readiness, the connection and the checks. Sending invoices is Z4.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, Loader2, ShieldCheck } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { formatDate } from '@/lib/locale';
import { isSaudiVatNumber } from '@/lib/einvoice/zatca';
import { OceanPage } from '@/components/ocean-list';
import { Input } from '@/ui/input';
import { ZatcaSending } from './zatca-sending';
import { ZatcaOnboardError, type Company, type ZatcaCheckResult, type ZatcaDevice, type ZatcaEnvironment } from '@/data/adapter';

type SaudiCompany = Company & {
  registration_number?: string | null; address_street?: string | null; address_building_number?: string | null;
  address_district?: string | null; address_postal?: string | null;
};
const has = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
// ZATCA's developer sandbox hands out fake certificates: local builds only.
const ENVIRONMENTS: ZatcaEnvironment[] = import.meta.env.DEV ? ['simulation', 'production', 'sandbox'] : ['simulation', 'production'];

function readiness(c: SaudiCompany) {
  return [
    { key: 'vat', ok: !!c.is_tax_registered && isSaudiVatNumber(c.tax_id ?? '') },
    { key: 'cr', ok: has(c.registration_number) },
    { key: 'street', ok: has(c.address_street) },
    { key: 'building_number', ok: /^\d{4}$/.test(c.address_building_number ?? '') },
    { key: 'district', ok: has(c.address_district) },
    { key: 'city', ok: has(c.city) },
    { key: 'postal_code', ok: /^\d{5}$/.test(c.address_postal ?? '') },
  ];
}

/** 'zatca:missing:cr,street' → one translated sentence; other codes → their message. */
function errorText(t: (k: string, o?: Record<string, unknown>) => string, e: unknown): { text: string; detail: string | null } {
  const code = e instanceof ZatcaOnboardError ? e.code : e instanceof Error ? e.message : String(e);
  const detail = e instanceof ZatcaOnboardError ? e.detail : null;
  const m = /zatca:(missing:)?([a-z_:,]+)/.exec(code);
  if (!m) return { text: code, detail };
  if (m[1]) return { text: t('zatcaOnb.err.missing', { list: m[2].split(',').map((k) => t(`zatcaOnb.ready.${k}`)).join(', ') }), detail };
  return { text: t(`zatcaOnb.err.${m[2].replace(/:/g, '_')}`, { defaultValue: t('zatcaOnb.err.failed_server') }), detail };
}

function CheckList({ checks }: { checks: ZatcaCheckResult[] }) {
  const { t } = useTranslation();
  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }} data-testid="zatca-checks">
      {checks.map((k) => (
        <li key={`${k.kind}-${k.doc_type}`}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {k.passed
              ? <CheckCircle2 size={18} style={{ color: 'var(--sb-success)' }} aria-label={t('zatcaOnb.passed')} />
              : <CircleAlert size={18} style={{ color: 'var(--sb-danger)' }} aria-label={t('zatcaOnb.failed')} />}
            <span>{t(`zatcaOnb.doc.${k.kind}_${k.doc_type}`)}</span>
            {k.status && <bdi dir="ltr" className="sb-form-hint" style={{ margin: 0 }}>{k.status}</bdi>}
          </span>
          {[...k.errors, ...k.warnings].map((m) => <bdi key={m} dir="ltr" className="sb-form-hint" style={{ display: 'block', marginInlineStart: 26 }}>{m}</bdi>)}
        </li>
      ))}
    </ul>
  );
}

function Connection({ device }: { device: ZatcaDevice | null | undefined }) {
  const { t } = useTranslation();
  if (!device || device.status !== 'onboarded') return <p className="sb-form-hint" style={{ margin: 0 }}>{t('zatcaOnb.not_connected')}</p>;
  return (
    <div className="sb-form-stack">
      <p className={`sb-alert ${device.environment === 'production' ? 'sb-alert-good' : 'sb-alert-warn'}`} role="status" style={{ margin: 0 }}>
        {t('zatcaOnb.connected', { environment: t(`zatcaOnb.env.${device.environment}`) })}
      </p>
      <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 16px', margin: 0 }}>
        <dt className="sb-form-hint">{t('zatcaOnb.onboarded_at')}</dt><dd style={{ margin: 0 }}>{device.onboarded_at ? formatDate(device.onboarded_at.slice(0, 10)) : '—'}</dd>
        <dt className="sb-form-hint">{t('zatcaOnb.expires_at')}</dt><dd style={{ margin: 0 }}>{device.certificate_expires_at ? formatDate(device.certificate_expires_at.slice(0, 10)) : '—'}</dd>
        <dt className="sb-form-hint">{t('zatcaOnb.counter')}</dt><dd style={{ margin: 0 }} dir="ltr">{device.invoice_counter}</dd>
      </dl>
    </div>
  );
}

export default function ZatcaSettingsPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('settings.write');
  const qc = useQueryClient();
  const [environment, setEnvironment] = useState<ZatcaEnvironment>('simulation');
  const [otp, setOtp] = useState('');

  const { data: company } = useQuery<Company | null>({
    queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), enabled: !!company_id,
  });
  const { data: device, isLoading } = useQuery<ZatcaDevice | null>({
    queryKey: ['zatca_device', company_id], queryFn: () => getAdapter().zatca.getDevice(), enabled: !!company_id,
  });
  const onboard = useMutation({
    mutationFn: () => getAdapter().zatca.onboard({ environment, otp: otp.trim() }),
    onSettled: () => { setOtp(''); qc.invalidateQueries({ queryKey: ['zatca_device', company_id] }); },
  });

  if (company && company.country_code !== 'SA') {
    return <OceanPage title={t('zatcaOnb.title')}><div className="sb-card sb-empty">{t('zatcaOnb.saudi_only')}</div></OceanPage>;
  }
  const ready = company ? readiness(company as SaudiCompany) : [];
  const allReady = ready.length > 0 && ready.every((r) => r.ok);
  const err = onboard.error ? errorText(t, onboard.error) : null;
  const checks = onboard.data?.checks ?? (onboard.error instanceof ZatcaOnboardError && onboard.error.checks.length ? onboard.error.checks : device?.checks) ?? [];
  const submit = () => {
    if (environment === 'production' && !window.confirm(t('zatcaOnb.production_confirm'))) return;
    onboard.mutate();
  };

  return (
    <OceanPage title={t('zatcaOnb.title')} subtitle={t('zatcaOnb.subtitle')}>
      <div className="sb-form-stack" data-testid="zatca-settings">
        <section className="sb-card">
          <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('zatcaOnb.ready_title')}</h2>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {ready.map((k) => (
              <li key={k.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {k.ok
                  ? <CheckCircle2 size={18} style={{ color: 'var(--sb-success)' }} aria-label={t('zatcaOnb.passed')} />
                  : <CircleAlert size={18} style={{ color: 'var(--sb-warning)' }} aria-label={t('zatcaOnb.missing')} />}
                <span>{t(`zatcaOnb.ready.${k.key}`)}</span>
              </li>
            ))}
          </ul>
          <p style={{ marginBottom: 0 }}><Link to="/settings/company" className="text-brand-600" style={{ fontWeight: 600 }}>{t('zatcaOnb.company_edit')}</Link></p>
        </section>

        <section className="sb-card">
          <div className="sb-form-head">
            <span className="sb-form-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
            <span style={{ minWidth: 0 }}>
              <h2 className="sb-form-title">{t('zatcaOnb.connect_title')}</h2>
              <p className="sb-form-hint">{t('zatcaOnb.connect_hint')}</p>
            </span>
          </div>
          {isLoading ? <Loader2 size={18} className="sb-spin" aria-label={t('common.loading')} /> : <Connection device={device} />}

          {canWrite && (
            <div className="sb-form-grid" style={{ marginTop: 16 }}>
              <label className="sb-select-field">
                <span className="sb-select-label">{t('zatcaOnb.environment')}</span>
                <select className="sb-field" value={environment} onChange={(e) => setEnvironment(e.target.value as ZatcaEnvironment)}>
                  {ENVIRONMENTS.map((env) => <option key={env} value={env}>{t(`zatcaOnb.env.${env}`)}</option>)}
                </select>
              </label>
              <Input label={t('zatcaOnb.otp')} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={otp} hint={t(`zatcaOnb.otp_hint_${environment}`)} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
              <div style={{ alignSelf: 'end' }}>
                <button type="button" className="sb-primary-btn sb-btn-inline" disabled={!allReady || otp.length !== 6 || onboard.isPending} onClick={submit}>
                  {onboard.isPending && <Loader2 size={16} className="sb-spin" aria-hidden="true" />}
                  {onboard.isPending ? t('zatcaOnb.connecting') : t('zatcaOnb.connect')}
                </button>
              </div>
            </div>
          )}
          {canWrite && !allReady && <p className="sb-form-hint">{t('zatcaOnb.finish_company_first')}</p>}
          {onboard.isSuccess && <p className="sb-alert sb-alert-good" role="status" style={{ marginTop: 12 }}>{t('zatcaOnb.success')}</p>}
          {err && (
            <div className="sb-alert sb-alert-danger" role="alert" style={{ marginTop: 12 }}>
              {err.text}
              {err.detail && <bdi dir="ltr" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>{err.detail}</bdi>}
            </div>
          )}
          {!onboard.error && !onboard.isPending && device?.last_error && device.status !== 'onboarded' && (
            <p className="sb-form-hint" style={{ marginTop: 12 }}>{t('zatcaOnb.last_error')} <bdi dir="ltr">{device.last_error}</bdi></p>
          )}
        </section>

        {device?.status === 'onboarded' && <ZatcaSending device={device} />}

        {checks.length > 0 && (
          <section className="sb-card">
            <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('zatcaOnb.checks_title')}</h2>
            <p className="sb-form-hint">{t('zatcaOnb.checks_hint')}</p>
            <CheckList checks={checks} />
          </section>
        )}
      </div>
    </OceanPage>
  );
}
