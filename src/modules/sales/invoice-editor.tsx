import { emptyField } from '@/lib/plain-error';
import { fmtQty, fmtQty2 } from '@/lib/packs';
import { useState, useEffect, useCallback, useRef } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { staffLabel, useStaffCodes } from '@/hooks/use-staff-codes';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useDocumentPayments } from '@/hooks/use-document-payments';
import { useZatcaRecord } from '@/hooks/use-zatca-record';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDate } from '@/lib/locale';
import { EmailDocument } from '@/components/email-document';
import { useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useShortcutAction } from '@/keyboard/use-shortcut-action';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useCompany, useCompanyCurrency, useCompanyCountry, useCompanyRoundingStep, useTaxName, useVatApplies } from '@/hooks/use-company-currency';
import { applyRoundOff } from '@/core/sales/invoice-calc';
import { defaultTaxRate } from '@/lib/locale';
import { eInvoiceReadiness } from '@/lib/einvoice-metadata';
import { EInvoicePanel, useEInvoiceSent } from './einvoice-panel';
import { EwayBillPanel } from './eway-bill-panel';
import { EMPTY_FLAGS, TRANSACTION_FLAGS, hasFlag, normaliseFlags, setFlag } from '@/lib/uae-einvoice';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { CreditLimitBanner, useCreditCheck } from '@/components/credit-limit-banner';
import { Pencil, Copy, Banknote, FileText, Printer, Eye, Plus, Truck, X } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { Modal } from '@/ui/modal';
import { ProjectPicker } from '@/components/project-picker';
import { StaffPicker } from '@/components/quick-create/staff-quick-create';
import { AddNewButton } from '@/ui/add-new-button';
import { SmartEntitySearch, highlightMatch } from '@/components/smart-entity-search';
import { ContactPicker } from '@/components/contact-picker';
import { ProductQuickCreate } from '@/components/quick-create/product-quick-create';
import { AccountingPreview, buildSalesInvoicePreview } from '@/components/accounting-preview';
// Phase 14.03 — Signature template view mode.
import { ApplyAdvanceButton } from '@/components/apply-advance-button';
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { deliveryFromInvoice, invoiceToDocumentData, withPaymentDetails } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import type { InvoiceRow, InvoiceItemInsert, ContactRow, ProductRow, WarehouseRow, TaxRateRow, ProductSearchRow } from '@/data/adapter';
import { calcLine as _calcLine } from '@/core/sales/invoice-calc';
import { usePacks } from '@/hooks/use-packs';
import { useReservedStock } from '@/hooks/use-reserved-stock';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import { lineFactor, linePackFrom, linePackOf, NO_PACK, packColumn, packInput, packPrice, type LinePack, type ProductUnitRow } from '@/lib/packs';

import { isSettled } from '@/lib/doc-actions';
import { moneyDp, moneyEpsilon, moneyFractionDigits, moneyStep, roundMoneyPlain } from '@/lib/money';
import { useAutoPartsFields } from '@/hooks/use-auto-parts-fields';
// ── Types ───────────────────────────────────────────────────────────────────

interface LineRow extends LinePack {
  _key: string;
  product_id: string | null;
  description: string;
  quantity: string;
  unit_price: string;
  discount_percent: string;
  tax_rate: string;
  /** phase204 — set when the line charges an expense back to the customer. */
  source_expense_item_id?: string | null;
  // computed (display only)
  line_subtotal: number;
  discount_amount: number;
  tax_amount: number;
  line_total: number;
}

interface InvHeader {
  contact_id: string;
  salesperson_id: string;
  /** phase104 — optional job tag; '' when untagged. The ledger picks
   *  this up by itself via the phase105 trigger. */
  project_id: string;
  date: string;
  due_date: string;
  warehouse_id: string;
  reference: string;
  notes: string;
  currency: string;
  is_export: boolean;   // Phase 58 (AC-4A) — export supply marker (e-invoice)
  /** phase172 — PINT AE BTAE-02 flags (export comes from is_export). */
  transaction_flags: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

let _keyCounter = 0;
function newKey() { return `k${++_keyCounter}`; }

function calcLine(l: LineRow, inclusive = false) {
  return _calcLine({
    quantity:         parseFloat(l.quantity) || 0,
    unit_price:       parseFloat(l.unit_price) || 0,
    discount_percent: parseFloat(l.discount_percent) || 0,
    tax_rate:         parseFloat(l.tax_rate) || 0,
    inclusive,
  });
}

function emptyLine(): LineRow {
  return { ...NO_PACK, _key: newKey(), product_id: null, description: '', quantity: '1', unit_price: '0', discount_percent: '0', tax_rate: '0', line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0 };
}

function fmt(n: number) {
  return n.toLocaleString('en-US', moneyFractionDigits());
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** A product from the cached list as a search row. */
function productRow(p: ProductRow, match_rank: number): ProductSearchRow {
  return {
    id: p.id, sku: p.sku, name: p.name,
    name_ar: p.name_ar ?? null,
    oe_number: p.oe_number ?? null,
    barcode: p.barcode ?? null,
    brand_id: p.brand_id ?? null, brand_name: null,
    category_id: p.category_id ?? null, category_name: null,
    unit_id: p.unit_id ?? null, unit_code: null,
    selling_price: Number(p.selling_price ?? 0),
    is_active: p.is_active,
    match_rank,
  };
}

// ── Component ────────────────────────────────────────────────────────────────

export default function InvoiceEditorPage() {
  const taxName = useTaxName();   // GST for India, VAT for the GCC
  const autoParts = useAutoPartsFields();   // OEM number in item search: automotive only
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const companyCurrency = useCompanyCurrency();   // Phase 14.14m — reads companies.currency, falls back to AED
  const companyCountry = useCompanyCountry();      // Phase 21 — default tax to the country's standard rate
  const sellerCompany = useCompany();              // phase172 — seller e-invoicing details
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const printTemplate = useResolvedPrintTemplate('sales_invoice');
  const deliveryTemplate = useResolvedPrintTemplate('delivery_note');
  const [deliveryFor, setDeliveryFor] = useState<string | null>(null);   // the invoice shown as a delivery note
  const qc = useQueryClient();
  // Phase 14.14k — invalidate all books-downstream caches (TB, BS, GL, aging,
  // statements, dashboard, stock ledger, etc.) after any GL-touching mutation.
  const invalidateBooks = useInvalidateBooks();
  // The standalone /sales/invoices/new route carries no :id param (id is
  // undefined there), so treat a missing id as "new" too — not just the
  // literal 'new'. Real invoices always have a UUID id.
  const isNew = !id || id === 'new';
  // Phase 47b — /sales/invoices/:id/edit renders standalone (full page). The
  // nested :id route (inside the list workspace) is the read-only view.
  const isEditRoute = location.pathname.endsWith('/edit');

  // ── Reference data ───────────────────────────────────────────────────────
  const { data: contacts = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: !!company_id,
  });
  // Receipts applied to invoices — shows Paid / Balance due on the doc view.
  const { data: appliedMap = {}, isLoading: appliedLoading } = useQuery<Record<string, number>>({
    queryKey: ['invoice_applied_map', company_id],
    queryFn: () => getAdapter().payments.getAppliedMap(company_id!, 'invoice'),
    enabled: !!company_id,
  });

  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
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
  // Phase 21 — the company's standard tax rate (5% GCC / 18% India), matched to a
  // seeded tax_rates row. New lines default to this instead of "No Tax (0%)".
  const stdTaxRate = (() => {
    const target = defaultTaxRate(companyCountry);
    const hit = taxRates.find(r => r.is_active && Number(r.rate) === target);
    return hit ? String(hit.rate) : '0';
  })();
  // Salespeople — dedicated master table (Phase 12.16). Required field
  // below. Add/edit/deactivate names from Settings → Salespeople.
  const { data: salespeople = [] } = useQuery({
    queryKey: ['salespeople', company_id],
    queryFn: () => getAdapter().salespeople.list(company_id!),
    enabled: !!company_id,
  });
  const salesCodes = useStaffCodes('sales', !!company_id);

  // ── Existing invoice ─────────────────────────────────────────────────────
  const { data: existing } = useQuery<InvoiceRow | null>({
    queryKey: ['invoice', id],
    queryFn: () => getAdapter().invoices.getById(id!),
    enabled: !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery({
    queryKey: ['invoice_items', id],
    queryFn: () => getAdapter().invoices.getItems(id!),
    enabled: !isNew && !!id,
  });
  // Phase 14.03 — company for view-mode template rendering.
  const { data: companyRow } = useQuery({
    queryKey: ['company', company_id],
    queryFn:  () => getAdapter().companies.getById(company_id!),
    enabled:  !!company_id && !isNew,
  });

  // ── Form state ───────────────────────────────────────────────────────────
  const defaultHeader: InvHeader = {
    contact_id: '',
    salesperson_id: '',
    project_id: '',
    date: todayIso(),
    due_date: '',
    warehouse_id: '',
    reference: '',
    notes: '',
    currency: companyCurrency ?? 'AED',
    is_export: false,
    transaction_flags: EMPTY_FLAGS,
  };
  const [header, setHeader] = useState<InvHeader>(defaultHeader);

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
  // Product Quick Create state — shared across all line pickers.
  // We remember which line opened the modal so onCreated updates THAT line.
  const [productQcOpen,    setProductQcOpen]    = useState(false);
  const [productQcSeed,    setProductQcSeed]    = useState('');
  const [productQcLineKey, setProductQcLineKey] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [voidModal, setVoidModal] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [deleteModal, setDeleteModal] = useState(false);
  const [dirty, setDirty] = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);
  const [error, setError] = useState<string | null>(null);
  // Phase 14.17 — tax-inclusive/exclusive toggle.
  // true = unit_price already includes tax (common in retail / GCC B2C).
  // false (default) = tax is added on top of the listed price.
  const [pricesInclusive, setPricesInclusive] = useState(false);

  // Phase 14.03 — view-first for saved invoices. Renders the Signature
  // template by default; user clicks Edit to drop into the existing
  // editor. New invoices skip this entirely (you're already editing).
  // View-first for saved invoices, EXCEPT on the /edit route which is the
  // dedicated full-page editor (opens straight into the form).
  const [viewMode, setViewMode] = useState(!isNew && !isEditRoute);

  // Clone seed — a Duplicate action navigates to /sales/invoices/new with the
  // source invoice's header + lines in router state. Seed once per navigation,
  // resetting dates to today and dropping into the editor (not view mode). The
  // new invoice saves as a fresh draft with its own number.
  const clonedKey = useRef<string | null>(null);
  const [fromOrder, setFromOrder] = useState<string | null>(null);   // phase219
  useEffect(() => {
    const seed = (location.state as { cloneFrom?: { source_order_id?: string; header: Partial<InvHeader>; prices_inclusive?: boolean; lines: Omit<LineRow, '_key' | 'line_subtotal' | 'discount_amount' | 'tax_amount' | 'line_total'>[] } } | null)?.cloneFrom;
    if (!seed || !isNew || clonedKey.current === location.key) return;
    clonedKey.current = location.key;
    setHeader(h => ({ ...h, ...seed.header, date: todayIso(), due_date: '' }));
    setFromOrder(seed.source_order_id ?? null);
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
    setEditMode(false);
    setDirty(true);   // a clone is unsaved data — warn if the user backs out
  }, [location.key, location.state, isNew]);

  // Populate form when existing invoice loads
  useEffect(() => {
    if (existing) {
      setHeader({
        contact_id:     existing.contact_id,
        salesperson_id: existing.salesperson_id ?? '',
        project_id: (existing as { project_id?: string | null }).project_id ?? '',
        date:           existing.date as string,
        due_date:       (existing.due_date as string | null) ?? '',
        warehouse_id:   existing.warehouse_id ?? '',
        reference:      existing.reference ?? '',
        notes:          existing.notes ?? '',
        currency:       existing.currency,
        is_export:      (existing as { is_export?: boolean }).is_export ?? false,
        transaction_flags: normaliseFlags(existing.transaction_flags),
      });
      setPricesInclusive(existing.prices_inclusive ?? false);
      // Freeze the stored round-off when editing so opening an old invoice
      // never silently changes its total — "Auto" re-rounds on demand.
      setRoundOffOverride(String(Number((existing as { round_off_amount?: number }).round_off_amount ?? 0)));
      // On the full-page /edit route, a confirmed invoice opens straight into
      // the reverse-&-repost edit form (not the read-only view).
      if (isEditRoute && existing.status === 'confirmed') setEditMode(true);
    }
  }, [existing, isEditRoute]);

  // Auto-select the first warehouse when none is chosen yet and warehouses have loaded.
  // Covers both new invoices and existing drafts saved without a warehouse.
  useEffect(() => {
    if (!header.warehouse_id && warehouses.length > 0) {
      setHeader(h => ({ ...h, warehouse_id: warehouses[0].id }));
    }
  }, [warehouses, header.warehouse_id]);

  // Recalculate all line totals when inclusive toggle changes
  useEffect(() => {
    setLines(prev => prev.map(l => ({ ...l, ...calcLine(l, pricesInclusive) })));
  }, [pricesInclusive]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(item => {
        const base: LineRow = {
          ...linePackOf(item),
          _key: newKey(),
          product_id:       item.product_id,
          description:      item.description ?? '',
          quantity:         String(item.quantity),
          unit_price:       String(item.unit_price),
          discount_percent: String(item.discount_percent ?? 0),
          tax_rate:         String(item.tax_rate ?? 0),
          source_expense_item_id: item.source_expense_item_id ?? null,
          line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0,
        };
        return { ...base, ...calcLine(base, pricesInclusive) };
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads the saved lines once; the effect above re-works them when the toggle changes
  }, [existingItems]);

  // ── Derived totals ───────────────────────────────────────────────────────
  const subtotal      = lines.reduce((s, l) => s + l.line_subtotal, 0);
  const discountTotal = lines.reduce((s, l) => s + l.discount_amount, 0);
  const taxTotal      = lines.reduce((s, l) => s + l.tax_amount, 0);
  const grandTotal    = lines.reduce((s, l) => s + l.line_total, 0);
  // Phase 46 — round the grand total to the company's cash step (0.25/0.50/1).
  // Automatic from Settings by default; typing a value overrides it manually
  // (±1.00). The difference is stored on the invoice and posts to 5900.
  const roundingStep  = useCompanyRoundingStep();
  const autoRoundOff  = applyRoundOff(grandTotal, roundingStep).round_off;
  const [roundOffOverride, setRoundOffOverride] = useState<string | null>(null);
  const roundOff      = roundOffOverride !== null
    ? Math.max(-1, Math.min(1, parseFloat(roundOffOverride) || 0))
    : autoRoundOff;
  const roundedTotal  = +(grandTotal + roundOff).toFixed(moneyDp());

  // ── Credit limit check ───────────────────────────────────────────────────
  // Fetch the customer's open invoices to compute current outstanding.
  // Adds this invoice's grand total to get projected outstanding. If
  // projected exceeds credit_limit (and credit_limit > 0 — 0 means "no
  // limit"), surface a warning banner. Saving is never stopped here;
  // confirming is refused by the database when the company blocks (phase217).
  const { data: openCustomerInvoices = [] } = useQuery({
    queryKey: ['open_invoices_for_credit_check', company_id, header.contact_id],
    queryFn:  () => getAdapter().invoices.listOpenForContact(company_id!, header.contact_id),
    enabled:  !!company_id && !!header.contact_id,
  });
  const selectedCustomer = contacts.find(c => c.id === header.contact_id);
  // Phase 58 (AC-4A) — non-blocking e-invoice readiness hint. Pure/metadata only;
  // it never gates saving or posting. Jurisdiction follows the supplier country.
  // Only where e-invoicing is built (UAE, India): other countries were shown
  // the UAE checklist.
  // Oman O5 — Oman too (PINT OM).
  const einvoiceHint = selectedCustomer && (companyCountry === 'AE' || companyCountry === 'IN' || companyCountry === 'OM')
    ? eInvoiceReadiness({
        jurisdiction: companyCountry === 'IN' ? 'IN_GST' : companyCountry === 'OM' ? 'OM_VAT' : 'AE_VAT',
        is_export: header.is_export,
        contact: {
          tax_id: selectedCustomer.tax_id,
          place_of_supply_code: selectedCustomer.place_of_supply_code,
          buyer_type: selectedCustomer.buyer_type,
          peppol_endpoint_id: selectedCustomer.peppol_endpoint_id,
          emirate_code: selectedCustomer.emirate_code,
          address_street: selectedCustomer.address_street,
          address_city: selectedCustomer.address_city,
        },
        company: companyCountry === 'AE' && sellerCompany
          ? { peppol_endpoint_id: sellerCompany.peppol_endpoint_id, emirate_code: sellerCompany.emirate_code }
          : companyCountry === 'OM' && sellerCompany ? { tax_id: sellerCompany.tax_id } : undefined,
        lines: lines.filter(l => l.product_id).map(l => {
          const p = products.find(pp => pp.id === l.product_id);
          return { hsn_code: (p as { hsn_code?: string | null } | undefined)?.hsn_code ?? null, description: l.description || p?.name };
        }),
      })
    : null;
  const currentOutstanding = openCustomerInvoices
    .filter(inv => inv.id !== id)  // exclude this draft if it's already in the list
    .reduce((s, inv) => s + Number(inv.outstanding ?? 0), 0);
  // phase217 — measured by the server from the ledger, the same figure the
  // database uses when the company blocks over-limit invoices.
  const creditCheck = useCreditCheck({
    customer: selectedCustomer, adding: roundedTotal, fallback_owed: currentOutstanding,
    except_invoice_id: isNew ? undefined : id,
  });
  const creditLimit = creditCheck.limit;

  // ── Customer insight panel data ──────────────────────────────────────────
  // Overdue: open invoices past due_date.
  const todayStr = todayIso();
  const overdueInvoices = openCustomerInvoices.filter(
    inv => inv.due_date && (inv.due_date as unknown as string) < todayStr && Number(inv.outstanding ?? 0) > moneyEpsilon(),
  );
  // Last payment to this customer (inbound). One small query, cached per contact.
  const { data: customerPayments = [] } = useQuery({
    queryKey: ['payments_for_contact', company_id, header.contact_id],
    queryFn:  () => getAdapter().payments.list(company_id!, 'inbound'),
    enabled:  !!company_id && !!header.contact_id,
  });
  const lastPayment = customerPayments
    .filter(p => p.contact_id === header.contact_id && p.status === 'confirmed')
    .sort((a, b) => (b.date as string).localeCompare(a.date as string))[0];

  // ── Live stock + MAC per product (for Available Stock + Margin columns) ──
  // One batched query at editor mount. Cached app-wide so multiple editor
  // sessions / line edits don't re-fetch.
  const { data: stockMap = {} } = useQuery({
    queryKey: ['current_stock_map', company_id],
    queryFn:  () => getAdapter().stockLedger.getCurrentStockMap(company_id!),
    enabled:  !!company_id,
  });

  // phase219 — stock promised on sales orders, this invoice's own order left out.
  const { reserved } = useReservedStock(existing?.source_order_id ?? fromOrder);

  // ── Line helpers ─────────────────────────────────────────────────────────
  const updateLine = useCallback((key: string, patch: Partial<LineRow>) => {
    setLines(prev => prev.map(l => {
      if (l._key !== key) return l;
      const updated = { ...l, ...patch };
      return { ...updated, ...calcLine(updated, pricesInclusive) };
    }));
    setDirty(true);
  }, [pricesInclusive]);

  const addLine = () => {
    const base = { ...emptyLine(), tax_rate: stdTaxRate };
    setLines(prev => [...prev, { ...base, ...calcLine(base, pricesInclusive) }]);
    setDirty(true);
  };
  const removeLine = (key: string) => { setLines(prev => prev.filter(l => l._key !== key)); setDirty(true); };

  // ── phase204 — expenses marked to charge to this customer ───────────────
  const { data: chargeable = [] } = useQuery({
    queryKey: ['chargeable_expenses', company_id, header.contact_id],
    queryFn:  () => getAdapter().expenses.listChargeable(company_id!, header.contact_id),
    enabled:  !!company_id && !!header.contact_id,
  });
  const pendingCharges = chargeable.filter(c => !lines.some(l => l.source_expense_item_id === c.expense_item_id));
  const addCharges = (list: typeof chargeable) => {
    if (list.length === 0) return;
    const rate = parseFloat(stdTaxRate) || 0;
    const added = list.map(c => {
      // The expense's own tax was input tax; the customer is charged the net
      // amount, with this invoice's tax on top (or inside, for inclusive prices).
      const price = pricesInclusive ? roundMoneyPlain(c.line_subtotal * (1 + rate / 100)) : c.line_subtotal;
      const base: LineRow = {
        ...emptyLine(),
        description: [c.expense_number, c.account_name, c.description].filter(Boolean).join(' · '),
        unit_price: String(price),
        tax_rate: stdTaxRate,
        source_expense_item_id: c.expense_item_id,
      };
      return { ...base, ...calcLine(base, pricesInclusive) };
    });
    setLines(prev => {
      // Replace the untouched starter line rather than leaving it blank above.
      const kept = prev.filter(l => l.product_id || l.description.trim() || (parseFloat(l.unit_price) || 0) !== 0);
      return [...kept, ...added];
    });
    setDirty(true);
  };
  // Arriving from an expense ("Create invoice") adds that expense's lines once.
  const chargeFromParam = useRef(false);
  useEffect(() => {
    const exp = preselectParams.get('charge_expense');
    if (!isNew || !exp || chargeFromParam.current || chargeable.length === 0) return;
    chargeFromParam.current = true;
    addCharges(chargeable.filter(c => c.expense_id === exp));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chargeable]);

  // Phase 21 — pre-fill the pristine opening line on a NEW invoice with the
  // company's standard rate once tax rates + country resolve. Touches only the
  // untouched starter line (no product, no edits), runs once, and never clobbers
  // a cloned/loaded line or a rate the user has already chosen.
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
  const scannedPack = useRef<ProductUnitRow | null>(null);
  const changePack = (line: LineRow, pack: ProductUnitRow | null) => {
    const price = Number(products.find(p => p.id === line.product_id)?.selling_price ?? 0);
    updateLine(line._key, { ...linePackFrom(pack), unit_price: String(pack ? packPrice(pack, price) : price) });
  };
  // What this posted invoice already took, so editing it does not look like a shortage.
  const alreadyOut = (pid: string) => (existing?.status === 'confirmed'
    ? existingItems.filter(i => i.product_id === pid).reduce((n, i) => n + Number(i.base_quantity ?? i.quantity), 0) : 0);
  const packLines = !packs.on ? [] : lines.flatMap(l => {
    const product = products.find(p => p.id === l.product_id);
    const net = (parseFloat(l.unit_price) || 0) * (1 - (parseFloat(l.discount_percent) || 0) / 100);
    return packInput({ ...l, quantity: parseFloat(l.quantity) || 0, net_price: net }, product, packs,
      product ? stockMap[product.id] : null, product ? alreadyOut(product.id) : null) ?? [];
  });

  const handleProductChange = (key: string, productId: string, pack: ProductUnitRow | null = null, created?: ProductRow) => {
    const product = created ?? products.find(p => p.id === productId);
    if (product) {
      // Auto-fill tax rate from product's tax_category → matching tax rate.
      const matchedRate = taxRates.find(r => r.is_active && r.tax_type === product.tax_category);
      updateLine(key, {
        ...linePackFrom(pack),
        product_id:  productId,
        description: product.name,
        unit_price:  String(pack ? packPrice(pack, Number(product.selling_price ?? 0)) : product.selling_price ?? 0),
        tax_rate:    String(matchedRate?.rate ?? 0),
      });
    } else {
      updateLine(key, { ...NO_PACK, product_id: null, description: '' });
    }
  };

  // ── Build items payload ──────────────────────────────────────────────────
  function buildItems(): InvoiceItemInsert[] {
    return lines.map((l, i) => ({
      invoice_id:       '', // filled by adapter
      product_id:       l.product_id,
      description:      l.description || null,
      description_ar:   null,
      quantity:         parseFloat(l.quantity) || 0,
      unit_id:          null,
      unit_price:       parseFloat(l.unit_price) || 0,
      discount_percent: parseFloat(l.discount_percent) || 0,
      discount_amount:  l.discount_amount,
      tax_category:     'standard',
      tax_rate:         parseFloat(l.tax_rate) || null,
      tax_amount:       l.tax_amount,
      line_subtotal:    l.line_subtotal,
      line_total:       l.line_total,
      sort_order:       i,
      cost_at_sale:     null,
      serial_id:        null,
      ...packColumn(l),
      // Sent only when set, so a database without phase204 is never asked for the column.
      ...(l.source_expense_item_id ? { source_expense_item_id: l.source_expense_item_id } : {}),
    }));
  }

  // ── Mutations ────────────────────────────────────────────────────────────
  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      if (!header.contact_id) throw new Error(t('sales.error_contact_required'));
      if (!header.salesperson_id) throw new Error(emptyField('salesperson_id'));
      if (lines.length === 0) throw new Error(t('sales.error_no_lines'));
      // Auto-resolve warehouse: use the one in header, fall back to first available.
      const resolvedWarehouseId = header.warehouse_id || (warehouses[0]?.id ?? null);
      if (lines.some(l => l.product_id) && !resolvedWarehouseId)
        throw new Error(t('plainErr.no_warehouse'));

      const row = {
        company_id:      company_id!,
        invoice_number:  isNew ? await getAdapter().invoices.getNextNumber(company_id!) : existing!.invoice_number,
        contact_id:      header.contact_id,
        salesperson_id:  header.salesperson_id,
        project_id:      header.project_id || null,
        warehouse_id:    resolvedWarehouseId,
        date:            header.date,
        due_date:        header.due_date || null,
        reference:       header.reference || null,
        price_level_id:  null,
        currency:        header.currency,
        exchange_rate:   1,
        prices_inclusive: pricesInclusive,
        // Phase 58 (AC-4A) — e-invoice classification metadata (inert to the GL;
        // no posting RPC reads these). Place of supply defaults from the customer.
        is_export:       header.is_export,
        place_of_supply_code: selectedCustomer?.place_of_supply_code ?? null,
        transaction_flags: header.transaction_flags,   // phase172
        subtotal:        +subtotal.toFixed(moneyDp()),
        discount_amount: +discountTotal.toFixed(moneyDp()),
        tax_amount:      +taxTotal.toFixed(moneyDp()),
        // Omit when zero so saves keep working until the phase46 migration
        // adds the column.
        ...(roundOff !== 0 ? { round_off_amount: +roundOff.toFixed(moneyDp()) } : {}),
        total_amount:    +roundedTotal.toFixed(moneyDp()),
        status:          'draft' as const,
        // A draft saved again keeps the quote or order it came from.
        source_quote_id: existing?.source_quote_id ?? null,
        source_order_id: existing?.source_order_id ?? fromOrder,
        sale_channel:    'standard' as const,
        terms:           null,
        terms_ar:        null,
        notes:           header.notes || null,
        void_reason:     null,
        voided_at:       null,
        voided_by:       null,
      };

      // Save = persist the draft then immediately post it (single-step). Failed
      // post leaves a saved draft; a new invoice routes to its record so a
      // retry updates+posts instead of duplicating.
      let invId: string;
      if (isNew) {
        const created = await getAdapter().invoices.create(row, buildItems());
        invId = created.id;
      } else {
        await getAdapter().invoices.update(id!, { ...row, updated_at: existing?.updated_at } as typeof row, buildItems());
        invId = id!;
      }
      await recordPackAcceptance('invoice', invId, packLines);
      // phase146 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(roundedTotal)) return { invId, submit: true };
      try {
        await getAdapter().invoices.confirm(invId);
      } catch (e) {
        if (isNew) navigate(`/sales/invoices/${invId}`);
        throw e;
      }
      return { invId, submit: false };
    },
    onSuccess: async ({ invId, submit }) => {
      setDirty(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['invoices', company_id] });
      if (submit) {
        qc.invalidateQueries({ queryKey: ['invoice', invId] });
        qc.invalidateQueries({ queryKey: ['invoice_items', invId] });
        const toRecord = () => { setEditMode(false); navigate(`/sales/invoices/${invId}`); };
        gate.open({ docId: invId, onSent: toRecord, onClosed: toRecord });
        return;
      }
      if (!isNew) {
        qc.invalidateQueries({ queryKey: ['invoice', id] });
        qc.invalidateQueries({ queryKey: ['invoice_items', id] });
        setEditMode(false);
      }
      // After editing an existing invoice, drop back into its read-only view
      // (the split workspace). A brand-new invoice goes to the list.
      navigate(isNew ? '/sales/invoices' : `/sales/invoices/${id}`);
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: () => getAdapter().invoices.void(id!, voidReason || undefined),
    onSuccess: async () => {
      setVoidModal(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['invoices', company_id] });
      qc.invalidateQueries({ queryKey: ['invoice', id] });
    },
    onError: (e: Error) => { setVoidModal(false); setError(e.message); },
  });

  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: () => getAdapter().invoices.deleteDraft(id!),
    onSuccess: async () => {
      setDeleteModal(false);
      qc.invalidateQueries({ queryKey: ['invoices', company_id] });
      navigate('/sales/invoices');
    },
    onError: (e: Error) => { setDeleteModal(false); setError(e.message); },
  });

  const editRepostMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      if (!header.salesperson_id) throw new Error(emptyField('salesperson_id'));
      const resolvedWarehouseId = header.warehouse_id || (warehouses[0]?.id ?? null);
      const row = {
        company_id:      company_id!,
        invoice_number:  existing!.invoice_number,
        contact_id:      header.contact_id,
        salesperson_id:  header.salesperson_id,
        project_id:      header.project_id || null,
        warehouse_id:    resolvedWarehouseId,
        date:            header.date,
        due_date:        header.due_date || null,
        reference:       header.reference || null,
        price_level_id:  null,
        currency:        header.currency,
        exchange_rate:   1,
        prices_inclusive: pricesInclusive,
        // Phase 58 (AC-4A) — e-invoice classification metadata (inert to the GL).
        is_export:       header.is_export,
        place_of_supply_code: selectedCustomer?.place_of_supply_code ?? null,
        subtotal:        +subtotal.toFixed(moneyDp()),
        discount_amount: +discountTotal.toFixed(moneyDp()),
        tax_amount:      +taxTotal.toFixed(moneyDp()),
        // Omit when zero so saves keep working until the phase46 migration
        // adds the column.
        // Always sent on an edit: a round-off removed must reach the server.
        round_off_amount: +roundOff.toFixed(moneyDp()),
        total_amount:    +roundedTotal.toFixed(moneyDp()),
        status:          'confirmed' as const,
        source_quote_id: existing!.source_quote_id,
        source_order_id: existing!.source_order_id,
        sale_channel:    existing!.sale_channel,
        terms:           existing!.terms ?? null,
        terms_ar:        existing!.terms_ar ?? null,
        notes:           header.notes || null,
        void_reason:     null,
        voided_at:       null,
        voided_by:       null,
      };
      // phase159 — header, lines and re-post in one step: all or nothing.
      await getAdapter().invoices.saveEdit(id!, row, buildItems());
      // phase172 — the flags never touch the books, so they are saved on their
      // own instead of widening the posting function's column list.
      if (header.transaction_flags !== normaliseFlags(existing!.transaction_flags)) {
        await getAdapter().invoices.setTransactionFlags(id!, header.transaction_flags);
      }
      await recordPackAcceptance('invoice', id!, packLines);
    },
    onSuccess: async () => {
      setEditMode(false);
      setDirty(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['invoices', company_id] });
      qc.invalidateQueries({ queryKey: ['invoice', id] });
      qc.invalidateQueries({ queryKey: ['invoice_items', id] });
      // Return to the read-only view after a reverse-&-repost edit.
      navigate(`/sales/invoices/${id}`);
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // ── Status & mode ────────────────────────────────────────────────────────
  const status = existing?.status ?? 'draft';
  // phase146 — approvals: Save submits instead of confirming when a rule applies.
  const gate = useApprovalGate('invoice');
  const appr = useDocApproval('invoice', isNew ? null : id);
  // phase173 — a sent e-invoice locks the invoice (the database refuses edits
  // and voids too); the correction is a credit note.
  const einvoiceSent = useEInvoiceSent('invoice', isNew ? null : id);
  const approvalLocked = (appr.approved && !appr.isAdmin) || einvoiceSent;
  useEffect(() => { if (einvoiceSent && editMode) setEditMode(false); }, [einvoiceSent, editMode]);
  const refreshInvoice = () => {
    void invalidateBooks();
    qc.invalidateQueries({ queryKey: ['invoices', company_id] });
    qc.invalidateQueries({ queryKey: ['invoice', id] });
  };
  const canEdit = (isNew || status === 'draft' || editMode) && !appr.pending;
  const isConfirmed = status === 'confirmed';
  const isVoid = status === 'void';

  // Every save goes through the pack warning (phase155); without pack lines it
  // saves at once, as before. A missing customer is reported first.
  const askSave = () => {
    setError(null);
    if (!header.contact_id || !header.salesperson_id) { saveMutation.mutate(); return; }
    packGate.ask(packLines, () => saveMutation.mutate());
  };
  const askRepost = () => { setError(null); packGate.ask(packLines, () => editRepostMutation.mutate()); };

  // Global keyboard actions (Phase 1) — Ctrl+S / Ctrl+Enter save, Ctrl+P print.
  useShortcutAction('save', () => { if (editMode && isConfirmed) askRepost(); else askSave(); }, canEdit && !packGate.loading && !saveMutation.isPending && !editRepostMutation.isPending);
  useShortcutAction('print', () => window.print(), !!existing?.id);

  // ── Contact / warehouse options ──────────────────────────────────────────
  // SearchableSelect owns its own placeholder, so option lists don't include
  // an empty entry. Plain <Select> elsewhere still needs one.
  // contactOpts removed — customer picker now uses ContactPicker (D3).
  const warehouseOpts = [
    { value: '', label: t('sales.select_warehouse') },
    ...warehouses.map(w => ({ value: w.id, label: w.name })),
  ];
  // productOpts removed — product picker now uses SmartEntitySearch (D2).
  // Keeping the products list for resolveById fallback in the picker.
  // Use r.id as React key (UUID, always unique) so duplicate rates like
  // Zero-rated 0% and Exempt 0% don't cause "duplicate key" console warnings.
  // "No tax" uses value='' (empty) to avoid colliding with a 0% rate option.
  const taxOpts: { key: string; value: string; label: string }[] = [
    { key: '__none__', value: '', label: t('sales.no_tax') },
    ...taxRates.map(r => ({ key: r.id, value: String(r.rate), label: `${r.name} (${r.rate}%)` })),
  ];

  // ── Render ───────────────────────────────────────────────────────────────
  // Status pill — the shared, translated badge.
  const statusPill = (st: string) => <StatusBadge status={st} />;

  // Void + Delete confirmation modals — rendered in BOTH the view template
  // and the editor form, so the user can remove a wrong invoice from either
  // place (not only after entering edit mode).
  const dangerModals = (
    <>
      <Modal size="dialog" open={voidModal} onClose={() => setVoidModal(false)} title={t('sales.void_invoice')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="text-sm text-ink-secondary">{t('sales.void_confirm_text')}</p>
          <Input label={t('sales.void_reason')} value={voidReason} onChange={e => setVoidReason(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setVoidModal(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" size="sm" onClick={() => voidMutation.mutate()} disabled={voidMutation.isPending}>
              {voidMutation.isPending ? '…' : t('sales.void_invoice')}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal size="dialog" open={deleteModal} onClose={() => setDeleteModal(false)} title={t('sales.delete_invoice')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="text-sm text-ink-secondary">{t('sales.delete_confirm_text')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDeleteModal(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" size="sm" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? '…' : t('common.delete')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );

  // Phase 14.03 — view-mode renderer (Signature template). Active only on
  // saved invoices where viewMode hasn't been toggled off.
  // Drafts open in the editable form (single Save posts them); only posted
  // documents show the read-only template view.
  // Verified payments / refunds / bank-cash lines for the Payment details section.
  const docPayments = useDocumentPayments('invoice', existing?.id, !!existing && existing.status !== 'draft');
  const zatcaRecord = useZatcaRecord('invoice', existing?.id, companyRow?.country_code === 'SA' && !!existing && existing.status !== 'draft');
  if (viewMode && !isNew && existing && existing.status !== 'draft') {
    const docInput: Parameters<typeof invoiceToDocumentData>[0] = {
      invoice: existing,
      items: (existingItems as InvoiceItemInsert[] as unknown as Parameters<typeof invoiceToDocumentData>[0]['items']),
      contact: contacts.find(c => c.id === existing.contact_id) ?? null,
      company: companyRow ?? null,
      products,
      warehouseName: warehouses.find(w => w.id === existing.warehouse_id)?.name ?? null,
      salespersonName: salespeople.find(p => p.id === existing.salesperson_id)?.name ?? null,
      paidAmount: appliedMap[existing.id] ?? 0,
      zatca: zatcaRecord,
    };
    const doc = withPaymentDetails(invoiceToDocumentData(docInput), 'invoice', docPayments);
    const settled = isSettled(Number(existing.total_amount ?? 0), appliedMap[existing.id] ?? 0);
    // An invoice made from an order has its delivery notes on that order.
    const delivery = isConfirmed && !existing.source_order_id ? deliveryFromInvoice(docInput) : null;
    const asDelivery = deliveryFor === existing.id && !!delivery;
    return (
      // Ocean Teal (UI v1.1): look only — same actions, e-invoice panel and
      // printed template as before.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="invoice-view-ocean">
        {/* Top action bar (hidden when printing) */}
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/sales/invoices" label={t('sales.invoices_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existing.invoice_number}</bdi>
            {statusPill(status)}
          </div>
          <div className="sb-doc-bar-actions">
            {/* Edit opens the full-page editor (/edit) — the read-only view
                stays in the split workspace; save returns here. */}
            {canEdit && (
              <Button size="sm" onClick={() => navigate(`/sales/invoices/${existing.id}/edit`)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {isConfirmed && !editMode && !approvalLocked && (
              <Button
                variant="ghost" size="sm"
                onClick={() => navigate(`/sales/invoices/${existing.id}/edit`)}
              >{t('sales.edit_invoice') || 'Edit invoice'}</Button>
            )}
            <Button
              variant="ghost" size="sm"
              onClick={() => {
                const cloneLines = (existingItems as InvoiceItemInsert[]).map((it) => ({
                  product_id:       it.product_id ?? null,
                  description:      it.description ?? '',
                  quantity:         String(it.quantity ?? 0),
                  unit_price:       String(it.unit_price ?? 0),
                  discount_percent: String(it.discount_percent ?? 0),
                  tax_rate:         String(it.tax_rate ?? 0),
                  ...linePackOf(it),
                }));
                navigate('/sales/invoices/new', {
                  state: { cloneFrom: {
                    header: {
                      contact_id:     existing.contact_id,
                      salesperson_id: existing.salesperson_id ?? '',
                      project_id: (existing as { project_id?: string | null }).project_id ?? '',
                      warehouse_id:   existing.warehouse_id ?? '',
                      reference:      existing.reference ?? '',
                      notes:          existing.notes ?? '',
                      currency:       existing.currency,
                    },
                    prices_inclusive: existing.prices_inclusive ?? false,
                    lines: cloneLines,
                  } },
                });
              }}
            ><Copy size={15} aria-hidden="true" /> {t('common.duplicate')}</Button>
            {/* Money already on account is money you can settle this with.
                It renders itself away when the customer has no advance or
                this invoice is already paid. */}
            {isConfirmed && (
              <ApplyAdvanceButton
                side="customer"
                docId={existing.id}
                contactId={existing.contact_id}
                outstanding={Number(existing.total_amount ?? 0) - (appliedMap[existing.id] ?? 0)}
              />
            )}
            {isConfirmed && !appliedLoading && !settled && (
              <Button size="sm" onClick={() => navigate(`/sales/payments/new?contact=${existing.contact_id}`)}>
                <Banknote size={15} aria-hidden="true" /> {t('sales.receive_payment') || 'Record Receipt'}
              </Button>
            )}
            {delivery && (
              <Button variant="ghost" size="sm" aria-pressed={asDelivery} onClick={() => setDeliveryFor(asDelivery ? null : existing.id)}>
                {asDelivery ? <FileText size={15} aria-hidden="true" /> : <Truck size={15} aria-hidden="true" />}
                {' '}{t(asDelivery ? 'sales.show_invoice' : 'sales.delivery_note')}
              </Button>
            )}
            {isConfirmed && existing.source_order_id && (
              <Button variant="ghost" size="sm" onClick={() => navigate(`/sales/orders/${existing.source_order_id}`)}>
                <Truck size={15} aria-hidden="true" /> {t('sales.order_deliveries')}
              </Button>
            )}
            {existing?.id && (
              <Button variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
            {isConfirmed && (
              <EmailDocument
                kind="invoice" contact_id={existing.contact_id} pdf_url={`/print/invoice/${existing.id}`}
                values={{
                  number: existing.invoice_number,
                  total: `${existing.currency} ${fmt(Number(existing.total_amount))}`,
                  due: `${existing.currency} ${fmt(Math.max(0, Number(existing.total_amount) - (appliedMap[existing.id] ?? 0)))}`,
                  date: formatDate(existing.due_date ?? existing.date),
                }}
              />
            )}
            {/* Remove a wrong invoice straight from the view page:
                 draft → Delete (hard), confirmed → Void (reverses GL). */}
            {status === 'draft' && (
              <Button variant="danger" size="sm" onClick={() => setDeleteModal(true)}>
                {t('common.delete')}
              </Button>
            )}
            {isConfirmed && !approvalLocked && (
              <Button variant="danger" size="sm" onClick={() => setVoidModal(true)}>
                {t('sales.void_invoice')}
              </Button>
            )}
          </div>
        </div>
        {/* phase205–211 — a refused void/reopen says why, here in the view. */}
        {error && <p data-print-hide className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <ApprovalPanel docType="invoice" docId={existing.id} isDraft={existing.status === 'draft'} onChanged={refreshInvoice} />

        {/* Phase 59 (AC-4D) — e-invoice status panel (screen only, never printed) */}
        {isConfirmed && (
          <div data-print-hide>
            <EInvoicePanel
              invoice={existing}
              customer={contacts.find(c => c.id === existing.contact_id) ?? null}
              products={products}
            />
            {/* phase202 — India e-way bill (goods only; hidden elsewhere) */}
            <EwayBillPanel
              invoice={existing}
              customer={contacts.find(c => c.id === existing.contact_id) ?? null}
              products={products}
            />
          </div>
        )}

        {/* The A4 document, floating on the canvas */}
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={asDelivery ? delivery : doc} template={asDelivery ? deliveryTemplate : printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="invoice" id={existing.id} />
        {dangerModals}
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, lines, calculations,
    // save / confirm / edit-repost / void / delete and previews as before.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="invoice-edit-ocean">
      {/* Header row */}
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/sales/invoices" label={t('sales.invoices_title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('sales.new_invoice')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.invoice_number ?? '…'}</bdi>}
          {!isNew && statusPill(status)}
        </div>
        <div className="sb-doc-bar-actions">
          {/* Back to the read-only view (the split workspace) for saved
               invoices. Hidden on brand-new ones (nothing saved to view). */}
          {!isNew && existing && existing.status !== 'draft' && (
            <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate(`/sales/invoices/${existing.id}`); }}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {/* ── New invoice (never saved yet) ── */}
          {isNew && (
            <>
              <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/sales/invoices'); }}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" onClick={askSave} disabled={packGate.loading || saveMutation.isPending || appr.pending} disabledReason={appr.pending ? t('uiState.locked_approval') : undefined}>
                {saveMutation.isPending ? t('common.saving') : gate.needs(roundedTotal) ? t('apprOcean.save_submit') : t('common.save')}
              </Button>
            </>
          )}
          {/* ── Existing DRAFT (view or edit mode) — single Save posts it ── */}
          {!isNew && status === 'draft' && (
            <>
              <Button variant="ghost" size="sm" onClick={() => { if (editMode) { setEditMode(false); setError(null); } else if (confirmLeave()) navigate('/sales/invoices'); }}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" onClick={askSave} disabled={packGate.loading || saveMutation.isPending || appr.pending} disabledReason={appr.pending ? t('uiState.locked_approval') : undefined}>
                {saveMutation.isPending ? t('common.saving') : gate.needs(roundedTotal) ? t('apprOcean.save_submit') : t('common.save')}
              </Button>
              {!editMode && (
                <Button variant="danger" size="sm" onClick={() => setDeleteModal(true)}>
                  {t('common.delete')}
                </Button>
              )}
            </>
          )}
          {/* Print (any non-new invoice) */}
          {!isNew && existing?.id && (
            <Button variant="ghost" size="sm" onClick={() => window.open(`/print/invoice/${existing.id}`, '_blank')}>
              <Printer size={15} aria-hidden="true" /> {t('print.print')}
            </Button>
          )}
          {/* Edit & Void (confirmed only) */}
          {isConfirmed && !editMode && !approvalLocked && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setEditMode(true)}>
                {t('sales.edit_invoice')}
              </Button>
              <Button variant="danger" size="sm" onClick={() => setVoidModal(true)}>
                {t('sales.void_invoice')}
              </Button>
            </>
          )}
          {/* Edit-mode save (confirmed invoice). One button, labelled "Save".
               Internally calls edit_invoice RPC which atomically reverses the
               old JE and posts a new one — so the user just sees "save the
               change", which is what they expect. */}
          {editMode && isConfirmed && (
            <>
              <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate(`/sales/invoices/${id}`); }}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" onClick={askRepost} disabled={packGate.loading || editRepostMutation.isPending}>
                {editRepostMutation.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </>
          )}
        </div>
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {!isNew && id && <ApprovalPanel docType="invoice" docId={id} isDraft={status === 'draft'} onChanged={refreshInvoice} packLines={packLines} />}
      {gate.modal}
      {packGate.modal}

      {/* Customer Insight Panel — appears once a customer is picked.
           Shows outstanding, overdue, credit limit, last payment in a
           compact horizontal card so the salesperson has full context
           while writing the invoice. */}
      {selectedCustomer && (
        <div className="sb-card sb-doc-insight">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div>
              <p className="sb-info-label">{t('invOcean.outstanding')}</p>
              <p className={`mt-0.5 text-lg font-mono font-semibold ${currentOutstanding > 0 ? 'text-amber-700' : 'text-ink-primary'}`}>
                {ccyLabel(header.currency)} {fmt(currentOutstanding)}
              </p>
              <p className="text-xs text-ink-tertiary mt-0.5">
                {t('invOcean.open_invoices', { count: openCustomerInvoices.filter(inv => inv.id !== id).length })}
              </p>
            </div>
            <div>
              <p className="sb-info-label">{t('invOcean.overdue')}</p>
              <p className={`mt-0.5 text-lg font-mono font-semibold ${overdueInvoices.length > 0 ? 'text-red-600' : 'text-ink-primary'}`}>
                {overdueInvoices.length}
              </p>
              <p className="text-xs text-ink-tertiary mt-0.5">
                {overdueInvoices.length > 0
                  ? t('invOcean.past_due', { amount: fmt(overdueInvoices.reduce((s, inv) => s + Number(inv.outstanding ?? 0), 0)) })
                  : t('invOcean.no_overdue')}
              </p>
            </div>
            <div>
              <p className="sb-info-label">{t('invOcean.credit_limit')}</p>
              <p className="mt-0.5 text-lg font-mono font-semibold text-ink-primary">
                {creditLimit > 0 ? `${ccyLabel(header.currency)} ${fmt(creditLimit)}` : '—'}
              </p>
              <p className="text-xs text-ink-tertiary mt-0.5">
                {creditLimit > 0 ? t('invOcean.available', { amount: fmt(Math.max(0, creditLimit - creditCheck.owed)) }) : t('invOcean.no_limit')}
              </p>
            </div>
            <div>
              <p className="sb-info-label">{t('invOcean.last_payment')}</p>
              {lastPayment ? (
                <>
                  <p className="mt-0.5 text-lg font-mono font-semibold text-ink-primary">
                    {ccyLabel(header.currency)} {fmt(Number(lastPayment.amount))}
                  </p>
                  <p className="text-xs text-ink-tertiary mt-0.5">{lastPayment.date as string}</p>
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

      {/* Credit-limit warning — non-blocking. Shows when projected
           outstanding (existing open invoices + this invoice's total)
           exceeds the customer's credit_limit. credit_limit = 0 means
           "no limit set" and is intentionally not enforced. */}
      {selectedCustomer && (
        <CreditLimitBanner check={creditCheck} name={selectedCustomer.name} currency={header.currency} adding={roundedTotal} document="invoice" />
      )}

      {/* Invoice Header */}
      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('sales.invoice_details')}</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <label className="mb-1 block text-sm font-medium text-ink-primary">
              {t('sales.customer')} <span className="text-danger-500">*</span>
            </label>
            <ContactPicker
              type="customer"
              value={header.contact_id}
              disabled={!canEdit || isVoid}
              onChange={(id) => {
                // phase172 — a free-zone customer pre-ticks the free zone flag.
                const c = contacts.find(cc => cc.id === id);
                setHeader(h => ({
                  ...h, contact_id: id ?? '',
                  transaction_flags: setFlag(h.transaction_flags, 'free_zone', !!c?.is_free_zone),
                }));
                setDirty(true);
              }}
              placeholder={t('sales.select_contact')}
              panelWidth={380}
            />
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
              disabled={!canEdit || isVoid}
              onChange={(v) => { setHeader(h => ({ ...h, salesperson_id: v })); setDirty(true); }}
              placeholder={salespeople.length === 0 ? t('invOcean.no_salespeople') : t('invOcean.select_salesperson')}
              panelWidth={280}
            />
          </div>
          {/* Renders nothing unless the tenant has the Projects module on. */}
          <ProjectPicker
            value={header.project_id}
            disabled={!canEdit || isVoid}
            onChange={(v) => setHeader(h => ({ ...h, project_id: v }))}
          />
          <Input
            label={t('sales.date')}
            type="date"
            required
            value={header.date}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, date: e.target.value }))}
          />
          <Input
            label={t('sales.due_date')}
            type="date"
            value={header.due_date}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, due_date: e.target.value }))}
          />
          <Select
            label={t('sales.warehouse')}
            options={warehouseOpts}
            value={header.warehouse_id}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, warehouse_id: e.target.value }))}
            error={canEdit && lines.some(l => l.product_id) && !header.warehouse_id ? t('invOcean.wh_required') : undefined}
          />
          <Input
            label={t('sales.reference')}
            value={header.reference}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, reference: e.target.value }))}
          />
          {/* C2 — document currency locked to the company base currency; the
              posting engine does not yet convert (see docs/MULTICURRENCY_AUDIT.md). */}
          <Input
            label={t('sales.currency')}
            value={header.currency}
            disabled
          />
        </div>
        <div className="mt-3">
          <Input
            label={t('sales.notes')}
            value={header.notes}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, notes: e.target.value }))}
          />
        </div>
        {/* Phase 58 (AC-4A) — export supply marker (e-invoice metadata).
            "Zero-rated" means nothing without VAT (Kuwait, Qatar): hidden
            there unless an older invoice already has it ticked. */}
        {(showTax || header.is_export) && <div className="mt-3">
          <label className="inline-flex items-center gap-2 text-sm text-ink-secondary" style={{ cursor: canEdit && !isVoid ? 'pointer' : 'default' }}>
            <input
              type="checkbox"
              checked={header.is_export}
              disabled={!canEdit || isVoid}
              onChange={e => { setHeader(h => ({ ...h, is_export: e.target.checked })); setDirty(true); }}
            />
            {t('sales.is_export')}
          </label>
        </div>}
        {/* phase172 — UAE e-invoice transaction type (PINT AE BTAE-02). */}
        {companyCountry === 'AE' && (
          <details className="mt-3 text-sm" open={header.transaction_flags !== EMPTY_FLAGS}>
            <summary className="cursor-pointer text-ink-secondary">{t('uaeEinv.tx_title')}</summary>
            <p className="mt-1 text-xs text-ink-tertiary">{t('uaeEinv.tx_hint')}</p>
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {TRANSACTION_FLAGS.filter(f => f !== 'export').map(f => (
                <label key={f} className="inline-flex items-center gap-2 text-ink-secondary" style={{ cursor: canEdit && !isVoid ? 'pointer' : 'default' }}>
                  <input
                    type="checkbox"
                    checked={hasFlag(header.transaction_flags, f)}
                    disabled={!canEdit || isVoid}
                    onChange={e => { setHeader(h => ({ ...h, transaction_flags: setFlag(h.transaction_flags, f, e.target.checked) })); setDirty(true); }}
                  />
                  {t(`uaeEinv.flags.${f}`)}
                </label>
              ))}
            </div>
          </details>
        )}
      </div>

      {/* Phase 58 (AC-4A) — non-blocking e-invoice readiness hint. Never gates save. */}
      {canEdit && !isVoid && einvoiceHint && !einvoiceHint.ready && einvoiceHint.missing.length > 0 && (
        <div className="rounded-card border border-warning-500/40 bg-warning-50 px-4 py-3 text-sm text-warning-600">
          <p className="mb-1 font-medium">{t('sales.einvoice_incomplete')}</p>
          <ul className="list-inside list-disc text-xs text-warning-600/90">
            {einvoiceHint.missing.map((m, i) => <li key={i}>{t(m.key, m.params)}</li>)}
          </ul>
        </div>
      )}

      {/* Line Items + Sticky Sidebar */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('sales.line_items')}</h2>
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
                  boxShadow: '0 1px 3px rgba(0,0,0,.2)',
                }} />
              </div>
            </label>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-xs" style={{ minWidth: packs.on ? '976px' : '900px' }}>
            <thead>
              <tr className="border-b border-border-subtle bg-surface-muted text-ink-tertiary">
                <th className="px-3 py-2 text-start font-medium" style={{ minWidth: '200px' }}>{t('sales.product')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: packs.on ? '148px' : '104px' }}>{t('sales.qty')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.unit_price')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '84px' }}>{t('sales.disc_pct')}</th>
                {showTax && <th className="px-3 py-2 text-end font-medium" style={{ width: '100px' }}>{t('sales.tax')}</th>}
                <th className="px-3 py-2 text-end font-medium" style={{ width: '76px' }} title={t('invOcean.stock_title')}>{t('invOcean.stock')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '76px' }} title={t('invOcean.margin_title')}>{t('invOcean.margin')}</th>
                <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.line_total')}</th>
                {canEdit && !isVoid && <th style={{ width: '36px' }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map(line => (
                <tr key={line._key} className="border-b border-border-subtle last:border-0">
                  <td className="px-3 py-1.5 align-top">
                    {/* SmartEntitySearch — Phase 12.18.
                         Server-side trigram search + rich-list dropdown.
                         Falls back to the cached `products` list to resolve
                         the currently-selected row by id. */}
                    <SmartEntitySearch<ProductSearchRow>
                      value={line.product_id}
                      disabled={!canEdit || isVoid}
                      placeholder={t('sales.select_product')}
                      panelWidth={520}
                      recentKey={company_id ? `recent_products::${company_id}` : undefined}
                      search={async (q) => {
                        // phase155 — a pack's own barcode picks the product in that pack.
                        const pack = packs.byBarcode(q);
                        const p = pack?.for_sales ? products.find(x => x.id === pack.product_id) : undefined;
                        scannedPack.current = p ? pack! : null;
                        if (p) return [productRow(p, 3)];
                        return getAdapter().products.smartSearch({
                          company_id: company_id!, q, limit: 20,
                        });
                      }}
                      // Barcode auto-pick: if a query of ≥6 chars returns
                      // exactly one row with match_rank ≥ 2 (set by RPC on
                      // exact barcode hit), pick it instantly and close.
                      // Lets the user scan a barcode → line auto-fills.
                      autoPickOnExact={{
                        rankAtLeast: 2,
                        minQueryLen: 6,
                        getRank: (row) => row.match_rank,
                      }}
                      resolveById={async (pid) => {
                        // Try cached list first (cheap), fallback to fetch.
                        const fromList = products.find(p => p.id === pid);
                        if (fromList) return productRow(fromList, 0);
                        return null;
                      }}
                      onChange={(id) => {
                        if (!id) return;
                        const pack = scannedPack.current;
                        scannedPack.current = null;
                        handleProductChange(line._key, id, pack?.product_id === id ? pack : null);
                      }}
                      getDisplayLabel={(row) => `${row.sku}  ${row.name}`}
                      getKey={(row) => row.id}
                      emptyState={(query) => (
                        <AddNewButton
                          noun="product"
                          query={query}
                          onClick={(q) => {
                            setProductQcLineKey(line._key);
                            setProductQcSeed(q);
                            setProductQcOpen(true);
                          }}
                        />
                      )}
                      renderRow={(row, { highlighted, query }) => {
                        const s = stockMap[row.id];
                        const qty = s?.qty ?? 0;
                        const mac = s?.mac ?? 0;
                        // When the row is highlighted (selected nav state),
                        // background is solid brand-500 — switch all text
                        // tones to white-ish for contrast.
                        const titleCls    = highlighted ? 'text-white' : 'text-ink-primary';
                        const subCls      = highlighted ? 'text-white/80' : 'text-ink-tertiary';
                        const stockLabelCls = highlighted ? 'text-white/80' : 'text-ink-tertiary';
                        const stockNumCls = highlighted
                          ? 'text-white font-semibold'
                          : qty <= 0
                            ? 'text-red-600 font-semibold'
                            : qty < 5
                              ? 'text-amber-700 font-semibold'
                              : 'text-emerald-700 font-semibold';
                        return (
                          <div className="flex items-start justify-between gap-3">
                            {/* LEFT: name + sub-line */}
                            <div className="min-w-0 flex-1">
                              <div className={`text-sm font-medium truncate ${titleCls}`}>
                                {highlightMatch(row.name, query)}
                              </div>
                              <div className={`mt-0.5 text-[11px] truncate ${subCls}`}>
                                {t('invOcean.sku')} <span className="font-mono">{highlightMatch(row.sku, query)}</span>
                                {row.brand_name && <> · {row.brand_name}</>}
                                {autoParts && row.oe_number && <> · OEM {highlightMatch(row.oe_number, query)}</>}
                                {mac > 0 && <> · {t('invOcean.rate')} {row.unit_code ? `${row.unit_code} ` : ''}{Number(row.selling_price ?? 0).toFixed(moneyDp())}</>}
                              </div>
                            </div>
                            {/* RIGHT: stock-on-hand label + value */}
                            <div className="flex-none text-end">
                              <div className={`text-[10px] ${stockLabelCls}`}>
                                {t('invOcean.stock_on_hand')}
                              </div>
                              <div className={`text-sm ${stockNumCls}`}>
                                {fmtQty2(qty)} {row.unit_code ?? 'pcs'}
                              </div>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <input
                      className="mt-1 w-full rounded border border-transparent bg-transparent px-2 py-0.5 text-[11px] text-ink-tertiary placeholder:text-ink-tertiary hover:border-border-subtle focus:border-border-strong focus:bg-surface-subtle focus:text-ink-secondary disabled:opacity-60"
                      value={line.description}
                      disabled={!canEdit || isVoid}
                      placeholder={t('invOcean.description_optional', { label: t('sales.description') })}
                      onChange={e => updateLine(line._key, { description: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-1.5 align-top">
                    <input
                      type="number" min="0" step="any"
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end text-ink-primary disabled:opacity-60"
                      value={line.quantity}
                      disabled={!canEdit || isVoid}
                      onChange={e => updateLine(line._key, { quantity: e.target.value })}
                    />
                    {packs.on && (
                      <PackSelect packs={packs.forProduct(line.product_id, 'sales')} value={line.product_unit_id}
                        savedLabel={line.unit_label} savedFactor={line.unit_factor}
                        baseUnit={packs.unitCode(products.find(p => p.id === line.product_id)?.unit_id)}
                        quantity={parseFloat(line.quantity) || 0} disabled={!canEdit || isVoid}
                        onChange={(pack) => changePack(line, pack)} />
                    )}
                  </td>
                  <td className="px-3 py-1.5 align-top">
                    <input
                      type="number" min="0" step={moneyStep()}
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end text-ink-primary disabled:opacity-60"
                      value={line.unit_price}
                      disabled={!canEdit || isVoid}
                      onChange={e => updateLine(line._key, { unit_price: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-1.5 align-top">
                    <input
                      type="number" min="0" max="100" step="0.01"
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end text-ink-primary disabled:opacity-60"
                      value={line.discount_percent}
                      disabled={!canEdit || isVoid}
                      onChange={e => updateLine(line._key, { discount_percent: e.target.value })}
                    />
                  </td>
                  {showTax && (
                  <td className="px-3 py-1.5 align-top">
                    <select
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-ink-primary disabled:opacity-60"
                      value={line.tax_rate}
                      disabled={!canEdit || isVoid}
                      onChange={e => updateLine(line._key, { tax_rate: e.target.value })}
                    >
                      {taxOpts.map(o => <option key={o.key} value={o.value}>{o.label}</option>)}
                    </select>
                  </td>
                  )}
                  {(() => {
                    // Live stock + margin per line.
                    const pid = line.product_id ?? '';
                    const s = pid ? stockMap[pid] : undefined;
                    const stock = s?.qty ?? 0;
                    // In packs: the cost of one pack, and the base units that leave.
                    const mac   = (s?.mac ?? 0) * lineFactor(line);
                    const qty   = (parseFloat(line.quantity) || 0) * lineFactor(line);
                    const price = parseFloat(line.unit_price) || 0;
                    const disc  = parseFloat(line.discount_percent) || 0;
                    const netPrice = price * (1 - disc / 100);
                    const margin   = netPrice > 0 && mac > 0 ? ((netPrice - mac) / netPrice) * 100 : 0;
                    const projectedStock = stock - qty;
                    const held = reserved(pid);   // promised on other sales orders
                    const stockCls = !pid
                      ? 'text-ink-tertiary'
                      : projectedStock < 0
                        ? 'text-red-600 font-semibold'
                        : projectedStock <= 0.005
                          ? 'text-amber-700 font-semibold'
                          : 'text-ink-secondary';
                    const marginCls = !pid || mac <= 0
                      ? 'text-ink-tertiary'
                      : margin < 0
                        ? 'text-red-600 font-semibold'
                        : margin < 10
                          ? 'text-amber-700'
                          : 'text-emerald-700';
                    return (
                      <>
                        <td className={`px-3 py-1.5 align-top text-end font-mono ${stockCls}`} title={pid ? t('invOcean.stock_tip', { onhand: fmt(stock), after: fmt(projectedStock) }) : ''}>
                          {!pid ? '—' : projectedStock < 0 ? `${fmt(projectedStock)} ⚠` : fmt(stock)}
                          {held > 0 && <span className={`block font-sans text-[11px] font-normal ${projectedStock < held ? 'text-amber-700' : 'text-ink-tertiary'}`} data-testid="line-held">{t('orders.held_short', { qty: fmtQty(held) })}</span>}
                        </td>
                        <td className={`px-3 py-1.5 align-top text-end font-mono ${marginCls}`} title={pid && mac > 0 ? t('invOcean.margin_tip', { mac: fmt(mac), net: fmt(netPrice) }) : t('invOcean.no_cost')}>
                          {!pid || mac <= 0 ? '—' : `${margin.toFixed(1)}%`}
                        </td>
                      </>
                    );
                  })()}
                  <td className="px-3 py-1.5 align-top text-end font-mono text-ink-primary">
                    {fmt(line.line_total)}
                  </td>
                  {canEdit && !isVoid && (
                    <td className="px-3 py-1.5 align-top">
                      <button
                        type="button"
                        className="sb-doc-line-del"
                        disabled={lines.length === 1}
                        onClick={() => removeLine(line._key)}
                        aria-label={t('invOcean.remove_line')}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canEdit && !isVoid && (
          <div className="sb-doc-add-line">
            <button type="button" className="sb-row-link text-brand-600" onClick={addLine}>
              <Plus size={16} aria-hidden="true" /> {t('sales.add_line')}
            </button>
            {pendingCharges.length > 0 && (
              <button type="button" className="sb-row-link text-brand-600" data-testid="invoice-add-charges"
                onClick={() => addCharges(pendingCharges)}>
                <Plus size={16} aria-hidden="true" /> {t('sales.add_expense_charges', { count: pendingCharges.length })}
              </button>
            )}
          </div>
        )}

      </div>

      {/* Sticky financial summary sidebar.
           Lives in the right column of the grid; stays visible while the
           user scrolls long line lists. Highlights Grand Total and (for
           confirmed invoices) Balance Due. */}
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <div className="sb-card sb-doc-summary">
          <h3 className="sb-doc-card-title">{t('invOcean.summary')}</h3>
          <div className="sb-doc-summary-rows">
            <div className="flex justify-between text-ink-secondary">
              <span>{t('sales.subtotal')}</span>
              <span className="font-mono">{fmt(subtotal)}</span>
            </div>
            {discountTotal > 0 && (
              <div className="flex justify-between text-ink-secondary">
                <span>{t('sales.discount')}</span>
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
              <span className="flex items-center gap-2">
                {t('sales.round_off')}
                {roundOffOverride !== null && (
                  <button
                    type="button"
                    onClick={() => { setRoundOffOverride(null); setDirty(true); }}
                    title={t('invOcean.round_auto_title')}
                    className="rounded-full border border-border-subtle px-2 py-0.5 text-[10px] font-semibold text-brand-600 hover:bg-brand-50"
                  >
                    {t('sales.round_off_auto')}
                  </button>
                )}
              </span>
              <input
                type="number" step={moneyStep()} min="-1" max="1"
                value={roundOffOverride !== null ? roundOffOverride : String(roundOff)}
                onChange={e => { setRoundOffOverride(e.target.value); setDirty(true); }}
                title={t('invOcean.round_manual_title')}
                className="h-7 w-24 rounded border border-border-subtle px-2 text-end font-mono text-sm"
              />
            </div>
            <div className="sb-doc-grand">
              <span>{t('invOcean.grand_total')}</span>
              <bdi dir="ltr">{ccyLabel(header.currency)} {fmt(roundedTotal)}</bdi>
            </div>
            {(() => {
              // Paid amount + balance: only meaningful for an existing
              // confirmed invoice that's in the openCustomerInvoices list.
              if (isNew || !id) return null;
              const thisInv = openCustomerInvoices.find(inv => inv.id === id);
              if (!thisInv) return null;
              const outstanding = Number(thisInv.outstanding ?? 0);
              // paid = what has already been received (DB total minus DB outstanding).
              // Use DB total_amount so unsaved edits don't create a phantom paid amount.
              const paid       = Number(thisInv.total_amount ?? 0) - outstanding;
              // balanceDue = live grand total minus what's already paid.
              // This stays correct even when line items are edited before saving.
              const balanceDue = roundedTotal - paid;
              return (
                <>
                  <div className="flex justify-between text-ink-secondary border-t border-border-subtle pt-2.5">
                    <span>{t('invOcean.paid')}</span>
                    <span className="font-mono text-emerald-700">{fmt(paid)}</span>
                  </div>
                  <div className={`flex justify-between font-semibold ${balanceDue > moneyEpsilon() ? 'text-amber-700' : 'text-emerald-700'}`}>
                    <span>{t('invOcean.balance_due')}</span>
                    <span className="font-mono">{ccyLabel(header.currency)} {fmt(balanceDue)}</span>
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Accounting preview — what confirm_invoice will post to GL.
             Best-effort; ground truth is the RPC. */}
        {!isVoid && lines.some(l => l.product_id) && (() => {
          const preview = buildSalesInvoicePreview({
            invoice_number: existing?.invoice_number,
            lines: lines.map(l => ({
              product_id:        l.product_id,
              quantity:          parseFloat(l.quantity) || 0,
              unit_price:        parseFloat(l.unit_price) || 0,
              discount_percent:  parseFloat(l.discount_percent) || 0,
              tax_amount:        l.tax_amount,
              mac:               ((l.product_id && stockMap[l.product_id]?.mac) || 0) * lineFactor(l),
            })),
          });
          if (preview.length === 0) return null;
          return <AccountingPreview lines={preview} currency={header.currency || 'AED'} />;
        })()}
      </aside>
      </div>

      {/* Product Quick Create modal — opened from any line's picker emptyState */}
      <ProductQuickCreate
        open={productQcOpen}
        initialQuery={productQcSeed}
        onClose={() => setProductQcOpen(false)}
        onCreated={(productId, created) => {
          setProductQcOpen(false);
          if (productQcLineKey) handleProductChange(productQcLineKey, productId, null, created);
          setProductQcLineKey(null);
        }}
      />

      {dangerModals}
    </div>
  );
}
