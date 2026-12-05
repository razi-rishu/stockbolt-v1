/**
 * Settings → Company → "Service provider" (UAE e-invoicing E3, phase174).
 *
 * Connects the company to its e-invoicing service provider (ASP). The API key
 * is written once and stored encrypted in Supabase Vault by
 * set_einvoice_provider; it is never read back into the browser — this card
 * only shows whether a provider is connected. Only the pretend provider exists
 * until a real ASP is added (E6); it runs in the test environment only.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, Loader2 } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { Input } from '@/ui/input';
import type { EInvoiceProviderId } from '@/data/adapter';

const PROVIDERS: EInvoiceProviderId[] = ['mock'];

export function EInvoiceProviderSettings() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('settings.write');
  const qc = useQueryClient();
  const [provider, setProvider] = useState<EInvoiceProviderId>('mock');
  const [apiKey, setApiKey] = useState('');
  const [participantId, setParticipantId] = useState('');

  const { data: account, isLoading } = useQuery({
    queryKey: ['einvoice_provider', company_id],
    queryFn: () => getAdapter().eInvoiceProviders.get(),
    enabled: !!company_id,
  });
  const connected = account?.status === 'connected';
  const refresh = () => qc.invalidateQueries({ queryKey: ['einvoice_provider', company_id] });

  const connect = useMutation({
    mutationFn: () => getAdapter().eInvoiceProviders.connect({
      provider, environment: 'sandbox', api_key: apiKey.trim() || null, participant_id: participantId.trim() || null,
    }),
    onSuccess: () => { setApiKey(''); refresh(); },
  });
  const disconnect = useMutation({
    mutationFn: () => getAdapter().eInvoiceProviders.disconnect(),
    onSuccess: refresh,
  });
  const err = connect.error || disconnect.error;

  return (
    <section className="sb-card" data-testid="einvoice-provider-settings">
      <div className="sb-form-head">
        <span className="sb-form-icon" aria-hidden="true"><PlugZap size={20} /></span>
        <span style={{ minWidth: 0 }}>
          <h2 className="sb-form-title">{t('uaeEinv.provider_title')}</h2>
          <p className="sb-form-hint">{t('uaeEinv.provider_hint')}</p>
        </span>
      </div>

      {isLoading ? (
        <Loader2 size={18} className="sb-spin" aria-label={t('common.loading')} />
      ) : connected ? (
        <div className="sb-form-stack">
          <p className="sb-alert sb-alert-good" role="status" style={{ margin: 0 }}>
            {t('uaeEinv.provider_connected', {
              provider: t(`einvoice.providers.${account!.provider}`),
              environment: t(`uaeEinv.environments.${account!.environment}`),
            })}
          </p>
          {canWrite && (
            <div>
              <button type="button" className="sb-secondary-btn sb-btn-inline" disabled={disconnect.isPending}
                onClick={() => { if (window.confirm(t('uaeEinv.provider_disconnect_confirm'))) disconnect.mutate(); }}>
                {disconnect.isPending && <Loader2 size={16} className="sb-spin" aria-hidden="true" />}
                {t('uaeEinv.provider_disconnect')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="sb-form-grid">
          <label className="sb-select-field">
            <span className="sb-select-label">{t('uaeEinv.provider')}</span>
            <select className="sb-field" value={provider} disabled={!canWrite}
              onChange={(e) => setProvider(e.target.value as EInvoiceProviderId)}>
              {PROVIDERS.map((p) => <option key={p} value={p}>{t(`einvoice.providers.${p}`)}</option>)}
            </select>
          </label>
          <Input label={t('uaeEinv.provider_api_key')} type="password" autoComplete="new-password" dir="ltr"
            value={apiKey} disabled={!canWrite} hint={t('uaeEinv.provider_api_key_hint')}
            onChange={(e) => setApiKey(e.target.value)} />
          <Input label={t('uaeEinv.provider_participant')} dir="ltr" autoComplete="off"
            value={participantId} disabled={!canWrite} hint={t('uaeEinv.provider_participant_hint')}
            onChange={(e) => setParticipantId(e.target.value)} />
          {canWrite && (
            <div style={{ alignSelf: 'end' }}>
              <button type="button" className="sb-primary-btn sb-btn-inline" disabled={connect.isPending}
                onClick={() => connect.mutate()}>
                {connect.isPending && <Loader2 size={16} className="sb-spin" aria-hidden="true" />}
                {t('uaeEinv.provider_connect')}
              </button>
            </div>
          )}
        </div>
      )}
      {err && <p className="sb-alert sb-alert-danger" role="alert" style={{ marginTop: 12 }}>{(err as Error).message}</p>}
    </section>
  );
}
