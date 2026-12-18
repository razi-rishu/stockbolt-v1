/**
 * Purchasing → E-invoice inbox (UAE e-invoicing E4, phase175).
 *
 * Supplier e-invoices that reached us through the company's service provider.
 * Nothing here is accounting: a received e-invoice becomes a bill only when
 * the user opens it and saves the bill as usual (see einvoice-inbox-detail).
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { formatDate } from '@/lib/locale';
import type { Column } from '@/ui/table';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import type { ContactRow, EInvoiceInboundDocument, EInvoiceInboundStatus } from '@/data/adapter';

import { moneyFractionDigits } from '@/lib/money';
import { LoadingSkeleton } from '@/ui/states';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const TABS: EInvoiceInboundStatus[] = ['received', 'recorded', 'ignored'];

function useInboxSuppliers() {
  const { company_id } = useAuthStore();
  return useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled: !!company_id,
  });
}

export default function EInvoiceInboxPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const navigate = useNavigate();
  const [tab, setTab] = useState<EInvoiceInboundStatus>('received');

  const { data: docs = [], isLoading } = useQuery<EInvoiceInboundDocument[]>({
    queryKey: ['einvoice_inbox', company_id],
    queryFn: () => getAdapter().eInvoiceInbox.list(),
    enabled: !!company_id,
  });
  const { data: suppliers = [] } = useInboxSuppliers();
  const supplierName = (d: EInvoiceInboundDocument) =>
    suppliers.find((s) => s.id === d.supplier_id)?.name ?? d.supplier_name ?? d.supplier_tax_id ?? '—';
  const rows = docs.filter((d) => d.status === tab);
  const count = (s: EInvoiceInboundStatus) => docs.filter((d) => d.status === s).length;

  const columns: Column<EInvoiceInboundDocument>[] = [
    { key: 'sup', sortValue: (d) => supplierName(d), header: t('common.supplier'), render: (d) => (
      <span style={{ fontWeight: 600 }}>
        {supplierName(d)}
        {!d.supplier_id && <span className="sb-pill sb-pill-warn" style={{ marginInlineStart: 8, marginTop: 0 }}>{t('uaeEinv.inbox_new_supplier')}</span>}
      </span>
    ) },
    { key: 'no', sortValue: (d) => d.document_number, header: t('uaeEinv.inbox_number'), render: (d) => <bdi dir="ltr" className="sb-inv-no">{d.document_number ?? '—'}</bdi> },
    { key: 'kind', sortValue: (d) => t(`uaeEinv.inbox_kinds.${d.kind}`), header: t('uaeEinv.inbox_kind'), render: (d) => t(`uaeEinv.inbox_kinds.${d.kind}`) },
    { key: 'date', sortValue: (d) => d.issue_date, header: t('common.date'), render: (d) => <bdi dir="ltr">{d.issue_date ? formatDate(d.issue_date) : '—'}</bdi> },
    { key: 'amt', sortValue: (d) => d.total_amount, header: t('uaeEinv.inbox_total'), align: 'end', render: (d) => (
      <bdi dir="ltr" className="sb-dash-num">{d.total_amount == null ? '—' : `${d.currency ?? ''} ${fmt(d.total_amount)}`}</bdi>
    ) },
    { key: 'rcv', sortValue: (d) => d.received_at, header: t('uaeEinv.inbox_received'), render: (d) => <bdi dir="ltr">{formatDate(d.received_at.slice(0, 10))}</bdi> },
  ];

  return (
    <OceanPage testid="einvoice-inbox" title={t('uaeEinv.inbox_title')} subtitle={t('uaeEinv.inbox_desc')}
      below={
        <div className="sb-tabs" role="tablist" style={{ marginTop: 12 }}>
          {TABS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={s === tab}
              className={`sb-tab ${s === tab ? 'active' : ''}`} onClick={() => setTab(s)}>
              {t(`uaeEinv.inbox_tabs.${s}`)}<span className="sb-tab-count">{count(s)}</span>
            </button>
          ))}
        </div>
      }>
      {isLoading
        ? <LoadingSkeleton />
        : <OceanTable columns={columns} rows={rows} keyFn={(d) => d.id} cardTitleKey="sup" sortId="einvoice-inbox"
            onRowClick={(d) => navigate(`/purchasing/einvoice-inbox/${d.id}`)}
            emptyMessage={t(`uaeEinv.inbox_empty.${tab}`)} />}
    </OceanPage>
  );
}
