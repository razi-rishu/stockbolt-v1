/**
 * ZATCA (Saudi, Z4 / phase196), for a connected Saudi company and users who
 * may write sales. Renders nothing.
 *  - Right after Confirm (any screen: editor, credit note, approvals) the
 *    document is sent, whatever the retry choice.
 *  - With "Retry automatically" on, what is still unsent (confirmed elsewhere,
 *    or ZATCA could not be reached) is sent on load and every 15 minutes, one
 *    document at a time. Refused documents are left for a person to fix.
 */
import { rawMessage } from '@/lib/plain-error';
import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { DOCUMENT_CONFIRMED_EVENT, type ConfirmedDocument } from '@/lib/document-events';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';

const EVERY_MS = 15 * 60_000;
const PER_ROUND = 20;

export function ZatcaBackgroundSender() {
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('sales.write');
  const qc = useQueryClient();
  const running = useRef(false);

  const { data: company } = useQuery({
    queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), enabled: !!company_id,
  });
  const saudi = company?.country_code === 'SA';
  const { data: device } = useQuery({
    queryKey: ['zatca_device', company_id], queryFn: () => getAdapter().zatca.getDevice(), enabled: !!company_id && saudi,
  });
  const connected = saudi && canWrite && device?.status === 'onboarded';
  const active = connected && !!device?.auto_retry;

  useEffect(() => {
    if (!connected) return;
    const onConfirmed = (ev: Event) => {
      const { kind, id } = (ev as CustomEvent<ConfirmedDocument>).detail;
      void getAdapter().zatca.send(kind === 'invoice' ? { invoice_id: id } : { credit_note_id: id })
        .catch((e) => console.warn('[zatca] send after confirm', e))
        .finally(() => {
          qc.invalidateQueries({ queryKey: ['zatca_doc', kind, id] });
          qc.invalidateQueries({ queryKey: ['zatca_pending', company_id] });
        });
    };
    window.addEventListener(DOCUMENT_CONFIRMED_EVENT, onConfirmed);
    return () => window.removeEventListener(DOCUMENT_CONFIRMED_EVENT, onConfirmed);
  }, [connected, company_id, qc]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const round = async () => {
      if (running.current) return;
      running.current = true;
      try {
        const pending = await getAdapter().zatca.pending(PER_ROUND);
        for (const p of pending) {
          if (stopped) break;
          if (p.document_status === 'rejected') continue;   // needs a person
          try {
            await getAdapter().zatca.send(p.kind === 'invoice' ? { invoice_id: p.id } : { credit_note_id: p.id });
          } catch (e) {
            // Offline or not connected: stop this round, try again later.
            if (/unreachable|not_connected|forbidden/i.test(rawMessage(e))) break;
          }
          qc.invalidateQueries({ queryKey: ['zatca_doc', p.kind, p.id] });
        }
        qc.invalidateQueries({ queryKey: ['zatca_pending', company_id] });
      } catch (e) {
        console.warn('[zatca] background send', e);
      } finally {
        running.current = false;
      }
    };
    void round();
    const timer = window.setInterval(() => void round(), EVERY_MS);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [active, company_id, qc]);

  return null;
}
