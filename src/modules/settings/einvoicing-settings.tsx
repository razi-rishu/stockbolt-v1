/**
 * Settings → E-invoicing (UAE e-invoicing E5, phase176). UAE companies only.
 *
 * One place to see whether the company is ready for the mandate and keeping
 * up with it:
 *   • deadlines for businesses under AED 50 million (ASP / go-live)
 *   • the company's own e-invoicing details (edited in Company settings)
 *   • the service provider connection (moved here from Company settings)
 *   • business customers missing a Peppol ID, emirate or address
 *   • for a period: invoices and credit notes to business customers by
 *     e-invoice state, the ones needing action, and the supplier inbox
 * Read-only apart from the provider card; nothing here touches the books.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { formatDate } from '@/lib/locale';
import { isPeppolEndpointId } from '@/lib/uae-einvoice';
import { isOmanVatNumber, isOmanZoneCode } from '@/lib/einvoice/pint-om';
import { OceanPage } from '@/components/ocean-list';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { PeriodPicker } from '@/ui/period-picker';
import type { Company, EInvoiceCompliance, EInvoiceComplianceCounts, EInvoiceProviderAccount } from '@/data/adapter';
import { EInvoiceProviderSettings } from './einvoice-provider-settings';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const todayIso = () => new Date().toISOString().slice(0, 10);
// Dates for businesses with revenue under AED 50 million (researched 2026-12-04).
const DEADLINES = [
  { key: 'asp', date: '2027-03-31' },
  { key: 'live', date: '2027-07-01' },
] as const;
const daysUntil = (iso: string) => Math.ceil((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${todayIso()}T00:00:00Z`)) / 86_400_000);
const has = (v: string | null | undefined) => !!(v && v.trim());

export default function EInvoicingSettingsPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.settings.einvoicing.period', 'this_month');
  const periodFrom = from ?? '2000-01-01';
  const periodTo = to ?? todayIso();

  const { data: company } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn: () => getAdapter().companies.getById(company_id!),
    enabled: !!company_id,
  });
  const { data: provider } = useQuery<EInvoiceProviderAccount | null>({
    queryKey: ['einvoice_provider', company_id],
    queryFn: () => getAdapter().eInvoiceProviders.get(),
    enabled: !!company_id,
  });
  const { data: report, isLoading, error } = useQuery<EInvoiceCompliance>({
    queryKey: ['einvoice_compliance', company_id, periodFrom, periodTo],
    queryFn: () => getAdapter().eInvoiceCompliance.get(periodFrom, periodTo),
    enabled: !!company_id,
  });

  // Oman O5 — the same overview (phase200 reads the Oman register and Oman customer rules).
  const complianceSection = (
    <section className="sb-card">
      <div className="sb-clist-head" style={{ alignItems: 'center' }}>
        <h2 className="sb-form-title" style={{ margin: 0 }}>{t('uaeEinv.compliance_title')}</h2>
        <PeriodPicker mode="range" allowAllTime preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
      </div>
      <p className="sb-form-hint">{t('uaeEinv.compliance_hint')}</p>
      {error && <p className="sb-alert sb-alert-danger" role="alert">{(error as Error).message}</p>}
      {isLoading || !report ? <p className="sb-form-hint">{t('common.loading')}</p> : (
        <>
          <CountsTable invoices={report.invoices} credit={report.credit_notes} />
          {report.inbox_waiting > 0 && (
            <p className="sb-alert sb-alert-warn" style={{ marginTop: 12 }}>
              {t('uaeEinv.inbox_waiting', { count: report.inbox_waiting })}{' '}
              <Link to="/purchasing/einvoice-inbox" style={{ fontWeight: 600 }}>{t('uaeEinv.inbox_title')}</Link>
            </p>
          )}
          <ProblemsTable report={report} />
        </>
      )}
    </section>
  );

  // Oman O3/O5 — timeline, readiness, the service provider and the overview.
  if (company && company.country_code === 'OM') {
    return (
      <OmanEInvoicingPage company={company} providerConnected={provider?.status === 'connected'}>
        {complianceSection}
        {report && <CustomersCard report={report} oman />}
      </OmanEInvoicingPage>
    );
  }
  if (company && company.country_code !== 'AE') {
    return <OceanPage title={t('uaeEinv.settings_title')}><div className="sb-card sb-empty">{t('uaeEinv.settings_uae_only')}</div></OceanPage>;
  }

  const c = company as (Company & { peppol_endpoint_id?: string | null; emirate_code?: string | null; registration_number?: string | null }) | null | undefined;
  const checks: { key: string; ok: boolean }[] = c ? [
    { key: 'check_trn', ok: has(c.tax_id) },
    { key: 'check_peppol', ok: isPeppolEndpointId(c.peppol_endpoint_id) },
    { key: 'check_emirate', ok: has(c.emirate_code) },
    { key: 'check_address', ok: has(c.address) && has(c.city) },
    { key: 'check_registration', ok: has(c.registration_number) },
    { key: 'check_provider', ok: provider?.status === 'connected' },
  ] : [];

  return (
    <OceanPage title={t('uaeEinv.settings_title')} subtitle={t('uaeEinv.settings_subtitle')}>
      <div className="sb-form-stack" data-testid="einvoicing-settings">
        <section className="sb-card">
          <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('uaeEinv.deadlines_title')}</h2>
          <p className="sb-form-hint">{t('uaeEinv.deadlines_hint')}</p>
          <ul className="sb-form-stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {DEADLINES.map((d) => {
              const days = daysUntil(d.date);
              return (
                <li key={d.key}>
                  <span style={{ fontWeight: 600 }}>{t(`uaeEinv.deadline_${d.key}`)}</span>{' '}
                  <bdi dir="ltr" style={{ fontWeight: 600 }}>{formatDate(d.date)}</bdi>
                  <span className="sb-form-hint">{days > 0 ? t('uaeEinv.days_left', { count: days }) : t('uaeEinv.deadline_passed')}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="sb-card">
          <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('uaeEinv.company_title')}</h2>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {checks.map((k) => (
              <li key={k.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {k.ok
                  ? <CheckCircle2 size={18} style={{ color: 'var(--sb-success)' }} aria-label={t('uaeEinv.check_done')} />
                  : <CircleAlert size={18} style={{ color: 'var(--sb-warning)' }} aria-label={t('uaeEinv.check_missing')} />}
                <span>{t(`uaeEinv.${k.key}`)}</span>
              </li>
            ))}
          </ul>
          <p style={{ marginBottom: 0 }}><Link to="/settings/company" className="text-brand-600" style={{ fontWeight: 600 }}>{t('uaeEinv.company_edit')}</Link></p>
        </section>

        <EInvoiceProviderSettings />

        {complianceSection}

        {report && <CustomersCard report={report} />}
      </div>
    </OceanPage>
  );
}

const STATES = ['none', 'generated', 'sending', 'rejected', 'submitted'] as const;

function OmanEInvoicingPage({ company, providerConnected, children }: { company: Company; providerConnected: boolean; children?: React.ReactNode }) {
  const { t } = useTranslation();
  const checks: { key: string; ok: boolean }[] = [
    { key: 'check_vat', ok: isOmanVatNumber(company.tax_id) },
    { key: 'check_address', ok: has(company.address) && has(company.city) },
    { key: 'check_zone', ok: isOmanZoneCode(company.om_zone_code) },
    { key: 'check_provider', ok: providerConnected },
  ];
  return (
    <OceanPage title={t('uaeEinv.settings_title')} subtitle={t('omEinv.settings_subtitle')}>
      <div className="sb-form-stack" data-testid="einvoicing-settings-om">
        {/* The Oman dates are still being announced in phases, so no countdown here. */}
        <section className="sb-card">
          <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('omEinv.timeline_title')}</h2>
          <p className="sb-form-hint" style={{ marginBottom: 0 }}>{t('omEinv.timeline_hint')}</p>
        </section>
        <section className="sb-card">
          <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('uaeEinv.company_title')}</h2>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {checks.map((k) => (
              <li key={k.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {k.ok
                  ? <CheckCircle2 size={18} style={{ color: 'var(--sb-success)' }} aria-label={t('uaeEinv.check_done')} />
                  : <CircleAlert size={18} style={{ color: 'var(--sb-warning)' }} aria-label={t('uaeEinv.check_missing')} />}
                <span>{t(`omEinv.${k.key}`)}</span>
              </li>
            ))}
          </ul>
          <p style={{ marginBottom: 0 }}><Link to="/settings/company" className="text-brand-600" style={{ fontWeight: 600 }}>{t('uaeEinv.company_edit')}</Link></p>
        </section>
        <EInvoiceProviderSettings />
        {children}
      </div>
    </OceanPage>
  );
}

function CountsTable({ invoices, credit }: { invoices: EInvoiceComplianceCounts; credit: EInvoiceComplianceCounts }) {
  const { t } = useTranslation();
  return (
    <div className="sb-dtable-wrap">
      <table className="sb-dtable">
        <thead><tr>
          <th style={{ textAlign: 'start' }}></th>
          <th className="text-end">{t('uaeEinv.count_total')}</th>
          {STATES.map((s) => <th key={s} className="text-end">{t(`uaeEinv.state_${s}`)}</th>)}
        </tr></thead>
        <tbody>
          {([['invoices', invoices], ['credit_notes', credit]] as const).map(([k, row]) => (
            <tr key={k}>
              <td style={{ fontWeight: 600 }}>{t(`uaeEinv.count_${k}`)}</td>
              <td className="text-end"><bdi dir="ltr">{row.total}</bdi></td>
              {STATES.map((s) => (
                <td key={s} className="text-end" style={s !== 'submitted' && row[s] > 0 ? { color: 'var(--sb-warning)', fontWeight: 600 } : undefined}>
                  <bdi dir="ltr">{row[s]}</bdi>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProblemsTable({ report }: { report: EInvoiceCompliance }) {
  const { t } = useTranslation();
  if (report.problems.length === 0) {
    return <p className="sb-alert sb-alert-good" style={{ marginTop: 12, marginBottom: 0 }}>{t('uaeEinv.problems_none')}</p>;
  }
  const href = (p: EInvoiceCompliance['problems'][number]) => p.kind === 'invoice' ? `/sales/invoices/${p.id}` : `/sales/credit-notes/${p.id}`;
  return (
    <>
      <h3 className="sb-form-title" style={{ marginTop: 16 }}>{t('uaeEinv.problems_title')}</h3>
      <div className="sb-dtable-wrap">
        <table className="sb-dtable">
          <thead><tr>
            <th style={{ textAlign: 'start' }}>{t('uaeEinv.problem_doc')}</th>
            <th style={{ textAlign: 'start' }}>{t('common.customer')}</th>
            <th style={{ textAlign: 'start' }}>{t('common.date')}</th>
            <th className="text-end">{t('uaeEinv.inbox_total')}</th>
            <th style={{ textAlign: 'start' }}>{t('uaeEinv.problem_state')}</th>
          </tr></thead>
          <tbody>
            {report.problems.map((p) => (
              <tr key={`${p.kind}-${p.id}`}>
                <td style={{ whiteSpace: 'nowrap' }}><Link to={href(p)} className="text-brand-600" style={{ fontWeight: 600 }}><bdi dir="ltr">{p.number}</bdi></Link></td>
                <td>{p.customer}</td>
                <td style={{ whiteSpace: 'nowrap' }}><bdi dir="ltr">{formatDate(p.date)}</bdi></td>
                <td className="text-end"><bdi dir="ltr">{fmt(p.total_amount)}</bdi></td>
                <td>
                  {t(`uaeEinv.problem_${p.state}`)}
                  {p.error_message && <div className="sb-form-hint">{p.error_message}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CustomersCard({ report, oman = false }: { report: EInvoiceCompliance; oman?: boolean }) {
  const { t } = useTranslation();
  return (
    <section className="sb-card">
      <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('uaeEinv.customers_title')}</h2>
      <p className="sb-form-hint">{t(oman ? 'omEinv.customers_hint' : 'uaeEinv.customers_hint')}</p>
      {report.customers.length === 0
        ? <p className="sb-alert sb-alert-good" style={{ marginBottom: 0 }}>{t('uaeEinv.customers_none')}</p>
        : (
          <div className="sb-dtable-wrap">
            <table className="sb-dtable">
              <thead><tr>
                <th style={{ textAlign: 'start' }}>{t('common.customer')}</th>
                <th style={{ textAlign: 'start' }}>{t(oman ? 'omEinv.inbox_vat_no' : 'uaeEinv.inbox_trn')}</th>
                <th style={{ textAlign: 'start' }}>{t('uaeEinv.customers_missing')}</th>
              </tr></thead>
              <tbody>
                {report.customers.map((c) => (
                  <tr key={c.id}>
                    <td><Link to={`/contacts/customers/${c.id}`} className="text-brand-600" style={{ fontWeight: 600 }}>{c.name}</Link></td>
                    <td><bdi dir="ltr">{c.tax_id ?? '—'}</bdi></td>
                    <td>{[
                      c.missing_vat && t('omEinv.customers_vat'),
                      c.missing_peppol && t('uaeEinv.peppol_id'),
                      c.missing_emirate && t('uaeEinv.emirate'),
                      c.missing_address && t('uaeEinv.customers_address'),
                    ].filter(Boolean).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
