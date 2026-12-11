/**
 * The ZATCA record of a Saudi invoice or credit note, for the print view
 * (phase 2 QR, B2B/B2C class). Shares the ZATCA panel's cache key, so a send
 * refreshes the printout too. Other countries: never fetched.
 */
import { useQuery } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';

export function useZatcaRecord(kind: 'invoice' | 'credit_note', id: string | null | undefined, saudi: boolean) {
  const { data } = useQuery({
    queryKey: ['zatca_doc', kind, id],
    queryFn: () => getAdapter().zatca.getDocument(kind, id!),
    enabled: saudi && !!id,
  });
  return saudi ? data ?? null : null;
}
