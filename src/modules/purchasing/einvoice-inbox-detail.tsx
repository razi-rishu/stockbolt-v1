/**
 * One received supplier e-invoice (UAE e-invoicing E4, phase175).
 *
 * Shows what the supplier sent and offers the next step:
 *   • Create bill  → the normal bill editor, filled from the e-invoice; the
 *                    bill is linked when it is saved (record_inbound_einvoice)
 *   • Mark as recorded → already entered by hand (or a supplier credit note)
 *   • Set aside / Bring back
 * Lines are matched to products by the supplier's item code against SKU,
 * OE number or barcode; anything unmatched is left for the user to pick.
 * A foreign-currency e-invoice is not turned into a bill automatically:
 * bills are kept in the company's currency (exchange rate 1).
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, FileInput, Loader2 } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { useCompanyCountry, useCompanyCurrency } from '@/hooks/use-company-currency';
import { formatDate } from '@/lib/locale';
import { downloadBlob } from '@/lib/io-export';
import { BackButton } from '@/ui/back-button';
import type { ContactRow, EInvoiceInboundDocument, EInvoiceInboundLine, ProductIdentityRow, VendorBillRow } from '@/data/adapter';

import { moneyFractionDigits, roundMoneyPlain } from '@/lib/money';
import { LoadingSkeleton } from '@/ui/states';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

/** What the bill editor needs to start a bill from a received e-invoice. */
export interface EInvoiceBillSeed {
  inbound_id: string;
  number: string | null;
  total: number | null;
  supplier_id: string | null;
  date: string | null;
  due_date: string | null;
  lines: { product_id: string | null; description: string; quantity: number; unit_cost: number; tax_rate: number }[];
}

/** Stored lines come from the provider's document: never trust their shape. */
function cleanLines(raw: unknown): EInvoiceInboundLine[] {
  if (!Array.isArray(raw)) return [];
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  return raw.filter((l): l is Record<string, unknown> => !!l && typeof l === 'object').map((l) => {
    const quantity = n(l.quantity);
    const unit_price = n(l.unit_price);
    return {
      description: str(l.description) ?? '', quantity, unit: str(l.unit), unit_price,
      line_extension: l.line_extension == null ? roundMoneyPlain(quantity * unit_price) : n(l.line_extension),
      tax_category: str(l.tax_category), tax_rate: n(l.tax_rate), seller_item_id: str(l.seller_item_id),
    };
  });
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '').toUpperCase();

function matchProduct(line: EInvoiceInboundLine, products: ProductIdentityRow[]): ProductIdentityRow | null {
  const code = norm(line.seller_item_id);
  if (!code) return null;
  const hits = products.filter((p) => [p.sku, p.oe_number, p.barcode].some((c) => norm(c) === code));
  return hits.length === 1 ? hits[0] : null;
}

export default function EInvoiceInboxDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const { company_id } = useAuthStore();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canWrite = useHasPermission('purchasing.write');
  const baseCurrency = useCompanyCurrency();
  const oman = useCompanyCountry() === 'OM';
  const [reason, setReason] = useState('');
  const [askReason, setAskReason] = useState(false);

  const { data: doc, isLoading } = useQuery<EInvoiceInboundDocument | null>({
    queryKey: ['einvoice_inbox_doc', id],
    queryFn: () => getAdapter().eInvoiceInbox.getById(id!),
    enabled: !!id,
  });
  const { data: suppliers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled: !!company_id,
  });
  const { data: products = [] } = useQuery<ProductIdentityRow[]>({
    queryKey: ['product_identities', company_id],
    queryFn: () => getAdapter().products.listIdentities(company_id!),
    enabled: !!company_id && doc?.status === 'received',
  });
  const { data: bills = [] } = useQuery<VendorBillRow[]>({
    queryKey: ['vendor_bills', company_id],
    queryFn: () => getAdapter().vendorBills.list(company_id!),
    enabled: !!company_id && !!doc,
  });

  const lines = useMemo(() => cleanLines(doc?.parsed.lines), [doc]);
  const matched = useMemo(() => lines.map((l) => matchProduct(l, products)), [lines, products]);
  const supplier = suppliers.find((s) => s.id === doc?.supplier_id) ?? null;
  const linkedBill = bills.find((b) => b.id === doc?.vendor_bill_id) ?? null;
  // Already entered by hand? Same supplier, same supplier invoice number, not void.
  const sameBill = doc && doc.status === 'received' && doc.supplier_id && doc.document_number
    ? bills.find((b) => b.supplier_id === doc.supplier_id && b.status !== 'void'
        && norm(b.supplier_bill_number) === norm(doc.document_number)) ?? null
    : null;
  const foreign = !!doc?.currency && doc.currency !== baseCurrency;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['einvoice_inbox_doc', id] });
    qc.invalidateQueries({ queryKey: ['einvoice_inbox', company_id] });
  };
  const record = useMutation({ mutationFn: (billId: string | null) => getAdapter().eInvoiceInbox.record(id!, billId), onSuccess: refresh });
  const ignore = useMutation({ mutationFn: () => getAdapter().eInvoiceInbox.ignore(id!, reason.trim()), onSuccess: () => { setAskReason(false); refresh(); } });
  const restore = useMutation({ mutationFn: () => getAdapter().eInvoiceInbox.restore(id!), onSuccess: refresh });
  const busy = record.isPending || ignore.isPending || restore.isPending;
  const err = record.error || ignore.error || restore.error;

  async function downloadXml() {
    const xml = await getAdapter().eInvoiceInbox.getPayload(id!);
    downloadBlob(xml, `supplier-einvoice-${doc?.document_number ?? id}.xml`, 'application/xml');
  }

  function createBill() {
    if (!doc) return;
    const seed: EInvoiceBillSeed = {
      inbound_id: doc.id, number: doc.document_number, total: doc.total_amount, supplier_id: doc.supplier_id,
      date: doc.issue_date, due_date: doc.due_date,
      lines: lines.map((l, i) => ({
        product_id: matched[i]?.id ?? null, description: l.description, quantity: l.quantity,
        unit_cost: l.unit_price, tax_rate: l.tax_category === 'S' || l.tax_rate > 0 ? l.tax_rate : 0,
      })),
    };
    navigate('/purchasing/bills/new', { state: { fromEInvoice: seed } });
  }

  const back = <BackButton to="/purchasing/einvoice-inbox" label={t('uaeEinv.inbox_title')} />;
  if (isLoading) return <div className="sb-ocean sb-page"><div className="sb-body"><LoadingSkeleton /></div></div>;
  if (!doc) return <div className="sb-ocean sb-page"><div className="sb-body">{back}<div className="sb-card sb-empty">{t('uaeEinv.inbox_not_found')}</div></div></div>;

  return (
    <div className="sb-ocean sb-page" data-testid="einvoice-inbox-detail" style={{ paddingBottom: 48 }}>
      <div className="sb-hero">
        <div style={{ marginBottom: 10 }}>{back}</div>
        <div className="sb-clist-head">
          <div style={{ minWidth: 0 }}>
            <h1 className="sb-title" style={{ marginTop: 0 }}>
              {t(`uaeEinv.inbox_kinds.${doc.kind}`)} <bdi dir="ltr">{doc.document_number ?? ''}</bdi>
            </h1>
            <div className="sb-clist-count">{t(`uaeEinv.inbox_status.${doc.status}`)}</div>
          </div>
          <div className="sb-actions" style={{ marginTop: 0 }}>
            <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => void downloadXml()}>
              <Download size={16} aria-hidden="true" />{t('uaeEinv.inbox_download')}
            </button>
          </div>
        </div>
      </div>

      <div className="sb-body sb-form-stack">
        {renderActions()}
        {err && <p className="sb-alert sb-alert-danger" role="alert" style={{ margin: 0 }}>{(err as Error).message}</p>}
        <DocSummary doc={doc} supplierName={supplier?.name ?? null} />
        <LinesCard lines={lines} matched={doc.status === 'received' ? matched : []} currency={doc.currency} />
      </div>
    </div>
  );

  // A plain render helper, not a component: a nested component would remount
  // on every keystroke and drop focus from the reason field.
  function renderActions() {
    if (!doc) return null;
    if (doc.status === 'recorded') {
      return (
        <div className="sb-alert sb-alert-good" role="status" style={{ margin: 0 }}>
          {linkedBill
            ? <>{t('uaeEinv.inbox_recorded_as')} <Link to={`/purchasing/bills/${linkedBill.id}`} style={{ fontWeight: 600 }}><bdi dir="ltr">{linkedBill.bill_number}</bdi></Link></>
            : t('uaeEinv.inbox_recorded_manual')}
          {canWrite && (!linkedBill || linkedBill.status === 'void') && (
            <button type="button" className="sb-link" style={{ marginInlineStart: 12 }} disabled={busy} onClick={() => restore.mutate()}>{t('uaeEinv.inbox_restore')}</button>
          )}
        </div>
      );
    }
    if (doc.status === 'ignored') {
      return (
        <div className="sb-alert sb-alert-warn" role="status" style={{ margin: 0 }}>
          {t('uaeEinv.inbox_ignored_because', { reason: doc.ignore_reason ?? '' })}
          {canWrite && <button type="button" className="sb-link" style={{ marginInlineStart: 12 }} disabled={busy} onClick={() => restore.mutate()}>{t('uaeEinv.inbox_restore')}</button>}
        </div>
      );
    }
    if (!canWrite) return null;
    return (
      <section className="sb-card sb-form-stack">
        {!doc.supplier_id && (
          <p className="sb-alert sb-alert-warn" style={{ margin: 0 }}>
            {t(oman ? 'omEinv.inbox_supplier_unknown' : 'uaeEinv.inbox_supplier_unknown', { trn: doc.supplier_tax_id ?? '—', peppol: doc.supplier_endpoint ?? '—' })}
          </p>
        )}
        {foreign && <p className="sb-alert sb-alert-warn" style={{ margin: 0 }}>{t('uaeEinv.inbox_foreign', { currency: doc.currency, base: baseCurrency })}</p>}
        {doc.kind === 'credit_note' && <p className="sb-form-hint" style={{ margin: 0 }}>{t('uaeEinv.inbox_credit_hint')}</p>}
        {sameBill && (
          <p className="sb-alert sb-alert-warn" style={{ margin: 0 }}>
            {t('uaeEinv.inbox_same_bill', { bill: sameBill.bill_number })}
            <button type="button" className="sb-link" style={{ marginInlineStart: 12 }} disabled={busy} onClick={() => record.mutate(sameBill.id)}>{t('uaeEinv.inbox_link_bill')}</button>
          </p>
        )}
        <div className="sb-actions" style={{ marginTop: 0, flexWrap: 'wrap' }}>
          {doc.kind === 'invoice' && !foreign && !sameBill && (
            <button type="button" className="sb-primary-btn sb-btn-inline" disabled={busy} onClick={createBill}>
              <FileInput size={16} aria-hidden="true" />{t('uaeEinv.inbox_create_bill')}
            </button>
          )}
          <button type="button" className="sb-secondary-btn sb-btn-inline" disabled={busy}
            onClick={() => { if (window.confirm(t('uaeEinv.inbox_mark_confirm'))) record.mutate(null); }}>
            {record.isPending && <Loader2 size={16} className="sb-spin" aria-hidden="true" />}{t('uaeEinv.inbox_mark_recorded')}
          </button>
          <button type="button" className="sb-secondary-btn sb-btn-inline" disabled={busy} onClick={() => setAskReason((v) => !v)}>
            {t('uaeEinv.inbox_ignore')}
          </button>
        </div>
        {askReason && (
          <div className="sb-form-grid">
            <label className="sb-select-field">
              <span className="sb-select-label">{t('uaeEinv.inbox_ignore_reason')}</span>
              <input className="sb-field" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div style={{ alignSelf: 'end' }}>
              <button type="button" className="sb-primary-btn sb-btn-inline" disabled={busy || !reason.trim()} onClick={() => ignore.mutate()}>
                {t('uaeEinv.inbox_ignore_confirm')}
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }
}

function DocSummary({ doc, supplierName }: { doc: EInvoiceInboundDocument; supplierName: string | null }) {
  const { t } = useTranslation();
  const oman = useCompanyCountry() === 'OM';
  const money = (n: number | null | undefined) => (n == null ? '—' : `${doc.currency ?? ''} ${fmt(n)}`);
  const rows: [string, React.ReactNode][] = [
    [t('common.supplier'), <span key="v0">{supplierName ?? doc.supplier_name ?? '—'}{supplierName && doc.supplier_name && supplierName !== doc.supplier_name ? <span className="sb-form-hint"> ({doc.supplier_name})</span> : null}</span>],
    [t(oman ? 'omEinv.inbox_vat_no' : 'uaeEinv.inbox_trn'), <bdi key="v1" dir="ltr">{doc.supplier_tax_id ?? '—'}</bdi>],
    [t('uaeEinv.peppol_id'), <bdi key="v2" dir="ltr">{doc.supplier_endpoint ?? '—'}</bdi>],
    [t('common.date'), <bdi key="v3" dir="ltr">{doc.issue_date ? formatDate(doc.issue_date) : '—'}</bdi>],
    [t('uaeEinv.inbox_due'), <bdi key="v4" dir="ltr">{doc.due_date ? formatDate(doc.due_date) : '—'}</bdi>],
    ...(doc.parsed.preceding_number ? [[t('uaeEinv.inbox_corrects'), <bdi key="v5" dir="ltr">{doc.parsed.preceding_number}</bdi>] as [string, React.ReactNode]] : []),
    [t('uaeEinv.inbox_tax'), <bdi key="v6" dir="ltr">{money(doc.tax_amount)}</bdi>],
    [t('uaeEinv.inbox_total'), <bdi key="v7" dir="ltr" style={{ fontWeight: 600 }}>{money(doc.total_amount)}</bdi>],
    [t('uaeEinv.inbox_received'), <bdi key="v8" dir="ltr">{formatDate(doc.received_at.slice(0, 10))}</bdi>],
  ];
  return (
    <section className="sb-card">
      <dl className="sb-form-grid" style={{ margin: 0 }}>
        {rows.map(([k, v]) => (
          <div key={k}><dt className="sb-form-hint" style={{ margin: 0 }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function LinesCard({ lines, matched, currency }: { lines: EInvoiceInboundLine[]; matched: (ProductIdentityRow | null)[]; currency: string | null }) {
  const { t } = useTranslation();
  if (lines.length === 0) return null;
  return (
    <section className="sb-card" style={{ overflowX: 'auto' }}>
      <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('uaeEinv.inbox_lines')}</h2>
      <table className="sb-dtable">
        <thead><tr>
          <th style={{ textAlign: 'start' }}>{t('purchasing.description')}</th>
          <th className="text-end">{t('uaeEinv.inbox_qty')}</th>
          <th className="text-end">{t('uaeEinv.inbox_price')}</th>
          <th className="text-end">{t('uaeEinv.inbox_vat')}</th>
          <th className="text-end">{t('uaeEinv.inbox_amount')}</th>
        </tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>
                {l.description}
                {l.seller_item_id && <div className="sb-form-hint"><bdi dir="ltr">{l.seller_item_id}</bdi>{matched[i] ? ` → ${matched[i]!.name}` : ''}</div>}
              </td>
              <td className="text-end"><bdi dir="ltr">{l.quantity}</bdi></td>
              <td className="text-end"><bdi dir="ltr">{fmt(l.unit_price)}</bdi></td>
              <td className="text-end"><bdi dir="ltr">{l.tax_category === 'S' || l.tax_rate ? `${l.tax_rate}%` : (l.tax_category ?? '—')}</bdi></td>
              <td className="text-end"><bdi dir="ltr">{currency ?? ''} {fmt(l.line_extension)}</bdi></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
