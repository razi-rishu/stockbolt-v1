import { useState, useEffect, useCallback, useRef } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { staffLabel } from '@/hooks/use-staff-codes';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDate } from '@/lib/locale';
import { EmailDocument } from '@/components/email-document';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useCompanyCurrency, useCompanyCountry, useTaxName, useVatApplies } from '@/hooks/use-company-currency';
import { defaultTaxRate } from '@/lib/locale';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { Pencil, Printer, Eye, PackageCheck, Plus, X, ArrowRightLeft } from 'lucide-react';
import { orderAwaitsGoods } from '@/lib/doc-actions';
import '@/styles/stockbolt-ocean-teal.css';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { SearchableSelect } from '@/ui/searchable-select';
import { StaffPicker } from '@/components/quick-create/staff-quick-create';
import { ProductQuickCreate } from '@/components/quick-create/product-quick-create';
// Phase 14.04 — Signature template view mode for saved POs.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { purchaseOrderToDocumentData } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import type { PurchaseOrderRow, PurchaseOrderItemRow, PurchaseOrderItemInsert, ContactRow, ProductRow, TaxRateRow, WarehouseRow, Company, StaffListRow } from '@/data/adapter';
import { calcPurchaseLine as _calc } from '@/core/purchasing/purchase-calc';
import { usePacks } from '@/hooks/use-packs';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import { linePackFrom, linePackOf, NO_PACK, packColumn, packCost, packInput, type LinePack, type ProductUnitRow } from '@/lib/packs';

import { moneyDp, moneyFractionDigits, moneyStep } from '@/lib/money';
import { productOption } from '@/lib/product-option';
interface LineRow extends LinePack {
  _key: string;
  product_id: string | null;
  description: string;
  quantity: string;
  unit_cost: string;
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
  return _calc({
    quantity: parseFloat(l.quantity) || 0,
    unit_cost: parseFloat(l.unit_cost) || 0,
    discount_percent: parseFloat(l.discount_percent) || 0,
    tax_rate: parseFloat(l.tax_rate) || 0,
  });
}

const emptyLine = (): LineRow => ({
  ...NO_PACK, _key: newKey(), product_id: null, description: '',
  quantity: '1', unit_cost: '0', discount_percent: '0', tax_rate: '0',
  line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0,
});
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const todayIso = () => new Date().toISOString().slice(0, 10);

export default function POEditorPage() {
  const taxName = useTaxName();   // GST for India, VAT for the GCC
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const companyCurrency = useCompanyCurrency();    // Phase 14.14m
  const companyCountry = useCompanyCountry();       // Phase 21 — country standard tax rate
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const printTemplate = useResolvedPrintTemplate('purchase_order');
  const qc = useQueryClient();
  const isNew = id === 'new';

  const { data: suppliers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled: !!company_id,
  });
  // phase129 — purchasers are employees with the Purchasing role. Inactive
  // ones are fetched too so an older PO still shows its purchaser's name.
  const { data: purchasers = [] } = useQuery<StaffListRow[]>({
    queryKey: ['staff', company_id, 'purchasing'],
    queryFn: () => getAdapter().staff.list('purchasing', true),
    enabled: !!company_id,
  });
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
  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
    enabled: !!company_id,
  });
  const { data: existing } = useQuery<PurchaseOrderRow | null>({
    queryKey: ['purchase_order', id],
    queryFn: () => getAdapter().purchaseOrders.getById(id!),
    enabled: !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery<PurchaseOrderItemRow[]>({
    queryKey: ['purchase_order_items', id],
    queryFn: () => getAdapter().purchaseOrders.getItems(id!),
    enabled: !isNew && !!id,
  });
  // Phase 14.04 — company row for the Signature template header.
  const { data: companyRow } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn: () => getAdapter().companies.getById(company_id!),
    enabled: !!company_id,
  });

  // Phase 14.04 — view-first mode for saved POs.
  const [viewMode, setViewMode] = useState(!isNew);

  const [header, setHeader] = useState({
    supplier_id: '', warehouse_id: '', date: todayIso(),
    expected_delivery_date: '', reference: '', notes: '', currency: companyCurrency,
    purchaser_id: '',
  });
  const [lines, setLines] = useState<LineRow[]>([emptyLine()]);
  // phase123 — no tax column for a no-VAT company (Kuwait / Qatar), unless a
  // line already carries tax (existing records are never hidden).
  const showTax = useVatApplies() || lines.some(l => Number(l.tax_rate) > 0);

  // Arriving from a contact's page already names the party; making you pick
  // them again is the kind of small friction that adds up. Only on a NEW
  // document, and only as a starting value — changing it afterwards works
  // exactly as before.
  const [preselectParams] = useSearchParams();
  useEffect(() => {
    const pre = preselectParams.get('contact');
    if (!isNew || !pre) return;
    setHeader(h => h.supplier_id ? h : { ...h, supplier_id: pre });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);

  // Phase 12.42 — quick-create product from inside the line picker.
  const [productQcOpen,    setProductQcOpen]    = useState(false);
  const [productQcSeed,    setProductQcSeed]    = useState('');
  const [productQcLineKey, setProductQcLineKey] = useState<string | null>(null);

  useEffect(() => {
    if (existing) {
      setHeader({
        supplier_id: existing.supplier_id,
        warehouse_id: existing.warehouse_id ?? '',
        date: existing.date as string,
        expected_delivery_date: (existing.expected_delivery_date as string | null) ?? '',
        reference: existing.reference ?? '',
        notes: existing.notes ?? '',
        currency: existing.currency,
        purchaser_id: existing.purchaser_id ?? '',
      });
    }
  }, [existing]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(item => {
        const base: LineRow = {
          ...linePackOf(item),
          _key: newKey(), product_id: item.product_id ?? null,
          description: item.description ?? '',
          quantity: String(item.quantity), unit_cost: String(item.unit_cost),
          discount_percent: String(item.discount_percent ?? 0),
          tax_rate: String(item.tax_rate ?? 0),
          line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0,
        };
        return { ...base, ...calcLine(base) };
      }));
    }
  }, [existingItems]);

  const subtotal      = lines.reduce((s, l) => s + l.line_subtotal, 0);
  const discountTotal = lines.reduce((s, l) => s + l.discount_amount, 0);
  const taxTotal      = lines.reduce((s, l) => s + l.tax_amount, 0);
  const grandTotal    = lines.reduce((s, l) => s + l.line_total, 0);

  const updateLine = useCallback((key: string, patch: Partial<LineRow>) => {
    setLines(prev => prev.map(l => {
      if (l._key !== key) return l;
      const u = { ...l, ...patch };
      return { ...u, ...calcLine(u) };
    }));
    setDirty(true);
  }, []);

  // Phase 21 — pre-fill the pristine opening line on a NEW PO with the company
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

  // phase155 — packs. Nothing here runs while the company has them off. An
  // order moves no stock, so only quantities and costs are checked.
  const packs = usePacks();
  const packGate = usePackGate({ loading: packs.loading });
  const { data: stockMap = {} } = useQuery({
    queryKey: ['current_stock_map', company_id],
    queryFn: () => getAdapter().stockLedger.getCurrentStockMap(company_id!),
    enabled: !!company_id && packs.on,
  });
  const changePack = (line: LineRow, pack: ProductUnitRow | null) =>
    updateLine(line._key, { ...linePackFrom(pack), unit_cost: String(packCost(pack, parseFloat(line.unit_cost) || 0, line)) });
  const packLines = !packs.on ? [] : lines.flatMap(l => {
    const product = products.find(p => p.id === l.product_id);
    const net = (parseFloat(l.unit_cost) || 0) * (1 - (parseFloat(l.discount_percent) || 0) / 100);
    return packInput({ ...l, quantity: parseFloat(l.quantity) || 0, net_price: net, buying: true }, product, packs, product ? stockMap[product.id] : null, null) ?? [];
  });
  const askSave = () => {
    setError(null);
    if (!header.supplier_id) { saveMutation.mutate(); return; }
    packGate.ask(packLines, () => saveMutation.mutate());
  };

  const handleProductChange = (key: string, productId: string, created?: ProductRow) => {
    const product = created ?? products.find(p => p.id === productId);
    if (product) {
      const matchedRate = taxRates.find(r => r.is_active && r.tax_type === product.tax_category);
      updateLine(key, {
        ...NO_PACK,
        product_id:  productId,
        description: product.name,
        unit_cost:   '0',
        tax_rate:    String(matchedRate?.rate ?? 0),
      });
    } else {
      updateLine(key, { ...NO_PACK, product_id: null, description: '' });
    }
  };

  function buildItems(): PurchaseOrderItemInsert[] {
    return lines.map((l, i) => ({
      po_id: '',
      product_id: l.product_id,
      description: l.description || null,
      description_ar: null,
      quantity: parseFloat(l.quantity) || 0,
      unit_id: null,
      unit_cost: parseFloat(l.unit_cost) || 0,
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
      if (!header.supplier_id) throw new Error(t('purchasing.error_supplier_required'));
      const poNum = isNew ? await getAdapter().purchaseOrders.getNextNumber(company_id!) : existing!.po_number;
      const row = {
        company_id: company_id!, po_number: poNum,
        supplier_id: header.supplier_id, buyer_id: null,
        // phase129 — the employee who buys (optional). buyer_id (a login) stays unused.
        purchaser_id: header.purchaser_id || null,
        warehouse_id: header.warehouse_id || null,
        date: header.date,
        expected_delivery_date: header.expected_delivery_date || null,
        reference: header.reference || null,
        currency: header.currency, exchange_rate: 1,
        subtotal: +subtotal.toFixed(moneyDp()), discount_amount: +discountTotal.toFixed(moneyDp()),
        tax_amount: +taxTotal.toFixed(moneyDp()), total_amount: +grandTotal.toFixed(moneyDp()),
        status: 'draft' as const,
        terms: null, terms_ar: null, notes: header.notes || null,
      };
      if (isNew) {
        const created = await getAdapter().purchaseOrders.create(row, buildItems());
        await recordPackAcceptance('purchase_order', created.id, packLines);
        return created;
      }
      await getAdapter().purchaseOrders.update(id!, { ...row, updated_at: existing?.updated_at } as typeof row, buildItems());
      await recordPackAcceptance('purchase_order', id!, packLines);
      return null;
    },
    onSuccess: (data) => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: ['purchase_orders', company_id] });
      if (isNew && data) navigate('/purchasing/orders');
      else {
        qc.invalidateQueries({ queryKey: ['purchase_order', id] });
        qc.invalidateQueries({ queryKey: ['purchase_order_items', id] });
      }
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // Phase 12.47 — Convert this PO into a draft vendor bill. After
  // success the new bill takes over the screen so the user can fill
  // supplier_bill_number, due_date and warehouse before confirming.
  const convertToBillMutation = useMutation({
    meta: { success: 'toastOk.converted' },
    mutationFn: () => getAdapter().purchaseOrders.convertToBill(id!),
    onSuccess: (bill) => {
      qc.invalidateQueries({ queryKey: ['vendor_bills',     company_id] });
      qc.invalidateQueries({ queryKey: ['purchase_orders',  company_id] });
      qc.invalidateQueries({ queryKey: ['purchase_order',   id] });
      navigate(`/purchasing/bills/${bill.id}`);
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // phase145 — approvals: an approved PO is "sent"; until then it can't become a bill.
  const gate = useApprovalGate('purchase_order');
  const appr = useDocApproval('purchase_order', isNew ? null : id);
  const awaitingApproval = !!existing && existing.status === 'draft' && gate.needs(Number(existing.total_amount ?? 0));
  const refreshPo = () => {
    qc.invalidateQueries({ queryKey: ['purchase_orders', company_id] });
    qc.invalidateQueries({ queryKey: ['purchase_order', id] });
  };
  const canEdit = (isNew || existing?.status === 'draft') && !appr.pending;
  // Phase 12.47 → 12.48 — converting a draft PO is fine. The UI has no
  // explicit "Send" button so POs stay in 'draft' for the entire SME
  // workflow (write → bill arrives → convert). Only block terminal
  // states (closed / void) and the brand-new unsaved screen.
  const canConvertToBill = !isNew
    && !!existing
    && orderAwaitsGoods(existing.status)
    && !awaitingApproval;
  // A received order is billed from its goods receipt.
  const { data: receipt = null } = useQuery({
    queryKey: ['goods_receipts', company_id, 'for_order', id],
    queryFn: async () => (await getAdapter().goodsReceipts.list(company_id!, 'received')).find((r) => r.purchase_order_id === id) ?? null,
    enabled: !!company_id && existing?.status === 'received',
  });
  const supplierOpts = suppliers.map(s => ({ value: s.id, label: s.name }));
  const warehouseOpts = [{ value: '', label: t('purchasing.select_warehouse') }, ...warehouses.map(w => ({ value: w.id, label: w.name }))];
  const productOpts = products.map(p => productOption(p));
  const taxOpts = [
    { key: '__none__', value: '', label: t('sales.no_tax') },
    ...taxRates.map(r => ({ key: r.id, value: String(r.rate), label: `${r.name} (${r.rate}%)` })),
  ];

  // Phase 14.04 — view-mode renderer (Signature template).
  if (viewMode && !isNew && existing) {
    const doc = purchaseOrderToDocumentData({
      po: existing,
      items: existingItems,
      supplier: suppliers.find(s => s.id === existing.supplier_id) ?? null,
      company: companyRow ?? null,
      products,
    });
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed document.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="po-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/purchasing/orders" label={t('purchasing.po_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existing.po_number}</bdi>
            <StatusBadge status={existing.status} />
          </div>
          <div className="sb-doc-bar-actions">
            {canEdit && (
              <Button size="sm" onClick={() => setViewMode(false)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {canConvertToBill && (
              <Button size="sm" onClick={() => navigate(`/purchasing/grns/new?po_id=${existing.id}`)}>
                <PackageCheck size={15} aria-hidden="true" /> {t('purchasing.create_grn')}
              </Button>
            )}
            {receipt && (
              <Button size="sm" onClick={() => navigate(`/purchasing/bills/new?grn_id=${receipt.id}`)}>
                <PackageCheck size={15} aria-hidden="true" /> {t('purchasing.create_bill')}
              </Button>
            )}
            {canConvertToBill && (
              <Button
                size="sm" variant="ghost"
                onClick={() => { setError(null); convertToBillMutation.mutate(); }}
                disabled={convertToBillMutation.isPending}
              >
                <ArrowRightLeft size={15} aria-hidden="true" /> {convertToBillMutation.isPending ? t('purchOcean.converting') : t('purchOcean.convert_to_bill')}
              </Button>
            )}
            {existing?.id && (
              <Button variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
            {existing.status !== 'void' && !appr.pending && (
              <EmailDocument
                kind="purchase_order" contact_id={existing.supplier_id} pdf_url={`/print/po/${existing.id}`}
                values={{ number: existing.po_number, total: `${existing.currency} ${fmt(Number(existing.total_amount))}`, date: formatDate(existing.date) }}
              />
            )}
          </div>
        </div>
        <ApprovalPanel docType="purchase_order" docId={existing.id} isDraft={existing.status === 'draft'} onChanged={refreshPo} packLines={packLines} />
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="purchase_order" id={existing.id} />
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, lines, totals and actions.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="po-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/orders" label={t('purchasing.po_title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('purchasing.new_po')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.po_number ?? '…'}</bdi>}
          {!isNew && existing && <StatusBadge status={existing.status} />}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && existing && (
            <Button variant="ghost" size="sm" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {!isNew && existing?.id && (
            <Button variant="ghost" size="sm" onClick={() => window.open(`/print/po/${existing.id}`, '_blank')}>
              <Printer size={15} aria-hidden="true" /> {t('print.print')}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/purchasing/orders'); }}>{t('common.cancel')}</Button>
          {canEdit && (
            <Button size="sm" onClick={askSave} disabled={packGate.loading || saveMutation.isPending}>
              {saveMutation.isPending ? t('common.saving') : t('common.save')}
            </Button>
          )}
          {canConvertToBill && (
            <Button size="sm" variant="ghost" onClick={() => navigate(`/purchasing/grns/new?po_id=${existing.id}`)}>
              {t('purchasing.create_grn')}
            </Button>
          )}
          {/* Phase 12.47 — Convert PO -> draft vendor Bill. Cheaper path
               for SME shops that don't want to GRN every order. */}
          {canConvertToBill && (
            <Button
              size="sm"
              onClick={() => { setError(null); convertToBillMutation.mutate(); }}
              disabled={convertToBillMutation.isPending}
            >
              <ArrowRightLeft size={15} aria-hidden="true" /> {convertToBillMutation.isPending ? t('purchOcean.converting') : t('purchOcean.convert_to_bill')}
            </Button>
          )}
        </div>
      </div>

      {packGate.modal}
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {!isNew && id && <ApprovalPanel docType="purchase_order" docId={id} isDraft={existing?.status === 'draft'} onChanged={refreshPo} packLines={packLines} />}

      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('purchasing.po_details')}</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <label className="mb-1 block text-sm font-medium text-ink-primary">
              {t('purchasing.supplier')} <span className="text-danger-500">*</span>
            </label>
            <SearchableSelect
              options={supplierOpts}
              value={header.supplier_id}
              disabled={!canEdit}
              onChange={(v) => { setHeader(h => ({ ...h, supplier_id: v })); setDirty(true); }}
              placeholder={t('purchasing.select_supplier')}
              panelWidth={320}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-primary">{t('staff.purchaser')}</label>
            <StaffPicker
              role="purchasing"
              options={purchasers
                .filter(p => p.is_active || p.employee_id === header.purchaser_id)
                .map(p => ({ value: p.employee_id, label: staffLabel(p.code, p.name) }))}
              value={header.purchaser_id}
              disabled={!canEdit}
              onChange={(v) => { setHeader(h => ({ ...h, purchaser_id: v })); setDirty(true); }}
              placeholder={t('staff.select_purchaser')}
            />
          </div>
          <Select label={t('purchasing.warehouse')} options={warehouseOpts} value={header.warehouse_id}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, warehouse_id: e.target.value }))} />
          <Input label={t('purchasing.date')} type="date" required value={header.date}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, date: e.target.value }))} />
          <Input label={t('purchasing.expected_delivery')} type="date" value={header.expected_delivery_date}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, expected_delivery_date: e.target.value }))} />
          <Input label={t('purchasing.reference')} value={header.reference}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, reference: e.target.value }))} />
          {/* C2 — document currency locked to the company base currency; the
              posting engine does not yet convert (see docs/MULTICURRENCY_AUDIT.md). */}
          <Input label={t('purchasing.currency')} value={header.currency} disabled />
        </div>
        <div className="mt-3">
          <Input label={t('purchasing.notes')} value={header.notes}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, notes: e.target.value }))} />
        </div>
      </div>

      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('purchasing.line_items')}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-xs" style={{ minWidth: packs.on ? '836px' : '760px' }}>
            <thead>
              <tr>
                <th className="px-3 py-2 text-start font-medium" style={{ minWidth: '220px' }}>{t('purchasing.product')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: packs.on ? '148px' : '104px' }}>{t('purchasing.qty')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('purchasing.unit_cost')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '84px' }}>{t('purchasing.disc_pct')}</th>
                {showTax && <th className="px-3 py-2 text-end font-medium" style={{ width: '100px' }}>{t('purchasing.tax')}</th>}
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('purchasing.line_total')}</th>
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
                      placeholder={'— ' + t('purchasing.select_product') + ' —'}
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
                    <input
                      className="mt-1 w-full rounded border border-transparent bg-transparent px-2 py-0.5 text-[11px] text-ink-tertiary placeholder:text-ink-tertiary hover:border-border-subtle focus:border-border-strong focus:bg-surface-subtle focus:text-ink-secondary disabled:opacity-60"
                      value={line.description} disabled={!canEdit}
                      placeholder={t('invOcean.description_optional', { label: t('purchasing.description') })}
                      onChange={e => updateLine(line._key, { description: e.target.value })} />
                  </td>
                  <td className="px-3 py-1.5 align-top">
                    <input type="number" min="0" step="any"
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60"
                      value={line.quantity} disabled={!canEdit}
                      onChange={e => updateLine(line._key, { quantity: e.target.value })} />
                    {packs.on && (
                      <PackSelect packs={packs.forProduct(line.product_id, 'purchases')} value={line.product_unit_id}
                        savedLabel={line.unit_label} savedFactor={line.unit_factor}
                        baseUnit={packs.unitCode(products.find(p => p.id === line.product_id)?.unit_id)}
                        quantity={parseFloat(line.quantity) || 0} disabled={!canEdit}
                        onChange={(pack) => changePack(line, pack)} />
                    )}
                  </td>
                  <td className="px-3 py-1.5 align-top">
                    <input type="number" min="0" step={moneyStep()}
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60"
                      value={line.unit_cost} disabled={!canEdit}
                      onChange={e => updateLine(line._key, { unit_cost: e.target.value })} />
                  </td>
                  <td className="px-3 py-1.5 align-top">
                    <input type="number" min="0" max="100" step="0.01"
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60"
                      value={line.discount_percent} disabled={!canEdit}
                      onChange={e => updateLine(line._key, { discount_percent: e.target.value })} />
                  </td>
                  {showTax && (
                  <td className="px-3 py-1.5 align-top">
                    <select className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs disabled:opacity-60"
                      value={line.tax_rate} disabled={!canEdit}
                      onChange={e => updateLine(line._key, { tax_rate: e.target.value })}>
                      {taxOpts.map(o => <option key={o.key} value={o.value}>{o.label}</option>)}
                    </select>
                  </td>
                  )}
                  <td className="px-3 py-1.5 align-top text-end font-mono text-ink-primary">{fmt(line.line_total)}</td>
                  {canEdit && (
                    <td className="px-3 py-1.5 align-top">
                      <button type="button" className="sb-doc-line-del" aria-label={t('invOcean.remove_line')} title={t('invOcean.remove_line')}
                        disabled={lines.length === 1}
                        onClick={() => { setLines(prev => prev.filter(l => l._key !== line._key)); setDirty(true); }}><X size={16} aria-hidden="true" /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit && (
          <div className="sb-doc-add-line">
            <button type="button" className="sb-row-link text-brand-600"
              onClick={() => { const b = { ...emptyLine(), tax_rate: stdTaxRate }; setLines(prev => [...prev, { ...b, ...calcLine(b) }]); setDirty(true); }}>
              <Plus size={16} aria-hidden="true" /> {t('purchasing.add_line')}
            </button>
          </div>
        )}
        <div className="sb-doc-quote-total">
          <div className="sb-doc-summary-rows" style={{ marginInlineStart: 'auto', width: 'min(100%, 300px)' }}>
            <div className="flex justify-between text-ink-secondary"><span>{t('purchasing.subtotal')}</span><span className="font-mono">{fmt(subtotal)}</span></div>
            {discountTotal > 0 && <div className="flex justify-between text-ink-secondary"><span>{t('purchasing.discount')}</span><span className="font-mono text-red-600">−{fmt(discountTotal)}</span></div>}
            {taxTotal > 0 && <div className="flex justify-between text-ink-secondary"><span>{taxName}</span><span className="font-mono">{fmt(taxTotal)}</span></div>}
            <div className="sb-doc-grand"><span>{t('purchasing.total_amount')}</span><bdi dir="ltr">{ccyLabel(header.currency)} {fmt(grandTotal)}</bdi></div>
          </div>
        </div>
      </div>

      {/* Phase 12.42 — quick-create product modal. */}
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
