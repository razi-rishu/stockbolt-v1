import { useState, useEffect, useCallback, useRef } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { staffLabel, useStaffCodes } from '@/hooks/use-staff-codes';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDate } from '@/lib/locale';
import { EmailDocument } from '@/components/email-document';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useCompanyCurrency, useCompanyCountry, useCompanyRoundingStep, useTaxName, useVatApplies } from '@/hooks/use-company-currency';
import { defaultTaxRate } from '@/lib/locale';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { DocLink } from '@/ui/doc-link';
import { CreditLimitBanner, useCreditCheck } from '@/components/credit-limit-banner';
import { ClipboardList, Pencil, Printer, Eye, Plus, X, ArrowRightLeft } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { Input } from '@/ui/input';
import { SearchableSelect } from '@/ui/searchable-select';
import { ProjectPicker } from '@/components/project-picker';
import { StaffPicker } from '@/components/quick-create/staff-quick-create';
import { ContactPicker } from '@/components/contact-picker';
import { ProductQuickCreate } from '@/components/quick-create/product-quick-create';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
// Phase 14.04 — Signature template view mode for saved quotes.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { quoteToDocumentData } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import type { SalesQuoteRow, SalesQuoteItemInsert, SalesQuoteItemRow, ContactRow, ProductRow, TaxRateRow, Company } from '@/data/adapter';
import { calcLine as _calcLine, applyRoundOff } from '@/core/sales/invoice-calc';
import { usePacks } from '@/hooks/use-packs';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import { linePackFrom, linePackOf, NO_PACK, packColumn, packInput, packPrice, type LinePack, type ProductUnitRow } from '@/lib/packs';

import { moneyDp, moneyFractionDigits, moneyStep } from '@/lib/money';
import { productOption } from '@/lib/product-option';
interface LineRow extends LinePack {
  _key: string;
  product_id: string | null;
  description: string;
  quantity: string;
  unit_price: string;
  discount_percent: string;
  tax_rate: string;
  line_subtotal: number;
  discount_amount: number;
  tax_amount: number;
  line_total: number;
}

let _k = 0;
const newKey = () => `k${++_k}`;

function calcLine(l: LineRow) {
  return _calcLine({
    quantity:         parseFloat(l.quantity) || 0,
    unit_price:       parseFloat(l.unit_price) || 0,
    discount_percent: parseFloat(l.discount_percent) || 0,
    tax_rate:         parseFloat(l.tax_rate) || 0,
  });
}

const emptyLine = (): LineRow => ({ ...NO_PACK, _key: newKey(), product_id: null, description: '', quantity: '1', unit_price: '0', discount_percent: '0', tax_rate: '0', line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0 });
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const todayIso = () => new Date().toISOString().slice(0, 10);

export default function QuoteEditorPage() {
  const taxName = useTaxName();   // GST for India, VAT for the GCC
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const companyCurrency = useCompanyCurrency();   // Issue 1 — was hardcoded 'AED'
  const companyCountry = useCompanyCountry();      // Phase 21 — country standard tax rate
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const printTemplate = useResolvedPrintTemplate('quotation');
  const qc = useQueryClient();
  const isNew = id === 'new';

  const { data: contacts = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: !!company_id,
  });
  // Salespeople — dedicated master table (Phase 12.16). Manage in
  // Settings → Salespeople.
  const { data: salespeople = [] } = useQuery({
    queryKey: ['salespeople', company_id],
    queryFn: () => getAdapter().salespeople.list(company_id!),
    enabled: !!company_id,
  });
  const salesCodes = useStaffCodes('sales', !!company_id);
  const { data: products = [] } = useQuery<ProductRow[]>({
    queryKey: ['products', company_id],
    queryFn: () => getAdapter().products.list(company_id!),
    enabled: !!company_id,
  });
  const { data: taxRates = [] } = useQuery<TaxRateRow[]>({
    queryKey: ['taxRates', company_id],
    queryFn: () => getAdapter().taxRates.list(company_id!),
    enabled: !!company_id,
  });
  // Phase 21 — company standard tax rate (5% GCC / 18% India), matched to a seeded row.
  const stdTaxRate = (() => {
    const target = defaultTaxRate(companyCountry);
    const hit = taxRates.find(r => r.is_active && Number(r.rate) === target);
    return hit ? String(hit.rate) : '0';
  })();
  const { data: existing } = useQuery<SalesQuoteRow | null>({
    queryKey: ['sales_quote', id],
    queryFn: () => getAdapter().salesQuotes.getById(id!),
    enabled: !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery<SalesQuoteItemRow[]>({
    queryKey: ['sales_quote_items', id],
    queryFn: () => getAdapter().salesQuotes.getItems(id!),
    enabled: !isNew && !!id,
  });
  // Phase 14.04 — company row for the Signature template header.
  const { data: companyRow } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn: () => getAdapter().companies.getById(company_id!),
    enabled: !!company_id,
  });

  // Phase 14.04 — view-first mode (saved quotes open in template view).
  const [viewMode, setViewMode] = useState(!isNew);

  const [header, setHeader] = useState({ contact_id: '', salesperson_id: '', project_id: '', date: todayIso(), expiry_date: '', reference: '', notes: '', currency: companyCurrency ?? 'AED' });

  // Arriving from a contact's page already names the party; making you pick
  // them again is the kind of small friction that adds up. Only on a NEW
  // document, and only as a starting value — changing it afterwards works
  // exactly as before.
  const [preselectParams] = useSearchParams();
  useEffect(() => {
    const pre = preselectParams.get('contact');
    // 2026-12 — the project page's "New …" buttons tag the document too.
    const preProject = preselectParams.get('project');
    if (!isNew) return;
    if (preProject) setHeader(h => h.project_id ? h : { ...h, project_id: preProject });
    if (!pre) return;
      setHeader(h => h.contact_id ? h : { ...h, contact_id: pre });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [lines, setLines] = useState<LineRow[]>([emptyLine()]);
  // phase123 — no tax column for a no-VAT company (Kuwait / Qatar), unless a
  // line already carries tax (existing records are never hidden).
  const showTax = useVatApplies() || lines.some(l => Number(l.tax_rate) > 0);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);

  // Phase 12.42 — quick-create product from inside the line picker.
  // Opening the modal seeds it with the in-progress search query.
  const [productQcOpen,    setProductQcOpen]    = useState(false);
  const [productQcSeed,    setProductQcSeed]    = useState('');
  const [productQcLineKey, setProductQcLineKey] = useState<string | null>(null);

  useEffect(() => {
    if (existing) {
      setHeader({ contact_id: existing.contact_id, salesperson_id: existing.salesperson_id ?? '', project_id: (existing as { project_id?: string | null }).project_id ?? '', date: existing.date as string, expiry_date: (existing.expiry_date as string | null) ?? '', reference: existing.reference ?? '', notes: existing.notes ?? '', currency: existing.currency });
    }
  }, [existing]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(item => {
        const base: LineRow = { ...linePackOf(item), _key: newKey(), product_id: item.product_id, description: item.description ?? '', quantity: String(item.quantity), unit_price: String(item.unit_price), discount_percent: String(item.discount_percent ?? 0), tax_rate: String(item.tax_rate ?? 0), line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0 };
        return { ...base, ...calcLine(base) };
      }));
    }
  }, [existingItems]);

  const subtotal      = lines.reduce((s, l) => s + l.line_subtotal, 0);
  const discountTotal = lines.reduce((s, l) => s + l.discount_amount, 0);
  const taxTotal      = lines.reduce((s, l) => s + l.tax_amount, 0);
  const grandTotal    = lines.reduce((s, l) => s + l.line_total, 0);
  // Phase 46 — display quote totals with the company's cash rounding so the
  // quote matches the invoice it will become.
  const roundingStep  = useCompanyRoundingStep();
  const { round_off: roundOff, rounded_total: roundedTotal } = applyRoundOff(grandTotal, roundingStep);

  // ── Credit limit check (same logic as invoice editor) ───────────────────
  // Quotes don't post AR so they don't change outstanding, but flagging an
  // over-limit quote lets the salesperson know there's a problem BEFORE
  // it gets converted to an invoice and confirmed.
  const { data: openCustomerInvoices = [] } = useQuery({
    queryKey: ['open_invoices_for_credit_check', company_id, header.contact_id],
    queryFn:  () => getAdapter().invoices.listOpenForContact(company_id!, header.contact_id),
    enabled:  !!company_id && !!header.contact_id,
  });
  const selectedCustomer = contacts.find(c => c.id === header.contact_id);
  const currentOutstanding = openCustomerInvoices
    .reduce((s, inv) => s + Number(inv.outstanding ?? 0), 0);
  const creditCheck = useCreditCheck({ customer: selectedCustomer, adding: roundedTotal, fallback_owed: currentOutstanding });

  // Phase 21 — pre-fill the pristine opening line on a NEW quote with the company
  // standard rate once tax rates + country resolve (runs once, untouched line only).
  const seededDefaultRate = useRef(false);
  useEffect(() => {
    if (!isNew || seededDefaultRate.current || stdTaxRate === '0') return;
    seededDefaultRate.current = true;
    setLines(prev => prev.map(l =>
      (l.product_id == null && l.description === '' && l.tax_rate === '0')
        ? { ...l, tax_rate: stdTaxRate, ...calcLine({ ...l, tax_rate: stdTaxRate }) }
        : l));
  }, [isNew, stdTaxRate]);

  const updateLine = useCallback((key: string, patch: Partial<LineRow>) => {
    setLines(prev => prev.map(l => { if (l._key !== key) return l; const u = { ...l, ...patch }; return { ...u, ...calcLine(u) }; }));
    setDirty(true);
  }, []);

  // phase155 — packs. Nothing here runs while the company has them off. A quote
  // moves no stock, so only quantities and prices are checked.
  const packs = usePacks();
  const packGate = usePackGate({ loading: packs.loading });
  const { data: stockMap = {} } = useQuery({
    queryKey: ['current_stock_map', company_id],
    queryFn:  () => getAdapter().stockLedger.getCurrentStockMap(company_id!),
    enabled:  !!company_id && packs.on,
  });
  const changePack = (line: LineRow, pack: ProductUnitRow | null) => {
    const price = Number(products.find(p => p.id === line.product_id)?.selling_price ?? 0);
    updateLine(line._key, { ...linePackFrom(pack), unit_price: String(pack ? packPrice(pack, price) : price) });
  };
  const packLines = !packs.on ? [] : lines.flatMap(l => {
    const product = products.find(p => p.id === l.product_id);
    const net = (parseFloat(l.unit_price) || 0) * (1 - (parseFloat(l.discount_percent) || 0) / 100);
    return packInput({ ...l, quantity: parseFloat(l.quantity) || 0, net_price: net }, product, packs, product ? stockMap[product.id] : null, null) ?? [];
  });

  const handleProductChange = (key: string, productId: string, created?: ProductRow) => {
    const product = created ?? products.find(p => p.id === productId);
    if (product) {
      const matchedRate = taxRates.find(r => r.is_active && r.tax_type === product.tax_category);
      updateLine(key, {
        ...NO_PACK,
        product_id:  productId,
        description: product.name,
        unit_price:  String(product.selling_price ?? 0),
        tax_rate:    String(matchedRate?.rate ?? 0),
      });
    } else {
      updateLine(key, { ...NO_PACK, product_id: null, description: '' });
    }
  };

  function buildItems(): SalesQuoteItemInsert[] {
    return lines.map((l, i) => ({
      quote_id: '',
      product_id: l.product_id,
      description: l.description || null,
      description_ar: null,
      quantity: parseFloat(l.quantity) || 0,
      unit_id: null,
      unit_price: parseFloat(l.unit_price) || 0,
      discount_percent: parseFloat(l.discount_percent) || 0,
      discount_amount: l.discount_amount,
      tax_category: 'standard',
      tax_rate: parseFloat(l.tax_rate) || null,
      tax_amount: l.tax_amount,
      line_subtotal: l.line_subtotal,
      line_total: l.line_total,
      sort_order: i,
      ...packColumn(l),
    }));
  }

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      if (!header.contact_id) throw new Error(t('sales.error_contact_required'));
      if (!header.salesperson_id) throw new Error(t('quoteOcean.salesperson_required'));
      const quoteNum = isNew ? await getAdapter().salesQuotes.getNextNumber(company_id!) : existing!.quote_number;
      const row = { company_id: company_id!, quote_number: quoteNum, contact_id: header.contact_id, salesperson_id: header.salesperson_id, project_id: header.project_id || null, date: header.date, expiry_date: header.expiry_date || null, reference: header.reference || null, price_level_id: null, currency: header.currency, exchange_rate: 1, prices_inclusive: false, subtotal: +subtotal.toFixed(moneyDp()), discount_amount: +discountTotal.toFixed(moneyDp()), tax_amount: +taxTotal.toFixed(moneyDp()), ...(roundOff !== 0 ? { round_off_amount: +roundOff.toFixed(moneyDp()) } : {}), total_amount: +roundedTotal.toFixed(moneyDp()), status: isNew ? 'draft' : existing!.status, invoiced_amount: existing?.invoiced_amount ?? 0, terms: null, terms_ar: null, notes: header.notes || null };
      if (isNew) {
        const created = await getAdapter().salesQuotes.create(row, buildItems());
        await recordPackAcceptance('sales_quote', created.id, packLines);
        return created;
      }
      await getAdapter().salesQuotes.update(id!, { ...row, updated_at: existing?.updated_at } as typeof row, buildItems());
      await recordPackAcceptance('sales_quote', id!, packLines);
      return null;
    },
    onSuccess: (data) => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: ['sales_quotes', company_id] });
      if (isNew && data) navigate('/sales/quotes');
      else { qc.invalidateQueries({ queryKey: ['sales_quote', id] }); qc.invalidateQueries({ queryKey: ['sales_quote_items', id] }); }
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // Convert this quote to an invoice. Mirrors the action available on the
  // Quotes list page; available here so the user can act from the editor too.
  const askSave = () => {
    setError(null);
    if (!header.contact_id || !header.salesperson_id) { saveMutation.mutate(); return; }
    packGate.ask(packLines, () => saveMutation.mutate());
  };
  const convertMutation = useMutation({
    meta: { success: 'toastOk.converted' },
    mutationFn: () => getAdapter().salesQuotes.convertToInvoice(id!),
    onSuccess: (inv) => {
      qc.invalidateQueries({ queryKey: ['sales_quotes', company_id] });
      qc.invalidateQueries({ queryKey: ['invoices', company_id] });
      navigate(`/sales/invoices/${inv.id}`);
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // Quotes are non-GL proposals — editable in any status (draft/sent/accepted/
  // fully_invoiced). The existing status is preserved on save so a fully-invoiced
  // quote can't be silently reset to draft and re-converted.
  // phase146 — approvals: an approved quote is "sent"; until then it can't be
  // invoiced, and once approved only an admin changes its content.
  // phase219 — a quote with a sales order is invoiced from that order.
  const { data: orders = [] } = useQuery({
    queryKey: ['sales_orders', company_id],
    queryFn: () => getAdapter().salesOrders.list(company_id!),
    enabled: !!company_id && !isNew,
  });
  const order = orders.find(o => o.source_quote_id === id && o.status !== 'void');
  const orderButton = order
    ? <DocLink type="sales_order" id={order.id} label={order.order_number} />
    : (
      <Button variant="secondary" size="sm" data-testid="quote-to-order" onClick={() => { if (confirmLeave()) navigate(`/sales/orders/new?quote=${id}`); }}>
        <ClipboardList size={15} aria-hidden="true" /> {t('orders.from_this_quote')}
      </Button>
    );
  const gate = useApprovalGate('sales_quote');
  const appr = useDocApproval('sales_quote', isNew ? null : id);
  const awaitingApproval = !!existing && existing.status === 'draft' && gate.needs(Number(existing.total_amount ?? 0));
  const approvedLocked = appr.approved && !appr.isAdmin && !!existing && existing.status !== 'draft';
  const refreshQuote = () => {
    qc.invalidateQueries({ queryKey: ['sales_quotes', company_id] });
    qc.invalidateQueries({ queryKey: ['sales_quote', id] });
  };
  const canEdit = (isNew || !!existing) && !appr.pending && !approvedLocked;
  // contactOpts removed — customer picker uses ContactPicker (D3).
  const productOpts = products.map(p => productOption(p));
  const taxOpts = [
    { key: '__none__', value: '', label: t('sales.no_tax') },
    ...taxRates.map(r => ({ key: r.id, value: String(r.rate), label: `${r.name} (${r.rate}%)` })),
  ];

  // Phase 14.04 — view-mode renderer (Signature template).
  if (viewMode && !isNew && existing) {
    const doc = quoteToDocumentData({
      quote: existing,
      items: existingItems,
      contact: contacts.find(c => c.id === existing.contact_id) ?? null,
      company: companyRow ?? null,
      products,
      salespersonName: salespeople.find(p => p.id === existing.salesperson_id)?.name ?? null,
    });
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed template.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="quote-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/sales/quotes" label={t('sales.quotes_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existing.quote_number}</bdi>
            <StatusBadge status={existing.status} />
          </div>
          <div className="sb-doc-bar-actions">
            {canEdit && (
              <Button size="sm" onClick={() => setViewMode(false)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {['draft', 'sent', 'accepted'].includes(existing.status) && !awaitingApproval && !appr.pending && orderButton}
            {!order && existing?.id && ['draft', 'sent', 'accepted'].includes(existing.status) && !awaitingApproval && !appr.pending && (
              <Button
                size="sm"
                onClick={() => { setError(null); convertMutation.mutate(); }}
                disabled={convertMutation.isPending}
                title={t('quoteOcean.convert_title')}
              >
                <ArrowRightLeft size={15} aria-hidden="true" /> {convertMutation.isPending ? '…' : t('sales.convert_to_invoice')}
              </Button>
            )}
            {existing?.id && (
              <Button variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
            {['draft', 'sent', 'accepted'].includes(existing.status) && !awaitingApproval && !appr.pending && (
              <EmailDocument
                kind="quote" contact_id={existing.contact_id} pdf_url={`/print/quote/${existing.id}`}
                values={{ number: existing.quote_number, total: `${existing.currency} ${fmt(Number(existing.total_amount))}`, date: formatDate(existing.date) }}
              />
            )}
          </div>
        </div>
        <ApprovalPanel docType="sales_quote" docId={existing.id} isDraft={existing.status === 'draft'} onChanged={refreshQuote} packLines={packLines} />
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="quote" id={existing.id} />
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, lines, totals, save and
    // convert-to-invoice as before.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="quote-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/sales/quotes" label={t('sales.quotes_title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('sales.new_quote')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.quote_number ?? '…'}</bdi>}
          {!isNew && existing && <StatusBadge status={existing.status} />}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && existing && (
            <Button variant="ghost" size="sm" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {!isNew && existing?.id && (
            <Button variant="ghost" size="sm" onClick={() => window.open(`/print/quote/${existing.id}`, '_blank')}>
              <Printer size={15} aria-hidden="true" /> {t('print.print')}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/sales/quotes'); }}>{t('common.cancel')}</Button>
          {canEdit && <Button size="sm" onClick={askSave} disabled={packGate.loading || saveMutation.isPending}>{saveMutation.isPending ? t('common.saving') : t('common.save')}</Button>}
          {!isNew && existing && ['draft', 'sent', 'accepted'].includes(existing.status) && !awaitingApproval && !appr.pending && orderButton}
          {!order && !isNew && existing && ['draft', 'sent', 'accepted'].includes(existing.status) && !awaitingApproval && !appr.pending && (
            <Button
              size="sm"
              onClick={() => { setError(null); convertMutation.mutate(); }}
              disabled={convertMutation.isPending}
              title={t('quoteOcean.convert_title')}
            >
              <ArrowRightLeft size={15} aria-hidden="true" /> {convertMutation.isPending ? '…' : t('sales.convert_to_invoice')}
            </Button>
          )}
        </div>
      </div>
      {packGate.modal}
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {!isNew && id && <ApprovalPanel docType="sales_quote" docId={id} isDraft={existing?.status === 'draft'} onChanged={refreshQuote} packLines={packLines} />}

      {/* Credit-limit warning — non-blocking. Quotes don't post AR, but
           it's better to surface this NOW than after conversion to invoice. */}
      {selectedCustomer && (
        <CreditLimitBanner check={creditCheck} name={selectedCustomer.name} currency={header.currency} adding={roundedTotal} document="quote" />
      )}
      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('sales.quote_details')}</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <label className="mb-1 block text-sm font-medium text-ink-primary">
              {t('sales.customer')} <span className="text-danger-500">*</span>
            </label>
            <ContactPicker
              type="customer"
              value={header.contact_id}
              disabled={!canEdit}
              onChange={(id) => { setHeader(h => ({ ...h, contact_id: id ?? '' })); setDirty(true); }}
              placeholder={t('sales.select_contact')}
              panelWidth={380}
            />
            {contacts.length === 0 && (
              <p className="mt-1 text-xs text-ink-tertiary">
                {t('quoteOcean.no_customers')}{' '}
                <button
                  type="button"
                  onClick={() => navigate('/contacts/customers')}
                  className="text-brand-600 hover:text-brand-700 underline"
                >
                  {t('quoteOcean.add_one')}
                </button>
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-primary">
              {t('invOcean.salesperson')} <span className="text-danger-500">*</span>
            </label>
            {/* phase129 — "+ Add new salesperson" creates or links an employee. */}
            <StaffPicker
              role="sales"
              options={salespeople.map(p => ({ value: p.id, label: staffLabel(p.employee_id ? salesCodes.get(p.employee_id) : null, p.name) }))}
              value={header.salesperson_id}
              disabled={!canEdit}
              onChange={(v) => { setHeader(h => ({ ...h, salesperson_id: v })); setDirty(true); }}
              placeholder={salespeople.length === 0 ? t('invOcean.no_salespeople') : t('invOcean.select_salesperson')}
              panelWidth={280}
            />
          </div>
          {/* Renders nothing unless the tenant has the Projects module on. */}
          <ProjectPicker
            value={header.project_id}
            disabled={!canEdit}
            onChange={(v) => setHeader(h => ({ ...h, project_id: v }))}
          />
          <Input label={t('sales.date')} type="date" required value={header.date} disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, date: e.target.value }))} />
          <Input label={t('sales.expiry_date')} type="date" value={header.expiry_date} disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, expiry_date: e.target.value }))} />
          <Input label={t('sales.reference')} value={header.reference} disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, reference: e.target.value }))} />
          {/* C2 — document currency locked to the company base currency; the
              posting engine does not yet convert (see docs/MULTICURRENCY_AUDIT.md). */}
          <Input label={t('sales.currency')} value={header.currency} disabled />
        </div>
        <div className="mt-3">
          <Input label={t('sales.notes')} value={header.notes} disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, notes: e.target.value }))} />
        </div>
      </div>
      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('sales.line_items')}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-xs" style={{ minWidth: packs.on ? '836px' : '760px' }}>
            <thead>
              <tr className="border-b border-border-subtle bg-surface-muted text-ink-tertiary">
                <th className="px-3 py-2 text-start font-medium" style={{ minWidth: '220px' }}>{t('sales.product')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: packs.on ? '148px' : '104px' }}>{t('sales.qty')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.unit_price')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '84px' }}>{t('sales.disc_pct')}</th>
                {showTax && <th className="px-3 py-2 text-end font-medium" style={{ width: '100px' }}>{t('sales.tax')}</th>}
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.line_total')}</th>
                {canEdit && <th style={{ width: '36px' }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map(line => (
                <tr key={line._key} className="border-b border-border-subtle last:border-0">
                  <td className="px-3 py-1.5 align-top">
                    <SearchableSelect
                      options={productOpts}
                      value={line.product_id ?? ''}
                      disabled={!canEdit}
                      onChange={(v) => handleProductChange(line._key, v)}
                      placeholder={'— ' + t('sales.select_product') + ' —'}
                      panelWidth={360}
                      addNew={canEdit ? {
                        noun: 'product',
                        onClick: (q) => {
                          setProductQcLineKey(line._key);
                          setProductQcSeed(q);
                          setProductQcOpen(true);
                        },
                      } : undefined}
                    />
                    <input className="mt-1 w-full rounded border border-transparent bg-transparent px-2 py-0.5 text-[11px] text-ink-tertiary placeholder:text-ink-tertiary hover:border-border-subtle focus:border-border-strong focus:bg-surface-subtle focus:text-ink-secondary disabled:opacity-60" value={line.description} disabled={!canEdit} placeholder={t('invOcean.description_optional', { label: t('sales.description') })} onChange={e => updateLine(line._key, { description: e.target.value })} />
                  </td>
                  <td className="px-3 py-1.5 align-top"><input type="number" min="0" step="any" className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60" value={line.quantity} disabled={!canEdit} onChange={e => updateLine(line._key, { quantity: e.target.value })} />
                    {packs.on && (
                      <PackSelect packs={packs.forProduct(line.product_id, 'sales')} value={line.product_unit_id}
                        savedLabel={line.unit_label} savedFactor={line.unit_factor}
                        baseUnit={packs.unitCode(products.find(p => p.id === line.product_id)?.unit_id)}
                        quantity={parseFloat(line.quantity) || 0} disabled={!canEdit}
                        onChange={(pack) => changePack(line, pack)} />
                    )}
                  </td>
                  <td className="px-3 py-1.5 align-top"><input type="number" min="0" step={moneyStep()} className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60" value={line.unit_price} disabled={!canEdit} onChange={e => updateLine(line._key, { unit_price: e.target.value })} /></td>
                  <td className="px-3 py-1.5 align-top"><input type="number" min="0" max="100" step="0.01" className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60" value={line.discount_percent} disabled={!canEdit} onChange={e => updateLine(line._key, { discount_percent: e.target.value })} /></td>
                  {showTax && <td className="px-3 py-1.5 align-top"><select className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs disabled:opacity-60" value={line.tax_rate} disabled={!canEdit} onChange={e => updateLine(line._key, { tax_rate: e.target.value })}>{taxOpts.map(o => <option key={o.key} value={o.value}>{o.label}</option>)}</select></td>}
                  <td className="px-3 py-1.5 align-top text-end font-mono text-ink-primary">{fmt(line.line_total)}</td>
                  {canEdit && <td className="px-3 py-1.5 align-top"><button type="button" className="sb-doc-line-del" aria-label={t('invOcean.remove_line')} disabled={lines.length === 1} onClick={() => { setLines(prev => prev.filter(l => l._key !== line._key)); setDirty(true); }}><X size={16} aria-hidden="true" /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit && <div className="sb-doc-add-line"><button type="button" className="sb-row-link text-brand-600" onClick={() => { const b = { ...emptyLine(), tax_rate: stdTaxRate }; setLines(prev => [...prev, { ...b, ...calcLine(b) }]); setDirty(true); }}><Plus size={16} aria-hidden="true" /> {t('sales.add_line')}</button></div>}
        <div className="sb-doc-quote-total">
          <div className="sb-doc-summary-rows" style={{ marginInlineStart: 'auto', width: 'min(100%, 300px)' }}>
            <div className="flex justify-between text-ink-secondary"><span>{t('sales.subtotal')}</span><span className="font-mono">{fmt(subtotal)}</span></div>
            {discountTotal > 0 && <div className="flex justify-between text-ink-secondary"><span>{t('sales.discount')}</span><span className="font-mono text-red-600">−{fmt(discountTotal)}</span></div>}
            {taxTotal > 0 && <div className="flex justify-between text-ink-secondary"><span>{taxName}</span><span className="font-mono">{fmt(taxTotal)}</span></div>}
            {roundOff !== 0 && (
              <div className="flex justify-between text-ink-secondary"><span>{t('sales.round_off')}</span><span className="font-mono">{roundOff > 0 ? '+' : '−'}{fmt(Math.abs(roundOff))}</span></div>
            )}
            <div className="sb-doc-grand"><span>{t('sales.total_amount')}</span><bdi dir="ltr">{ccyLabel(header.currency)} {fmt(roundedTotal)}</bdi></div>
          </div>
        </div>
      </div>

      {/* Phase 12.42 — quick-create product modal. After save, auto-drops the
           new product onto the line that triggered it. */}
      <ProductQuickCreate
        open={productQcOpen}
        initialQuery={productQcSeed}
        onClose={() => setProductQcOpen(false)}
        onCreated={(productId, created) => {
          setProductQcOpen(false);
          if (productQcLineKey) handleProductChange(productQcLineKey, productId, created);
          setProductQcLineKey(null);
        }}
      />
    </div>
  );
}
