/**
 * Links inside a document's paper — the customer, supplier, products, the
 * invoices a receipt paid, the receipts on an invoice, the document it came
 * from. On screen they open that record; everywhere else (the Print page,
 * PDFs, email, the settings preview) the same paper renders plain text.
 *
 * Off by default: only a document page turns them on, by passing `links` to
 * ConfigurableDocTemplate. A printout from a document page is plain too —
 * `.sb-paper-link` drops its underline and `.sb-paper-related` is hidden in
 * print (index.css).
 */
import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { DocLink } from '@/ui/doc-link';
import { getAdapter } from '@/data/index';
import type { DocRef, DocumentData } from '../_signature/types';

export const PaperLinksContext = createContext(false);

export function PaperLink({ link, text, children }: { link?: DocRef | null; text: string; children?: ReactNode }) {
  const on = useContext(PaperLinksContext);
  if (!on || !link) return <>{children ?? text}</>;
  return <DocLink type={link.type} id={link.id} label={text} className="sb-paper-link" />;
}

/** The number of a linked document the page did not already know. */
const NUMBER_OF: Record<string, (id: string) => Promise<string | null>> = {
  invoice:        async (id) => (await getAdapter().invoices.getById(id))?.invoice_number ?? null,
  quote:          async (id) => (await getAdapter().salesQuotes.getById(id))?.quote_number ?? null,
  sales_order:    async (id) => (await getAdapter().salesOrders.getById(id))?.order_number ?? null,
  credit_note:    async (id) => (await getAdapter().creditNotes.getById(id))?.credit_note_number ?? null,
  purchase_order: async (id) => (await getAdapter().purchaseOrders.getById(id))?.po_number ?? null,
  goods_receipt:  async (id) => (await getAdapter().goodsReceipts.getById(id))?.grn_number ?? null,
  vendor_bill:    async (id) => (await getAdapter().vendorBills.getById(id))?.bill_number ?? null,
};

function RelatedItem({ type, id, number }: { type: string; id: string; number?: string | null }) {
  const { t } = useTranslation();
  const lookup = NUMBER_OF[type];
  const { data: fetched } = useQuery({
    queryKey: ['paper_link_number', type, id],
    queryFn: () => lookup!(id),
    enabled: !number && !!lookup,
    staleTime: 5 * 60_000,
  });
  const no = number ?? fetched ?? null;
  return (
    <span className="sb-paper-related-item">
      <DocLink type={type} id={id} className="sb-paper-link"
        label={no ? `${t(`rptOcean.doc_${type}`, { defaultValue: type })} ${no}` : undefined} />
    </span>
  );
}

/** "Linked: Quote QT-12 · Sales order SO-4" — screen only, above the items. */
export function RelatedDocs({ data, style }: { data: DocumentData; style?: CSSProperties }) {
  const on = useContext(PaperLinksContext);
  const { t } = useTranslation();
  const rel = data.related ?? [];
  if (!on || rel.length === 0) return null;
  return (
    <div className="sb-paper-related" data-print-hide style={style}>
      <span>{t('paperLinks.linked')}</span>
      {rel.map((r) => <RelatedItem key={`${r.type}:${r.id}`} {...r} />)}
    </div>
  );
}
