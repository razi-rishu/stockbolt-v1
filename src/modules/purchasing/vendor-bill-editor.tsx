import { useState, useEffect, useCallback, useRef } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useDocumentPayments } from '@/hooks/use-document-payments';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { VoidDocument, VoidedNote } from '@/components/void-document';
import { useHasPermission } from '@/hooks/use-permissions';
import { useAuthStore } from '@/store/auth';
import { useShortcutAction } from '@/keyboard/use-shortcut-action';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useCompanyCurrency, useCompanyCountry, useTaxName, useVatApplies } from '@/hooks/use-company-currency';
import { defaultTaxRate } from '@/lib/locale';
import { TdsPanel } from './tds-panel';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { Modal } from '@/ui/modal';
import { Pencil, Printer, Eye, Plus, X, Copy, Wallet } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { Input } from '@/ui/input';
import { SearchableSelect } from '@/ui/searchable-select';
import { ProductQuickCreate } from '@/components/quick-create/product-quick-create';
import { ContactPicker } from '@/components/contact-picker';
import { ProjectPicker } from '@/components/project-picker';
import { AccountingPreview, buildVendorBillPreview } from '@/components/accounting-preview';
// Phase 14.03 — Signature template view mode for saved bills.
import { ApplyAdvanceButton } from '@/components/apply-advance-button';
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { vendorBillToDocumentData, withPaymentDetails } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import type { VendorBillRow, VendorBillItemInsert, VendorBillLandedCostInsert, ContactRow, ProductRow, TaxRateRow, CoaRow } from '@/data/adapter';
import { calcPurchaseLine as _calc } from '@/core/purchasing/purchase-calc';
import { usePacks } from '@/hooks/use-packs';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import type { EInvoiceBillSeed } from './einvoice-inbox-detail';
import { lineFactor, linePackFrom, linePackOf, NO_PACK, packColumn, packCost, packInput, type LinePack, type ProductUnitRow } from '@/lib/packs';

import { isSettled } from '@/lib/doc-actions';
import { moneyDp, moneyEpsilon, moneyFractionDigits, moneyStep } from '@/lib/money';
import { productOption } from '@/lib/product-option';
// Phase 47 — an itemized landed-cost line (freight, customs, insurance…).
interface LandedCostLine {
  _key: string;
  label: string;
  amount: string;
  credit_account_id: string;   // bank / cash / liability / a party's AP
}

interface LineRow extends LinePack {
  /** Came from the goods receipt: changing the unit keeps the same goods. */
  received?: boolean;
  _key: string;
  product_id: string | null;
  coa_account_id: string | null;
  warehouse_id: string | null;        // Phase 12.17 — per-line destination warehouse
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

function calcLine(l: LineRow, inclusive = false) {
  return _calc({
    quantity: parseFloat(l.quantity) || 0,
    unit_cost: parseFloat(l.unit_cost) || 0,
    discount_percent: parseFloat(l.discount_percent) || 0,
    tax_rate: parseFloat(l.tax_rate) || 0,
    inclusive,
  });
}

const emptyLine = (): LineRow => ({
  ...NO_PACK, _key: newKey(), product_id: null, coa_account_id: null, warehouse_id: null, description: '',
  quantity: '1', unit_cost: '0', discount_percent: '0', tax_rate: '0',
  line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0,
});
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const todayIso = () => new Date().toISOString().slice(0, 10);

export default function VendorBillEditorPage() {
  const taxName = useTaxName();   // GST for India, VAT for the GCC
  const { t } = useTranslation();
  const canVoid = useHasPermission('purchasing.write');
  const { company_id } = useAuthStore();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const printTemplate = useResolvedPrintTemplate('purchase_invoice');
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k
  const companyCurrency = useCompanyCurrency();    // Phase 14.14m
  const companyCountry = useCompanyCountry();       // Phase 21 — country standard tax rate
  const isNew = id === 'new';
  const linkedGrnId = searchParams.get('grn_id');

  const { data: suppliers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'supplier'),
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
  const { data: coaAccounts = [] } = useQuery<CoaRow[]>({
    queryKey: ['coa', company_id],
    queryFn: () => getAdapter().coa.list(company_id!),
    enabled: !!company_id,
  });
  // Vendor payments applied to bills — shows Paid / Balance due on the doc view.
  const { data: appliedMap = {}, isLoading: appliedLoading } = useQuery<Record<string, number>>({
    queryKey: ['bill_applied_map', company_id],
    queryFn: () => getAdapter().payments.getAppliedMap(company_id!, 'vendor_bill'),
    enabled: !!company_id,
  });
  // phase114 — posted TDS per bill; it settles the bill like a payment.
  const { data: tdsMap = {}, isLoading: tdsLoading } = useQuery<Record<string, number>>({
    queryKey: ['bill_tds_map', company_id],
    queryFn: () => getAdapter().tds.getWithheldMap(company_id!),
    enabled: !!company_id,
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
    enabled: !!company_id,
  });
  const { data: existing } = useQuery<VendorBillRow | null>({
    queryKey: ['vendor_bill', id],
    queryFn: () => getAdapter().vendorBills.getById(id!),
    enabled: !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery({
    queryKey: ['vendor_bill_items', id],
    queryFn: () => getAdapter().vendorBills.getItems(id!),
    enabled: !isNew && !!id,
  });
  // Phase 47 — existing landed-cost lines for a saved bill.
  const { data: existingLanded = [] } = useQuery({
    queryKey: ['vendor_bill_landed', id],
    queryFn: () => getAdapter().vendorBills.getLandedCosts(id!),
    enabled: !isNew && !!id,
  });
  // Phase 14.03 — company for view-mode template rendering.
  const { data: companyRow } = useQuery({
    queryKey: ['company', company_id],
    queryFn:  () => getAdapter().companies.getById(company_id!),
    enabled:  !!company_id && !isNew,
  });
  const { data: grnItems = [] } = useQuery({
    queryKey: ['goods_receipt_items_for_bill', linkedGrnId],
    queryFn: () => getAdapter().goodsReceipts.getItems(linkedGrnId!),
    enabled: isNew && !!linkedGrnId,
  });
  const { data: grnHeader } = useQuery({
    queryKey: ['goods_receipt', linkedGrnId],
    queryFn: () => getAdapter().goodsReceipts.getById(linkedGrnId!),
    enabled: isNew && !!linkedGrnId,
  });

  // Account dropdown for non-product lines (rent, utilities, services, etc.):
  // include any active asset/cogs/expense account so user can post to e.g. 1300
  // for direct stock receipts without a product, or 5xxx/6xxx for true expenses.
  const accountOpts = coaAccounts.filter(a =>
    a.is_active && (a.type === 'asset' || a.type === 'cogs' || a.type === 'expense')
  );

  // Phase 47 — accounts a landed cost can be CREDITED to: a bank/cash account
  // (paid at clearing), or a liability (a payable you settle later — customs,
  // freight forwarder…). Assets (bank/cash) + liabilities only.
  // phase116 — never AP 2100: a landed cost there is owed in the ledger but on
  // no bill, payment or AP aging. Paid → bank/cash; still owed → 2300.
  const landedCreditOpts = coaAccounts.filter(a =>
    a.is_active && (a.type === 'asset' || a.type === 'liability') && a.code !== '2100'
  );

  // Look up an account by id (for the inline label when product is selected)
  const accountById = (id: string | null): { code: string; name: string } | null => {
    if (!id) return null;
    const a = coaAccounts.find(x => x.id === id);
    return a ? { code: a.code, name: a.name } : null;
  };

  // Resolve the account label shown for a product line:
  //  - if product has a purchase_account_id, use it
  //  - else fall back to "1300 Inventory" (default in the RPC)
  const resolveProductAccount = (productId: string | null): { code: string; name: string } => {
    if (productId) {
      const p = products.find(x => x.id === productId) as (ProductRow & { purchase_account_id?: string | null }) | undefined;
      if (p?.purchase_account_id) {
        const a = accountById(p.purchase_account_id);
        if (a) return a;
      }
    }
    const inv = coaAccounts.find(a => a.code === '1300');
    return inv ? { code: inv.code, name: inv.name } : { code: '1300', name: 'Inventory' };
  };

  const [header, setHeader] = useState({
    supplier_id: '', project_id: '', date: todayIso(), due_date: '', reference: '',
    supplier_bill_number: '', notes: '', currency: companyCurrency,
    linked_grn_id: linkedGrnId ?? '',
    landed_cost_total: '0',          // Phase 12.17 — freight + duty + customs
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
    // 2026-12 — the project page's "New bill" button tags the bill too.
    const preProject = preselectParams.get('project');
    if (!isNew) return;
    if (preProject) setHeader(h => h.project_id ? h : { ...h, project_id: preProject });
    if (!pre) return;
    setHeader(h => h.supplier_id ? h : { ...h, supplier_id: pre });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Phase 47 — itemized landed costs (freight, customs, insurance…), each
  // credited to its own account. Sum drives the inventory allocation.
  const [landedCosts, setLandedCosts] = useState<LandedCostLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Phase 14.03 — view-first for saved bills. Renders the Signature
  // template by default; user clicks Edit to drop into the existing
  // editor. New bills skip this entirely (you're already entering it).
  const [viewMode, setViewMode] = useState(!isNew);

  // Phase 12.42 — quick-create product from inside the line picker.
  const [productQcOpen,    setProductQcOpen]    = useState(false);
  const [productQcSeed,    setProductQcSeed]    = useState('');
  const [productQcLineKey, setProductQcLineKey] = useState<string | null>(null);
  const [deleteModal, setDeleteModal] = useState(false);
  const [dirty, setDirty] = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);
  // Phase 14.17 — tax-inclusive/exclusive toggle
  const [pricesInclusive, setPricesInclusive] = useState(false);
  // Phase 46 — manual round-off so the bill matches the supplier's paper total.
  const [roundOffInput, setRoundOffInput] = useState('0');

  useEffect(() => {
    if (existing) {
      setHeader({
        supplier_id: existing.supplier_id,
        project_id: (existing as { project_id?: string | null }).project_id ?? '',
        date: existing.date as string,
        due_date: (existing.due_date as string | null) ?? '',
        reference: existing.reference ?? '',
        supplier_bill_number: existing.supplier_bill_number ?? '',
        notes: existing.notes ?? '',
        currency: existing.currency,
        linked_grn_id: existing.linked_grn_id ?? '',
        landed_cost_total: String((existing as { landed_cost_total?: number }).landed_cost_total ?? 0),
      });
      setPricesInclusive((existing as { prices_inclusive?: boolean }).prices_inclusive ?? false);
      setRoundOffInput(String((existing as { round_off_amount?: number }).round_off_amount ?? 0));
    }
  }, [existing]);

  // Clone seed — a Duplicate action navigates to /purchasing/bills/new with the
  // source bill's header + lines in router state. Seed once per navigation,
  // resetting date to today and dropping into the editor. The clone is a fresh
  // draft (no GRN link, no landed cost, new bill number on save).
  type CloneLine = Omit<LineRow, '_key' | 'line_subtotal' | 'discount_amount' | 'tax_amount' | 'line_total'>;
  const clonedKey = useRef<string | null>(null);
  useEffect(() => {
    const seed = (location.state as { cloneFrom?: { header: Record<string, string>; prices_inclusive?: boolean; lines: CloneLine[] } } | null)?.cloneFrom;
    if (!seed || !isNew || clonedKey.current === location.key) return;
    clonedKey.current = location.key;
    setHeader(h => ({ ...h, ...seed.header, date: todayIso(), due_date: '', linked_grn_id: '', landed_cost_total: '0' }));
    setPricesInclusive(seed.prices_inclusive ?? false);
    setLines(
      seed.lines.length
        ? seed.lines.map(l => {
            const base: LineRow = { ...NO_PACK, _key: newKey(), ...l, line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0 };
            return { ...base, ...calcLine(base, seed.prices_inclusive ?? false) };
          })
        : [emptyLine()],
    );
    setViewMode(false);
    setDirty(true);   // a clone is unsaved data — warn if the user backs out
  }, [location.key, location.state, isNew]);

  // E4 (phase175) — "Create bill" on a received supplier e-invoice. The
  // supplier's own number, dates and lines fill a NEW bill; prices are
  // exclusive of VAT (as PINT AE states them). The e-invoice is linked to the
  // bill when it is first saved (see saveMutation), never before.
  const [fromEInvoice, setFromEInvoice] = useState<EInvoiceBillSeed | null>(null);
  const einvKey = useRef<string | null>(null);
  useEffect(() => {
    const seed = (location.state as { fromEInvoice?: EInvoiceBillSeed } | null)?.fromEInvoice;
    if (!seed || !isNew || einvKey.current === location.key) return;
    einvKey.current = location.key;
    setFromEInvoice(seed);
    setHeader(h => ({
      ...h,
      supplier_id: seed.supplier_id ?? '',
      supplier_bill_number: seed.number ?? '',
      date: seed.date ?? todayIso(),
      due_date: seed.due_date ?? '',
      linked_grn_id: '', landed_cost_total: '0',
    }));
    setPricesInclusive(false);
    setLines(
      seed.lines.length
        ? seed.lines.map(l => {
            const base: LineRow = {
              ...emptyLine(), product_id: l.product_id, description: l.description,
              quantity: String(l.quantity), unit_cost: String(l.unit_cost), tax_rate: String(l.tax_rate),
            };
            return { ...base, ...calcLine(base, false) };
          })
        : [emptyLine()],
    );
    setViewMode(false);
    setDirty(true);
  }, [location.key, location.state, isNew]);

  // Recalculate all line totals when inclusive toggle changes
  useEffect(() => {
    setLines(prev => prev.map(l => ({ ...l, ...calcLine(l, pricesInclusive) })));
  }, [pricesInclusive]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(item => {
        const base: LineRow = {
          ...linePackOf(item),
          _key: newKey(), product_id: item.product_id ?? null,
          coa_account_id: (item as { coa_account_id?: string | null }).coa_account_id ?? null,
          warehouse_id: (item as { warehouse_id?: string | null }).warehouse_id ?? null,
          description: item.description ?? '',
          quantity: String(item.quantity), unit_cost: String(item.unit_cost),
          discount_percent: String(item.discount_percent ?? 0),
          tax_rate: String(item.tax_rate ?? 0),
          line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0,
        };
        return { ...base, ...calcLine(base, pricesInclusive) };
      }));
    }
  }, [existingItems]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 47 — populate landed-cost rows for a saved bill.
  useEffect(() => {
    if (existingLanded.length > 0) {
      setLandedCosts(existingLanded.map(l => ({
        _key: newKey(),
        label: l.label,
        amount: String(l.amount),
        credit_account_id: l.credit_account_id,
      })));
    }
  }, [existingLanded]);

  // Pre-fill from GRN
  useEffect(() => {
    if (isNew && grnHeader) {
      setHeader(h => ({ ...h, supplier_id: grnHeader.supplier_id, linked_grn_id: grnHeader.id }));
    }
  }, [isNew, grnHeader]);

  useEffect(() => {
    if (isNew && grnItems.length > 0) {
      setLines(grnItems.map(item => {
        const base: LineRow = {
          ...linePackOf(item), received: true,
          _key: newKey(), product_id: item.product_id, coa_account_id: null,
          warehouse_id: (item as { warehouse_id?: string | null }).warehouse_id ?? null,
          description: '',
          quantity: String(item.qty_received), unit_cost: String(item.unit_cost),
          discount_percent: '0', tax_rate: '0',
          line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0,
        };
        return { ...base, ...calcLine(base) };
      }));
    }
  }, [isNew, grnItems]);

  const subtotal      = lines.reduce((s, l) => s + l.line_subtotal, 0);
  const discountTotal = lines.reduce((s, l) => s + l.discount_amount, 0);
  const taxTotal      = lines.reduce((s, l) => s + l.tax_amount, 0);
  const grandTotal    = lines.reduce((s, l) => s + l.line_total, 0);
  // Phase 46 — manual round-off so the entered bill matches the supplier's
  // rounded paper total exactly (posts to 5900). Clamped to ±1.00.
  const roundOff = Math.max(-1, Math.min(1, parseFloat(roundOffInput) || 0));

  // ── Supplier insight panel data ──────────────────────────────────────────
  // Pulls in once the supplier is picked. Same shape as the invoice
  // editor's customer insight.
  const { data: openSupplierBills = [] } = useQuery({
    queryKey: ['open_bills_for_supplier_insight', company_id, header.supplier_id],
    queryFn:  () => getAdapter().vendorBills.listOpenForSupplier(company_id!, header.supplier_id),
    enabled:  !!company_id && !!header.supplier_id,
  });
  const selectedSupplier = suppliers.find(s => s.id === header.supplier_id);
  const todayStr = todayIso();
  const supplierOutstanding = openSupplierBills
    .filter(b => b.id !== id)
    .reduce((s, b) => s + Number(b.outstanding ?? 0), 0);
  const overdueBills = openSupplierBills.filter(
    b => b.due_date && (b.due_date as unknown as string) < todayStr && Number(b.outstanding ?? 0) > moneyEpsilon(),
  );

  // Last vendor payment to this supplier
  const { data: supplierPayments = [] } = useQuery({
    queryKey: ['vendor_payments_for_supplier', company_id, header.supplier_id],
    queryFn:  () => getAdapter().vendorPayments.list(company_id!),
    enabled:  !!company_id && !!header.supplier_id,
  });
  const lastVendorPayment = supplierPayments
    .filter(p => p.contact_id === header.supplier_id && p.status === 'confirmed')
    .sort((a, b) => (b.date as string).localeCompare(a.date as string))[0];

  // Live stock + MAC map (for projected stock + MAC-after columns)
  const { data: stockMap = {} } = useQuery({
    queryKey: ['current_stock_map', company_id],
    queryFn:  () => getAdapter().stockLedger.getCurrentStockMap(company_id!),
    enabled:  !!company_id,
  });

  const updateLine = useCallback((key: string, patch: Partial<LineRow>) => {
    setLines(prev => prev.map(l => {
      if (l._key !== key) return l;
      const u = { ...l, ...patch };
      return { ...u, ...calcLine(u, pricesInclusive) };
    }));
    setDirty(true);
  }, [pricesInclusive]);

  // Phase 21 — pre-fill the pristine opening line on a NEW bill with the company
  // standard rate once tax rates + country resolve (runs once, untouched line only).
  const seededDefaultRate = useRef(false);
  useEffect(() => {
    if (!isNew || seededDefaultRate.current || stdTaxRate === '0') return;
    seededDefaultRate.current = true;
    setLines(prev => prev.map(l =>
      (l.product_id == null && l.description === '' && l.tax_rate === '0')
        ? { ...l, tax_rate: stdTaxRate, ...calcLine({ ...l, tax_rate: stdTaxRate }, pricesInclusive) }
        : l));
  }, [isNew, stdTaxRate, pricesInclusive]);

  // phase155 — packs. Nothing here runs while the company has them off.
  const packs = usePacks();
  const packGate = usePackGate({ loading: packs.loading });
  const changePack = (line: LineRow, pack: ProductUnitRow | null) => {
    const next = linePackFrom(pack);
    const k = lineFactor(line) / lineFactor(next);
    // Goods already received keep their quantity in the new unit.
    const qty = line.received ? { quantity: String(+((parseFloat(line.quantity) || 0) * k).toFixed(3)) } : {};
    updateLine(line._key, { ...next, ...qty, unit_cost: String(packCost(line.received && pack ? { ...pack, purchase_price: null } : pack, parseFloat(line.unit_cost) || 0, line)) });
  };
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
        ...NO_PACK, received: false,
        product_id:    productId,
        description:   product.name,
        coa_account_id: null,
        tax_rate:      String(matchedRate?.rate ?? 0),
      });
    } else {
      updateLine(key, { ...NO_PACK, received: false, product_id: null, description: '' });
    }
  };

  function buildItems(): VendorBillItemInsert[] {
    return lines.map((l, i) => ({
      bill_id: '',
      product_id: l.product_id,
      coa_account_id: l.coa_account_id,
      warehouse_id: l.warehouse_id,     // Phase 12.17 — per-line destination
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
      linked_grn_item_id: null,
      sort_order: i,
      ...packColumn(l),
    // VendorBillItemInsert type is regenerated from Supabase types; until
    // those refresh post-migration, allow the unknown warehouse_id field.
    } as unknown as VendorBillItemInsert));
  }

  // Phase 47 — landed cost is the sum of the itemized lines.
  const landedCost = landedCosts.reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);
  const addLanded = () => { setLandedCosts(prev => [...prev, { _key: `lc${++_k}`, label: '', amount: '0', credit_account_id: '' }]); setDirty(true); };
  const removeLanded = (key: string) => { setLandedCosts(prev => prev.filter(l => l._key !== key)); setDirty(true); };
  const updateLanded = (key: string, patch: Partial<LandedCostLine>) => { setLandedCosts(prev => prev.map(l => l._key === key ? { ...l, ...patch } : l)); setDirty(true); };

  // Persist the current header + grid lines as a DRAFT. Shared by both
  // "Save" and "Confirm" so confirming never posts stale DB items —
  // whatever is on screen is written first. Returns the bill id.
  async function persistDraft(): Promise<string> {
    if (!header.supplier_id) throw new Error(t('purchasing.error_supplier_required'));
    // Phase 47 — validate landed-cost lines.
    if (landedCost > 0 && header.linked_grn_id) {
      throw new Error(t('billOcean.err_landed_grn'));
    }
    for (const l of landedCosts) {
      const amt = parseFloat(l.amount) || 0;
      if (amt < 0) throw new Error(t('billOcean.err_landed_negative'));
      if (amt > 0 && !l.credit_account_id) throw new Error(t('billOcean.err_landed_account', { label: l.label || t('billOcean.unnamed') }));
      if (amt > 0 && !l.label.trim()) throw new Error(t('billOcean.err_landed_name'));
    }
    const productLinesWithoutWh = lines.filter(l => l.product_id && !l.warehouse_id);
    if (!header.linked_grn_id && productLinesWithoutWh.length > 0) {
      throw new Error(t('billOcean.err_warehouse', { count: productLinesWithoutWh.length }));
    }

    const billNum = isNew ? await getAdapter().vendorBills.getNextNumber(company_id!) : existing!.bill_number;
    // Phase 47 — total_amount is the SUPPLIER's invoice only (goods + tax +
    // round-off). Landed costs are separate credits, not part of what we owe
    // this supplier, so they are NOT added here.
    const supplierTotal = +(grandTotal + roundOff).toFixed(moneyDp());
    const row = {
      company_id: company_id!, bill_number: billNum,
      supplier_bill_number: header.supplier_bill_number || null,
      supplier_id: header.supplier_id, date: header.date,
      project_id: header.project_id || null,
      due_date: header.due_date || null, reference: header.reference || null,
      currency: header.currency, exchange_rate: 1,
      prices_inclusive: pricesInclusive,
      subtotal: +subtotal.toFixed(moneyDp()), discount_amount: +discountTotal.toFixed(moneyDp()),
      tax_amount: +taxTotal.toFixed(moneyDp()), ...(roundOff !== 0 ? { round_off_amount: +roundOff.toFixed(moneyDp()) } : {}), total_amount: supplierTotal,
      landed_cost_total: +landedCost.toFixed(moneyDp()),
      status: 'draft' as const,
      linked_grn_id: header.linked_grn_id || null,
      void_reason: null, voided_at: null, voided_by: null,
      notes: header.notes || null,
    };
    const landedRows: VendorBillLandedCostInsert[] = landedCosts
      .filter(l => (parseFloat(l.amount) || 0) > 0)
      .map((l, i) => ({
        company_id: company_id!,
        label: l.label.trim() || 'Landed cost',
        amount: +(parseFloat(l.amount) || 0).toFixed(moneyDp()),
        credit_account_id: l.credit_account_id,
        sort_order: i,
      }));
    if (isNew) {
      const created = await getAdapter().vendorBills.create(row as unknown as Parameters<ReturnType<typeof getAdapter>['vendorBills']['create']>[0], buildItems(), landedRows);
      return created.id;
    }
    await getAdapter().vendorBills.update(id!, { ...row, updated_at: existing?.updated_at } as unknown as Parameters<ReturnType<typeof getAdapter>['vendorBills']['update']>[1], buildItems(), landedRows);
    return id!;
  }

  // Save = persist the draft then immediately post it (single-step workflow).
  // If posting fails, the draft is saved; a brand-new doc is routed to its
  // saved record so a retry updates+posts rather than creating a duplicate.
  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      const savedId = await persistDraft();
      // E4 — link the received e-invoice as soon as the bill exists, so a
      // failed confirm cannot leave it in the inbox to be entered twice.
      if (fromEInvoice) {
        try {
          await getAdapter().eInvoiceInbox.record(fromEInvoice.inbound_id, savedId);
        } catch (e) {
          // The bill is saved: open it, so a retry cannot create a second one.
          // The inbox then offers "Link this bill" (same supplier invoice number).
          if (isNew) navigate(`/purchasing/bills/${savedId}`);
          throw e;
        }
        qc.invalidateQueries({ queryKey: ['einvoice_inbox', company_id] });
        setFromEInvoice(null);
      }
      await recordPackAcceptance('vendor_bill', savedId, packLines);
      // phase145 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(grandTotal + roundOff)) return { savedId, submit: true };
      try {
        await getAdapter().vendorBills.confirm(savedId);
      } catch (e) {
        if (isNew) navigate(`/purchasing/bills/${savedId}`);
        throw e;
      }
      return { savedId, submit: false };
    },
    onSuccess: async ({ savedId, submit }) => {
      setDirty(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] });
      if (submit) {
        qc.invalidateQueries({ queryKey: ['vendor_bill', savedId] });
        qc.invalidateQueries({ queryKey: ['vendor_bill_items', savedId] });
        const toRecord = () => { if (isNew) navigate(`/purchasing/bills/${savedId}`); else setViewMode(true); };
        gate.open({ docId: savedId, onSent: toRecord, onClosed: toRecord });
        return;
      }
      if (isNew) navigate('/purchasing/bills');
      else {
        qc.invalidateQueries({ queryKey: ['vendor_bill', savedId] });
        qc.invalidateQueries({ queryKey: ['vendor_bill_items', savedId] });
        setViewMode(true);
      }
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // Re-open a CONFIRMED bill: edit_vendor_bill RPC reverses the JE + stock
  // rows and flips status to draft, so the normal editor unlocks and
  // re-confirming reposts at the corrected values. The RPC refuses when
  // payments are applied or the bill triggered a deferred-COGS flush.
  const reopenMutation = useMutation({
    meta: { success: 'toastOk.reopened' },
    mutationFn: () => getAdapter().vendorBills.edit(id!),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] });
      qc.invalidateQueries({ queryKey: ['vendor_bill', id] });
      setViewMode(false);
    },
    onError: (e: Error) => { setError(e.message); setViewMode(false); },
  });

  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: () => getAdapter().vendorBills.deleteDraft(id!),
    onSuccess: async () => {
      setDeleteModal(false);
      qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] });
      navigate('/purchasing/bills');
    },
    onError: (e: Error) => { setDeleteModal(false); setError(e.message); },
  });

  // phase137 — a bill that carries a fixed-asset purchase is changed, reopened
  // or deleted only from that purchase (which keeps the asset register in step);
  // the database refuses it from here too. Paying it works as normal.
  const { data: assetPurchases = [] } = useQuery({
    queryKey: ['fixed_asset_purchases', company_id],
    queryFn: () => getAdapter().fixedAssets.listPurchases(company_id!),
    enabled: !!company_id && !!existing,
  });
  const assetPurchase = existing ? assetPurchases.find(p => p.doc_type === 'vendor_bill' && p.doc_id === existing.id) : undefined;
  const openAssetPurchase = assetPurchase ? (
    <Button size="sm" onClick={() => navigate(`/accounting/fixed-assets/purchase/${assetPurchase.id}`)} data-testid="bill-open-asset-purchase">
      {t('expOcean.open_asset_purchase')}
    </Button>
  ) : null;
  const assetNote = assetPurchase ? (
    <p data-print-hide className="sb-info-note" data-testid="bill-asset-note">
      {existing?.status === 'draft' ? t('billOcean.asset_purchase_draft_note') : t('billOcean.asset_purchase_note')}
    </p>
  ) : null;

  // phase145 — approvals: Save submits instead of confirming when a rule applies.
  const gate = useApprovalGate('vendor_bill');
  const appr = useDocApproval('vendor_bill', isNew ? null : id);
  const approvalLocked = appr.approved && !appr.isAdmin;
  const refreshBill = () => {
    void invalidateBooks();
    qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] });
    qc.invalidateQueries({ queryKey: ['vendor_bill', id] });
  };
  const canEdit = (isNew || (existing?.status === 'draft' && !assetPurchase)) && !appr.pending;

  // Global keyboard actions (Phase 1) — Ctrl+S / Ctrl+Enter save, Ctrl+P print.
  useShortcutAction('save', askSave, canEdit && !packGate.loading && !saveMutation.isPending);
  useShortcutAction('print', () => window.print(), !isNew && !!existing?.id);

  // supplierOpts removed — supplier picker uses ContactPicker (D3).
  const productOpts = products.map(p => productOption(p));
  const taxOpts = [
    { key: '__none__', value: '', label: t('sales.no_tax') },
    ...taxRates.map(r => ({ key: r.id, value: String(r.rate), label: `${r.name} (${r.rate}%)` })),
  ];
  // SearchableSelect handles its own placeholder — don't inject an empty option
  // (it would otherwise appear as a clickable row in the dropdown list).
  const expenseOpts = accountOpts.map(a => ({ value: a.id, label: `${a.code} ${a.name}` }));

  // Ocean Teal — status uses the shared translated badge.
  const statusPill = (status?: string) => status ? <StatusBadge status={status} /> : null;

  // Delete-draft confirmation — rendered in BOTH the view template and the
  // editor form, so a wrong draft can be removed from either place.
  const deleteModalEl = (
    <Modal size="dialog" open={deleteModal} onClose={() => setDeleteModal(false)} title={t('purchasing.delete_bill')}>
      <div className="sb-ocean sb-form sb-modal-form">
        <p className="text-sm text-ink-secondary">{t('purchasing.delete_bill_desc')}</p>
        <div className="flex gap-2 justify-end">
          <Button variant="ghost" size="sm" onClick={() => setDeleteModal(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" size="sm" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>
            {deleteMutation.isPending ? '…' : t('common.delete')}
          </Button>
        </div>
      </div>
    </Modal>
  );

  // Phase 14.03 — view-mode renderer (Signature template). Active only
  // on saved bills where viewMode hasn't been toggled off.
  // Drafts open in the editable form (single Save posts them); only posted
  // bills show the read-only template view.
  // Verified payments / refunds / bank-cash lines for the Payment details section.
  const docPayments = useDocumentPayments('vendor_bill', existing?.id, !!existing && existing.status !== 'draft');
  if (viewMode && !isNew && existing && (existing.status !== 'draft' || assetPurchase)) {
    const docBase = vendorBillToDocumentData({
      bill: existing,
      items: existingItems as Parameters<typeof vendorBillToDocumentData>[0]['items'],
      supplier: suppliers.find(s => s.id === existing.supplier_id) ?? null,
      company: companyRow ?? null,
      products,
      warehouseName: warehouses.find(w => w.id === (existing as { warehouse_id?: string | null }).warehouse_id)?.name ?? null,
      paidAmount: appliedMap[existing.id] ?? 0,
    });
    const doc = withPaymentDetails(docBase, 'vendor_bill', docPayments);
    return (
      // Ocean Teal (UI v1.1): look only — same actions, TDS panel and printed bill.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="bill-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/purchasing/bills" label={t('purchasing.bills_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existing.bill_number}</bdi>
            {statusPill(existing.status)}
          </div>
          <div className="sb-doc-bar-actions">
            {canEdit && (
              <Button size="sm" onClick={() => setViewMode(false)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {openAssetPurchase}
            {existing.status === 'confirmed' && !assetPurchase && !approvalLocked && (
              <Button size="sm" onClick={() => reopenMutation.mutate()} disabled={reopenMutation.isPending}
                title={t('billOcean.reopen_title')}>
                <Pencil size={15} aria-hidden="true" /> {reopenMutation.isPending ? t('billOcean.reopening') : t('billOcean.edit_bill')}
              </Button>
            )}
            {!assetPurchase && <Button
              variant="ghost" size="sm"
              onClick={() => {
                const cloneLines = (existingItems as VendorBillItemInsert[]).map((it) => ({
                  product_id:       it.product_id ?? null,
                  coa_account_id:   (it as { coa_account_id?: string | null }).coa_account_id ?? null,
                  warehouse_id:     (it as { warehouse_id?: string | null }).warehouse_id ?? null,
                  description:      it.description ?? '',
                  quantity:         String(it.quantity ?? 0),
                  unit_cost:        String(it.unit_cost ?? 0),
                  discount_percent: String(it.discount_percent ?? 0),
                  tax_rate:         String(it.tax_rate ?? 0),
                  ...linePackOf(it),
                }));
                navigate('/purchasing/bills/new', {
                  state: { cloneFrom: {
                    header: {
                      supplier_id:          existing.supplier_id,
                      reference:            existing.reference ?? '',
                      supplier_bill_number: '',
                      notes:                existing.notes ?? '',
                      currency:             existing.currency,
                    },
                    prices_inclusive: (existing as { prices_inclusive?: boolean }).prices_inclusive ?? false,
                    lines: cloneLines,
                  } },
                });
              }}
            ><Copy size={15} aria-hidden="true" /> {t('common.duplicate')}</Button>}
            {/* Mirror of the sales side: an advance already paid to this
                supplier can settle this bill. */}
            {existing.status === 'confirmed' && (
              <ApplyAdvanceButton
                side="vendor"
                docId={existing.id}
                contactId={existing.supplier_id}
                outstanding={Number(existing.total_amount ?? 0) - (appliedMap[existing.id] ?? 0) - (tdsMap[existing.id] ?? 0)}
              />
            )}
            {existing.status === 'confirmed' && !appliedLoading && !tdsLoading
              && !isSettled(Number(existing.total_amount ?? 0), (appliedMap[existing.id] ?? 0) + (tdsMap[existing.id] ?? 0)) && (
              <Button size="sm" onClick={() => navigate(`/purchasing/payments/new?contact=${existing.supplier_id}`)}>
                <Wallet size={15} aria-hidden="true" /> {t('purchasing.make_payment') || 'Make Payment'}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
            </Button>
            {canVoid && existing.status === 'confirmed' && !existing.is_opening && !assetPurchase && !approvalLocked && (
              <VoidDocument number={existing.bill_number} hint={t('voidDoc.bill')} onVoid={(r) => getAdapter().vendorBills.void(existing.id, r)}
                refresh={[['vendor_bills'], ['vendor_bill', id], ['goods_receipts'], ['goods_receipt']]} />
            )}
            {/* Draft → Delete straight from the view page (confirmed bills use
                 'Edit bill' to reopen, or Void). */}
            {existing.status === 'draft' && !assetPurchase && (
              <Button variant="danger" size="sm" onClick={() => setDeleteModal(true)}>
                {t('common.delete')}
              </Button>
            )}
          </div>
        </div>
        {/* phase205–211 — a refused void/reopen says why, here in the view. */}
        {error && <p data-print-hide className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        {assetNote}
        <VoidedNote doc={existing} />
        <ApprovalPanel docType="vendor_bill" docId={existing.id} isDraft={existing.status === 'draft'} onChanged={refreshBill} packLines={packLines} />
        {/* Phase 62 (AC-7B) — India TDS deduction panel (screen only, never
            printed). Self-hides when the tenant has no TDS sections. */}
        {existing.status === 'confirmed' && (
          <div data-print-hide>
            <TdsPanel bill={existing} supplier={suppliers.find(s => s.id === existing.supplier_id) ?? null} />
          </div>
        )}

        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="vendor_bill" id={existing.id} />
        {deleteModalEl}
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, landed costs, lines,
    // stock/MAC preview, totals, save / reopen / delete and previews.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="bill-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/bills" label={t('purchasing.bills_title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('purchasing.new_bill')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.bill_number ?? '…'}</bdi>}
          {!isNew && statusPill(existing?.status)}
        </div>
        <div className="sb-doc-bar-actions">
          {/* Phase 14.03 — flip back into template view for saved bills. */}
          {!isNew && existing && existing.status !== 'draft' && (
            <Button variant="ghost" size="sm" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {!isNew && existing?.id && (
            <Button variant="ghost" size="sm" onClick={() => window.open(`/print/bill/${existing.id}`, '_blank')}>
              <Printer size={15} aria-hidden="true" /> {t('print.print')}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/purchasing/bills'); }}>{t('common.cancel')}</Button>
          {openAssetPurchase}
          {!isNew && existing?.status === 'confirmed' && !assetPurchase && !approvalLocked && (
            <Button size="sm" onClick={() => { setError(null); reopenMutation.mutate(); }} disabled={reopenMutation.isPending}
              title={t('billOcean.reopen_title')}>
              <Pencil size={15} aria-hidden="true" /> {reopenMutation.isPending ? t('billOcean.reopening') : t('billOcean.edit_bill')}
            </Button>
          )}
          {canEdit && (
            <>
              <Button size="sm" onClick={askSave} disabled={packGate.loading || saveMutation.isPending}>
                {saveMutation.isPending ? t('common.saving') : gate.needs(grandTotal + roundOff) ? t('apprOcean.save_submit') : t('common.save')}
              </Button>
              {!isNew && (
                <Button variant="danger" size="sm" onClick={() => setDeleteModal(true)}>{t('common.delete')}</Button>
              )}
            </>
          )}
        </div>
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {fromEInvoice && (
        <p className={`sb-alert ${fromEInvoice.total != null && Math.abs(fromEInvoice.total - (grandTotal + roundOff)) > 0.01 ? 'sb-alert-warn' : 'sb-alert-good'}`} role="status">
          {t('uaeEinv.bill_from_einvoice', { number: fromEInvoice.number ?? '', total: fromEInvoice.total == null ? '—' : fmt(fromEInvoice.total) })}
          {fromEInvoice.total != null && Math.abs(fromEInvoice.total - (grandTotal + roundOff)) > 0.01 && ` ${t('uaeEinv.bill_total_differs', { total: fmt(grandTotal + roundOff) })}`}
        </p>
      )}
      {!isNew && id && <ApprovalPanel docType="vendor_bill" docId={id} isDraft={existing?.status === 'draft'} onChanged={refreshBill} packLines={packLines} />}
      {gate.modal}
      {packGate.modal}
      {assetNote}

      {/* Supplier Insight Panel — appears once a supplier is picked.
           Shows payable, overdue, last payment so the buyer has full
           context while writing the bill. */}
      {selectedSupplier && (
        <div className="sb-card sb-doc-insight">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            <div>
              <p className="sb-info-label">{t('billOcean.payable')}</p>
              <p className={`mt-0.5 text-lg font-mono font-semibold ${supplierOutstanding > 0 ? 'text-amber-700' : 'text-ink-primary'}`}>
                {ccyLabel(header.currency)} {fmt(supplierOutstanding)}
              </p>
              <p className="text-xs text-ink-tertiary mt-0.5">
                {t('billOcean.pending_bills', { count: openSupplierBills.filter(b => b.id !== id).length })}
              </p>
            </div>
            <div>
              <p className="sb-info-label">{t('invOcean.overdue')}</p>
              <p className={`mt-0.5 text-lg font-mono font-semibold ${overdueBills.length > 0 ? 'text-red-600' : 'text-ink-primary'}`}>
                {overdueBills.length}
              </p>
              <p className="text-xs text-ink-tertiary mt-0.5">
                {overdueBills.length > 0
                  ? t('invOcean.past_due', { amount: fmt(overdueBills.reduce((s, b) => s + Number(b.outstanding ?? 0), 0)) })
                  : t('invOcean.no_overdue')}
              </p>
            </div>
            <div>
              <p className="sb-info-label">{t('invOcean.last_payment')}</p>
              {lastVendorPayment ? (
                <>
                  <p className="mt-0.5 text-lg font-mono font-semibold text-ink-primary">
                    {ccyLabel(header.currency)} {fmt(Number(lastVendorPayment.amount))}
                  </p>
                  <p className="text-xs text-ink-tertiary mt-0.5">{lastVendorPayment.date as string}</p>
                </>
              ) : (
                <>
                  <p className="mt-0.5 text-lg font-mono font-semibold text-ink-tertiary">—</p>
                  <p className="text-xs text-ink-tertiary mt-0.5">{t('invOcean.no_payments')}</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {deleteModalEl}

      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('purchasing.bill_details')}</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <label className="mb-1 block text-sm font-medium text-ink-primary">
              {t('purchasing.supplier')} <span className="text-danger-500">*</span>
            </label>
            <ContactPicker
              type="supplier"
              value={header.supplier_id}
              disabled={!canEdit}
              onChange={(id) => { setHeader(h => ({ ...h, supplier_id: id ?? '' })); setDirty(true); }}
              placeholder={t('purchasing.select_supplier')}
              panelWidth={380}
            />
          </div>
          {/* Renders nothing unless the tenant has the Projects module on. A
              bill tagged to a job is what gives that job a cost at a services
              tenant; at a trading tenant the purchase goes to inventory and
              the cost reaches the job later as COGS, at moving-average cost. */}
          <ProjectPicker
            value={header.project_id}
            disabled={!canEdit}
            onChange={(v) => { setHeader(h => ({ ...h, project_id: v })); setDirty(true); }}
          />
          <Input label={t('purchasing.date')} type="date" required value={header.date}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, date: e.target.value }))} />
          <Input label={t('purchasing.due_date')} type="date" value={header.due_date}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, due_date: e.target.value }))} />
          <Input label={t('purchasing.supplier_ref')} value={header.supplier_bill_number}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, supplier_bill_number: e.target.value }))} />
          <Input label={t('purchasing.reference')} value={header.reference}
            disabled={!canEdit} onChange={e => setHeader(h => ({ ...h, reference: e.target.value }))} />
          {/* C2 — document currency locked to the company base currency; the
              posting engine does not yet convert (see docs/MULTICURRENCY_AUDIT.md). */}
          <Input label={t('purchasing.currency')} value={header.currency} disabled />
        </div>

        {/* Phase 47 — itemized landed costs (freight, customs, insurance…).
             Each adds to inventory (allocated across goods by value) and is
             credited to its own account. Standalone bills only. */}
        {!header.linked_grn_id && (
          <div className="sb-hw-test" style={{ marginTop: 16, gap: 4 }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold" style={{ color: 'var(--sb-text)' }}>{t('purchasing.landed_costs')}</span>
              {canEdit && (
                <button type="button" onClick={addLanded} className="sb-row-link text-brand-600">
                  <Plus size={15} aria-hidden="true" /> {t('purchasing.add_landed_cost')}
                </button>
              )}
            </div>
            <p className="mb-2 text-[11px] text-ink-tertiary">{t('purchasing.landed_costs_hint')}</p>
            {landedCosts.length === 0 ? (
              <p className="py-1 text-xs text-ink-tertiary">{t('purchasing.no_landed_costs')}</p>
            ) : (
              <div className="flex flex-col gap-2">
                {landedCosts.map(l => (
                  <div key={l._key} className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_110px_minmax(0,1.3fr)_auto]">
                    <input
                      placeholder={t('purchasing.landed_label_ph')}
                      value={l.label} disabled={!canEdit}
                      onChange={e => updateLanded(l._key, { label: e.target.value })}
                      className="h-9 rounded border border-border-subtle px-2 text-sm"
                    />
                    <input
                      type="number" min="0" step={moneyStep()} placeholder="0.00"
                      value={l.amount} disabled={!canEdit}
                      onChange={e => updateLanded(l._key, { amount: e.target.value })}
                      dir="ltr" className="h-9 rounded border border-border-subtle px-2 text-end font-mono text-sm"
                    />
                    <SearchableSelect
                      value={l.credit_account_id}
                      disabled={!canEdit}
                      onChange={v => updateLanded(l._key, { credit_account_id: v })}
                      placeholder={t('purchasing.landed_account_ph')}
                      options={landedCreditOpts.map(a => ({ value: a.id, label: `${a.code} · ${a.name}` }))}
                    />
                    {canEdit && (
                      <button type="button" onClick={() => removeLanded(l._key)}
                        className="sb-doc-line-del" aria-label={t('invOcean.remove_line')} title={t('invOcean.remove_line')}><X size={15} aria-hidden="true" /></button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {header.linked_grn_id && (
          <p className="mt-2 text-xs text-ink-tertiary">{t('purchasing.linked_grn')}: {header.linked_grn_id}</p>
        )}
      </div>

      {/* Line items + Sticky sidebar */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('purchasing.line_items')}</h2>
          {canEdit && showTax && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', userSelect: 'none' }}>
              <span style={{ fontSize: '13px', color: pricesInclusive ? 'var(--sb-primary-dark)' : 'var(--sb-text-secondary)', fontWeight: 600 }}>
                {pricesInclusive ? t('invOcean.tax_inclusive') : t('invOcean.tax_exclusive')}
              </span>
              <div
                onClick={() => { setPricesInclusive(v => !v); setDirty(true); }}
                style={{
                  width: '36px', height: '20px', borderRadius: '999px', cursor: 'pointer',
                  background: pricesInclusive ? 'var(--sb-primary)' : 'rgb(var(--c-border-strong))',
                  position: 'relative', transition: 'background 0.2s',
                }}
              >
                <div style={{
                  position: 'absolute', top: '2px',
                  left: pricesInclusive ? '18px' : '2px',
                  width: '16px', height: '16px', borderRadius: '50%',
                  background: 'var(--sb-surface)', transition: 'left 0.2s',
                  boxShadow: '0 1px 2px rgba(0,0,0,.2)',
                }} />
              </div>
            </label>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-xs" style={{ minWidth: packs.on ? '1256px' : '1180px' }}>
            <thead>
              <tr>
                <th className="px-3 py-2 text-start font-medium" style={{ minWidth: '200px' }}>{t('purchasing.product')}</th>
                <th className="px-3 py-2 text-start font-medium" style={{ width: '168px' }}>{t('purchasing.account')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: packs.on ? '148px' : '104px' }}>{t('purchasing.qty')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('purchasing.unit_cost')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '84px' }}>{t('purchasing.disc_pct')}</th>
                {showTax && <th className="px-3 py-2 text-end font-medium" style={{ width: '100px' }}>{t('purchasing.tax')}</th>}
                <th className="px-3 py-2 text-start font-medium" style={{ width: '128px' }} title={t('billOcean.wh_title')}>{t('billOcean.warehouse')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '76px' }} title={t('billOcean.stock_title')}>{t('invOcean.stock')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '96px' }} title={t('billOcean.mac_title')}>{t('billOcean.mac')}</th>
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
                    {line.product_id ? (
                      // Resolved from the product's Purchase Account (read-only display)
                      (() => {
                        const acc = resolveProductAccount(line.product_id);
                        return (
                          <div className="rounded border border-border-subtle bg-surface-muted px-2 py-1 text-xs text-ink-tertiary truncate" title={`${acc.code} ${acc.name}`}>
                            {acc.code} {acc.name}
                          </div>
                        );
                      })()
                    ) : (
                      <SearchableSelect
                        value={line.coa_account_id ?? ''}
                        onChange={(v) => updateLine(line._key, { coa_account_id: v || null })}
                        options={expenseOpts}
                        placeholder={'— ' + t('purchasing.select_account') + ' —'}
                        disabled={!canEdit}
                        panelWidth={320}
                      />
                    )}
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
                  {/* Warehouse picker — only meaningful for product lines on
                       standalone bills (no GRN). For GRN-linked bills the
                       GRN's warehouse already governs; leave disabled. */}
                  <td className="px-3 py-1.5 align-top">
                    {line.product_id && !header.linked_grn_id ? (
                      <select
                        className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs disabled:opacity-60"
                        value={line.warehouse_id ?? ''}
                        disabled={!canEdit}
                        onChange={e => updateLine(line._key, { warehouse_id: e.target.value || null })}
                      >
                        <option value="">{t('billOcean.pick')}</option>
                        {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                      </select>
                    ) : (
                      <span className="text-ink-tertiary text-xs">—</span>
                    )}
                  </td>
                  {(() => {
                    // Stock + projected MAC. Only meaningful for product lines.
                    const pid = line.product_id;
                    if (!pid) {
                      return (
                        <>
                          <td className="px-3 py-1.5 align-top text-end font-mono text-ink-tertiary">—</td>
                          <td className="px-3 py-1.5 align-top text-end font-mono text-ink-tertiary">—</td>
                        </>
                      );
                    }
                    const s = stockMap[pid];
                    const curQty = s?.qty ?? 0;
                    const curMac = s?.mac ?? 0;
                    // In packs: what arrives, and its cost, per base unit.
                    const addQty = (parseFloat(line.quantity) || 0) * lineFactor(line);
                    const addCost = (parseFloat(line.unit_cost) || 0) / lineFactor(line);
                    const disc   = parseFloat(line.discount_percent) || 0;
                    const effUnit = addCost * (1 - disc / 100);
                    // MAC after = (existing value + incoming value) / (existing qty + incoming qty)
                    const totalQty = curQty + addQty;
                    const newMac = totalQty > 0
                      ? (curQty * curMac + addQty * effUnit) / totalQty
                      : 0;
                    const macDelta = newMac - curMac;
                    const macCls = curMac > 0 && Math.abs(macDelta) > moneyEpsilon()
                      ? (macDelta > 0 ? 'text-amber-700' : 'text-emerald-700')
                      : 'text-ink-secondary';
                    return (
                      <>
                        <td className="px-3 py-1.5 align-top text-end font-mono text-ink-secondary" title={t('invOcean.stock_tip', { onhand: fmt(curQty), after: fmt(totalQty) })}>
                          {fmt(curQty)}
                        </td>
                        <td className={`px-3 py-1.5 align-top text-end font-mono ${macCls}`} title={curMac > 0 ? t('billOcean.mac_tip', { cur: fmt(curMac), after: fmt(newMac) }) : t('billOcean.mac_new', { after: fmt(newMac) })}>
                          {addQty > 0 ? fmt(newMac) : (curMac > 0 ? fmt(curMac) : '—')}
                        </td>
                      </>
                    );
                  })()}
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
              onClick={() => { const b = { ...emptyLine(), tax_rate: stdTaxRate }; setLines(prev => [...prev, { ...b, ...calcLine(b, pricesInclusive) }]); setDirty(true); }}>
              <Plus size={16} aria-hidden="true" /> {t('purchasing.add_line')}
            </button>
          </div>
        )}
      </div>

      {/* Sticky financial summary sidebar + accounting preview */}
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <div className="sb-card sb-doc-summary">
          <h3 className="sb-doc-card-title">{t('invOcean.summary')}</h3>
          <div className="sb-doc-summary-rows">
            <div className="flex justify-between text-ink-secondary">
              <span>{t('purchasing.subtotal')}</span>
              <span className="font-mono">{fmt(subtotal)}</span>
            </div>
            {discountTotal > 0 && (
              <div className="flex justify-between text-ink-secondary">
                <span>{t('purchasing.discount')}</span>
                <span className="font-mono text-red-600">−{fmt(discountTotal)}</span>
              </div>
            )}
            {taxTotal > 0 && (
              <div className="flex justify-between text-ink-secondary">
                <span>{taxName}</span>
                <span className="font-mono">{fmt(taxTotal)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-ink-secondary">
              <span title={t('billOcean.round_title')}>
                {t('sales.round_off')}
              </span>
              <input
                type="number" step={moneyStep()} min="-1" max="1"
                value={roundOffInput}
                disabled={!canEdit}
                onChange={e => { setRoundOffInput(e.target.value); setDirty(true); }}
                dir="ltr" className="h-7 w-24 rounded border border-border-subtle px-2 text-end font-mono text-sm"
              />
            </div>
            {/* Phase 47 — the supplier's bill total (what we owe THEM). Landed
                costs are paid to other parties, so they sit below. */}
            <div className="sb-doc-grand"><span>{t('purchasing.supplier_total')}</span><bdi dir="ltr">{ccyLabel(header.currency)} {fmt(grandTotal + roundOff)}</bdi></div>
            {landedCost > 0 && (
              <>
                <div className="flex justify-between text-ink-secondary">
                  <span>{t('purchasing.landed_costs')} <span className="text-ink-tertiary">({t('purchasing.paid_separately')})</span></span>
                  <span className="font-mono">{fmt(landedCost)}</span>
                </div>
                <div className="flex justify-between text-xs text-ink-tertiary">
                  <span>{t('purchasing.total_landed_value')}</span>
                  <span className="font-mono">{ccyLabel(header.currency)} {fmt(grandTotal + roundOff + landedCost)}</span>
                </div>
              </>
            )}
            {(() => {
              // Paid / Balance Due only for existing confirmed bills.
              if (isNew || !id) return null;
              const thisBill = openSupplierBills.find(b => b.id === id);
              if (!thisBill) return null;
              const outstanding = Number(thisBill.outstanding ?? 0);
              // phase114 — TDS withheld settles the bill but is not a payment.
              const tdsWithheld = Number(thisBill.tds_withheld ?? 0);
              // paid = what has already been paid (DB total minus DB outstanding minus TDS).
              const paid       = Number(thisBill.total_amount ?? 0) - outstanding - tdsWithheld;
              // balanceDue = what we owe THIS supplier (goods + tax + round-off,
              // landed excluded — phase 47) minus what's paid and withheld.
              const balanceDue = (grandTotal + roundOff) - paid - tdsWithheld;
              return (
                <>
                  <div className="flex justify-between text-ink-secondary border-t border-border-subtle pt-2.5">
                    <span>{t('invOcean.paid')}</span>
                    <span className="font-mono text-emerald-700">{fmt(paid)}</span>
                  </div>
                  {tdsWithheld > moneyEpsilon() && (
                    <div className="flex justify-between text-ink-secondary">
                      <span>{t('tds.withheld')}</span>
                      <span className="font-mono">{fmt(tdsWithheld)}</span>
                    </div>
                  )}
                  <div className={`flex justify-between font-semibold ${balanceDue > moneyEpsilon() ? 'text-amber-700' : 'text-emerald-700'}`}>
                    <span>{t('invOcean.balance_due')}</span>
                    <span className="font-mono">{ccyLabel(header.currency)} {fmt(balanceDue)}</span>
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Accounting preview — what confirm_vendor_bill will post. */}
        {lines.some(l => l.product_id || l.coa_account_id) && (() => {
          const preview = buildVendorBillPreview({
            bill_number: existing?.bill_number,
            landed_cost_total: landedCost,
            lines: lines.map(l => {
              // For inventory lines: product_id is set; for expense lines:
              // coa_account_id is set and we attach the COA code/name for display.
              const expenseAcc = !l.product_id && l.coa_account_id
                ? coaAccounts.find(a => a.id === l.coa_account_id)
                : undefined;
              return {
                product_id:        l.product_id,
                coa_account_id:    l.coa_account_id,
                coa_account_code:  expenseAcc?.code,
                coa_account_name:  expenseAcc?.name,
                quantity:          parseFloat(l.quantity) || 0,
                unit_cost:         parseFloat(l.unit_cost) || 0,
                discount_percent:  parseFloat(l.discount_percent) || 0,
                tax_amount:        l.tax_amount,
              };
            }),
          });
          if (preview.length === 0) return null;
          return <AccountingPreview lines={preview} currency={header.currency || 'AED'} />;
        })()}
      </aside>
      </div>

      {/* Phase 12.42 — quick-create product modal (auto-drops new product
           onto the line that triggered it). */}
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
