/**
 * Browser event raised after a sales document is confirmed, so a connected
 * Saudi company sends it to ZATCA straight away (ZatcaBackgroundSender
 * listens). Nothing listens for other countries.
 */
export const DOCUMENT_CONFIRMED_EVENT = 'stockbolt:document-confirmed';
export type ConfirmedDocument = { kind: 'invoice' | 'credit_note'; id: string };

export function announceConfirmed(kind: ConfirmedDocument['kind'], id: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ConfirmedDocument>(DOCUMENT_CONFIRMED_EVENT, { detail: { kind, id } }));
}
