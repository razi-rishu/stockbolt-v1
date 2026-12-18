/**
 * E-invoice status panel — sales invoices (AC-4D) and credit notes (phase173).
 *
 * On a CONFIRMED document in a supported jurisdiction (India / UAE), lets the
 * user generate the e-invoice payload (real rows → canonical → formatter →
 * record RPC), view/download it, record that it was sent (mark submitted),
 * cancel, and see history. Writes go through the sales.write-gated RPCs;
 * nothing here touches the GL.
 *
 * UAE (phase173): once sent, the document is locked in the database and the
 * e-invoice cannot be cancelled — the correction is a credit note. The panel
 * says so instead of offering Cancel.
 */
import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ZatcaDocPanel } from './zatca-panel';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { Button } from '@/ui/button';
import { Modal } from '@/ui/modal';
import { Input } from '@/ui/input';
import { downloadBlob } from '@/lib/io-export';
import {
  buildCanonicalInvoice, toIndiaGstJson, toPintAeUbl, buildPintOmXml, checkPintOmInput, omanDocumentUuid,
  omanKindForBuyer, omanNoteReasonCode, type CanonicalBuildInput, type CanonicalInvoice, type OmanExtras,
} from '@/lib/einvoice';
import { eInvoiceReadiness, type ReadinessItem } from '@/lib/einvoice-metadata';
import {
  assembleCanonicalFromInvoice, assembleCanonicalFromCreditNote, jurisdictionAndFormat, type AssembleInput,
} from '@/lib/einvoice/from-invoice';
import type {
  InvoiceRow, ContactRow, ProductRow, EInvoiceStatus, EInvoiceDocumentRow, EInvoiceActionResult,
  CreditNoteRow, Company,
} from '@/data/adapter';

// Ocean Teal (UI v1.1) — status pills use the shared Ocean tones.
const STATUS_STYLE: Record<EInvoiceStatus, string> = {
  generated: 'sb-pill',
  sending: 'sb-pill sb-pill-warn',
  submitted: 'sb-pill sb-pill-good',
  rejected: 'sb-pill sb-pill-bad',
  cancelled: 'sb-pill sb-pill-bad',
  superseded: 'sb-pill sb-pill-muted',
};

const FORMAT_LABEL: Record<string, string> = { india_gst_json: 'India GST', pint_ae_ubl: 'PINT-AE', pint_om_ubl: 'PINT-OM' };

type DocKind = 'invoice' | 'credit_note';
const docKey = (kind: DocKind, id: string) => [kind === 'invoice' ? 'einvoice' : 'einvoice_cn', id];
const historyKey = (kind: DocKind, id: string) => [kind === 'invoice' ? 'einvoice_history' : 'einvoice_cn_history', id];

function fetchDoc(kind: DocKind, id: string) {
  return kind === 'invoice' ? getAdapter().eInvoices.getForInvoice(id) : getAdapter().eInvoices.getForCreditNote(id);
}

/** True once the document's e-invoice was sent (status submitted). */
export function useEInvoiceSent(kind: DocKind, id: string | null | undefined): boolean {
  const { data } = useQuery({
    queryKey: docKey(kind, id ?? ''),
    queryFn: () => fetchDoc(kind, id!),
    enabled: !!id,
  });
  // phase174 — 'sending' is locked like 'submitted' (the database agrees).
  return data?.status === 'submitted' || data?.status === 'sending';
}

/** "einvoice_locked: …" from the database, shown without its tag. */
export function einvoiceErrorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e ?? '');
  const i = m.indexOf('einvoice_locked: ');
  return i >= 0 ? m.slice(i + 'einvoice_locked: '.length) : m;
}

interface CoreProps {
  kind: DocKind;
  docId: string;
  docNumber: string;
  customer: ContactRow | null;
  /** Loads the lines and builds the canonical input once the company is known. */
  loadItems: () => Promise<AssembleInput['items']>;
  assemble: (company: Company, items: AssembleInput['items']) => CanonicalBuildInput;
  /** Extra readiness items the document itself owes (e.g. the original invoice). */
  extraMissing?: ReadinessItem[];
  /** phase198 — credit note: the invoice it corrects, whose Oman UUID it names. */
  precedingInvoiceId?: string | null;
}

/** A well-formed v5 UUID, used only to check readiness before the real one is made. */
const READINESS_UUID = '00000000-0000-5000-8000-000000000000';
/** Codes the credit note's own "original invoice" item already covers. */
const OM_PRECEDING_CODES = new Set(['preceding_missing', 'preceding_uuid_missing']);

/** Oman PINT OM extras for a document: kind, zones, credit note reason. */
function omanExtras(c: CanonicalInvoice, company: Company, customer: ContactRow | null, uuid: string, preceding_uuid: string | null): OmanExtras {
  return {
    kind: omanKindForBuyer(customer),
    uuid,
    seller_zone: company.om_zone_code ?? null,
    buyer_zone: customer?.om_zone_code ?? null,
    note_reason: c.document.kind === 'credit_note' ? omanNoteReasonCode(c.document.credit_reason) : null,
    preceding_uuid,
  };
}

function EInvoicePanelCore({ kind, docId, docNumber, customer, loadItems, assemble, extraMissing = [], precedingInvoiceId = null }: CoreProps) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('sales.write');
  const qc = useQueryClient();

  const [viewOpen, setViewOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [ref, setRef] = useState({ irn: '', ack_no: '', ack_date: '', qr_data: '', reference: '' });
  const [cancelReason, setCancelReason] = useState('');

  const { data: company } = useQuery({
    queryKey: ['company', company_id],
    queryFn: () => getAdapter().companies.getById(company_id!),
    enabled: !!company_id,
  });
  const jf = jurisdictionAndFormat(company?.country_code);
  const uae = jf.jurisdiction === 'AE_VAT';
  const oman = jf.jurisdiction === 'OM_VAT';
  // Peppol countries: sent through a provider, no cancel once sent.
  const peppol = uae || oman;

  const { data: items = [] } = useQuery({
    queryKey: [kind === 'invoice' ? 'invoice_items_einv' : 'credit_note_items_einv', docId],
    queryFn: loadItems,
    enabled: jf.supported,
  });
  const { data: doc } = useQuery({ queryKey: docKey(kind, docId), queryFn: () => fetchDoc(kind, docId), enabled: jf.supported });
  // phase174 — with a provider connected, the document is sent from here.
  const { data: providerAccount } = useQuery({
    queryKey: ['einvoice_provider', company_id],
    queryFn: () => getAdapter().eInvoiceProviders.get(),
    enabled: jf.supported && !!company_id,
  });
  const providerConnected = providerAccount?.status === 'connected';
  const { data: history = [] } = useQuery<EInvoiceDocumentRow[]>({
    queryKey: historyKey(kind, docId),
    queryFn: () => (kind === 'invoice'
      ? getAdapter().eInvoices.listForInvoice(docId)
      : getAdapter().eInvoices.listForCreditNote(docId)),
    enabled: jf.supported && historyOpen,
  });

  const canonicalInput = useMemo(() => (company ? assemble(company, items) : null), [company, items, assemble]);
  const readiness = useMemo(() => {
    if (!canonicalInput) return null;
    if (jf.jurisdiction === 'OM_VAT') {
      if (!company) return null;
      // phase198 — Oman: what the PINT OM checks say a provider would refuse.
      const c = buildCanonicalInvoice(canonicalInput);
      const issues = checkPintOmInput(c, omanExtras(c, company, customer, READINESS_UUID, precedingInvoiceId ? READINESS_UUID : null));
      const missing: ReadinessItem[] = [
        ...extraMissing,
        ...issues.filter((i) => !OM_PRECEDING_CODES.has(i.code)).map((i) => {
          const line = /^lines\[(\d+)\]/.exec(i.field);
          return line
            ? { key: `omReady.${i.code}`, params: { n: Number(line[1]) + 1, item: c.lines[Number(line[1])]?.description ?? '' } }
            : { key: `omReady.${i.code}` };
        }),
      ];
      return { ready: missing.length === 0, missing };
    }
    const r = eInvoiceReadiness({
      jurisdiction: jf.jurisdiction as 'AE_VAT' | 'IN_GST',
      is_export: canonicalInput.document.is_export,
      contact: {
        tax_id: canonicalInput.buyer.tax_id,
        place_of_supply_code: canonicalInput.buyer.place_of_supply_code,
        buyer_type: canonicalInput.buyer.buyer_type,
        peppol_endpoint_id: customer?.peppol_endpoint_id,
        emirate_code: customer?.emirate_code,
        address_street: customer?.address_street,
        address_city: customer?.address_city,
      },
      company: uae && company ? { peppol_endpoint_id: company.peppol_endpoint_id, emirate_code: company.emirate_code } : undefined,
      lines: canonicalInput.lines.map((l) => ({ hsn_code: l.hsn_code, description: l.description })),
    });
    const missing = [...extraMissing, ...r.missing];
    return { ready: missing.length === 0, missing };
  }, [canonicalInput, jf.jurisdiction, uae, customer, company, extraMissing, precedingInvoiceId]);

  async function buildPayload(): Promise<string> {
    const c = buildCanonicalInvoice(canonicalInput!);
    if (jf.format === 'india_gst_json') return JSON.stringify(toIndiaGstJson(c), null, 2);
    if (jf.format === 'pint_om_ubl') {
      // BTOM-002: version 5 UUIDs of the document and of the invoice it corrects.
      const uuid = await omanDocumentUuid(docId);
      const preceding = precedingInvoiceId ? await omanDocumentUuid(precedingInvoiceId) : null;
      return buildPintOmXml(c, omanExtras(c, company!, customer, uuid, preceding));
    }
    return toPintAeUbl(c);
  }
  const refresh = () => {
    qc.invalidateQueries({ queryKey: docKey(kind, docId) });
    qc.invalidateQueries({ queryKey: historyKey(kind, docId) });
  };

  const genMutation = useMutation<EInvoiceActionResult>({
    mutationFn: async () => {
      const payload = await buildPayload();
      return kind === 'invoice'
        ? getAdapter().eInvoices.record({ invoice_id: docId, format: jf.format, jurisdiction: jf.jurisdiction, payload })
        : getAdapter().eInvoices.recordCreditNote({ credit_note_id: docId, format: jf.format, jurisdiction: jf.jurisdiction, payload });
    },
    onSuccess: refresh,
  });
  const submitMutation = useMutation({
    mutationFn: () => getAdapter().eInvoices.markSubmitted({
      document_id: doc!.id,
      irn: ref.irn || null, ack_no: ref.ack_no || null,
      ack_date: ref.ack_date || null, qr_data: ref.qr_data || null,
      reference: ref.reference || null,
    }),
    onSuccess: () => { setSubmitOpen(false); refresh(); },
  });
  const sendMutation = useMutation({
    meta: { success: 'toastOk.sent' },
    mutationFn: () => getAdapter().eInvoices.send(doc!.id),
    // Whatever happened, the document row holds the truth: reload it.
    onSettled: refresh,
  });
  const cancelMutation = useMutation({
    meta: { success: 'toastOk.cancelled' },
    mutationFn: () => getAdapter().eInvoices.cancel(doc!.id, cancelReason || undefined),
    onSuccess: () => { setCancelOpen(false); setCancelReason(''); refresh(); },
  });

  function download() {
    if (!doc) return;
    const ext = doc.format === 'india_gst_json' ? 'json' : 'xml';
    const mime = ext === 'json' ? 'application/json' : 'application/xml';
    downloadBlob(doc.payload, `einvoice-${docNumber}.${ext}`, mime);
  }

  const title = t(kind === 'invoice' ? 'einvoice.title' : 'einvoice.title_credit_note');
  // Countries without e-invoicing here see nothing (country-relevant options
  // only), not a "not supported" box on every confirmed invoice.
  if (!jf.supported) return null;

  const busy = genMutation.isPending || submitMutation.isPending || cancelMutation.isPending || sendMutation.isPending;
  const status = doc?.status;
  // Peppol has no cancel: a sent UAE / Oman e-invoice is corrected by a credit
  // note, and one on its way cannot be called back.
  const canCancel = canWrite && status !== 'sending' && status !== 'rejected' && !(peppol && status === 'submitted');
  const err = genMutation.error || submitMutation.error || cancelMutation.error || sendMutation.error;
  const providerName = t(`einvoice.providers.${doc?.provider ?? providerAccount?.provider ?? 'mock'}`);

  return (
    <div className="sb-ocean sb-card sb-doc-card" style={{ background: 'var(--sb-surface)' }} data-testid="einvoice-panel-ocean">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="sb-doc-card-title" style={{ margin: 0 }}>{title}</h3>
        <span className={status ? STATUS_STYLE[status] : 'sb-pill sb-pill-muted'} style={{ marginTop: 0 }}>
          {t(`einvoice.status_${status ?? 'none'}`)}
        </span>
      </div>

      {status === 'submitted' && (
        <p className="sb-alert sb-alert-good mb-3 text-xs" role="status">
          {t(kind === 'invoice' ? 'einvoice.sent_locked' : 'einvoice.sent_locked_cn')}
        </p>
      )}

      {/* phase174 — on its way, or refused by the provider. */}
      {status === 'sending' && (
        <div className="sb-alert sb-alert-warn mb-3 text-xs" role="status">
          <p className="font-medium">{t('einvoice.sending_help', { provider: providerName })}</p>
          {doc?.error_message && <p className="mt-1">{t('einvoice.last_try_failed', { error: doc.error_message })}</p>}
        </div>
      )}
      {status === 'rejected' && (
        <div className="sb-alert sb-alert-danger mb-3 text-xs" role="alert">
          <p className="font-medium">{t('einvoice.rejected_help', { provider: providerName })}</p>
          {doc?.error_message && <p className="mt-1">{doc.error_message}</p>}
        </div>
      )}

      {/* Readiness — non-blocking hint (warn but allow). */}
      {status !== 'submitted' && status !== 'sending' && readiness && !readiness.ready && readiness.missing.length > 0 && (
        <div className="sb-alert sb-alert-warn mb-3 text-xs" role="status">
          <p className="mb-1 font-medium">{t('einvoice.readiness_incomplete')}</p>
          <ul className="list-inside list-disc">
            {readiness.missing.map((m, i) => <li key={i}>{t(m.key, m.params)}</li>)}
          </ul>
        </div>
      )}

      {err && <p className="sb-alert sb-alert-danger mb-2 text-xs" role="alert">{einvoiceErrorText(err)}</p>}

      {doc?.irn && <p className="mb-2 text-xs text-ink-secondary">IRN: <span className="font-mono">{doc.irn}</span></p>}
      {doc?.ack_no && <p className="mb-2 text-xs text-ink-secondary">{t('einvoice.ack_no')}: <span className="font-mono">{doc.ack_no}</span>{doc.ack_date ? ` · ${doc.ack_date}` : ''}</p>}
      {doc?.reference_number && <p className="mb-2 text-xs text-ink-secondary">{t('einvoice.provider_ref')}: <span className="font-mono">{doc.reference_number}</span></p>}

      <div className="flex flex-wrap gap-2">
        {(!doc || status === 'cancelled' || status === 'rejected') && canWrite && (
          <Button size="sm" onClick={() => genMutation.mutate()} disabled={busy || !canonicalInput}>
            {t('einvoice.generate')}
          </Button>
        )}
        {doc && status !== 'cancelled' && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setViewOpen(true)}>{t('einvoice.view')}</Button>
            {status === 'generated' && canWrite && (
              <>
                <Button size="sm" variant="secondary" onClick={() => genMutation.mutate()} disabled={busy}>{t('einvoice.regenerate')}</Button>
                {providerConnected
                  ? <Button size="sm" onClick={() => sendMutation.mutate()} disabled={busy}>
                      {sendMutation.isPending ? t('einvoice.sending') : t('einvoice.send', { provider: providerName })}
                    </Button>
                  : <Button size="sm" onClick={() => setSubmitOpen(true)}>{t('einvoice.mark_submitted')}</Button>}
              </>
            )}
            {status === 'sending' && canWrite && (
              <Button size="sm" onClick={() => sendMutation.mutate()} disabled={busy}>
                {sendMutation.isPending ? t('einvoice.sending') : t('einvoice.retry')}
              </Button>
            )}
            {canCancel && <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}>{t('einvoice.cancel')}</Button>}
          </>
        )}
        <Button size="sm" variant="ghost" onClick={() => setHistoryOpen(true)}>{t('einvoice.history')}</Button>
      </div>

      {/* View / download payload */}
      <Modal open={viewOpen} onClose={() => setViewOpen(false)} title={t('einvoice.payload_title')} width="xl">
        <pre className="max-h-[60vh] overflow-auto rounded-card bg-surface-subtle p-3 text-xs text-ink-secondary" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {doc?.payload}
        </pre>
        <div className="mt-3 flex justify-end">
          <Button size="sm" onClick={download}>{t('einvoice.download')}</Button>
        </div>
      </Modal>

      {/* Mark submitted — record the reference the portal / provider gave */}
      <Modal open={submitOpen} onClose={() => setSubmitOpen(false)} title={t('einvoice.mark_submitted')} width="md">
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="text-xs text-ink-tertiary">{t(peppol ? 'einvoice.submit_help_ae' : 'einvoice.submit_help')}</p>
          {peppol ? (
            <>
              <Input label={t('einvoice.provider_ref')} value={ref.reference} onChange={(e) => setRef({ ...ref, reference: e.target.value })} />
              <Input label={t('einvoice.ack_date')} type="date" value={ref.ack_date} onChange={(e) => setRef({ ...ref, ack_date: e.target.value })} />
            </>
          ) : (
            <>
              <Input label="IRN" value={ref.irn} onChange={(e) => setRef({ ...ref, irn: e.target.value })} />
              <Input label={t('einvoice.ack_no')} value={ref.ack_no} onChange={(e) => setRef({ ...ref, ack_no: e.target.value })} />
              <Input label={t('einvoice.ack_date')} type="date" value={ref.ack_date} onChange={(e) => setRef({ ...ref, ack_date: e.target.value })} />
              <Input label={t('einvoice.qr_data')} value={ref.qr_data} onChange={(e) => setRef({ ...ref, qr_data: e.target.value })} />
            </>
          )}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setSubmitOpen(false)}>{t('common.cancel')}</Button>
          <Button size="sm" onClick={() => submitMutation.mutate()} disabled={submitMutation.isPending}>{t('einvoice.confirm_submitted')}</Button>
        </div>
      </Modal>

      {/* Cancel */}
      <Modal size="dialog" open={cancelOpen} onClose={() => setCancelOpen(false)} title={t('einvoice.cancel_title')} width="md">
        <div className="sb-ocean sb-form sb-modal-form">
          <Input label={t('einvoice.cancel_reason')} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setCancelOpen(false)}>{t('common.back')}</Button>
          <Button size="sm" variant="danger" onClick={() => cancelMutation.mutate()} disabled={cancelMutation.isPending}>{t('einvoice.confirm_cancel')}</Button>
        </div>
      </Modal>

      {/* History */}
      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title={t('einvoice.history')} width="lg">
        {history.length === 0 ? (
          <p className="text-sm text-ink-tertiary">{t('einvoice.no_history')}</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border-subtle px-3 py-2 text-xs">
                <span className={STATUS_STYLE[h.status]} style={{ marginTop: 0 }}>{t(`einvoice.status_${h.status}`)}</span>
                <span className="text-ink-tertiary">{FORMAT_LABEL[h.format] ?? h.format} · {new Date(h.generated_at).toLocaleString()}</span>
                {(h.irn || h.reference_number) && <span className="font-mono text-ink-secondary">{h.irn || h.reference_number}</span>}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

// ── Sales invoice ────────────────────────────────────────────────────────────
interface EInvoicePanelProps {
  invoice: InvoiceRow;
  customer: ContactRow | null;
  products: ProductRow[];
}

/** phase196 — Saudi companies use the ZATCA panel instead. */
function useSaudi(): boolean | undefined {
  const { company_id } = useAuthStore();
  const { data: company } = useQuery({
    queryKey: ['company', company_id],
    queryFn: () => getAdapter().companies.getById(company_id!),
    enabled: !!company_id,
  });
  return company ? company.country_code === 'SA' : undefined;
}

export function EInvoicePanel({ invoice, customer, products }: EInvoicePanelProps) {
  const saudi = useSaudi();
  const assemble = useMemo(
    () => (company: Company, items: AssembleInput['items']) =>
      assembleCanonicalFromInvoice({ company, invoice, customer, items, products }),
    [invoice, customer, products],
  );
  if (saudi) return <ZatcaDocPanel kind="invoice" id={invoice.id} date={invoice.date} />;
  return (
    <EInvoicePanelCore
      kind="invoice" docId={invoice.id} docNumber={invoice.invoice_number} customer={customer}
      loadItems={() => getAdapter().invoices.getItems(invoice.id)}
      assemble={assemble}
    />
  );
}

// ── Credit note (phase173) ───────────────────────────────────────────────────
interface CreditNoteEInvoicePanelProps {
  creditNote: CreditNoteRow;
  customer: ContactRow | null;
  products: ProductRow[];
}

export function CreditNoteEInvoicePanel({ creditNote, customer, products }: CreditNoteEInvoicePanelProps) {
  const saudi = useSaudi();
  // The invoice the note corrects (IBT-025), loaded by id: it may be voided
  // or outside the lists the screen has loaded.
  const { data: original = null } = useQuery({
    queryKey: ['invoice', creditNote.linked_invoice_id],
    queryFn: () => getAdapter().invoices.getById(creditNote.linked_invoice_id!),
    enabled: !!creditNote.linked_invoice_id,
  });
  const assemble = useMemo(
    () => (company: Company, items: AssembleInput['items']) =>
      assembleCanonicalFromCreditNote({
        company, customer, items, products,
        credit_note: {
          id: creditNote.id, credit_note_number: creditNote.credit_note_number, date: creditNote.date,
          currency: creditNote.currency, exchange_rate: creditNote.exchange_rate, reason: creditNote.reason,
          subtotal: creditNote.subtotal, discount_amount: creditNote.discount_amount, tax_amount: creditNote.tax_amount,
          round_off_amount: creditNote.round_off_amount, total_amount: creditNote.total_amount,
        },
        original: original
          ? { invoice_number: original.invoice_number, date: original.date, is_export: original.is_export, transaction_flags: original.transaction_flags }
          : null,
      }),
    [creditNote, customer, products, original],
  );
  const extraMissing = useMemo<ReadinessItem[]>(
    () => (creditNote.linked_invoice_id ? [] : [{ key: 'einvReady.cn_invoice' }]),
    [creditNote.linked_invoice_id],
  );
  if (saudi) return <ZatcaDocPanel kind="credit_note" id={creditNote.id} date={creditNote.date} />;
  return (
    <EInvoicePanelCore
      kind="credit_note" docId={creditNote.id} docNumber={creditNote.credit_note_number} customer={customer}
      loadItems={() => getAdapter().creditNotes.getItems(creditNote.id)}
      assemble={assemble}
      extraMissing={extraMissing}
      precedingInvoiceId={creditNote.linked_invoice_id}
    />
  );
}
