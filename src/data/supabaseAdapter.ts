import type { SupabaseClient } from '@supabase/supabase-js';
import { announceConfirmed } from '@/lib/document-events';
import type { Database, Json } from '@/types/database';
import { normalizeSettings, DEFAULT_TEMPLATE_SETTINGS } from '@/modules/print/engine/types';
import { sha256Hex } from '@/lib/einvoice';   // AC-4C — content hash for e-invoice snapshots
// PostgREST caps a response at ~1000 rows without saying so. Every statement
// below sums the ledger in JavaScript, so an uncapped .select() would have
// started understating silently once a company outgrew that.
import { fetchAllPages } from '@/lib/paging';
import { authRedirectOrigin, isNative, WEB_ORIGIN } from '@/lib/platform';
import { isCompanyReadOnly, readOnlyErrorMessage } from '@/lib/company-access';
import { serverRefusalMessage } from '@/lib/server-refusals';
import { lineBaseQty, lineCogs } from '@/lib/line-cost';
import { docDetailsText, docKey, loadDocInfo } from './doc-details';
// R6a — the Returns Analysis fold lives in a pure module so it can be unit
// tested without a database; the whole risk in a report is the arithmetic.
import {
  foldSalesReturnsByReason, foldPurchaseReturnsByReason,
  foldCreditNotesByReason, mergeReasonLines,
  foldDebitNotesByReason, mergePurchaseReasonLines,
  type SalesReturnRaw, type PurchaseReturnRaw, type CreditNoteRaw, type DebitNoteRaw,
} from '@/lib/returns-analysis';
import type {
  CompanyConfigurationRow, BranchRow, BranchInsert, BranchUpdate, ProfileBranchRow, SetupDraftRow,
  DataAdapter, GratuityDue, GratuityParams, Company, Profile, AppRole, CompanyInviteRow, PendingInvite, RoleRow,
  ApiKeyRow, ApiScope,
  CoaRow, CoaInsert, TaxRateInsert, PaymentMethodInsert, UnitInsert,
  WarehouseInsert, BankAccountInsert, CompanyUpdate, OnboardingRpcInput,
  CategoryRow, CategoryInsert,
  ProjectRow, ProjectDocumentRow, ProjectInsert, ProjectUpdate, ProjectProfitabilityRow, CategoryUpdate,
  BrandRow, BrandInsert, BrandUpdate,
  WarehouseRow, UnitRow,
  VehicleMakeRow, VehicleMakeInsert, VehicleModelRow, VehicleModelInsert,
  ProductRow, ProductInsert, ProductUpdate,
  ProductCompatibilityRow, ProductCompatibilityInsert,
  ProductSupplierCodeRow, ProductSupplierCodeInsert,
  ContactRow, ContactInsert, ContactUpdate,
  PriceLevelRow, PriceLevelInsert, PriceLevelUpdate,
  ProductPriceLevelRow, ProductPriceLevelInsert,
  JEPayload, JEPostResult, JournalEntryRow, GeneralLedgerRow,
  TrialBalance, LedgerEntry, StockLedgerRow, StockMovementPayload, StockBalance,
  // Phase 4
  InvoiceRow, InvoiceInsert, InvoiceUpdate, InvoiceItemRow, InvoiceItemInsert,
  EInvoiceDocumentRow, RecordEInvoiceInput, MarkEInvoiceSubmittedInput, EInvoiceActionResult,
  EInvoiceSendResult, EInvoiceProviderAccount, EwayBillRow, EwayBillTransportInput, EInvoiceInboundDocument, EInvoiceCompliance,
  ZatcaDevice, ZatcaOnboardResult, ZatcaCheckResult, ZatcaSendResult, ZatcaDocumentState, ZatcaPendingDocument,
  FixedAssetRow, FixedAssetInsert, FixedAssetUpdate, DepreciationEntryRow,
  RunDepreciationResult, DisposeAssetInput, DisposeAssetResult, ReverseDepreciationResult,
  AmortizationScheduleRow, AmortizationScheduleInsert, AmortizationScheduleUpdate,
  AmortizationEntryRow, RunAmortizationResult, ReverseAmortizationResult, CancelAmortizationResult,
  TdsSectionRow, TdsSectionInsert, TdsSectionUpdate, TdsDeductionRow,
  RecordTdsInput, RecordTdsResult, ReverseTdsResult,
  SalesQuoteRow, SalesQuoteInsert, SalesQuoteUpdate, SalesQuoteItemRow, SalesQuoteItemInsert,
  PaymentRow, PaymentInsert, PaymentAllocationRow, PaymentAllocationInsert,
  BankAccountRow, TaxRateRow,
  InvoiceConfirmResult, PaymentConfirmResult, ApplyAdvanceResult,
  ProfitAndLoss, ProfitAndLossLine,
  FiscalYearClose, YearEndClosePreview, YearEndCloseLine, YearEndCloseResult, YearEndReopenResult,
  FileTaxReturnInput,
  BalanceSheet, BalanceSheetLine,
  ARAgingReport, ARAgingBucket,
  CustomerStatement, CustomerStatementLine,
  StockValuationReport, StockValuationLine,
  // Phase 5
  PurchaseOrderRow, PurchaseOrderItemRow,
  GoodsReceiptRow, GoodsReceiptItemRow,
  VendorBillRow, VendorBillItemRow,
  GRNConfirmResult, BillConfirmResult, VendorPaymentConfirmResult, ApplyVendorAdvanceResult,
  APAgingReport, APAgingBucket as APAgingBucketType,
  SupplierStatement, SupplierStatementLine,
  GRNReconciliationReport, GRNReconciliationLine,
  // Phase 6
  StockTransferRow, StockTransferItemRow,
  InventoryAdjustmentRow, AdjustmentItemRow,
  ProductSerialRow,
  TransferConfirmResult, AdjustmentConfirmResult,
  StockMovementLine, SlowMovingLine, ReorderLine, StockAgingLine, InventoryAdjustmentReportLine,
  // Phase 7
  PosSessionRow,
  OpenSessionResult, CloseSessionResult, PosSaleResult,
  POSSessionReportLine, DailySalesSummaryLine,
  // Phase 8
  BankTransferRow,
  ExpenseRow, ExpenseItemRow,
  PDCChequeRow,
  BankTransferConfirmResult, ExpenseConfirmResult,
  CreatePDCResult, PDCActionResult, PDCCreateParams,
  DailyCashLine, BankReconLine,
  // Phase 9
  CreditNoteRow, CreditNoteItemRow, CreditNoteInsert, CreditNoteUpdate, CreditNoteItemInsert,
  SalesReturnRow, SalesReturnItemRow, SalesReturnInsert, SalesReturnUpdate, SalesReturnItemInsert,
  DebitNoteRow, DebitNoteItemRow, DebitNoteInsert, DebitNoteUpdate, DebitNoteItemInsert,
  CreditNoteConfirmResult, DebitNoteConfirmResult,
  // Phase 10
  SalesByCustomerLine, SalesByProductLine, SalesByBrandLine,
  SalesByVehicleLine, SalesBySalespersonLine, SalesTrendLine,
  PurchasesBySupplierLine, PurchasesByProductLine, OutstandingPOLine,
  VATReturn, VATReturnBox, VATReturnRegionRow,
  AuditLogLine, ReversalTrailLine, ActivityDocKind, ActivityFollowOn, DocumentActivity,
  CashFlowStatement, CashFlowSection,
  OwnerDashboard,
  InvariantResult,
} from './adapter';
import { EMPLOYEE_FILE_TYPES, EMPLOYEE_FILE_MAX_BYTES, ZatcaOnboardError } from './adapter';
import { searchPatterns, rankMatches } from '@/lib/search-patterns';
import {
  jurisdictionForCountry, taxAccountsFor, netPayable, reconciliation as buildReconciliation,
  type TaxReturn, type TaxFiling, type TaxFileResult, type TaxReopenResult,
} from '@/lib/tax-return';
import { vatFormCountry, sumFacts, buildVatForm, allocateDoc, type TaxDoc, type TaxDocLine, type VatFacts } from '@/lib/vat-return-form';
import { apAgingBucket } from '@/core/purchasing/purchase-calc';
import { stockAgingDays, stockAgingBucket } from '@/core/inventory/inventory-calc';
import { getSupabaseClient } from './supabase-client';

import { moneyDp, moneyEpsilon, roundMoneyPlain } from '@/lib/money';
class SupabaseAuthError extends Error {
  constructor(message: string) { super(message); this.name = 'SupabaseAuthError'; }
}

/**
 * Every row of a list screen, fetched page by page. PostgREST stops at 1,000
 * rows and says nothing, so a plain .select() made invoice #1,001 vanish from
 * its list AND from the list's search box (2026-12-03). `build` must return a
 * fresh, fully filtered and ordered query each time (a supabase-js builder can
 * be awaited only once); `id` is added as the last sort key so the pages never
 * overlap or skip a row when dates tie.
 */
interface PagedQuery<T> {
  order(column: string, opts?: { ascending?: boolean }): PagedQuery<T>;
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
}
/**
 * ACC-03 — the amounts before VAT on a return, split by supply type from the
 * confirmed documents of the period (standard / zero-rated / exempt / export),
 * the same way for every country. VAT itself stays the posted GL movement.
 * Before this, the UAE and India returns showed all of account 4100 as
 * standard-rated sales and cost of goods sold (5100) as purchases.
 * Also returns each customer's standard-rated sales, for the emirate split.
 */
async function loadVatFacts(
  client: SupabaseClient<Database>, company_id: string, from: string, to: string,
  output_tax: number, input_tax: number,
): Promise<{ facts: VatFacts; standardSalesByContact: Map<string, number> }> {
  interface Row {
    id?: string; contact_id?: string | null; total_amount: number | null; tax_amount: number | null; round_off_amount?: number | null;
    is_export?: boolean | null; is_opening?: boolean | null; linked_invoice_id?: string | null;
    invoice_items?: TaxDocLine[]; credit_note_items?: TaxDocLine[]; vendor_bill_items?: TaxDocLine[];
    debit_note_items?: TaxDocLine[]; expense_items?: TaxDocLine[];
  }
  const docs = (ctx: string, table: string, cols: string) => fetchAllPages<Row>(
    `vatFacts:${ctx}`,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- five tables, one shape; Row above types the result
    (f, t) => (client.from(table as any) as any)
      .select(cols).eq('company_id', company_id).eq('status', 'confirmed')
      .gte('date', from).lte('date', to).order('id').range(f, t),
    assertNoError,
  );
  const LINE = 'line_total, tax_amount, tax_rate, tax_category, products(tax_category, default_tax_treatment)';
  const [inv, cns, bills, dns, exps] = await Promise.all([
    docs('invoices', 'invoices', `contact_id, total_amount, tax_amount, round_off_amount, is_export, is_opening, invoice_items(${LINE}, tax_treatment)`),
    docs('credit_notes', 'credit_notes', `contact_id, total_amount, tax_amount, round_off_amount, linked_invoice_id, credit_note_items(${LINE})`),
    docs('vendor_bills', 'vendor_bills', `total_amount, tax_amount, round_off_amount, is_opening, vendor_bill_items(${LINE})`),
    docs('debit_notes', 'debit_notes', `total_amount, tax_amount, round_off_amount, debit_note_items(${LINE})`),
    docs('expenses', 'expenses', 'total_amount, tax_amount, expense_items(line_total, tax_amount)'),
  ]);
  // A credit note against an export invoice is an export correction.
  const linked = [...new Set(cns.map((c) => c.linked_invoice_id).filter(Boolean))] as string[];
  const exportInv = new Set<string>();
  for (let i = 0; i < linked.length; i += 200) {
    const { data, error } = await client.from('invoices').select('id, is_export').in('id', linked.slice(i, i + 200));
    assertNoError(error, 'vatFacts:linked');
    // is_export (phase58) is live but not yet in the generated types.
    for (const r of (data ?? []) as unknown as { id: string; is_export: boolean | null }[]) if (r.is_export) exportInv.add(r.id);
  }
  const doc = (r: Row, sign: 1 | -1, lines: TaxDocLine[] | null | undefined, is_export = false): TaxDoc => ({
    sign, total_amount: r.total_amount, tax_amount: r.tax_amount, round_off_amount: r.round_off_amount ?? 0, is_export, lines: lines ?? [],
  });
  // Expenses: only lines that carry VAT are purchases on the return;
  // rent, salaries and other untaxed costs are not.
  const expenseDocs: TaxDoc[] = [];
  for (const e of exps) {
    const items = (e.expense_items ?? []).filter((l) => Number(l.tax_amount ?? 0) !== 0);
    if (items.length) {
      const total = items.reduce((s, l) => s + Number(l.line_total ?? 0), 0);
      const tax = items.reduce((s, l) => s + Number(l.tax_amount ?? 0), 0);
      expenseDocs.push({ sign: 1, total_amount: total, tax_amount: tax, lines: items });
    } else if (!(e.expense_items ?? []).length && Number(e.tax_amount ?? 0) !== 0) {
      expenseDocs.push({ sign: 1, total_amount: e.total_amount, tax_amount: e.tax_amount, lines: [] });
    }
  }
  // Opening balances are not supplies of the period (RPT-02).
  const salesRows: { row: Row; d: TaxDoc }[] = [
    ...inv.filter((r) => !r.is_opening).map((r) => ({ row: r, d: doc(r, 1, r.invoice_items, !!r.is_export) })),
    ...cns.map((r) => ({ row: r, d: doc(r, -1, r.credit_note_items, !!r.linked_invoice_id && exportInv.has(r.linked_invoice_id)) })),
  ];
  // A restocking fee kept on a credit note is a standard-rated supply: its
  // amount before VAT is what the fee posted to 4200 (credit_note_fee).
  const fees = await fetchAllPages<{ debit: number; credit: number; contact_id: string | null }>(
    'vatFacts:fees',
    (f, t) => client.from('general_ledger').select('debit, credit, contact_id, journal_entries!inner(source_type)')
      .eq('company_id', company_id).eq('account_code', '4200')
      .eq('journal_entries.source_type', 'credit_note_fee')
      .gte('date', from).lte('date', to).order('id').range(f, t) as never,
    assertNoError,
  );
  const feeDocs: { row: Row; d: TaxDoc }[] = fees.map((g) => {
    const base = Number(g.credit) - Number(g.debit);
    return { row: { contact_id: g.contact_id, total_amount: base, tax_amount: 0 }, d: { sign: 1, total_amount: base, tax_amount: 0, lines: [] } };
  });
  const allSales = [...salesRows, ...feeDocs];
  const facts = sumFacts(
    allSales.map((x) => x.d),
    [
      ...bills.filter((r) => !r.is_opening).map((r) => doc(r, 1, r.vendor_bill_items)),
      ...dns.map((r) => doc(r, -1, r.debit_note_items)),
      ...expenseDocs,
    ],
    output_tax, input_tax,
  );
  const standardSalesByContact = new Map<string, number>();
  for (const x of allSales) {
    const key = x.row.contact_id ?? '';
    standardSalesByContact.set(key, (standardSalesByContact.get(key) ?? 0) + allocateDoc(x.d).standard);
  }
  return { facts, standardSalesByContact };
}

function listAllRows<T>(context: string, build: () => unknown): Promise<T[]> {
  return fetchAllPages<T>(context, (f, t) => (build() as PagedQuery<T>).order('id').range(f, t), assertNoError);
}

// ── Header search helpers (2026-12-03) ─────────────────────────────────────
interface GlobalDocSpec {
  table: string;
  /** Kinds this table can produce; payments decide per row. */
  kinds: import('./adapter').GlobalSearchKind[];
  number: string;
  /** Free-text columns matched with the plain pattern. */
  text: string[];
  party: 'contact_id' | 'supplier_id';
  amount: 'total_amount' | 'amount' | null;
  currency: boolean;
}
const GLOBAL_DOC_SPECS: GlobalDocSpec[] = [
  { table: 'invoices',        kinds: ['invoice'],        number: 'invoice_number',     text: ['reference'], party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'sales_quotes',    kinds: ['quote'],          number: 'quote_number',       text: ['reference'], party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'credit_notes',    kinds: ['credit_note'],    number: 'credit_note_number', text: [],            party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'payments',        kinds: ['customer_payment', 'vendor_payment'], number: 'payment_number', text: ['reference'], party: 'contact_id', amount: 'amount', currency: true },
  { table: 'vendor_bills',    kinds: ['vendor_bill'],    number: 'bill_number',        text: ['supplier_bill_number', 'reference'], party: 'supplier_id', amount: 'total_amount', currency: true },
  { table: 'purchase_orders', kinds: ['purchase_order'], number: 'po_number',          text: ['reference'], party: 'supplier_id', amount: 'total_amount', currency: true },
  { table: 'goods_receipts',  kinds: ['goods_receipt'],  number: 'grn_number',         text: [],            party: 'supplier_id', amount: null,           currency: false },
  { table: 'expenses',        kinds: ['expense'],        number: 'expense_number',     text: ['reference'], party: 'supplier_id', amount: 'total_amount', currency: false },
  { table: 'debit_notes',     kinds: ['debit_note'],     number: 'debit_note_number',  text: [],            party: 'supplier_id', amount: 'total_amount', currency: true },
];

class SupabaseDataError extends Error {
  // phase151 — a save refused because the company is read-only reads as one
  // clear sentence instead of a database error.
  constructor(message: string) { super(readOnlyErrorMessage(message) ?? serverRefusalMessage(message) ?? message); this.name = 'SupabaseDataError'; }
}

function assertNoError(error: { message: string } | null, context: string): void {
  if (!error) return;
  const msg = error.message || '';
  // A browser-level fetch failure means the request never reached Supabase
  // (no internet, or — most common on free tier — the project is paused).
  // Translate the cryptic "TypeError: Failed to fetch" into a clear action.
  if (/failed to fetch|networkerror|network error|load failed/i.test(msg)) {
    throw new SupabaseDataError(
      `${context}: Can't reach the server. Check your internet — or your Supabase project may be paused (open the Supabase dashboard and Resume it), then try again.`,
    );
  }
  // A unique-constraint violation reaches the operator as
  // 'duplicate key value violates unique constraint "products_company_id_sku_key"',
  // which tells them nothing they can act on. The forms warn BEFORE saving,
  // but a CSV import, two tabs, or a stale list all route around that, so
  // the message is translated here - one chokepoint, every table.
  const uniq = /duplicate key value violates unique constraint "([a-z0-9_]+)"/i.exec(msg);
  if (uniq) {
    const BY_CONSTRAINT: Record<string, string> = {
      products_company_id_sku_key:          'A product with this SKU already exists. SKUs have to be unique - change it, or edit the existing product.',
      brands_company_id_name_key:           'A brand with this name already exists.',
      warehouses_company_id_code_key:       'A warehouse with this code already exists.',
      chart_of_accounts_company_id_code_key: 'An account with this code already exists in the chart of accounts.',
    };
    throw new SupabaseDataError(
      `${context}: ${BY_CONSTRAINT[uniq[1]!] ?? 'That value is already used by another record.'}`,
    );
  }
  throw new SupabaseDataError(`${context}: ${msg}`);
}

/**
 * True when the error is "this table/relation doesn't exist yet" — i.e. an
 * additive migration hasn't been hand-applied. Lets read paths degrade to an
 * empty result instead of white-screening a page whose backing table is
 * pending apply (e.g. AC-1.2's fiscal_year_closes before phase56). Postgres
 * reports 42P01; PostgREST reports PGRST205 ("... in the schema cache").
 */
/** A column the running database does not have yet (migration not applied). */
function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST200'
    || /column .* does not exist|could not find .* column|relationship/i.test(error.message || '');
}

function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST106') return true;
  return /does not exist|schema cache/i.test(error.message || '');
}

/**
 * S2/S3 — create a refund draft and confirm it as one action.
 *
 * A refund is a payment row in the direction opposite to the advance it gives
 * back. The confirm RPC re-checks the party, the period lock and — the one that
 * matters — caps the amount at the contact's LEDGER balance, so the figure the
 * UI showed is never trusted. If it rejects, the draft is deleted rather than
 * left in a list as a half-made refund.
 *
 * CRF / VRF get their own number series so a refund is never mistaken for a
 * receipt (REC) or a vendor payment (VP) at a glance.
 * get_next_document_number creates the series on first use.
 */
async function postRefund(
  client: SupabaseClient<Database>,
  input: import('./adapter').RefundAdvanceInput,
  direction: 'inbound' | 'outbound',
  rpc: 'confirm_customer_refund' | 'confirm_vendor_refund' | 'confirm_customer_credit_refund'
     | 'confirm_vendor_credit_refund',
  prefix: 'CRF' | 'VRF' | 'CCR' | 'VCR',
  context: string,
  /** R5a — which pot is being emptied. 'advance' is 2400/1400; 'on_account'
   *  is a credit balance on 1200. The confirm RPCs check this too, so a
   *  document can never be handed to the wrong engine. */
  classification: 'advance' | 'on_account' = 'advance',
): Promise<import('./adapter').RefundResult> {
  // CRITICAL: an arrow that CALLS client.rpc, never client.rpc itself.
  // Assigning the method to a variable detaches `this`, and supabase-js
  // then throws "Cannot read properties of undefined (reading 'rest')"
  // from inside rpc(). Every refund in the app routes through here, so that
  // one const meant none of the four had ever been able to post.
  // The same hazard is called out on getBankOpeningJE below.
  const rpcCall = (fn: string, args: Record<string, unknown>) =>
    (client.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(fn, args);

  const { data: num, error: numErr } = await rpcCall('get_next_document_number', {
    p_company_id: input.company_id, p_prefix: prefix,
  });
  assertNoError(numErr as Error | null, `${context}.number`);

  const { data: draft, error: createErr } = await (client.from('payments') as any)
    .insert({
      company_id:        input.company_id,
      payment_number:    num as string,
      type:              direction,
      classification,
      contact_id:        input.contact_id,
      // Z5 — provenance, written at the moment the refund is raised, which
      // is the only moment the source document is known. Null for a refund
      // raised from a contact page, where there is no single document.
      source_doc_type:   input.source_doc_type ?? null,
      source_doc_id:     input.source_doc_id ?? null,
      date:              input.date,
      amount:            input.amount,
      currency:          input.currency,
      exchange_rate:     1,
      bank_account_id:   input.bank_account_id,
      reference:         input.reference ?? null,
      notes:             input.notes ?? null,
      status:            'draft',
      payment_method_id: null,
    })
    .select()
    .single();
  assertNoError(createErr as Error | null, `${context}.draft`);
  const draftId = (draft as { id: string }).id;
  // phase145 — approval needed: leave the draft for the approver to post.
  if (input.draft_only) {
    return { payment_id: draftId, payment_number: num as string, journal_entry_id: '', entry_number: '',
             amount: input.amount, advance_after: Number.NaN };
  }

  const { data, error } = await rpcCall(rpc, { p_payment_id: draftId });
  if (error) {
    // Roll the draft back so a rejected refund leaves nothing behind.
    await (client.from('payments') as any).delete().eq('id', draftId);
    assertNoError(error as Error | null, context);
  }
  return data as import('./adapter').RefundResult;
}

// phase151 — tables a read-only company may still write: team management,
// billing details, the user's own profile and their setup draft. Everything
// else is the company's books.
const WRITABLE_WHEN_READ_ONLY = new Set([
  'billing_addresses', 'profiles', 'company_invites', 'user_permission_overrides',
  'roles', 'role_permissions', 'setup_drafts',
]);

/**
 * phase151 — while the company is read-only, refuse direct table writes before
 * they leave the browser. The server refuses them too, but a refused UPDATE or
 * DELETE under row-level security matches zero rows WITHOUT an error, so the
 * screen would say "Saved" when nothing was saved. RPCs are left alone: they
 * raise on the server and the error is translated in SupabaseDataError.
 */
function guardReadOnlyWrites(c: SupabaseClient<Database>): SupabaseClient<Database> {
  const WRITES = new Set(['insert', 'update', 'upsert', 'delete']);
  return new Proxy(c, {
    get(target, prop, receiver) {
      if (prop === 'from') {
        return (table: string) => {
          const qb = (target.from as unknown as (t: string) => object)(table);
          if (WRITABLE_WHEN_READ_ONLY.has(table)) return qb;
          return new Proxy(qb, {
            get(t, p, r) {
              if (typeof p === 'string' && WRITES.has(p) && isCompanyReadOnly()) {
                return () => { throw new SupabaseDataError('subscription_read_only'); };
              }
              const v = Reflect.get(t, p, r);
              return typeof v === 'function' ? v.bind(t) : v;
            },
          });
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}


/** phase179/183 — numbers of a gratuity due as they arrive from the database. */
function normGratuityDue(d: Record<string, unknown>): GratuityDue {
  const n = (v: unknown) => Number(v ?? 0);
  return { ...(d as unknown as GratuityDue), service_days: n(d.service_days), unpaid_days: n(d.unpaid_days), years: n(d.years),
    counted_years: n(d.counted_years), basic: n(d.basic), amount: n(d.amount), accrued: n(d.accrued), settled: n(d.settled),
    min_years: d.min_years == null ? null : n(d.min_years), cap: d.cap == null ? null : n(d.cap),
    wage: n(d.wage), share: d.share == null ? 1 : n(d.share), provision: n(d.provision) };
}


export function createSupabaseAdapter(
  rawClient: SupabaseClient<Database> = getSupabaseClient(),
): DataAdapter {
  const client = guardReadOnlyWrites(rawClient);

  // phase154/155 — ', cost_total' and ', base_quantity' once the database has
  // them, '' before. Reports must not break if the website is published before
  // the migrations.
  let costColKnown: string | null = null;
  const getCostCol = async (): Promise<string> => {
    if (costColKnown !== null) return costColKnown;
    const probe = async (col: string) => (await (client.from('invoice_items') as unknown as {
      select: (c: string) => { limit: (n: number) => Promise<{ error: { code?: string } | null }> };
    }).select(col).limit(1)).error;
    const e155 = await probe('cost_total, base_quantity');
    if (!e155) return (costColKnown = ', cost_total, base_quantity');
    if (e155.code !== '42703' && e155.code !== 'PGRST204') return '';
    const e154 = await probe('cost_total');
    if (!e154) return (costColKnown = ', cost_total');
    if (e154.code === '42703' || e154.code === 'PGRST204') costColKnown = '';
    return '';
  };
  /** phase155 — ', base_quantity' for the note lines (added by the same migration). */
  const getBaseCol = async (): Promise<string> => ((await getCostCol()).includes('base_quantity') ? ', base_quantity' : '');
  // Call an RPC that isn't in the generated DB types yet (Phase 22 invite/role
  // functions). Mirrors the cast used for save_expense_with_items.
  const rpcAny = (fn: string, args: Record<string, unknown>) =>
    (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(fn, args);
  // phase169 — the photo goes through hr_save_employee so HR officers (who
  // cannot update the employees table) can change it too. Before phase169
  // the function does not exist: update the row as before.
  const setEmployeePhoto = async (employee_id: string, path: string | null, ctx: string) => {
    const r = await rpcAny('hr_save_employee', { p_id: employee_id, p_fields: { photo_path: path } });
    if (!r.error) return;
    const msg = String((r.error as { message?: string }).message ?? '');
    if (!/hr_save_employee|PGRST202|schema cache/i.test(msg + String((r.error as { code?: string }).code ?? ''))) throw new SupabaseDataError(`${ctx}: ${msg}`);
    const { error } = await client.from('employees').update({ photo_path: path, updated_at: new Date().toISOString() }).eq('id', employee_id);
    assertNoError(error, ctx);
  };
  // Tables newer than the generated types (phase155 packs).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rest = (table: string) => (client as any).from(table);
  /** A stock row as the reorder, slow-moving and aging reports read it. */
  type StockRow = { product_id: string; warehouse_id: string; running_qty: number; running_avg_cost: number | null; date: string; products: unknown; warehouses: unknown };
  /** An invoice line as the sales reports read it. */
  type SalesLine = { product_id: string | null; quantity: number; unit_price: number; discount_percent: number | null;
    cost_at_sale: number | null; cost_total?: number | null; base_quantity?: number | null; products?: unknown };
  /** A line's amount before VAT, line price less its discount. */
  const lineNet = (l: SalesLine) => Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount_percent ?? 0) / 100);
  /** A confirmed invoice or credit note as the sales reports read it. */
  type SalesDoc = {
    id: string; date: string; contact_id: string | null; salesperson_id?: string | null;
    total_amount: number | null; tax_amount: number | null; round_off_amount?: number | null;
    contacts?: { name: string } | null; salespeople?: unknown;
    invoice_items?: SalesLine[]; credit_note_items?: SalesLine[];
  };
  /** Amount before VAT, as posted to revenue: total − VAT − round-off (phase38). */
  const docNet = (d: { total_amount: number | null; tax_amount: number | null; round_off_amount?: number | null }) =>
    Number(d.total_amount ?? 0) - Number(d.tax_amount ?? 0) - Number(d.round_off_amount ?? 0);
  /** RPT-02 — confirmed invoices of the period, opening balances left out. */
  const salesDocs = async (company_id: string, from: string, to: string): Promise<SalesDoc[]> => {
    const costCol = await getCostCol();
    return fetchAllPages<SalesDoc>('sales report invoices', (f, t) => rest('invoices')
      .select(`id, date, contact_id, salesperson_id, total_amount, tax_amount, round_off_amount, contacts(name), salespeople(name, commission_pct), invoice_items(quantity, cost_at_sale${costCol})`)
      .eq('company_id', company_id).eq('status', 'confirmed').eq('is_opening', false)
      .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError);
  };
  /** RPT-03 — confirmed credit notes of the period, with the cost they took back. */
  const returnDocs = async (company_id: string, from: string, to: string): Promise<SalesDoc[]> => {
    const baseCol = await getBaseCol();
    return fetchAllPages<SalesDoc>('sales report credit notes', (f, t) => rest('credit_notes')
      .select(`id, date, contact_id, salesperson_id, total_amount, tax_amount, round_off_amount, contacts!credit_notes_contact_id_fkey(name), salespeople(name, commission_pct), credit_note_items(quantity, cost_at_sale${baseCol})`)
      .eq('company_id', company_id).eq('status', 'confirmed')
      .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError);
  };
  /** RPT-03 — credit note lines of the period, for the product / brand / vehicle reports. */
  const returnLines = async (company_id: string, from: string, to: string, productCols: string): Promise<SalesLine[]> => {
    const baseCol = await getBaseCol();
    return fetchAllPages<SalesLine>('sales report credit note lines', (f, t) => rest('credit_note_items')
      .select(`product_id, quantity, unit_price, discount_percent, cost_at_sale${baseCol}${productCols}, credit_notes!inner(company_id, status, date)`)
      .eq('credit_notes.company_id', company_id).eq('credit_notes.status', 'confirmed')
      .gte('credit_notes.date', from).lte('credit_notes.date', to)
      .order('id').range(f, t), assertNoError);
  };
  // phase114 — TDS withheld per bill. A posted deduction settles part of the
  // bill (Dr 2100) exactly like a payment; a reversed one never counts. The
  // same rule as verify_invariants B2 and record_tds_deduction's ceiling.
  const tdsWithheldByBill = async (company_id: string, bill_ids?: string[]): Promise<Record<string, number>> => {
    if (bill_ids && bill_ids.length === 0) return {};
    // `as any` — tds_deductions is not in the generated types; a reassigned builder collapses its generics.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q = (client.from('tds_deductions' as any) as any)
      .select('vendor_bill_id, amount').eq('company_id', company_id).eq('status', 'posted');
    if (bill_ids) q = q.in('vendor_bill_id', bill_ids);
    const { data, error } = await q;
    if (error) {
      if (isMissingRelation(error)) return {};
      throw new SupabaseDataError(`tds.withheldByBill: ${error.message}`);
    }
    const map: Record<string, number> = {};
    for (const r of (data ?? []) as { vendor_bill_id: string; amount: number }[]) {
      map[r.vendor_bill_id] = (map[r.vendor_bill_id] ?? 0) + Number(r.amount);
    }
    return map;
  };
  /**
   * phase213 (RPT-06) — per customer / supplier, what cheques recorded on
   * their own (not through a receipt or payment) took off 1200 or 2100: money
   * paid on account, like an advance. The net of the cheque journals' own
   * lines, so a cancelled cheque comes to nothing. Same rule as B1 / B2.
   */
  const chequesOnAccount = async (company_id: string, as_of_date: string, side: 'customer' | 'supplier'): Promise<Record<string, number>> => {
    const cheques = await fetchAllPages<{ id: string }>('chequesOnAccount cheques', (f, t) => rest('pdc_cheques')
      .select('id').eq('company_id', company_id).eq('type', side === 'customer' ? 'received' : 'issued')
      .is('linked_payment_id', null).order('id').range(f, t), assertNoError);
    if (cheques.length === 0) return {};
    const ids = new Set(cheques.map((c) => c.id));
    type Line = { contact_id: string | null; debit: number; credit: number; journal_entries: { source_id: string | null } | null };
    const lines = await fetchAllPages<Line>('chequesOnAccount lines', (f, t) => rest('general_ledger')
      .select('contact_id, debit, credit, journal_entries!inner(source_type, source_id)')
      .eq('company_id', company_id).eq('account_code', side === 'customer' ? '1200' : '2100')
      .like('journal_entries.source_type', 'pdc_%').lte('date', as_of_date)
      .order('id').range(f, t), assertNoError);
    const out: Record<string, number> = {};
    for (const l of lines) {
      if (!l.contact_id || !l.journal_entries?.source_id || !ids.has(l.journal_entries.source_id)) continue;
      const amt = side === 'customer' ? Number(l.credit) - Number(l.debit) : Number(l.debit) - Number(l.credit);
      out[l.contact_id] = (out[l.contact_id] ?? 0) + amt;
    }
    return out;
  };
  /** phase163 — upload a photo or document to the private employee bucket. */
  const uploadEmployeeFile = async (company_id: string, employee_id: string, file: File, kind: 'photo' | 'doc' | 'leave'): Promise<string> => {
    const mime = file.type;
    if (!(EMPLOYEE_FILE_TYPES as readonly string[]).includes(mime) || (kind === 'photo' && mime === 'application/pdf'))
      throw new SupabaseDataError('employee_file_type');
    if (file.size > EMPLOYEE_FILE_MAX_BYTES) throw new SupabaseDataError('employee_file_size');
    const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const path = `${company_id}/${employee_id}/${kind}-${crypto.randomUUID()}.${ext}`;
    const up = await client.storage.from('employee-files').upload(path, file, { contentType: mime, upsert: false });
    if (up.error) throw new SupabaseDataError(`employees.upload: ${up.error.message}`);
    return path;
  };
  return {
    // ── Phase 49 — Public API keys (per-company) ────────────────────────────
    apiKeys: {
      async hasApiAccess() {
        const { data, error } = await rpcAny('company_has_api_access', {});
        assertNoError(error as Error | null, 'apiKeys.hasApiAccess');
        return Boolean(data);
      },
      async list() {
        const { data, error } = await rpcAny('list_api_keys', {});
        assertNoError(error as Error | null, 'apiKeys.list');
        return (data ?? []) as ApiKeyRow[];
      },
      async create(name: string, scopes: ApiScope[]) {
        // Secret + hash are generated in the browser; the DB only ever sees the hash.
        const bytes = crypto.getRandomValues(new Uint8Array(24));
        const toHex = (arr: Uint8Array) => Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
        const apiKey = `sk_live_${toHex(bytes)}`;
        const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(apiKey));
        const keyHash = toHex(new Uint8Array(digestBuf));
        const { data, error } = await rpcAny('create_api_key', {
          p_name: name,
          p_scopes: scopes,
          p_key_prefix: apiKey.slice(0, 16),
          p_key_hash: keyHash,
        });
        assertNoError(error as Error | null, 'apiKeys.create');
        const row = (Array.isArray(data) ? data[0] : data) as { id?: string } | null;
        return { id: (row?.id ?? '') as string, api_key: apiKey };
      },
      async revoke(id: string) {
        const { error } = await rpcAny('revoke_api_key', { p_id: id });
        assertNoError(error as Error | null, 'apiKeys.revoke');
      },
    },
    // ── Phase 31 — SaaS subscription & billing (M1/M2) ──────────────────────
    billing: {
      async getSubscription() {
        const { data, error } = await rpcAny('get_my_subscription', {});
        // Null (→ "not set up yet") if the RPC isn't installed (M1 not applied) or no row exists.
        if (error) return null as any;
        return (data ?? null) as any;
      },
      async getAddress(company_id: string) {
        const { data, error } = await (client.from as any)('billing_addresses')
          .select('*').eq('company_id', company_id).maybeSingle();
        if (error) assertNoError(error, 'billing.getAddress');
        return (data ?? null) as any;
      },
      async upsertAddress(company_id: string, patch: Record<string, unknown>) {
        const { error } = await (client.from as any)('billing_addresses')
          .upsert({ company_id, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'company_id' });
        assertNoError(error, 'billing.upsertAddress');
      },
      async listPayments(company_id: string) {
        const { data, error } = await (client.from as any)('subscription_payments')
          .select('id, provider, provider_payment_id, amount, currency, status, paid_at, created_at')
          .eq('company_id', company_id)
          .order('created_at', { ascending: false })
          .limit(50);
        // Table arrives with the M3 migration — degrade to empty until then.
        if (error) return [] as any;
        return (data ?? []) as any;
      },
      async getActiveProvider() {
        // phase139 — one row at most is active; set with set_billing_provider().
        const { data, error } = await (client.from as any)('payment_provider_configs')
          .select('provider').eq('is_active', true).limit(1).maybeSingle();
        if (error) return null;
        return ((data as { provider?: string } | null)?.provider ?? null);
      },
      async getAccess() {
        // phase151 — null (→ full access, no banner) until the migration exists.
        const { data, error } = await rpcAny('my_company_access', {});
        if (error) return null;
        return (data ?? null) as import('./adapter').CompanyAccess | null;
      },
    },
    // ── Auth ───────────────────────────────────────────────────────────────
    auth: {
      async signUp({ email, password, first_name, last_name }) {
        // Land the confirmation link on /verify-email so the user sees a clear
        // "Email verified" page. (The redirect URL must be allow-listed in
        // Supabase → Auth → URL Configuration.)
        const emailRedirectTo = typeof window !== 'undefined'
          ? `${authRedirectOrigin()}/verify-email`
          : undefined;
        const full_name = [first_name, last_name].filter(Boolean).join(' ');
        const { data, error } = await client.auth.signUp({
          email, password,
          options: {
            ...(emailRedirectTo ? { emailRedirectTo } : {}),
            ...(full_name ? { data: { first_name, last_name, full_name } } : {}),
          },
        });
        if (error) throw new SupabaseAuthError(error.message);
        if (!data.user) throw new SupabaseAuthError('signUp returned no user');
        return { user_id: data.user.id };
      },
      async signIn({ email, password }) {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw new SupabaseAuthError(error.message);
        if (!data.user) throw new SupabaseAuthError('signIn returned no user');
        return { user_id: data.user.id };
      },
      async signInWithOAuth(provider) {
        // The redirect URL must be allow-listed in Supabase → Auth →
        // URL Configuration (same rule as /verify-email above).
        if (isNative()) {
          // Android app: Custom Tab + deep link back into the app (native/oauth.ts).
          const { startNativeOAuth } = await import('@/native/oauth');
          try {
            await startNativeOAuth(provider);
          } catch (err) {
            throw new SupabaseAuthError(err instanceof Error ? err.message : String(err));
          }
          return;
        }
        const { error } = await client.auth.signInWithOAuth({
          provider,
          options: { redirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw new SupabaseAuthError(error.message);
      },
      async signOut() {
        const { error } = await client.auth.signOut();
        if (error) throw new SupabaseAuthError(error.message);
      },
      async getCurrentUserId() {
        const { data } = await client.auth.getUser();
        return data.user?.id ?? null;
      },
      async getSession() {
        const { data } = await client.auth.getSession();
        const session = data.session;
        if (!session) return null;
        return { user_id: session.user.id, email: session.user.email ?? '' };
      },
      onAuthStateChange(callback) {
        const { data } = client.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
            callback('SIGNED_IN', session?.user.id ?? null);
          } else if (event === 'SIGNED_OUT') {
            callback('SIGNED_OUT', null);
          }
        });
        return () => data.subscription.unsubscribe();
      },
      async sendPasswordResetEmail(email) {
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: `${authRedirectOrigin()}/reset-password`,
        });
        if (error) throw new SupabaseAuthError(error.message);
      },
      async updatePassword(password) {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw new SupabaseAuthError(error.message);
      },
    },

    // ── Companies ──────────────────────────────────────────────────────────
    companies: {
      async list(): Promise<Company[]> {
        const { data, error } = await client.from('companies').select('*');
        assertNoError(error, 'companies.list');
        return data ?? [];
      },
      async getById(id): Promise<Company | null> {
        const { data, error } = await client.from('companies').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'companies.getById');
        return data;
      },
      async update(id, data: CompanyUpdate) {
        // phase172 columns are live but not in the generated types yet — cast through,
        // as contacts and invoices do.
        const { error } = await client.from('companies').update(data as Database['public']['Tables']['companies']['Update']).eq('id', id);
        assertNoError(error, 'companies.update');
      },
      async uploadLogo(company_id, file) {
        const ext = file.name.split('.').pop() ?? 'png';
        const path = `${company_id}/logo.${ext}`;
        const { error } = await client.storage.from('logos').upload(path, file, { upsert: true, contentType: file.type });
        if (error) throw new SupabaseDataError(`uploadLogo: ${error.message}`);
        const { data } = client.storage.from('logos').getPublicUrl(path);
        return data.publicUrl;
      },
      async getPrintConfig(company_id) {
        const { data, error } = await client.from('companies').select('print_config').eq('id', company_id).single();
        assertNoError(error, 'companies.getPrintConfig');
        return (data?.print_config ?? {}) as unknown as import('./adapter').PrintConfig;
      },
      async savePrintConfig(company_id, config) {
        const { error } = await client.from('companies').update({ print_config: config as unknown as import('../types/database').Json }).eq('id', company_id);
        assertNoError(error, 'companies.savePrintConfig');
      },
    },

    // ── Document payment trace ───────────────────────────────────────────────
    // What actually settled a document, read from the settling records
    // themselves (allocations, refunds, bank/cash GL lines) — never from a
    // status flag. Plain client reads, so RLS keeps every row in the caller's
    // own company; nothing here writes.
    documentPayments: {
      async list(doc_type, doc_id) {
        const db = client as unknown as SupabaseClient;
        type Embedded = {
          id: string; payment_number: string | null; date: string; status: string; amount: number;
          reference: string | null; currency: string | null;
          bank_accounts: { name: string; account_type: string | null; account_number: string | null } | null;
          payment_methods: { name: string } | null;
          contacts: { name: string } | null;
        };
        const PAY = 'id, payment_number, date, status, amount, reference, currency, '
          + 'bank_accounts(name, account_type, account_number), payment_methods(name), contacts(name)';
        const fromPayment = (kind: 'payment' | 'refund', p: Embedded, amount: number, discount: number) => ({
          kind, id: p.id, number: p.payment_number, date: p.date, status: p.status,
          amount, discount, currency: p.currency,
          account_name: p.bank_accounts?.name ?? null,
          account_type: p.bank_accounts?.account_type ?? null,
          account_number: p.bank_accounts?.account_number ?? null,
          method: p.payment_methods?.name ?? null,
          reference: p.reference || null,
          counterparty: p.contacts?.name ?? null,
        });

        const out: import('./adapter').DocumentPaymentLine[] = [];

        // 1. Receipts / vendor payments allocated to the document.
        if (doc_type === 'invoice' || doc_type === 'vendor_bill' || doc_type === 'credit_note' || doc_type === 'debit_note') {
          const { data, error } = await db.from('payment_allocations')
            .select(`amount_applied, discount_amount, payments(${PAY})`)
            .eq('doc_type', doc_type).eq('doc_id', doc_id);
          assertNoError(error, 'documentPayments.list allocations');
          for (const r of (data ?? []) as unknown as { amount_applied: number; discount_amount: number | null; payments: Embedded | null }[]) {
            if (r.payments) out.push(fromPayment('payment', r.payments, Number(r.amount_applied), Number(r.discount_amount ?? 0)));
          }
        }

        // 2. Refunds raised against the document (credit / debit notes).
        if (doc_type === 'credit_note' || doc_type === 'debit_note') {
          const { data, error } = await db.from('payments').select(PAY)
            .eq('source_doc_type', doc_type).eq('source_doc_id', doc_id);
          assertNoError(error, 'documentPayments.list refunds');
          for (const p of (data ?? []) as unknown as Embedded[]) out.push(fromPayment('refund', p, Number(p.amount), 0));
        }

        // 3. Expenses are paid when posted: the bank / cash GL line is the proof.
        if (doc_type === 'expense') {
          const { data: banks, error: bErr } = await db.from('bank_accounts')
            .select('coa_account_id, name, account_type, account_number');
          assertNoError(bErr, 'documentPayments.list bank accounts');
          const byCoa = new Map(((banks ?? []) as { coa_account_id: string | null; name: string; account_type: string | null; account_number: string | null }[])
            .filter(b => b.coa_account_id).map(b => [b.coa_account_id as string, b]));
          if (byCoa.size > 0) {
            const { data, error } = await db.from('general_ledger')
              .select('id, date, debit, credit, account_id, reversal_of_id, journal_entries(entry_number, reversed_by_id, reversal_of_id)')
              .eq('related_doc_type', 'expense').eq('related_doc_id', doc_id)
              .in('account_id', [...byCoa.keys()])
              .order('date').order('created_at');
            assertNoError(error, 'documentPayments.list ledger');
            for (const g of (data ?? []) as unknown as { id: string; date: string; debit: number; credit: number; account_id: string; reversal_of_id: string | null;
                journal_entries: { entry_number: string | null; reversed_by_id: string | null; reversal_of_id: string | null } | null }[]) {
              const b = byCoa.get(g.account_id)!;
              const je = g.journal_entries;
              out.push({
                kind: 'ledger', id: g.id, number: je?.entry_number ?? null, date: g.date,
                status: (je?.reversal_of_id || g.reversal_of_id) ? 'reversal' : je?.reversed_by_id ? 'reversed' : 'posted',
                amount: Number(g.credit) - Number(g.debit), discount: 0, currency: null,
                account_name: b.name, account_type: b.account_type, account_number: b.account_number,
                method: null, reference: null, counterparty: null,
              });
            }
          }
        }

        return out.sort((a, b) => a.date.localeCompare(b.date));
      },
    },

    // ── Print Templates (Phase 15) ───────────────────────────────────────────
    // The print_templates / print_template_defaults tables are added by the
    // Phase 15 migration and may not be in the generated Database types until
    // they're regenerated — so we access them through an untyped client handle.
    printTemplates: (() => {
      const db = client as unknown as SupabaseClient;
      type Row = import('./adapter').PrintTemplate;

      const map = (r: Record<string, unknown>): Row =>
        ({ ...r, settings: normalizeSettings(r.settings) }) as unknown as Row;

      const fallback = (company_id: string): Row => ({
        id: '', company_id, name: 'Default Template', template_style: 'classic',
        primary_color: '#0F172A', secondary_color: '#475569', accent_color: '#F5C242', text_color: '#0F172A',
        font_family: 'Inter', font_size: 'medium', logo_position: 'left', logo_size: 'medium',
        is_default: true, settings: DEFAULT_TEMPLATE_SETTINGS,
      });

      return {
        async list(company_id: string): Promise<Row[]> {
          const { data, error } = await db.from('print_templates')
            .select('*').eq('company_id', company_id)
            .order('is_default', { ascending: false }).order('created_at', { ascending: true });
          assertNoError(error, 'printTemplates.list');
          return (data ?? []).map(map);
        },

        async getResolved(company_id: string, documentType): Promise<Row> {
          // 1) per-doc-type default
          const { data: def } = await db.from('print_template_defaults')
            .select('template_id').eq('company_id', company_id).eq('document_type', documentType).maybeSingle();
          if (def?.template_id) {
            const { data: t } = await db.from('print_templates').select('*').eq('id', def.template_id).maybeSingle();
            if (t) return map(t);
          }
          // 2) company-wide default
          const { data: d } = await db.from('print_templates')
            .select('*').eq('company_id', company_id).eq('is_default', true).maybeSingle();
          if (d) return map(d);
          // 3) synthesized classic fallback (table empty / migration not yet run)
          return fallback(company_id);
        },

        async create(company_id: string, template): Promise<Row> {
          const insert = { ...template, company_id, settings: normalizeSettings(template.settings) };
          const { data, error } = await db.from('print_templates').insert(insert).select('*').single();
          assertNoError(error, 'printTemplates.create');
          return map(data);
        },

        async update(id: string, patch): Promise<Row> {
          const body = patch.settings ? { ...patch, settings: normalizeSettings(patch.settings) } : patch;
          const { data, error } = await db.from('print_templates').update(body).eq('id', id).select('*').single();
          assertNoError(error, 'printTemplates.update');
          return map(data);
        },

        async duplicate(id: string, newName: string): Promise<Row> {
          const { data: src, error: e1 } = await db.from('print_templates').select('*').eq('id', id).single();
          assertNoError(e1, 'printTemplates.duplicate.read');
          const { id: _id, created_at: _c, updated_at: _u, ...rest } = src as Record<string, unknown>;
          const { data, error } = await db.from('print_templates')
            .insert({ ...rest, name: newName, is_default: false }).select('*').single();
          assertNoError(error, 'printTemplates.duplicate');
          return map(data);
        },

        async remove(id: string): Promise<void> {
          const { error } = await db.from('print_templates').delete().eq('id', id);
          assertNoError(error, 'printTemplates.remove');
        },

        async setDefault(company_id: string, id: string): Promise<void> {
          // Clear the existing default first (partial unique index allows only one).
          const { error: e1 } = await db.from('print_templates')
            .update({ is_default: false }).eq('company_id', company_id).eq('is_default', true);
          assertNoError(e1, 'printTemplates.setDefault.clear');
          const { error: e2 } = await db.from('print_templates').update({ is_default: true }).eq('id', id);
          assertNoError(e2, 'printTemplates.setDefault.set');
        },

        async setDocTypeDefault(company_id: string, documentType, id: string): Promise<void> {
          const { error } = await db.from('print_template_defaults')
            .upsert({ company_id, document_type: documentType, template_id: id }, { onConflict: 'company_id,document_type' });
          assertNoError(error, 'printTemplates.setDocTypeDefault');
        },

        async listDocTypeDefaults(company_id: string): Promise<Record<string, string>> {
          const { data, error } = await db.from('print_template_defaults')
            .select('document_type, template_id').eq('company_id', company_id);
          assertNoError(error, 'printTemplates.listDocTypeDefaults');
          const out: Record<string, string> = {};
          for (const r of (data ?? []) as { document_type: string; template_id: string }[]) {
            out[r.document_type] = r.template_id;
          }
          return out;
        },

        async clearDocTypeDefault(company_id: string, documentType): Promise<void> {
          const { error } = await db.from('print_template_defaults')
            .delete().eq('company_id', company_id).eq('document_type', documentType);
          assertNoError(error, 'printTemplates.clearDocTypeDefault');
        },

        async uploadLetterhead(company_id: string, file: File): Promise<string> {
          // Same public `logos` bucket and company-prefixed path as the logo;
          // a fresh name per upload so a replaced letterhead is never served stale.
          const ext = (file.name.split('.').pop() ?? 'png').toLowerCase();
          const path = `${company_id}/letterheads/${Date.now()}.${ext}`;
          const { error } = await client.storage.from('logos').upload(path, file, { upsert: false, contentType: file.type });
          if (error) throw new SupabaseDataError(`printTemplates.uploadLetterhead: ${error.message}`);
          return client.storage.from('logos').getPublicUrl(path).data.publicUrl;
        },
      };
    })(),

    // ── Profiles ───────────────────────────────────────────────────────────
    profiles: {
      async getCurrent(): Promise<Profile | null> {
        const { data: userData } = await client.auth.getUser();
        const userId = userData.user?.id;
        if (!userId) return null;
        const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
        assertNoError(error, 'profiles.getCurrent');
        return data;
      },
    },

    // ── Users & Roles (Phase 22) ───────────────────────────────────────────
    // company_invites / role_permissions and the invite RPCs aren't in the
    // generated DB types yet, so reach them through a loosely-typed cast (same
    // pattern as expense_items / save_expense_with_items above).
    users: {
      async listUsers(company_id) {
        const { data, error } = await client.from('profiles').select('*')
          .eq('company_id', company_id).order('created_at', { ascending: true });
        assertNoError(error, 'users.listUsers');
        return (data ?? []) as Profile[];
      },
      async listInvites(company_id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (client as any).from('company_invites').select('*')
          .eq('company_id', company_id).eq('status', 'pending').order('created_at', { ascending: false });
        assertNoError(error as Error | null, 'users.listInvites');
        return (data ?? []) as CompanyInviteRow[];
      },
      async listRolePermissions() {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (client as any).from('role_permissions').select('role, permission');
        assertNoError(error as Error | null, 'users.listRolePermissions');
        return (data ?? []) as { role: AppRole; permission: string }[];
      },
      async inviteUser(email, role) {
        const { data, error } = await rpcAny('invite_user', { p_email: email, p_role: role });
        assertNoError(error as Error | null, 'users.inviteUser');
        return data as string;
      },
      async revokeInvite(invite_id) {
        const { error } = await rpcAny('revoke_invite', { p_invite_id: invite_id });
        assertNoError(error as Error | null, 'users.revokeInvite');
      },
      async setRole(user_id, role) {
        const { error } = await rpcAny('set_user_role', { p_user_id: user_id, p_role: role });
        assertNoError(error as Error | null, 'users.setRole');
      },
      async setActive(user_id, active) {
        const { error } = await rpcAny('set_user_active', { p_user_id: user_id, p_active: active });
        assertNoError(error as Error | null, 'users.setActive');
      },
      async myPendingInvite() {
        const { data, error } = await rpcAny('my_pending_invite', {});
        assertNoError(error as Error | null, 'users.myPendingInvite');
        return (data ?? null) as PendingInvite | null;
      },
      async getInvitePreview(token) {
        const { data, error } = await rpcAny('get_invite_preview', { p_token: token });
        // A malformed token is just "not a valid invite".
        if (error) return null;
        return (data ?? null) as import('./adapter').InvitePreview | null;
      },
      async acceptInvite() {
        const { data, error } = await rpcAny('accept_invite', {});
        assertNoError(error as Error | null, 'users.acceptInvite');
        return data as { company_id: string; role: AppRole };
      },
      // ── Custom roles (Phase 23) ──
      async listRoles() {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (client as any).from('roles').select('id, company_id, key, name, is_system').order('is_system', { ascending: false }).order('name');
        assertNoError(error as Error | null, 'users.listRoles');
        return (data ?? []) as RoleRow[];
      },
      async myPermissions() {
        const { data, error } = await rpcAny('my_permissions', {});
        assertNoError(error as Error | null, 'users.myPermissions');
        return (data ?? []) as string[];
      },
      async createRole(name, permissions) {
        const { data, error } = await rpcAny('create_role', { p_name: name, p_permissions: permissions });
        assertNoError(error as Error | null, 'users.createRole');
        return data as string;
      },
      async updateRole(roleKey, name, permissions) {
        const { error } = await rpcAny('update_role', { p_role_key: roleKey, p_name: name, p_permissions: permissions });
        assertNoError(error as Error | null, 'users.updateRole');
      },
      async deleteRole(roleKey) {
        const { error } = await rpcAny('delete_role', { p_role_key: roleKey });
        assertNoError(error as Error | null, 'users.deleteRole');
      },
      async getUserOverrides(userId) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (client as any).from('user_permission_overrides')
          .select('permission, mode').eq('user_id', userId);
        assertNoError(error as Error | null, 'users.getUserOverrides');
        return (data ?? []) as { permission: string; mode: 'allow' | 'deny' }[];
      },
      async setUserOverrides(userId, allow, deny) {
        const { error } = await rpcAny('set_user_overrides', { p_user_id: userId, p_allow: allow, p_deny: deny });
        assertNoError(error as Error | null, 'users.setUserOverrides');
      },
    },

    // ── Onboarding ─────────────────────────────────────────────────────────
    onboarding: {
      async createCompanyAndProfile(input: OnboardingRpcInput) {
        const { data, error } = await client.rpc('complete_onboarding', { p_data: input as any });
        if (error) throw new SupabaseDataError(`complete_onboarding: ${error.message}`);
        const result = (data as unknown) as { company_id: string; resumed?: boolean; country_updated?: boolean };
        return { company_id: result.company_id, resumed: Boolean(result.resumed), country_updated: Boolean(result.country_updated) };
      },
      async getSetupState(company_id) {
        const [coa, tax, pm, units, wh] = await Promise.all([
          client.from('chart_of_accounts').select('*').eq('company_id', company_id),
          client.from('tax_rates').select('id', { count: 'exact', head: true }).eq('company_id', company_id).not('coa_output_account_id', 'is', null),
          client.from('payment_methods').select('name').eq('company_id', company_id),
          client.from('units_of_measure').select('code').eq('company_id', company_id),
          client.from('warehouses').select('id', { count: 'exact', head: true }).eq('company_id', company_id),
        ]);
        for (const r of [coa, tax, pm, units, wh]) assertNoError(r.error, 'onboarding.getSetupState');
        return {
          coa: (coa.data ?? []) as CoaRow[],
          linked_tax_rates: tax.count ?? 0,
          payment_method_names: (pm.data ?? []).map((r) => r.name),
          unit_codes: (units.data ?? []).map((r) => r.code),
          warehouses: wh.count ?? 0,
        };
      },
      async insertCoaBatch(rows: CoaInsert[]): Promise<CoaRow[]> {
        const { data, error } = await client.from('chart_of_accounts').insert(rows).select();
        assertNoError(error, 'onboarding.insertCoaBatch');
        return (data ?? []) as CoaRow[];
      },
      async insertTaxRate(row: TaxRateInsert) {
        const { error } = await client.from('tax_rates').insert(row);
        assertNoError(error, 'onboarding.insertTaxRate');
      },
      async insertPaymentMethod(row: PaymentMethodInsert) {
        const { error } = await client.from('payment_methods').insert(row);
        assertNoError(error, 'onboarding.insertPaymentMethod');
      },
      async insertUnit(row: UnitInsert) {
        const { error } = await client.from('units_of_measure').insert(row);
        assertNoError(error, 'onboarding.insertUnit');
      },
      async insertWarehouse(row: WarehouseInsert) {
        const { data, error } = await client.from('warehouses').insert(row).select('id').single();
        assertNoError(error, 'onboarding.insertWarehouse');
        return { id: data!.id };
      },
      async insertBankAccount(row: BankAccountInsert) {
        const { error } = await client.from('bank_accounts').insert(row);
        assertNoError(error, 'onboarding.insertBankAccount');
      },
      async getCoaByCodes(company_id, codes) {
        const { data, error } = await client.from('chart_of_accounts').select('*').eq('company_id', company_id).in('code', codes);
        assertNoError(error, 'onboarding.getCoaByCodes');
        return (data ?? []) as CoaRow[];
      },
    },

    // ── Phase 2: Categories ────────────────────────────────────────────────
    /* eslint-disable @typescript-eslint/no-explicit-any --
       The five casts below exist only because `projects` is missing from the
       generated database types; they are removed wholesale when those are
       regenerated. Disabled narrowly so they do not hide anything else. */
    productUnits: {
      // phase155: not in the generated types yet — same cast as below. A
      // database without it has no packs.
      async list(company_id) {
        const out: import('@/lib/packs').ProductUnitRow[] = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await rest('product_units').select('*').eq('company_id', company_id)
            .order('product_id').order('sort_order').order('id').range(from, from + 999);
          if (error && isMissingRelation(error)) return [];
          assertNoError(error, 'productUnits.list');
          out.push(...(data ?? []));
          if ((data ?? []).length < 1000) return out;
        }
      },
      async listForProduct(product_id) {
        const { data, error } = await rest('product_units').select('*').eq('product_id', product_id).order('sort_order').order('created_at');
        if (error && isMissingRelation(error)) return [];
        assertNoError(error, 'productUnits.listForProduct');
        return data ?? [];
      },
      async create(row) {
        const { data, error } = await rest('product_units').insert(row).select().single();
        assertNoError(error, 'productUnits.create');
        return data;
      },
      async update(id, row) {
        const { error } = await rest('product_units').update(row).eq('id', id);
        assertNoError(error, 'productUnits.update');
      },
      async remove(id) {
        const { error } = await rest('product_units').delete().eq('id', id);
        assertNoError(error, 'productUnits.remove');
      },
      async recordAcceptance(doc_type, doc_id) {
        const { error } = await rpcAny('record_pack_acceptance', { p_doc_type: doc_type, p_doc_id: doc_id });
        assertNoError(error as Error | null, 'productUnits.recordAcceptance');
      },
    },
    inventorySettings: {
      // phase153: not in the generated types yet — same cast as below. A
      // database without it has no settings: every feature on, as today.
      async get(company_id) {
        const { data, error } = await (client as any).from('inventory_settings').select('*')
          .eq('company_id', company_id).maybeSingle();
        if (error && isMissingRelation(error)) return null;
        assertNoError(error, 'inventorySettings.get');
        return data ?? null;
      },
      async save(company_id, settings): Promise<void> {
        const { error } = await (client as any).from('inventory_settings')
          .upsert({ company_id, ...settings }, { onConflict: 'company_id' });
        assertNoError(error, 'inventorySettings.save');
      },
    },
    companyConfiguration: {
      // Global v1 (draft migration global01): not in the generated types yet, so
      // the table name goes through the same cast as projects. Results are
      // cast to the hand-written row type.
      async get(company_id): Promise<CompanyConfigurationRow | null> {
        const { data, error } = await (client as any).from('company_configurations').select('*')
          .eq('company_id', company_id).maybeSingle();
        // A database without global01 has no configurations: every company
        // is then a legacy company (legacyConfiguration), exactly as today.
        if (error && isMissingRelation(error)) return null;
        assertNoError(error, 'companyConfiguration.get');
        return (data ?? null) as CompanyConfigurationRow | null;
      },
      async save(input): Promise<void> {
        const { error } = await rpcAny('save_company_configuration', {
          p_taxonomy_version: input.taxonomy_version,
          p_activity_keys: input.activity_keys,
          p_primary_activity_key: input.primary_activity_key,
          p_enabled_modules: input.enabled_modules,
        });
        assertNoError(error as Error | null, 'companyConfiguration.save');
      },
      async hasTransactions(company_id): Promise<boolean> {
        // Same test as global02's guard: any journal entry or stock movement.
        const [je, sl] = await Promise.all([
          client.from('journal_entries').select('id', { count: 'exact', head: true }).eq('company_id', company_id).limit(1),
          client.from('stock_ledger').select('id', { count: 'exact', head: true }).eq('company_id', company_id).limit(1),
        ]);
        assertNoError(je.error, 'companyConfiguration.hasTransactions');
        assertNoError(sl.error, 'companyConfiguration.hasTransactions');
        return (je.count ?? 0) > 0 || (sl.count ?? 0) > 0;
      },
    },
    // Global v1 Phase 6 (global03): not in the generated types yet — same cast
    // as company_configurations; results are cast to the hand-written rows.
    branches: {
      async list(company_id): Promise<BranchRow[]> {
        const { data, error } = await (client as any).from('branches').select('*')
          .eq('company_id', company_id).order('is_default', { ascending: false }).order('name');
        if (error && isMissingRelation(error)) return [];
        assertNoError(error, 'branches.list');
        return (data ?? []) as BranchRow[];
      },
      async create(row: BranchInsert): Promise<BranchRow> {
        const { data, error } = await (client as any).from('branches').insert(row).select().single();
        assertNoError(error, 'branches.create');
        return data as BranchRow;
      },
      async update(id, row: BranchUpdate): Promise<void> {
        const { error } = await (client as any).from('branches').update(row).eq('id', id);
        assertNoError(error, 'branches.update');
      },
      async assignWarehouse(warehouse_id, branch_id): Promise<void> {
        const { error } = await (client as any).from('warehouses').update({ branch_id }).eq('id', warehouse_id);
        assertNoError(error, 'branches.assignWarehouse');
      },
      async listAssignments(company_id): Promise<ProfileBranchRow[]> {
        const { data, error } = await (client as any).from('profile_branches').select('company_id, profile_id, branch_id')
          .eq('company_id', company_id);
        if (error && isMissingRelation(error)) return [];
        assertNoError(error, 'branches.listAssignments');
        return (data ?? []) as ProfileBranchRow[];
      },
      async setAssignments(company_id, profile_id, branch_ids): Promise<void> {
        const { error: dErr } = await (client as any).from('profile_branches').delete()
          .eq('company_id', company_id).eq('profile_id', profile_id);
        assertNoError(dErr, 'branches.setAssignments delete');
        if (branch_ids.length === 0) return;
        const { error } = await (client as any).from('profile_branches')
          .insert(branch_ids.map((branch_id) => ({ company_id, profile_id, branch_id })));
        assertNoError(error, 'branches.setAssignments insert');
      },
      async isRestricted(): Promise<boolean> {
        const { data, error } = await (client as any).rpc('_branch_restricted');
        // Before global06 is applied the function does not exist: nobody is restricted.
        if (error) {
          if (error.code === 'PGRST202' || error.code === '42883') return false;
          assertNoError(error, 'branches.isRestricted');
        }
        return data === true;
      },
      async setAccess(profile_id, access): Promise<void> {
        const { error } = await (client as any).from('profiles').update({ branch_access: access }).eq('id', profile_id);
        assertNoError(error, 'branches.setAccess');
      },
      async setEnforcement(company_id, enabled): Promise<void> {
        const { error } = await (client as any).from('companies').update({ branch_restriction_enabled: enabled }).eq('id', company_id);
        assertNoError(error, 'branches.setEnforcement');
      },
    },
    // Global v1 Phase 7 (global04): one draft per signed-in user and kind.
    setupDrafts: {
      async get(kind): Promise<SetupDraftRow | null> {
        const { data, error } = await (client as any).from('setup_drafts').select('*').eq('kind', kind).maybeSingle();
        if (error && isMissingRelation(error)) return null;
        assertNoError(error, 'setupDrafts.get');
        return (data ?? null) as SetupDraftRow | null;
      },
      async save(kind, step, payload, company_id = null): Promise<void> {
        const { data: auth } = await client.auth.getUser();
        if (!auth.user) throw new SupabaseDataError('setupDrafts.save: not signed in');
        const { error } = await (client as any).from('setup_drafts')
          .upsert({ user_id: auth.user.id, kind, step, payload, company_id }, { onConflict: 'user_id,kind' });
        if (error && isMissingRelation(error)) return;
        assertNoError(error, 'setupDrafts.save');
      },
      async remove(kind): Promise<void> {
        const { error } = await (client as any).from('setup_drafts').delete().eq('kind', kind);
        if (error && isMissingRelation(error)) return;
        assertNoError(error, 'setupDrafts.remove');
      },
    },
    projects: {
      // `projects` is not in the generated database types (they predate
      // phase104), so the table name is reached through the same cast already
      // used for company_invites / roles / user_permission_overrides. Only the
      // table NAME loses typing — every result is cast to the hand-written
      // ProjectRow, so the row shape is still checked at every call site.
      // Drop the casts when the types are regenerated.
      //
      // RLS scopes by company; the explicit eq states the intent and lets the
      // (company_id, status) index be used.
      async list(company_id): Promise<ProjectRow[]> {
        const { data, error } = await (client as any).from('projects').select('*')
          .eq('company_id', company_id).order('created_at', { ascending: false });
        assertNoError(error, 'projects.list');
        return (data ?? []) as ProjectRow[];
      },
      async getById(id): Promise<ProjectRow | null> {
        const { data, error } = await (client as any).from('projects')
          .select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'projects.getById');
        return (data ?? null) as ProjectRow | null;
      },
      // The four tables that carry project_id (phase104). Each read uses the
      // partial project_id index; the explicit company_id states the intent
      // (RLS enforces it). Totals here are for display only — the project's
      // revenue and cost come from the ledger.
      async listDocuments(company_id, project_id): Promise<ProjectDocumentRow[]> {
        const sel = (table: string, cols: string) => (client as any).from(table).select(cols)
          .eq('company_id', company_id).eq('project_id', project_id);
        const [q, inv, bill, exp] = await Promise.all([
          sel('sales_quotes', 'id, quote_number, date, contact_id, status, currency, total_amount'),
          sel('invoices', 'id, invoice_number, date, contact_id, status, currency, total_amount'),
          sel('vendor_bills', 'id, bill_number, date, supplier_id, status, currency, total_amount'),
          sel('expenses', 'id, expense_number, date, supplier_id, status, total_amount'),
        ]);
        assertNoError(q.error, 'projects.listDocuments.quotes');
        assertNoError(inv.error, 'projects.listDocuments.invoices');
        assertNoError(bill.error, 'projects.listDocuments.bills');
        assertNoError(exp.error, 'projects.listDocuments.expenses');
        type Raw = Record<string, unknown>;
        const map = (rows: Raw[] | null, kind: ProjectDocumentRow['kind'], numKey: string, contactKey: string) =>
          (rows ?? []).map((r): ProjectDocumentRow => ({
            kind, id: r.id as string, number: (r[numKey] as string) ?? '', date: r.date as string,
            contact_id: (r[contactKey] as string | null) ?? null, status: r.status as string,
            currency: (r.currency as string | undefined) ?? null, total_amount: Number(r.total_amount ?? 0),
          }));
        return [
          ...map(q.data, 'quote', 'quote_number', 'contact_id'),
          ...map(inv.data, 'invoice', 'invoice_number', 'contact_id'),
          ...map(bill.data, 'vendor_bill', 'bill_number', 'supplier_id'),
          ...map(exp.data, 'expense', 'expense_number', 'supplier_id'),
        ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      },
      async create(row: ProjectInsert): Promise<ProjectRow> {
        const { data, error } = await (client as any).from('projects')
          .insert(row).select().single();
        assertNoError(error, 'projects.create');
        return data! as ProjectRow;
      },
      async update(id, row: ProjectUpdate) {
        const { error } = await (client as any).from('projects').update(row).eq('id', id);
        assertNoError(error, 'projects.update');
      },
      async remove(id) {
        const { error } = await (client as any).from('projects').delete().eq('id', id);
        assertNoError(error, 'projects.remove');
      },
    },
    /* eslint-enable @typescript-eslint/no-explicit-any */

    categories: {
      async list(company_id): Promise<CategoryRow[]> {
        const { data, error } = await client.from('categories').select('*').eq('company_id', company_id).order('sort_order').order('name');
        assertNoError(error, 'categories.list');
        return data ?? [];
      },
      async create(row: CategoryInsert): Promise<CategoryRow> {
        const { data, error } = await client.from('categories').insert(row).select().single();
        assertNoError(error, 'categories.create');
        return data!;
      },
      async update(id, row: CategoryUpdate) {
        const { error } = await client.from('categories').update(row).eq('id', id);
        assertNoError(error, 'categories.update');
      },
      async remove(id) {
        const { error } = await client.from('categories').delete().eq('id', id);
        assertNoError(error, 'categories.remove');
      },
    },

    // ── Phase 2: Brands ────────────────────────────────────────────────────
    brands: {
      async list(company_id): Promise<BrandRow[]> {
        const { data, error } = await client.from('brands').select('*').eq('company_id', company_id).order('name');
        assertNoError(error, 'brands.list');
        return data ?? [];
      },
      async create(row: BrandInsert): Promise<BrandRow> {
        const { data, error } = await client.from('brands').insert(row).select().single();
        assertNoError(error, 'brands.create');
        return data!;
      },
      async update(id, row: BrandUpdate) {
        const { error } = await client.from('brands').update(row).eq('id', id);
        assertNoError(error, 'brands.update');
      },
      async remove(id) {
        const { error } = await client.from('brands').delete().eq('id', id);
        assertNoError(error, 'brands.remove');
      },
      async uploadLogo(company_id, brand_id, file) {
        const ext = file.name.split('.').pop() ?? 'png';
        const path = `${company_id}/brands/${brand_id}/logo.${ext}`;
        const { error } = await client.storage.from('logos').upload(path, file, { upsert: true, contentType: file.type });
        if (error) throw new SupabaseDataError(`brands.uploadLogo: ${error.message}`);
        const { data } = client.storage.from('logos').getPublicUrl(path);
        return data.publicUrl;
      },
      async merge(keep_id, dup_id) {
        const { error } = await rpcAny('merge_brands', { p_keep_id: keep_id, p_dup_id: dup_id });
        assertNoError(error as Error | null, 'brands.merge');
      },
    },

    // ── Phase 2: Warehouses (management) ──────────────────────────────────
    warehouses: {
      async list(company_id): Promise<WarehouseRow[]> {
        const { data, error } = await client.from('warehouses').select('*').eq('company_id', company_id).order('name');
        assertNoError(error, 'warehouses.list');
        return data ?? [];
      },
      async create(row: WarehouseInsert): Promise<WarehouseRow> {
        const { data, error } = await client.from('warehouses').insert(row).select().single();
        assertNoError(error, 'warehouses.create');
        return data!;
      },
      async update(id, row) {
        const { error } = await client.from('warehouses').update(row).eq('id', id);
        assertNoError(error, 'warehouses.update');
      },
      async remove(id) {
        const { error } = await client.from('warehouses').delete().eq('id', id);
        assertNoError(error, 'warehouses.remove');
      },
    },

    // ── Phase 2: Units of Measure (management) ─────────────────────────────
    units: {
      async list(company_id): Promise<UnitRow[]> {
        const { data, error } = await client.from('units_of_measure').select('*').eq('company_id', company_id).order('code');
        assertNoError(error, 'units.list');
        return data ?? [];
      },
      async create(row: UnitInsert): Promise<UnitRow> {
        const { data, error } = await client.from('units_of_measure').insert(row).select().single();
        assertNoError(error, 'units.create');
        return data!;
      },
      async update(id, row) {
        const { error } = await client.from('units_of_measure').update(row).eq('id', id);
        assertNoError(error, 'units.update');
      },
      async remove(id) {
        const { error } = await client.from('units_of_measure').delete().eq('id', id);
        assertNoError(error, 'units.remove');
      },
    },

    // ── Phase 2: Vehicle Makes & Models ────────────────────────────────────
    vehicleMakes: {
      async list(company_id): Promise<VehicleMakeRow[]> {
        const { data, error } = await client.from('vehicle_makes').select('*').eq('company_id', company_id).order('name');
        assertNoError(error, 'vehicleMakes.list');
        return data ?? [];
      },
      async create(row: VehicleMakeInsert): Promise<VehicleMakeRow> {
        const { data, error } = await client.from('vehicle_makes').insert(row).select().single();
        assertNoError(error, 'vehicleMakes.create');
        return data!;
      },
      async update(id, name) {
        const { error } = await client.from('vehicle_makes').update({ name }).eq('id', id);
        assertNoError(error, 'vehicleMakes.update');
      },
      async remove(id) {
        const { error } = await client.from('vehicle_makes').delete().eq('id', id);
        assertNoError(error, 'vehicleMakes.remove');
      },
      async listModels(make_id): Promise<VehicleModelRow[]> {
        const { data, error } = await client.from('vehicle_models').select('*').eq('make_id', make_id).order('name');
        assertNoError(error, 'vehicleMakes.listModels');
        return data ?? [];
      },
      async createModel(row: VehicleModelInsert): Promise<VehicleModelRow> {
        const { data, error } = await client.from('vehicle_models').insert(row).select().single();
        assertNoError(error, 'vehicleMakes.createModel');
        return data!;
      },
      async updateModel(id, row) {
        const { error } = await client.from('vehicle_models').update(row).eq('id', id);
        assertNoError(error, 'vehicleMakes.updateModel');
      },
      async removeModel(id) {
        const { error } = await client.from('vehicle_models').delete().eq('id', id);
        assertNoError(error, 'vehicleMakes.removeModel');
      },
      // ── Phase 32 — deep hierarchy (tables not in generated types → `as any`) ──
      async listGenerations(model_id: string) {
        const { data, error } = await (client.from as any)('vehicle_generations').select('*').eq('model_id', model_id).order('year_from', { nullsFirst: true });
        assertNoError(error, 'vehicleMakes.listGenerations');
        return (data ?? []) as any;
      },
      async createGeneration(row: any) {
        const { data, error } = await (client.from as any)('vehicle_generations').insert(row).select().single();
        assertNoError(error, 'vehicleMakes.createGeneration');
        return data as any;
      },
      async updateGeneration(id: string, row: any) {
        const { error } = await (client.from as any)('vehicle_generations').update(row).eq('id', id);
        assertNoError(error, 'vehicleMakes.updateGeneration');
      },
      async removeGeneration(id: string) {
        const { error } = await (client.from as any)('vehicle_generations').delete().eq('id', id);
        assertNoError(error, 'vehicleMakes.removeGeneration');
      },
      async listVariants(generation_id: string) {
        const { data, error } = await (client.from as any)('vehicle_variants').select('*').eq('generation_id', generation_id).order('label', { nullsFirst: true });
        assertNoError(error, 'vehicleMakes.listVariants');
        return (data ?? []) as any;
      },
      async createVariant(row: any) {
        const { data, error } = await (client.from as any)('vehicle_variants').insert(row).select().single();
        assertNoError(error, 'vehicleMakes.createVariant');
        return data as any;
      },
      async updateVariant(id: string, row: any) {
        const { error } = await (client.from as any)('vehicle_variants').update(row).eq('id', id);
        assertNoError(error, 'vehicleMakes.updateVariant');
      },
      async removeVariant(id: string) {
        const { error } = await (client.from as any)('vehicle_variants').delete().eq('id', id);
        assertNoError(error, 'vehicleMakes.removeVariant');
      },
      async listEngines(_company_id: string) {
        // RLS returns own + system (company_id NULL) engines.
        const { data, error } = await (client.from as any)('vehicle_engines').select('*').order('engine_code');
        assertNoError(error, 'vehicleMakes.listEngines');
        return (data ?? []) as any;
      },
      async createEngine(row: any) {
        const { data, error } = await (client.from as any)('vehicle_engines').insert(row).select().single();
        assertNoError(error, 'vehicleMakes.createEngine');
        return data as any;
      },
      async updateEngine(id: string, row: any) {
        const { error } = await (client.from as any)('vehicle_engines').update(row).eq('id', id);
        assertNoError(error, 'vehicleMakes.updateEngine');
      },
      async removeEngine(id: string) {
        const { error } = await (client.from as any)('vehicle_engines').delete().eq('id', id);
        assertNoError(error, 'vehicleMakes.removeEngine');
      },
      async importVehicles(rows) {
        const { data, error } = await rpcAny('import_vehicles', { p_rows: rows });
        assertNoError(error as Error | null, 'vehicleMakes.importVehicles');
        return data as any;
      },
    },

    // ── Phase 2: Products ──────────────────────────────────────────────────
    products: {
      async listIdentities(company_id): Promise<import('./adapter').ProductIdentityRow[]> {
        return listAllRows<import('./adapter').ProductIdentityRow>('products.listIdentities', () => client
          .from('products')
          .select('id, name, sku, oe_number, barcode')
          .eq('company_id', company_id));
      },
      async list(company_id): Promise<ProductRow[]> {
        return listAllRows<ProductRow>('products.list', () => client.from('products').select('*').eq('company_id', company_id).order('name'));
      },
      async search(company_id, query): Promise<ProductRow[]> {
        if (!query.trim()) return [];
        const q = query.trim();

        // Direct column search
        const { data: direct, error: e1 } = await client
          .from('products')
          .select('*')
          .eq('company_id', company_id)
          .or(`sku.ilike.%${q}%,name.ilike.%${q}%,name_ar.ilike.%${q}%,oe_number.ilike.%${q}%`);
        assertNoError(e1, 'products.search.direct');

        // Supplier code search
        const { data: codehits, error: e2 } = await client
          .from('product_supplier_codes')
          .select('product_id')
          .eq('company_id', company_id)
          .ilike('supplier_sku', `%${q}%`);
        assertNoError(e2, 'products.search.supplierCodes');

        // Cross-reference (replacement) number match. PostgREST can't
        // substring-match an array column, so this is an exact-element hit —
        // a full cross-ref number finds the part. The POS/invoice pickers get
        // full substring matching via the search_products RPC.
        const { data: refhits, error: eRef } = await client
          .from('products')
          .select('id')
          .eq('company_id', company_id)
          .contains('replacement_numbers', [q]);
        assertNoError(eRef, 'products.search.replacementNumbers');

        const extraIds = [
          ...((codehits ?? []).map((r) => r.product_id)),
          ...((refhits ?? []).map((r) => (r as { id: string }).id)),
        ].filter(Boolean) as string[];
        const directIds = new Set((direct ?? []).map((r) => r.id));
        const newIds = extraIds.filter((id) => !directIds.has(id));

        let extra: ProductRow[] = [];
        if (newIds.length > 0) {
          const { data: extraRows, error: e3 } = await client.from('products').select('*').in('id', newIds);
          assertNoError(e3, 'products.search.extraRows');
          extra = extraRows ?? [];
        }

        return [...(direct ?? []), ...extra];
      },
      async smartSearch(input): Promise<import('./adapter').ProductSearchRow[]> {
        // Calls Phase 12.18 search_products RPC. Server-side trigram +
        // exact match; hard-capped at 100 rows.
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('search_products', {
            p_company_id:        input.company_id,
            p_q:                 input.q ?? null,
            p_limit:             input.limit ?? 20,
            p_brand_id:          input.brand_id ?? null,
            p_category_id:       input.category_id ?? null,
            p_include_inactive:  input.include_inactive ?? false,
          });
        assertNoError(error as Error | null, 'products.smartSearch');
        return (data as import('./adapter').ProductSearchRow[]) ?? [];
      },
      async listByModel(company_id, model_id, year?): Promise<ProductRow[]> {
        let q = client
          .from('product_compatibility')
          .select('product_id')
          .eq('model_id', model_id);
        if (year) {
          q = (q as any)
            .or(`year_from.is.null,year_from.lte.${year}`)
            .or(`year_to.is.null,year_to.gte.${year}`);
        }
        const { data: compat, error: e1 } = await q;
        assertNoError(e1, 'products.listByModel.compat');
        const ids = [...new Set((compat ?? []).map((r: any) => r.product_id as string))];
        if (ids.length === 0) return [];
        const { data, error } = await client.from('products').select('*').eq('company_id', company_id).in('id', ids).order('name');
        assertNoError(error, 'products.listByModel');
        return data ?? [];
      },
      async listByVehicle(company_id, opts): Promise<ProductRow[]> {
        // `select('*')` (not specific columns) keeps this working before the Phase 32
        // generation_id/variant_id columns exist; we narrow client-side with null-fallback
        // semantics — a model/generation-level row fits every generation/variant below it.
        let q = client.from('product_compatibility').select('*').eq('model_id', opts.model_id);
        if (opts.year) {
          q = (q as any)
            .or(`year_from.is.null,year_from.lte.${opts.year}`)
            .or(`year_to.is.null,year_to.gte.${opts.year}`);
        }
        const { data: compat, error: e1 } = await q;
        assertNoError(e1, 'products.listByVehicle.compat');
        let rows = (compat ?? []) as any[];
        if (opts.generation_id) rows = rows.filter((r) => !r.generation_id || r.generation_id === opts.generation_id);
        if (opts.variant_id) rows = rows.filter((r) => !r.variant_id || r.variant_id === opts.variant_id);
        const ids = [...new Set(rows.map((r) => r.product_id as string))];
        if (ids.length === 0) return [];
        const { data, error } = await client.from('products').select('*').eq('company_id', company_id).in('id', ids).order('name');
        assertNoError(error, 'products.listByVehicle');
        return data ?? [];
      },
      async getById(id): Promise<ProductRow | null> {
        const { data, error } = await client.from('products').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'products.getById');
        return data;
      },
      async create(row: ProductInsert): Promise<ProductRow> {
        // default_tax_treatment (Phase 58) is live but may not be in the
        // generated Insert type yet — cast through the row shape.
        const { data, error } = await client.from('products').insert(row as Database['public']['Tables']['products']['Insert']).select().single();
        assertNoError(error, 'products.create');
        return data!;
      },
      async update(id, row: ProductUpdate) {
        const { error } = await client.from('products').update(row as Database['public']['Tables']['products']['Update']).eq('id', id);
        assertNoError(error, 'products.update');
      },
      async remove(id) {
        // Master-data children go first — they're attributes of the product,
        // not transaction history. Transaction tables (invoice_items, stock
        // ledger, bills…) reference products ON DELETE RESTRICT, so the DB
        // itself refuses to delete a product that has ever been used.
        await (client.from as any)('product_compatibility').delete().eq('product_id', id);
        await (client.from as any)('product_supplier_codes').delete().eq('product_id', id);
        await (client.from as any)('product_price_levels').delete().eq('product_id', id);
        const { error } = await client.from('products').delete().eq('id', id);
        if (error) {
          if ((error as { code?: string }).code === '23503') {
            throw new SupabaseDataError('PRODUCT_IN_USE');
          }
          assertNoError(error, 'products.remove');
        }
      },
      async uploadImage(company_id, product_id, file) {
        const ext = file.name.split('.').pop() ?? 'jpg';
        const path = `${company_id}/${product_id}/${Date.now()}.${ext}`;
        const { error } = await client.storage.from('products').upload(path, file, { upsert: false, contentType: file.type });
        if (error) throw new SupabaseDataError(`products.uploadImage: ${error.message}`);
        const { data } = client.storage.from('products').getPublicUrl(path);
        return data.publicUrl;
      },
      async listCompatibility(product_id): Promise<ProductCompatibilityRow[]> {
        const { data, error } = await client.from('product_compatibility').select('*').eq('product_id', product_id);
        assertNoError(error, 'products.listCompatibility');
        return data ?? [];
      },
      async addCompatibility(row: ProductCompatibilityInsert): Promise<ProductCompatibilityRow> {
        // `as any` — generation_id/variant_id aren't in the generated insert type yet (Phase 32).
        const { data, error } = await client.from('product_compatibility').insert(row as any).select().single();
        assertNoError(error, 'products.addCompatibility');
        return data!;
      },
      async removeCompatibility(id) {
        const { error } = await client.from('product_compatibility').delete().eq('id', id);
        assertNoError(error, 'products.removeCompatibility');
      },
      async listSupplierCodes(product_id): Promise<ProductSupplierCodeRow[]> {
        const { data, error } = await client.from('product_supplier_codes').select('*').eq('product_id', product_id);
        assertNoError(error, 'products.listSupplierCodes');
        return data ?? [];
      },
      async upsertSupplierCode(row: ProductSupplierCodeInsert) {
        const { error } = await client.from('product_supplier_codes').upsert(row, { onConflict: 'product_id,supplier_id' });
        assertNoError(error, 'products.upsertSupplierCode');
      },
      async removeSupplierCode(id) {
        const { error } = await client.from('product_supplier_codes').delete().eq('id', id);
        assertNoError(error, 'products.removeSupplierCode');
      },
      async listPriceOverrides(product_id): Promise<ProductPriceLevelRow[]> {
        const { data, error } = await client.from('product_price_levels').select('*').eq('product_id', product_id);
        assertNoError(error, 'products.listPriceOverrides');
        return data ?? [];
      },
      async upsertPriceOverride(row: ProductPriceLevelInsert) {
        const { error } = await client.from('product_price_levels').upsert(row, { onConflict: 'product_id,price_level_id' });
        assertNoError(error, 'products.upsertPriceOverride');
      },
      async removePriceOverride(id) {
        const { error } = await client.from('product_price_levels').delete().eq('id', id);
        assertNoError(error, 'products.removePriceOverride');
      },
    },

    // ── Phase 2: Contacts ──────────────────────────────────────────────────
    // ── Geography (Phase 16) — untyped handle until generated types refresh ──
    geography: (() => {
      const db = client as unknown as SupabaseClient;
      type Region = import('./adapter').GeographicRegion;
      return {
        async listRegions(company_id: string, country_code: string): Promise<Region[]> {
          const { data, error } = await db.from('geographic_regions')
            .select('*')
            .eq('country_code', country_code)
            .eq('is_active', true)
            .or(`company_id.is.null,company_id.eq.${company_id}`)
            .order('region_name', { ascending: true });
          assertNoError(error, 'geography.listRegions');
          return (data ?? []) as Region[];
        },
        async createRegion(company_id: string, input): Promise<Region> {
          const { data, error } = await db.from('geographic_regions')
            .insert({
              company_id,
              country_code: input.country_code,
              region_name:  input.region_name,
              region_type:  input.region_type ?? 'region',
              is_system:    false,
            })
            .select('*').single();
          assertNoError(error, 'geography.createRegion');
          return data as Region;
        },
      };
    })(),

    // ── Exchange rates (Phase 17) — untyped handle until generated types refresh ──
    exchangeRates: (() => {
      const db = client as unknown as SupabaseClient;
      type Rate = import('./adapter').ExchangeRate;
      return {
        async list(company_id: string): Promise<Rate[]> {
          const { data, error } = await db.from('exchange_rates')
            .select('*').eq('company_id', company_id)
            .order('effective_date', { ascending: false });
          assertNoError(error, 'exchangeRates.list');
          return (data ?? []) as Rate[];
        },
        async upsert(company_id: string, input): Promise<Rate> {
          const { data, error } = await db.from('exchange_rates')
            .upsert({ company_id, ...input }, { onConflict: 'company_id,from_currency,to_currency,effective_date' })
            .select('*').single();
          assertNoError(error, 'exchangeRates.upsert');
          return data as Rate;
        },
        async remove(id: string): Promise<void> {
          const { error } = await db.from('exchange_rates').delete().eq('id', id);
          assertNoError(error, 'exchangeRates.remove');
        },
        async getRate(company_id: string, from: string, to: string, onDate: string): Promise<number> {
          if (from === to) return 1;
          const { data } = await db.from('exchange_rates')
            .select('exchange_rate')
            .eq('company_id', company_id).eq('from_currency', from).eq('to_currency', to)
            .lte('effective_date', onDate)
            .order('effective_date', { ascending: false }).limit(1).maybeSingle();
          return data?.exchange_rate ? Number(data.exchange_rate) : 1;
        },
      };
    })(),

    contacts: {
      async listIdentities(company_id): Promise<import('./adapter').ContactIdentityRow[]> {
        // Narrow projection, no type filter - a customer sharing a supplier's
        // number is exactly the collision worth catching.
        return listAllRows<import('./adapter').ContactIdentityRow>('contacts.listIdentities', () => client
          .from('contacts')
          .select('id, name, phone, mobile, email, tax_id')
          .eq('company_id', company_id));
      },
      async list(company_id, type = null): Promise<ContactRow[]> {
        // A 'both' contact is a customer AND a supplier, so it belongs in either
        // list; 'both' or no type means every contact. Until 2026-12-03 this was
        // eq('type', type): customer pickers hid 'both' contacts, and the header
        // search, contact export and opening-balance import (which pass 'both'
        // meaning "all") saw ONLY 'both' contacts.
        const types = type === 'customer' ? ['customer', 'both']
                    : type === 'supplier' ? ['supplier', 'both']
                    : null;
        return listAllRows<ContactRow>('contacts.list', () => {
          const q = client.from('contacts').select('*').eq('company_id', company_id);
          return (types ? q.in('type', types) : q).order('name');
        });
      },
      async getById(id): Promise<ContactRow | null> {
        const { data, error } = await client.from('contacts').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'contacts.getById');
        return data;
      },
      async create(row: ContactInsert): Promise<ContactRow> {
        // country_code/region_id/area_id exist in the DB (Phase 16) but may not
        // be in the generated Insert type yet — cast through the row shape.
        const { data, error } = await client.from('contacts').insert(row as Database['public']['Tables']['contacts']['Insert']).select().single();
        assertNoError(error, 'contacts.create');
        return data!;
      },
      async update(id, row: ContactUpdate) {
        const { error } = await client.from('contacts').update(row as Database['public']['Tables']['contacts']['Update']).eq('id', id);
        assertNoError(error, 'contacts.update');
      },
      async remove(id) {
        const { error } = await client.from('contacts').delete().eq('id', id);
        assertNoError(error, 'contacts.remove');
      },
      async smartSearch(input): Promise<import('./adapter').ContactSearchRow[]> {
        // Calls Phase 12.18 search_contacts RPC.
        type Row = import('./adapter').ContactSearchRow;
        const limit = input.limit ?? 20;
        const call = async (p_type: string | null): Promise<Row[]> => {
          const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
            ('search_contacts', {
              p_company_id: input.company_id,
              p_q:          input.q ?? null,
              p_type,
              p_limit:      limit,
            });
          assertNoError(error as Error | null, 'contacts.smartSearch');
          return (data as Row[]) ?? [];
        };
        if (!input.type) return call(null);
        // The RPC matches type exactly, so a customer picker never offered a
        // 'both' contact (one who is a customer AND a supplier). Ask for both
        // kinds and merge by the RPC's own rank (2026-12-03, no DB change).
        const [own, both] = await Promise.all([call(input.type), call('both')]);
        return [...own, ...both]
          .sort((x, y) => (y.match_rank - x.match_rank) || x.name.localeCompare(y.name))
          .slice(0, limit);
      },
      async getAdvanceBalance(company_id, contact_id, account_code = '2400'): Promise<number> {
        // Phase 12.24 — sum of (credit - debit) on the contact-advance
        // GL account for this contact. Positive = customer has paid in
        // advance / overpaid (we owe them); zero = no credit on file.
        // Works for both customer (2400) and supplier (1400) sides.
        // Paged: this balance is the CEILING on a refund, so a truncated sum
        // would understate what a customer is owed and hide the banner that
        // offers it back. The database enforces the real ceiling, but a short
        // read here would silently refuse money that is genuinely theirs.
        const data = await fetchAllPages<{ debit: number; credit: number }>(
          'contacts.getAdvanceBalance',
          (f, t) => client
            .from('general_ledger')
            .select('debit, credit')
            .eq('company_id',  company_id)
            .eq('contact_id',  contact_id)
            .eq('account_code', account_code)
            .range(f, t),
          assertNoError,
        );
        let credit = 0, debit = 0;
        for (const r of data) {
          credit += Number(r.credit ?? 0);
          debit  += Number(r.debit  ?? 0);
        }
        // For 2400 (liability) the natural balance is CR > DR. We return
        // (credit - debit) so a positive number means "customer has credit".
        // For 1400 (asset) the natural balance is DR > CR, so we flip the
        // sign — positive still means "supplier holds OUR money".
        // P4 — 2100 flips for the same reason 1400 does. AP is a liability, so
        // its natural balance is CR > DR (we owe them). A DEBIT balance means
        // the opposite: they owe US, typically a debit note against a bill that
        // was already paid. Flipping keeps one meaning across every account
        // this helper serves — positive always means "they hold our money".
        if (account_code === '1400' || account_code === '2100') return debit - credit;
        return credit - debit;
      },
    },

    // ── Phase 3: Accounting ────────────────────────────────────────────────
    accounting: {
      async postJE(payload: JEPayload): Promise<JEPostResult> {
        const { data, error } = await client.rpc('post_journal_entry', { p_data: payload as any });
        if (error) throw new SupabaseDataError(`accounting.postJE: ${error.message}`);
        const result = data as unknown as JEPostResult;
        return result;
      },
      async reverseJE(je_id, description?): Promise<JEPostResult> {
        const { data, error } = await client.rpc('reverse_journal_entry', {
          p_je_id: je_id, p_description: description ?? null,
        } as any);
        if (error) throw new SupabaseDataError(`accounting.reverseJE: ${error.message}`);
        return data as unknown as JEPostResult;
      },
      async listJEs(company_id, limit = 200): Promise<JournalEntryRow[]> {
        const { data, error } = await client.from('journal_entries').select('*')
          .eq('company_id', company_id).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(limit);
        assertNoError(error, 'accounting.listJEs');
        // Who / reference / note of each entry's source document (doc-details).
        // The document is named on the GL lines (related_doc_*), not the JE.
        const sourced = (data ?? []).filter((je) => je.source_id);
        if (sourced.length === 0) return data ?? [];
        const { data: links } = await client.from('general_ledger')
          .select('journal_entry_id, related_doc_type, related_doc_id')
          .in('journal_entry_id', sourced.map((je) => je.id))
          .not('related_doc_id', 'is', null);
        const docOf = new Map<string, { type: string; id: string }>();
        for (const l of links ?? []) {
          if (!docOf.has(l.journal_entry_id) && l.related_doc_type && l.related_doc_id) {
            docOf.set(l.journal_entry_id, { type: l.related_doc_type, id: l.related_doc_id });
          }
        }
        const jeDocs = await loadDocInfo(client as unknown as SupabaseClient, [...docOf.values()]);
        return (data ?? []).map((je) => {
          const d = docOf.get(je.id);
          return { ...je, details: d ? docDetailsText(jeDocs.get(docKey(d.type, d.id)), 'both') : null };
        });
      },
      async getJEById(id): Promise<JournalEntryRow | null> {
        const { data, error } = await client.from('journal_entries').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'accounting.getJEById');
        return data;
      },
      async getGLLines(je_id): Promise<GeneralLedgerRow[]> {
        const { data, error } = await client.from('general_ledger').select('*').eq('journal_entry_id', je_id).order('debit', { ascending: false });
        assertNoError(error, 'accounting.getGLLines');
        return data ?? [];
      },
      async getTrialBalance(company_id, as_of_date): Promise<TrialBalance> {
        // Every GL row up to as_of_date, paged. A truncated Trial Balance stops
        // netting to zero, which at least looks wrong — the statements below
        // fail less visibly.
        const rows = await fetchAllPages<{ account_code: string; debit: number; credit: number }>(
          'accounting.getTrialBalance',
          (f, t) => client
            .from('general_ledger')
            .select('account_code, debit, credit')
            .eq('company_id', company_id)
            .lte('date', as_of_date)
            .range(f, t),
          assertNoError,
        );

        // Fetch CoA for names and types
        const { data: coa } = await client.from('chart_of_accounts').select('code, name, name_ar, type').eq('company_id', company_id);
        const coaMap = Object.fromEntries((coa ?? []).map((a) => [a.code, a]));

        // Aggregate gross debit + credit per account
        const map: Record<string, { debit: number; credit: number }> = {};
        for (const row of rows ?? []) {
          if (!map[row.account_code]) map[row.account_code] = { debit: 0, credit: 0 };
          map[row.account_code].debit  += row.debit;
          map[row.account_code].credit += row.credit;
        }

        // A proper Trial Balance shows the NET balance per account on
        // whichever side is normal for that account. Accounts whose net
        // is exactly zero (e.g. fully-reversed JEs after a void) are
        // hidden — otherwise the user sees big gross numbers and
        // mistakenly thinks the void didn't work.
        //
        // Net = debit - credit.
        //   net > 0   → show in debit column,  credit = 0
        //   net < 0   → show in credit column, debit  = 0
        //   net ≈ 0   → drop the row entirely
        const EPS = moneyEpsilon();
        const lines: import('./adapter').TrialBalanceLine[] = Object.entries(map)
          .map(([code, v]) => {
            const net = +(v.debit - v.credit).toFixed(moneyDp());
            return {
              account_code: code,
              account_name: coaMap[code]?.name ?? code,
              account_type: coaMap[code]?.type ?? '',
              debit:  net >  EPS ? net      : 0,
              credit: net < -EPS ? -net     : 0,
            };
          })
          .filter(l => l.debit !== 0 || l.credit !== 0)
          .sort((a, b) => a.account_code.localeCompare(b.account_code));

        const total_debit  = lines.reduce((s, l) => s + l.debit,  0);
        const total_credit = lines.reduce((s, l) => s + l.credit, 0);
        return { lines, total_debit, total_credit, as_of_date };
      },
      async getLedgerEntries(company_id, account_code, from, to): Promise<LedgerEntry[]> {
        const { data: glRows, error: e1 } = await client
          .from('general_ledger')
          .select('id, date, debit, credit, description, journal_entry_id, related_doc_type, related_doc_id')
          .eq('company_id', company_id)
          .eq('account_code', account_code)
          .gte('date', from)
          .lte('date', to)
          .order('date')
          .order('created_at');
        assertNoError(e1, 'accounting.getLedgerEntries.gl');

        // Fetch entry numbers + reversal links + JE-level source for JE ids
        const jeIds = [...new Set((glRows ?? []).map((r) => r.journal_entry_id))];
        const jeMap: Record<string, {
          entry_number: string;
          reversed_by_id: string | null;
          reversal_of_id: string | null;
          source_type: string;
          source_id: string | null;
        }> = {};
        if (jeIds.length > 0) {
          const { data: jes } = await client
            .from('journal_entries')
            .select('id, entry_number, reversed_by_id, reversal_of_id, source_type, source_id')
            .in('id', jeIds);
          for (const je of jes ?? []) {
            jeMap[je.id] = {
              entry_number:   je.entry_number,
              reversed_by_id: (je as any).reversed_by_id ?? null,
              reversal_of_id: (je as any).reversal_of_id ?? null,
              source_type:    (je as any).source_type ?? '',
              source_id:      (je as any).source_id ?? null,
            };
          }
        }

        // Source documents — number plus who / reference / note (doc-details),
        // one batch query per document type present.
        const docInfo = await loadDocInfo(client as unknown as SupabaseClient, (glRows ?? []).map((r) => {
          const je = jeMap[r.journal_entry_id];
          return { type: (r as any).related_doc_type || je?.source_type || '', id: (r as any).related_doc_id || je?.source_id || '' };
        }));

        let running = 0;
        return (glRows ?? []).map((r) => {
          running += r.debit - r.credit;
          const jeInfo = jeMap[r.journal_entry_id];
          const srcType = (r as any).related_doc_type || jeInfo?.source_type || '';
          const srcId   = (r as any).related_doc_id || jeInfo?.source_id || null;
          return {
            id: r.id,
            journal_entry_id: r.journal_entry_id ?? null,
            date: r.date,
            entry_number: jeInfo?.entry_number ?? '',
            description: r.description ?? '',
            debit: r.debit,
            credit: r.credit,
            running_balance: running,
            source_type: srcType,
            source_id: srcId,
            source_number: srcId ? (docInfo.get(docKey(srcType, srcId))?.number ?? null) : null,
            details: srcId ? docDetailsText(docInfo.get(docKey(srcType, srcId)), r.debit > 0 ? 'debit' : 'credit') : null,
            reversed_by_id: jeInfo?.reversed_by_id ?? null,
            reversal_of_id: jeInfo?.reversal_of_id ?? null,
          };
        });
      },
      async setPeriodLock(company_id, lock_date): Promise<void> {
        const { error } = await client.from('companies').update({ period_lock_date: lock_date } as any).eq('id', company_id);
        assertNoError(error, 'accounting.setPeriodLock');
      },

      // ── AC-1.2: Year-End Close ───────────────────────────────────────────
      async listFiscalYearCloses(company_id): Promise<FiscalYearClose[]> {
        const { data, error } = await client
          .from('fiscal_year_closes' as any)
          .select('*')
          .eq('company_id', company_id)
          .order('fiscal_year', { ascending: false });
        if (error) {
          // phase56 migration not yet applied → no closes to show, not a crash.
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`accounting.listFiscalYearCloses: ${error.message}`);
        }
        return (data ?? []) as unknown as FiscalYearClose[];
      },

      async getNextCloseableFiscalYear(company_id): Promise<number | null> {
        // Fiscal-year boundary (month/day) comes from companies.fiscal_year_start.
        const { data: company, error: cErr } = await client
          .from('companies').select('fiscal_year_start').eq('id', company_id).maybeSingle();
        assertNoError(cErr, 'accounting.getNextCloseableFiscalYear:company');
        const fyStartRaw = (company as any)?.fiscal_year_start as string | null | undefined;
        if (!fyStartRaw) return null;
        const boundary = new Date(fyStartRaw);
        const month = boundary.getUTCMonth();   // 0-based
        const day   = boundary.getUTCDate();

        // Earliest GL activity → the earliest fiscal year that could ever close.
        const { data: firstRows, error: gErr } = await client
          .from('general_ledger').select('date').eq('company_id', company_id)
          .order('date', { ascending: true }).limit(1);
        assertNoError(gErr, 'accounting.getNextCloseableFiscalYear:firstGL');
        const firstDate = (firstRows as any)?.[0]?.date as string | undefined;
        if (!firstDate) return null;   // no activity → nothing to close

        const fyOf = (isoDate: string): number => {
          const d = new Date(isoDate);
          const boundaryThisYear = Date.UTC(d.getUTCFullYear(), month, day);
          return d.getTime() >= boundaryThisYear ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
        };
        const fyEnd = (fy: number): string => {
          const end = new Date(Date.UTC(fy + 1, month, day));
          end.setUTCDate(end.getUTCDate() - 1);
          return end.toISOString().slice(0, 10);
        };

        // Which years are already closed (empty set if the table isn't applied yet).
        const { data: closesData, error: clErr } = await client
          .from('fiscal_year_closes' as any).select('fiscal_year, status').eq('company_id', company_id);
        const closed = new Set<number>();
        if (clErr) {
          if (!isMissingRelation(clErr)) throw new SupabaseDataError(`accounting.getNextCloseableFiscalYear:closes: ${clErr.message}`);
        } else {
          for (const r of (closesData ?? []) as any[]) if (r.status === 'closed') closed.add(Number(r.fiscal_year));
        }

        const earliestFY = fyOf(firstDate);
        const today = new Date().toISOString().slice(0, 10);
        // Walk forward from the earliest active year; the first ended, un-closed
        // year is the next to close (its priors are already closed because we
        // skip closed years in order). Matches the RPC's sequential guard.
        for (let fy = earliestFY; fyEnd(fy) <= today; fy++) {
          if (!closed.has(fy)) return fy;
        }
        return null;   // every ended year already closed
      },

      async previewYearEndClose(company_id, fiscal_year): Promise<YearEndClosePreview> {
        const { data: company, error: cErr } = await client
          .from('companies').select('fiscal_year_start, period_lock_date').eq('id', company_id).maybeSingle();
        assertNoError(cErr, 'accounting.previewYearEndClose:company');
        const fyStartRaw = (company as any)?.fiscal_year_start as string | null | undefined;
        const currentLock = ((company as any)?.period_lock_date as string | null | undefined) ?? null;
        const boundary = new Date(fyStartRaw ?? `${fiscal_year}-01-01`);
        const month = boundary.getUTCMonth();
        const day   = boundary.getUTCDate();
        const fyStart = new Date(Date.UTC(fiscal_year, month, day)).toISOString().slice(0, 10);
        const fyEndDate = new Date(Date.UTC(fiscal_year + 1, month, day));
        fyEndDate.setUTCDate(fyEndDate.getUTCDate() - 1);
        const fyEnd = fyEndDate.toISOString().slice(0, 10);

        // Same aggregation as both the P&L report and the close RPC: income +
        // expense GL in the window, EXCLUDING prior year-end-close legs. Parity
        // by construction — the preview total equals the P&L net profit, and
        // the legs equal what close_fiscal_year() will post.
        const { data, error } = await client
          .from('general_ledger')
          .select('account_code, debit, credit, chart_of_accounts!inner(name, type), journal_entries(source_type)')
          .eq('company_id', company_id)
          .gte('date', fyStart)
          .lte('date', fyEnd);
        assertNoError(error, 'accounting.previewYearEndClose');

        const byCode: Record<string, { name: string; type: string; debit: number; credit: number }> = {};
        for (const row of data ?? []) {
          const je = row.journal_entries as unknown as { source_type: string } | null;
          if (je?.source_type === 'year_end_close') continue;
          const coa = row.chart_of_accounts as unknown as { name: string; type: string };
          if (!['income', 'expense'].includes(coa.type)) continue;
          if (!byCode[row.account_code]) byCode[row.account_code] = { name: coa.name, type: coa.type, debit: 0, credit: 0 };
          byCode[row.account_code].debit  += Number(row.debit);
          byCode[row.account_code].credit += Number(row.credit);
        }

        const round2 = (n: number) => roundMoneyPlain(n);
        const lines: YearEndCloseLine[] = [];
        let totalIncome = 0, totalExpenses = 0, incomeCount = 0, expenseCount = 0;
        for (const [code, v] of Object.entries(byCode)) {
          if (v.type === 'income') totalIncome  += (v.credit - v.debit);   // income normal = credit
          else                     totalExpenses += (v.debit - v.credit);   // expense normal = debit
          // Close leg zeroes the account by reversing its net balance.
          const dr = round2(Math.max(v.credit - v.debit, 0));   // clear a credit balance (income)
          const cr = round2(Math.max(v.debit - v.credit, 0));   // clear a debit balance (expense)
          if (dr === 0 && cr === 0) continue;                    // net-zero account → no leg
          if (v.type === 'income') incomeCount++; else expenseCount++;
          lines.push({ account_code: code, account_name: v.name, account_type: v.type, debit: dr, credit: cr });
        }
        totalIncome = round2(totalIncome);
        totalExpenses = round2(totalExpenses);
        const netIncome = round2(totalIncome - totalExpenses);

        // Retained Earnings (3100) — the receiving equity account.
        const { data: reAcct } = await client
          .from('chart_of_accounts').select('name').eq('company_id', company_id).eq('code', '3100').maybeSingle();
        const reName = (reAcct as any)?.name ?? null;

        const hasActivity = lines.length > 0;
        // RE leg: profit → credit RE; loss → debit RE; exactly zero → no leg.
        if (hasActivity && netIncome > 0) {
          lines.push({ account_code: '3100', account_name: reName ?? 'Retained Earnings', account_type: 'equity', debit: 0, credit: netIncome });
        } else if (hasActivity && netIncome < 0) {
          lines.push({ account_code: '3100', account_name: reName ?? 'Retained Earnings', account_type: 'equity', debit: round2(-netIncome), credit: 0 });
        }

        const periodLockAfter = currentLock && currentLock > fyEnd ? currentLock : fyEnd;

        return {
          fiscal_year,
          fiscal_year_start: fyStart,
          fiscal_year_end: fyEnd,
          total_income: totalIncome,
          total_expenses: totalExpenses,
          net_income: netIncome,
          income_account_count: incomeCount,
          expense_account_count: expenseCount,
          journal_line_count: hasActivity ? lines.length : 0,
          retained_earnings_code: '3100',
          retained_earnings_name: reName,
          period_lock_after: periodLockAfter,
          current_lock_date: currentLock,
          has_activity: hasActivity,
          lines,
        };
      },

      async closeFiscalYear(fiscal_year): Promise<YearEndCloseResult> {
        const { data, error } = await client.rpc('close_fiscal_year' as any, { p_fiscal_year: fiscal_year } as any);
        if (error) throw new SupabaseDataError(`accounting.closeFiscalYear: ${error.message}`);
        return data as unknown as YearEndCloseResult;
      },

      async reopenFiscalYear(fiscal_year): Promise<YearEndReopenResult> {
        const { data, error } = await client.rpc('reopen_fiscal_year' as any, { p_fiscal_year: fiscal_year } as any);
        if (error) throw new SupabaseDataError(`accounting.reopenFiscalYear: ${error.message}`);
        return data as unknown as YearEndReopenResult;
      },

      // ── AC-3: VAT/GST filing register ────────────────────────────────────
      async listTaxFilings(company_id): Promise<TaxFiling[]> {
        const { data, error } = await client
          .from('tax_filings' as any)
          .select('*')
          .eq('company_id', company_id)
          .order('period_start', { ascending: false });
        if (error) {
          // phase57 not applied yet → no filings, not a crash.
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`accounting.listTaxFilings: ${error.message}`);
        }
        return (data ?? []) as unknown as TaxFiling[];
      },

      async fileTaxReturn(input: FileTaxReturnInput): Promise<TaxFileResult> {
        const { data, error } = await client.rpc('file_tax_return' as any, {
          p_jurisdiction: input.jurisdiction,
          p_period_type: input.period_type,
          p_period_start: input.period_start,
          p_period_end: input.period_end,
          p_output_tax: input.output_tax,
          p_input_tax: input.input_tax,
          p_net_payable: input.net_payable,
          p_boxes: input.boxes as any,
          p_reconciliation: input.reconciliation as any,
          p_reference: input.reference ?? null,
        } as any);
        if (error) throw new SupabaseDataError(`accounting.fileTaxReturn: ${error.message}`);
        return data as unknown as TaxFileResult;
      },

      async reopenTaxReturn(filing_id): Promise<TaxReopenResult> {
        const { data, error } = await client.rpc('reopen_tax_return' as any, { p_filing_id: filing_id } as any);
        if (error) throw new SupabaseDataError(`accounting.reopenTaxReturn: ${error.message}`);
        return data as unknown as TaxReopenResult;
      },
    },

    // ── Phase 3: Stock Ledger ──────────────────────────────────────────────
    stockLedger: {
      async postMovement(payload: StockMovementPayload): Promise<StockLedgerRow> {
        // Compute running_qty and running_avg_cost
        const balance = await (this as any).getBalance(payload.company_id, payload.product_id, payload.warehouse_id);
        const old_qty  = balance.quantity;
        const old_mac  = balance.unit_cost;
        const new_qty  = old_qty + payload.direction * payload.quantity;

        let new_mac = old_mac;
        if (payload.direction === 1) {
          new_mac = old_qty + payload.quantity > 0
            ? (old_mac * old_qty + payload.unit_cost * payload.quantity) / (old_qty + payload.quantity)
            : payload.unit_cost;
        }

        const row = {
          company_id:       payload.company_id,
          product_id:       payload.product_id,
          warehouse_id:     payload.warehouse_id,
          date:             payload.date,
          type:             payload.type,
          direction:        payload.direction,
          quantity:         payload.quantity,
          unit_cost:        payload.unit_cost,
          total_cost:       payload.quantity * payload.unit_cost,
          running_qty:      new_qty,
          running_avg_cost: new_mac,
          related_doc_type: payload.related_doc_type ?? null,
          related_doc_id:   payload.related_doc_id ?? null,
          notes:            payload.notes ?? null,
        };
        const { data, error } = await client.from('stock_ledger').insert(row).select().single();
        assertNoError(error, 'stockLedger.postMovement');
        return data!;
      },
      async getBalance(company_id, product_id, warehouse_id): Promise<StockBalance> {
        const data = await fetchAllPages<{ warehouse_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }>(
          'stockLedger.getBalance',
          (f, t) => client.from('stock_ledger')
            .select('warehouse_id, direction, quantity, running_avg_cost')
            .eq('company_id', company_id).eq('product_id', product_id)
            .order('seq' as never).range(f, t),
          assertNoError);
        // Sum direction × quantity over ALL rows (including reversals).
        // Previously we picked latest row by created_at + excluded
        // reversals — wrong because (a) reversal rows are legitimate
        // movements that should net out, and (b) multiple rows in one
        // transaction share created_at, making the "latest" non-deterministic.
        let qty = 0;
        let mac = 0;
        for (const r of (data ?? []) as { warehouse_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }[]) {
          if (r.warehouse_id === warehouse_id) qty += Number(r.direction ?? 0) * Number(r.quantity ?? 0);
          // The average is company-wide (Document 3): the product's latest
          // non-zero value, whichever warehouse moved last.
          const c = Number(r.running_avg_cost ?? 0);
          if (c > 0) mac = c;
        }
        return { product_id, warehouse_id, quantity: qty, unit_cost: mac, total_value: qty * mac };
      },
      async getMAC(company_id, product_id): Promise<number> {
        // MAC is company-wide: take the most recent running_avg_cost across all warehouses
        const { data, error } = await client
          .from('stock_ledger')
          .select('running_avg_cost')
          .eq('company_id', company_id)
          .eq('product_id', product_id)
          .is('reversal_of_id', null)
          .order('seq' as never, { ascending: false })
          .limit(1);
        assertNoError(error, 'stockLedger.getMAC');
        return (data?.[0]?.running_avg_cost as unknown as number) ?? 0;
      },
      async getLedger(company_id, product_id, warehouse_id?): Promise<StockLedgerRow[]> {
        let q = client.from('stock_ledger').select('*')
          .eq('company_id', company_id).eq('product_id', product_id);
        if (warehouse_id) q = q.eq('warehouse_id', warehouse_id);
        const { data, error } = await q.order('date').order('created_at');
        assertNoError(error, 'stockLedger.getLedger');
        return data ?? [];
      },
      async postOpeningStock(input): Promise<{ stock_ledger_id: string; journal_entry_id: string; entry_number: string; total_value: number }> {
        // Phase 12.28 — wizard-driven one-shot opening balance.
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('post_opening_stock', {
            p_product_id:   input.product_id,
            p_warehouse_id: input.warehouse_id,
            p_quantity:     input.quantity,
            p_unit_cost:    input.unit_cost,
            p_date:         input.date ?? null,
          });
        assertNoError(error as Error | null, 'stockLedger.postOpeningStock');
        return data as { stock_ledger_id: string; journal_entry_id: string; entry_number: string; total_value: number };
      },
      // Phase 14.15 — list all opening-stock rows for the Opening Inventory wizard.
      async listOpeningStock(company_id) {
        const { data, error } = await (client.from('stock_ledger') as any)
          .select(`
            id,
            product_id,
            warehouse_id,
            quantity,
            unit_cost,
            total_cost,
            date,
            products ( sku, name ),
            warehouses ( name )
          `)
          .eq('company_id', company_id)
          .eq('type', 'opening_balance')
          .order('date', { ascending: false });
        assertNoError(error as Error | null, 'stockLedger.listOpeningStock');
        return ((data ?? []) as any[]).map((r) => ({
          stock_ledger_id: r.id as string,
          product_id:      r.product_id as string,
          sku:             (r.products?.sku ?? '') as string,
          product_name:    (r.products?.name ?? '') as string,
          warehouse_id:    r.warehouse_id as string,
          warehouse_name:  (r.warehouses?.name ?? '') as string,
          quantity:        Number(r.quantity),
          unit_cost:       Number(r.unit_cost),
          total_cost:      Number(r.total_cost),
          date:            r.date as string,
        }));
      },
      // Phase 14.16b — void an opening stock entry (reverses GL JE + removes stock_ledger row).
      async voidOpeningStock(stock_ledger_id) {
        const { error } = await client.rpc('void_opening_stock' as any, {
          p_stock_ledger_id: stock_ledger_id,
        });
        assertNoError(error as Error | null, 'stockLedger.voidOpeningStock');
      },
      async getCurrentStockMap(company_id): Promise<Record<string, { qty: number; mac: number }>> {
        // Single query, then SUM(direction × quantity) per product across
        // all warehouses + take latest non-zero running_avg_cost as MAC.
        // Matches the dashboard / valuation approach so numbers stay
        // consistent app-wide.
        // Paged: the server returns at most 1,000 rows per request, so a single
        // query silently lost every newer movement once there were more.
        const data = await fetchAllPages<{ product_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }>(
          'stockLedger.getCurrentStockMap',
          (f, t) => client.from('stock_ledger')
            .select('product_id, direction, quantity, running_avg_cost')
            .eq('company_id', company_id)
            .order('seq' as never)   // "latest" below means latest by seq
            .range(f, t),
          assertNoError);
        const map: Record<string, { qty: number; mac: number }> = {};
        for (const r of (data ?? []) as { product_id: string | null; direction: number | null; quantity: number | null; running_avg_cost: number | null }[]) {
          if (!r.product_id) continue;
          if (!map[r.product_id]) map[r.product_id] = { qty: 0, mac: 0 };
          map[r.product_id].qty += Number(r.direction ?? 0) * Number(r.quantity ?? 0);
          const c = Number(r.running_avg_cost ?? 0);
          // MAC is constant within a transaction; keep last non-zero.
          if (c > 0) map[r.product_id].mac = c;
        }
        return map;
      },
    },

    // ── Phase 3: Chart of Accounts ────────────────────────────────────────
    coa: {
      async list(company_id): Promise<CoaRow[]> {
        const { data, error } = await client.from('chart_of_accounts').select('*').eq('company_id', company_id).order('code');
        assertNoError(error, 'coa.list');
        return data ?? [];
      },
      async create(row: CoaInsert): Promise<CoaRow> {
        const { data, error } = await client.from('chart_of_accounts').insert(row).select().single();
        assertNoError(error, 'coa.create');
        return data!;
      },
      // Phase 14.10 — edit CoA row. Client-side gating decides which
      // fields to send for system accounts; the DB itself accepts any
      // column so a future migration could harden if needed.
      async update(id, row): Promise<CoaRow> {
        const { data, error } = await client.from('chart_of_accounts').update(row).eq('id', id).select().single();
        assertNoError(error, 'coa.update');
        return data!;
      },
      // Phase 14.10 — soft-delete (is_active=false). Guards:
      //   - refuse if is_system=true
      //   - refuse if any general_ledger row references this account
      //     (we don't want orphaned history with no visible parent)
      async deactivate(id) {
        // Read the row first so we can guard system accounts.
        const { data: row, error: readErr } = await client
          .from('chart_of_accounts').select('id, is_system, code, name')
          .eq('id', id).single();
        assertNoError(readErr, 'coa.deactivate/read');
        if (row?.is_system) {
          throw new Error(`Cannot deactivate system account ${row.code} ${row.name} — it's used by built-in RPCs.`);
        }
        // Balance guard. History alone is no reason to refuse: the ledger
        // keeps every line forever, so "reverse the entries first" could
        // never succeed. What must not happen is hiding an account that
        // still carries money. Sum EVERY line (reversals included) — that is
        // the true balance however long a reversal chain is. Paged so the
        // PostgREST 1000-row cap can never truncate the sum.
        let net = 0;
        for (let from = 0; ; from += 1000) {
          const { data: page, error: glErr } = await client
            .from('general_ledger').select('debit, credit')
            .eq('account_id', id).order('id').range(from, from + 999);
          assertNoError(glErr, 'coa.deactivate/balance');
          for (const r of (page ?? []) as { debit: number | null; credit: number | null }[]) {
            net += Number(r.debit ?? 0) - Number(r.credit ?? 0);
          }
          if (!page || page.length < 1000) break;
        }
        if (Math.abs(net) > moneyEpsilon()) {
          throw new Error(
            `Cannot deactivate ${row?.code} ${row?.name} — it still has a balance of ${net.toFixed(moneyDp())}. ` +
            `Post an entry that brings it to zero first.`
          );
        }
        // A bank/cash account still pointing here would post to a hidden account.
        const { data: banks, error: bankErr } = await client
          .from('bank_accounts').select('name').eq('coa_account_id', id).eq('is_active', true);
        assertNoError(bankErr, 'coa.deactivate/banks');
        if (banks && banks.length > 0) {
          throw new Error(
            `Cannot deactivate ${row?.code} ${row?.name} — bank account "${banks.map((b) => b.name).join('", "')}" ` +
            `uses it. Delete or deactivate that bank account first (Banking → Bank Accounts).`
          );
        }
        const { error } = await client.from('chart_of_accounts').update({ is_active: false }).eq('id', id);
        assertNoError(error, 'coa.deactivate');
      },
      async activate(id) {
        const { error } = await client.from('chart_of_accounts').update({ is_active: true }).eq('id', id);
        assertNoError(error, 'coa.activate');
      },
      async createWithOptionalBank(input) {
        // Phase 14.14p — atomic CoA + bank insert. The RPC wraps both in one
        // transaction; if the bank insert fails, the CoA insert rolls back.
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('create_coa_with_optional_bank', {
          p_coa:  input.coa as unknown as Record<string, unknown>,
          p_bank: input.bank as unknown as Record<string, unknown> | null,
        });
        assertNoError(error as Error | null, 'coa.createWithOptionalBank');
        const out = data as { coa_id: string; bank_id: string | null };
        return { coa_id: out.coa_id, bank_id: out.bank_id ?? null };
      },
    },

    // ── Phase 2: Price Levels ──────────────────────────────────────────────
    priceLevels: {
      async list(company_id): Promise<PriceLevelRow[]> {
        const { data, error } = await client.from('price_levels').select('*').eq('company_id', company_id).order('sort_order').order('name');
        assertNoError(error, 'priceLevels.list');
        return data ?? [];
      },
      async create(row: PriceLevelInsert): Promise<PriceLevelRow> {
        const { data, error } = await client.from('price_levels').insert(row).select().single();
        assertNoError(error, 'priceLevels.create');
        return data!;
      },
      async update(id, row: PriceLevelUpdate) {
        const { error } = await client.from('price_levels').update(row).eq('id', id);
        assertNoError(error, 'priceLevels.update');
      },
      async remove(id) {
        const { error } = await client.from('price_levels').delete().eq('id', id);
        assertNoError(error, 'priceLevels.remove');
      },
    },

    // ── Phase 4: Tax Rates ────────────────────────────────────────────────
    taxRates: {
      async list(company_id): Promise<TaxRateRow[]> {
        const { data, error } = await client.from('tax_rates').select('*')
          .eq('company_id', company_id).eq('is_active', true).order('name');
        assertNoError(error, 'taxRates.list');
        return data ?? [];
      },
      async listAll(company_id): Promise<TaxRateRow[]> {
        const { data, error } = await client.from('tax_rates').select('*')
          .eq('company_id', company_id).order('name');
        assertNoError(error, 'taxRates.listAll');
        return data ?? [];
      },
      async create(row): Promise<TaxRateRow> {
        const { data, error } = await client.from('tax_rates').insert(row).select().single();
        assertNoError(error, 'taxRates.create');
        return data!;
      },
      async update(id, patch): Promise<void> {
        const { error } = await client.from('tax_rates').update(patch).eq('id', id);
        assertNoError(error, 'taxRates.update');
      },
      async seedDefaults(company_id): Promise<void> {
        const DEFAULTS = [
          { name: 'VAT 5%',          tax_type: 'standard',  rate: 5.00,  is_active: true },
          { name: 'Zero-rated (0%)', tax_type: 'zero_rated', rate: 0.00, is_active: true },
          { name: 'Exempt',          tax_type: 'exempt',     rate: 0.00, is_active: true },
        ];
        // Check which tax_types already exist for this company
        const { data: existing } = await client.from('tax_rates').select('tax_type')
          .eq('company_id', company_id);
        const existingTypes = new Set((existing ?? []).map(r => r.tax_type));
        const toInsert = DEFAULTS.filter(d => !existingTypes.has(d.tax_type))
          .map(d => ({ ...d, company_id }));
        if (toInsert.length === 0) return;
        const { error } = await client.from('tax_rates').insert(toInsert);
        assertNoError(error, 'taxRates.seedDefaults');
      },
    },

    // ── Phase 4: Bank Accounts ────────────────────────────────────────────
    backup: {
      async exportAll(company_id, onProgress): Promise<import('./adapter').BackupResult> {
        const { BACKUP_TABLES, BACKUP_UNSCOPED, BACKUP_VIA_FUNCTION } = await import('@/lib/backup-manifest');
        // Tables closed to direct reads: one call per function, cached here.
        const viaFn: Record<string, { data: Record<string, unknown[]> | null; error: string | null }> = {};
        const readViaFunction = async (fn: string) => {
          if (!viaFn[fn]) {
            const { data, error } = await (
              client.rpc as unknown as (f: string) => Promise<{ data: unknown; error: { message: string } | null }>
            )(fn);
            viaFn[fn] = { data: (data ?? null) as Record<string, unknown[]> | null, error: error?.message ?? null };
          }
          return viaFn[fn]!;
        };

        // PostgREST caps a response at 1000 rows. A plain select therefore
        // SUCCEEDS and returns a short answer, which is the exact failure a
        // backup must never have: complete-looking and missing data. So every
        // table is paged explicitly, and hitting the ceiling is reported
        // rather than silently accepted.
        const PAGE = 1000;
        const MAX_PAGES = 200;            // 200k rows per table

        // The generated DB types restrict `from()` to a literal union of table
        // names, and they are also stale (they predate several migrations).
        // The backup walks a manifest of table names, so it needs the string
        // form. Narrow, `any`-free, and justified per AGENTS.md 9.1.
        type Pageable = {
          eq: (col: string, val: string) => Pageable;
          range: (from: number, to: number) => Promise<{
            data: unknown; error: { message: string } | null;
          }>;
        };
        const fromAnyTable = (t: string) =>
          (client.from as unknown as (name: string) => { select: (cols: string) => Pageable })(t);

        const out: import('./adapter').BackupTable[] = [];
        for (let i = 0; i < BACKUP_TABLES.length; i++) {
          const table = BACKUP_TABLES[i]!;
          onProgress?.(table, i, BACKUP_TABLES.length);

          const rows: Record<string, unknown>[] = [];
          let truncated = false;
          let failure: string | undefined;

          const fn = BACKUP_VIA_FUNCTION[table];
          if (fn) {
            const r = await readViaFunction(fn);
            if (r.error) failure = r.error;
            else rows.push(...((r.data?.[table] ?? []) as Record<string, unknown>[]));
            out.push({ table, rows, truncated, ...(failure ? { error: failure } : {}) });
            continue;
          }

          for (let page = 0; page < MAX_PAGES; page++) {
            let q = fromAnyTable(table).select('*');
            // Defence in depth. RLS already scopes every one of these; the
            // explicit filter means a future policy mistake degrades to an
            // empty backup rather than someone else's books.
            if (!BACKUP_UNSCOPED.has(table)) {
              q = q.eq('company_id', company_id);
            }
            const { data, error } = await q.range(page * PAGE, (page + 1) * PAGE - 1);

            if (error) { failure = error.message; break; }
            const batch = (data ?? []) as Record<string, unknown>[];
            rows.push(...batch);
            if (batch.length < PAGE) break;
            if (page === MAX_PAGES - 1) truncated = true;
          }

          out.push({ table, rows, truncated, ...(failure ? { error: failure } : {}) });
        }

        // The company's own name, for the filename and the manifest header.
        const { data: co } = await client
          .from('companies').select('name').eq('id', company_id).maybeSingle();

        return {
          company_id,
          company_name: (co as { name?: string } | null)?.name ?? 'company',
          generated_at: new Date().toISOString(),
          tables: out,
          total_rows: out.reduce((n, t) => n + t.rows.length, 0),
          truncated_tables: out.filter(t => t.truncated).map(t => t.table),
          failed_tables: out.filter(t => t.error).map(t => t.table),
        };
      },
    },

    bankAccounts: {
      async list(company_id, opts): Promise<BankAccountRow[]> {
        let q = client.from('bank_accounts').select('*').eq('company_id', company_id);
        if (!opts?.includeInactive) q = q.eq('is_active', true);
        const { data, error } = await q.order('name');
        assertNoError(error, 'bankAccounts.list');
        return data ?? [];
      },
      async listActivity(company_id, accounts): Promise<Record<string, import('./adapter').BankAccountActivity>> {
        // Derived at read time from gl_active - there is deliberately no
        // last_transaction column on bank_accounts to drift (Rule 1).
        const withCoa = accounts.filter(a => !!a.coa_account_id);
        const results = await Promise.all(withCoa.map(async (acct) => {
          const { data, error } = await client
            .from('gl_active')
            .select('date, debit, related_doc_type, related_doc_id, description')
            .eq('company_id', company_id)
            .eq('account_id', acct.coa_account_id!)
            .order('date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1);
          assertNoError(error, 'bankAccounts.listActivity');
          const row = (data ?? [])[0];
          if (!row) return null;
          return [acct.id, {
            last_date:        row.date as string | null,
            related_doc_type: row.related_doc_type as string | null,
            related_doc_id:   row.related_doc_id as string | null,
            description:      row.description as string | null,
            debit:            Number(row.debit ?? 0),
          }] as const;
        }));
        // Who / reference / note of each last document (doc-details).
        const lastDocs = await loadDocInfo(client as unknown as SupabaseClient, results
          .filter((r): r is NonNullable<typeof r> => !!r)
          .map((r) => ({ type: r[1].related_doc_type ?? '', id: r[1].related_doc_id ?? '' })));
        const out: Record<string, import('./adapter').BankAccountActivity> = {};
        for (const r of results) if (r) out[r[0]] = {
          ...r[1],
          details: r[1].related_doc_id
            ? docDetailsText(lastDocs.get(docKey(r[1].related_doc_type ?? '', r[1].related_doc_id)), r[1].debit > 0 ? 'debit' : 'credit')
            : null,
        };
        return out;
      },

      async getById(id): Promise<BankAccountRow | null> {
        const { data, error } = await client.from('bank_accounts').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'bankAccounts.getById');
        return data;
      },
      async create(row: BankAccountInsert): Promise<BankAccountRow> {
        const { data, error } = await client.from('bank_accounts').insert(row).select().single();
        assertNoError(error, 'bankAccounts.create');
        return data!;
      },
      async update(id, row) {
        const { error } = await client.from('bank_accounts').update(row).eq('id', id);
        assertNoError(error, 'bankAccounts.update');
      },
      async remove(id) {
        // Hard delete. Postgres will raise a foreign-key violation if any
        // payment / expense / bank_transfer / pdc / reconciliation references
        // this row — caller's onError surfaces the message to the operator.
        const { error } = await client.from('bank_accounts').delete().eq('id', id);
        assertNoError(error, 'bankAccounts.remove');
      },
    },

    // ── Phase 4: Invoices ─────────────────────────────────────────────────
    invoices: {
      async list(company_id, status?): Promise<InvoiceRow[]> {
        return listAllRows<InvoiceRow>('invoices.list', () => {
          let q = client.from('invoices').select('*').eq('company_id', company_id);
          if (status) q = q.eq('status', status);
          return q.order('date', { ascending: false }).order('invoice_number', { ascending: false });
        });
      },
      async getById(id): Promise<InvoiceRow | null> {
        const { data, error } = await client.from('invoices').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'invoices.getById');
        return data;
      },
      async getItems(invoice_id): Promise<InvoiceItemRow[]> {
        const { data, error } = await client.from('invoice_items').select('*')
          .eq('invoice_id', invoice_id).order('sort_order');
        assertNoError(error, 'invoices.getItems');
        return data ?? [];
      },
      async create(row: InvoiceInsert, items: InvoiceItemInsert[]): Promise<InvoiceRow> {
        // is_export / place_of_supply_code / tax_treatment (Phase 58) are live
        // but may not be in the generated Insert types yet — cast through.
        const { data: inv, error: invErr } = await client.from('invoices').insert(row as Database['public']['Tables']['invoices']['Insert']).select().single();
        assertNoError(invErr, 'invoices.create header');
        const itemsWithId = items.map((it, i) => ({ ...it, invoice_id: inv!.id, sort_order: i }));
        const { error: itemsErr } = await client.from('invoice_items').insert(itemsWithId as Database['public']['Tables']['invoice_items']['Insert'][]);
        assertNoError(itemsErr, 'invoices.create items');
        return inv!;
      },
      async update(id, row: InvoiceUpdate, items: InvoiceItemInsert[]): Promise<void> {
        // 1. Update invoice header
        const { error: hErr } = await client.from('invoices').update(row as Database['public']['Tables']['invoices']['Update']).eq('id', id);
        assertNoError(hErr, 'invoices.update header');

        // 2. Clear deferred_cogs_queue rows for this invoice BEFORE deleting
        //    items. deferred_cogs_queue.invoice_item_id has ON DELETE RESTRICT
        //    (per Phase 0 §I), so any pending or flushed COGS rows pointing
        //    to the items would block the delete below. After edit_invoice
        //    runs (called by the editor's saveMutation), it will:
        //      - reverse the original JE incl. any flushed COGS JEs
        //      - re-queue deferred COGS for the new items if needed
        //    So the old queue entries are safely disposable here.
        //    phase121 — clients may no longer write deferred_cogs_queue (Finding C,
        //    phase119), and Postgres refuses a DELETE before looking at rows, so
        //    the old direct delete broke every save of an existing invoice. Read
        //    first (still allowed): drafts and fully-costed invoices have nothing
        //    queued and need no call at all. Otherwise the posting function
        //    clears this invoice's rows, checking sales.write and the company.
        const { count: queued, error: dcqReadErr } = await client.from('deferred_cogs_queue')
          .select('id', { count: 'exact', head: true }).eq('sale_invoice_id', id);
        assertNoError(dcqReadErr, 'invoices.update read deferred_cogs_queue');
        if ((queued ?? 0) > 0) {
          const { error: dcqErr } = await (
            client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: Error | null }>
          )('clear_invoice_deferred_cogs', { p_invoice_id: id });
          assertNoError(dcqErr, 'invoices.update clear deferred_cogs_queue');
        }

        // R1 — phase72 put ON DELETE RESTRICT on the return links, so replacing
        // items on an invoice that has been returned against is refused by the
        // database. That is the correct outcome (you should not re-price a line
        // someone has already sent back) but it surfaces as an opaque foreign-key
        // error. Check first and say what actually happened.
        //
        // NOTE: do NOT "fix" this by clearing the links the way deferred_cogs_queue
        // is cleared above. That queue is rebuilt by edit_invoice; these links are
        // not, and nulling them would reset returned-to-date to zero and re-open
        // unlimited over-return.
        const { data: returnedLines } = await (client.from('credit_note_items') as any)
          .select('invoice_item_id, credit_notes!inner(credit_note_number, status)')
          .in('invoice_item_id',
              (await client.from('invoice_items').select('id').eq('invoice_id', id))
                .data?.map(r => r.id) ?? ['00000000-0000-0000-0000-000000000000'])
          .eq('credit_notes.status', 'confirmed');
        if (returnedLines && returnedLines.length > 0) {
          const notes = [...new Set(returnedLines.map((r: { credit_notes?: { credit_note_number?: string } }) =>
            r.credit_notes?.credit_note_number).filter(Boolean))];
          throw new SupabaseDataError(
            `This invoice has already been returned against${notes.length ? ` (${notes.join(', ')})` : ''}, ` +
            `so its lines can no longer be edited. Void the credit note first if the return was wrong.`,
          );
        }

        // 3. Replace items
        const { error: dErr } = await client.from('invoice_items').delete().eq('invoice_id', id);
        assertNoError(dErr, 'invoices.update delete items');
        const itemsWithId = items.map((it, i) => ({ ...it, invoice_id: id, sort_order: i }));
        const { error: iErr } = await client.from('invoice_items').insert(itemsWithId as Database['public']['Tables']['invoice_items']['Insert'][]);
        assertNoError(iErr, 'invoices.update insert items');
      },
      async confirm(invoice_id): Promise<InvoiceConfirmResult> {
        const { data, error } = await client.rpc('confirm_invoice', { p_invoice_id: invoice_id });
        assertNoError(error, 'invoices.confirm');
        announceConfirmed('invoice', invoice_id);
        return data as unknown as InvoiceConfirmResult;
      },
      async void(invoice_id, reason?): Promise<void> {
        const { error } = await client.rpc('void_invoice', {
          p_invoice_id: invoice_id,
          p_reason: reason ?? undefined,
        });
        assertNoError(error, 'invoices.void');
      },
      async edit(invoice_id): Promise<void> {
        const { error } = await client.rpc('edit_invoice', { p_invoice_id: invoice_id });
        assertNoError(error, 'invoices.edit');
      },
      async setTransactionFlags(invoice_id, flags): Promise<void> {
        if (!/^[01]{8}$/.test(flags)) throw new SupabaseDataError('Invalid transaction type flags.');
        const { error } = await client.from('invoices')
          .update({ transaction_flags: flags } as Database['public']['Tables']['invoices']['Update'])
          .eq('id', invoice_id);
        assertNoError(error, 'invoices.setTransactionFlags');
      },
      async saveEdit(invoice_id, row: InvoiceUpdate, items: InvoiceItemInsert[]): Promise<void> {
        // phase159 — one transaction on the server: header, lines, deferred
        // cost queue and the edit_invoice re-post. The server keeps the number,
        // status, currency and links; it ignores them here.
        const lines = items.map(({ invoice_id: _drop, sort_order: _order, ...rest }) => rest);
        const { error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message: string } | null }>
        )('save_invoice_edit', { p_invoice_id: invoice_id, p_header: row, p_lines: lines });
        // Only while phase159 is not applied yet: the old two-step path.
        if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message))) {
          await this.update(invoice_id, row, items);
          await this.edit(invoice_id);
          return;
        }
        assertNoError(error, 'invoices.saveEdit');
      },
      async deleteDraft(invoice_id): Promise<void> {
        // Drafts only — a draft has never posted to the GL, so a hard delete
        // is safe. Guard on status so a confirmed invoice can never be wiped.
        const { data: inv, error: fErr } = await client.from('invoices').select('status').eq('id', invoice_id).single();
        assertNoError(fErr, 'invoices.deleteDraft fetch');
        if ((inv as { status?: string } | null)?.status !== 'draft') {
          throw new Error('Only draft invoices can be deleted. Void a confirmed invoice instead.');
        }
        const { error: itErr } = await client.from('invoice_items').delete().eq('invoice_id', invoice_id);
        assertNoError(itErr, 'invoices.deleteDraft items');
        const { error } = await client.from('invoices').delete().eq('id', invoice_id).eq('status', 'draft');
        assertNoError(error, 'invoices.deleteDraft');
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id,
          p_prefix: 'INV',
        });
        assertNoError(error, 'invoices.getNextNumber');
        return data as string;
      },

      async listOpenForContact(company_id, contact_id): Promise<import('./adapter').OpenInvoice[]> {
        // 1. Confirmed invoices for this contact, oldest first (FIFO)
        const { data: invs, error: invErr } = await client
          .from('invoices')
          .select('*')
          .eq('company_id', company_id)
          .eq('contact_id', contact_id)
          .eq('status', 'confirmed')
          .order('date', { ascending: true });
        assertNoError(invErr, 'invoices.listOpenForContact invoices');

        const rows = (invs ?? []) as InvoiceRow[];
        if (rows.length === 0) return [];

        // 2. Allocations already applied to those invoices
        const ids = rows.map(r => r.id);
        const { data: allocs, error: aErr } = await client
          .from('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .eq('company_id', company_id)
          .eq('doc_type', 'invoice')
          .in('doc_id', ids);
        assertNoError(aErr, 'invoices.listOpenForContact allocations');

        const appliedById: Record<string, number> = {};
        for (const a of (allocs ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
          appliedById[a.doc_id] = (appliedById[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
        }

        // 3. Compute outstanding; drop fully-paid invoices
        return rows
          .map(r => ({
            ...r,
            outstanding: Number(r.total_amount) - (appliedById[r.id] ?? 0),
          }))
          .filter(r => r.outstanding > moneyEpsilon());
      },
    },

    // ── AC-4C: e-invoice document register ────────────────────────────────
    // Read-only table (RLS); all writes go through SECURITY DEFINER RPCs gated
    // by sales.write. Reads degrade gracefully until phase59 is applied.
    eInvoices: {
      async getForInvoice(invoice_id): Promise<EInvoiceDocumentRow | null> {
        const { data, error } = await client
          .from('e_invoice_documents' as any)
          .select('*')
          .eq('invoice_id', invoice_id)
          .not('status', 'in', '(superseded,cancelled)')
          .order('generated_at', { ascending: false })
          .limit(1);
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`eInvoices.getForInvoice: ${error.message}`);
        }
        return ((data ?? [])[0] ?? null) as unknown as EInvoiceDocumentRow | null;
      },

      async listForInvoice(invoice_id): Promise<EInvoiceDocumentRow[]> {
        const { data, error } = await client
          .from('e_invoice_documents' as any)
          .select('*')
          .eq('invoice_id', invoice_id)
          .order('generated_at', { ascending: false });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`eInvoices.listForInvoice: ${error.message}`);
        }
        return (data ?? []) as unknown as EInvoiceDocumentRow[];
      },

      async record(input: RecordEInvoiceInput): Promise<EInvoiceActionResult> {
        const content_hash = await sha256Hex(input.payload);
        const { data, error } = await client.rpc('record_einvoice_document' as any, {
          p_invoice_id: input.invoice_id,
          p_format: input.format,
          p_jurisdiction: input.jurisdiction,
          p_payload: input.payload,
          p_content_hash: content_hash,
        } as any);
        if (error) throw new SupabaseDataError(`eInvoices.record: ${error.message}`);
        return data as unknown as EInvoiceActionResult;
      },

      async markSubmitted(input: MarkEInvoiceSubmittedInput): Promise<EInvoiceActionResult> {
        const { data, error } = await client.rpc('mark_einvoice_submitted' as any, {
          p_document_id: input.document_id,
          p_irn: input.irn ?? null,
          p_ack_no: input.ack_no ?? null,
          p_ack_date: input.ack_date ?? null,
          p_qr_data: input.qr_data ?? null,
          p_reference: input.reference ?? null,
        } as any);
        if (error) throw new SupabaseDataError(`eInvoices.markSubmitted: ${error.message}`);
        return data as unknown as EInvoiceActionResult;
      },

      async cancel(document_id, reason): Promise<EInvoiceActionResult> {
        const { data, error } = await client.rpc('cancel_einvoice_document' as any, {
          p_document_id: document_id,
          p_reason: reason ?? null,
        } as any);
        if (error) throw new SupabaseDataError(`eInvoices.cancel: ${error.message}`);
        return data as unknown as EInvoiceActionResult;
      },

      // ── phase174 — send through the company's provider ───────────────────
      // A Vercel function (api/einvoice/send) does the sending: it holds the
      // server key and reads the provider key from Vault. The app runs at
      // https://localhost on Android, so it calls the website by full address.
      async send(document_id): Promise<EInvoiceSendResult> {
        const { data } = await client.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new SupabaseDataError('Not signed in.');
        const base = isNative() ? WEB_ORIGIN : '';
        let res: Response;
        try {
          res = await fetch(`${base}/api/einvoice/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ document_id }),
          });
        } catch {
          throw new SupabaseDataError('Could not reach the e-invoicing service. Check your connection and try again.');
        }
        const json = await res.json().catch(() => ({})) as EInvoiceSendResult & { error?: string };
        if (!res.ok) throw new SupabaseDataError(json.error ?? `Sending failed (${res.status}).`);
        return json;
      },

      // ── phase173 — e-credit notes ────────────────────────────────────────
      async getForCreditNote(credit_note_id): Promise<EInvoiceDocumentRow | null> {
        const { data, error } = await client
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- e_invoice_documents / its RPCs are not in the generated types (same as the invoice methods above)
          .from('e_invoice_documents' as any)
          .select('*')
          .eq('credit_note_id', credit_note_id)
          .not('status', 'in', '(superseded,cancelled)')
          .order('generated_at', { ascending: false })
          .limit(1);
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`eInvoices.getForCreditNote: ${error.message}`);
        }
        return ((data ?? [])[0] ?? null) as unknown as EInvoiceDocumentRow | null;
      },

      async listForCreditNote(credit_note_id): Promise<EInvoiceDocumentRow[]> {
        const { data, error } = await client
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- e_invoice_documents / its RPCs are not in the generated types (same as the invoice methods above)
          .from('e_invoice_documents' as any)
          .select('*')
          .eq('credit_note_id', credit_note_id)
          .order('generated_at', { ascending: false });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`eInvoices.listForCreditNote: ${error.message}`);
        }
        return (data ?? []) as unknown as EInvoiceDocumentRow[];
      },

      async recordCreditNote(input): Promise<EInvoiceActionResult> {
        const content_hash = await sha256Hex(input.payload);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- e_invoice_documents / its RPCs are not in the generated types (same as the invoice methods above)
        const { data, error } = await client.rpc('record_credit_note_einvoice' as any, {
          p_credit_note_id: input.credit_note_id,
          p_format: input.format,
          p_jurisdiction: input.jurisdiction,
          p_payload: input.payload,
          p_content_hash: content_hash,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- e_invoice_documents / its RPCs are not in the generated types (same as the invoice methods above)
        } as any);
        if (error) throw new SupabaseDataError(`eInvoices.recordCreditNote: ${error.message}`);
        return data as unknown as EInvoiceActionResult;
      },
    },

    // ── AC-5A: Fixed assets + depreciation ────────────────────────────────
    // Register CRUD via RLS (accounting.write); posting via SECURITY DEFINER
    // RPCs. Reads degrade gracefully until phase60 is applied.
    fixedAssets: {
      async list(company_id): Promise<FixedAssetRow[]> {
        const { data, error } = await client
          .from('fixed_assets' as any)
          .select('*')
          .eq('company_id', company_id)
          .order('acquisition_date', { ascending: false });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`fixedAssets.list: ${error.message}`);
        }
        return (data ?? []) as unknown as FixedAssetRow[];
      },

      async getById(id): Promise<FixedAssetRow | null> {
        const { data, error } = await client.from('fixed_assets' as any).select('*').eq('id', id).maybeSingle();
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`fixedAssets.getById: ${error.message}`);
        }
        return (data ?? null) as unknown as FixedAssetRow | null;
      },

      async create(company_id, row: FixedAssetInsert): Promise<FixedAssetRow> {
        const { data, error } = await client
          .from('fixed_assets' as any)
          .insert({ company_id, ...row } as any)
          .select().single();
        assertNoError(error, 'fixedAssets.create');
        return data as unknown as FixedAssetRow;
      },

      async update(id, row: FixedAssetUpdate): Promise<void> {
        const { error } = await client.from('fixed_assets' as any).update(row as any).eq('id', id);
        assertNoError(error, 'fixedAssets.update');
      },

      async remove(id): Promise<void> {
        const { error } = await client.from('fixed_assets' as any).delete().eq('id', id);
        assertNoError(error, 'fixedAssets.remove');
      },

      async listEntries(asset_id): Promise<DepreciationEntryRow[]> {
        const { data, error } = await client
          .from('depreciation_entries' as any)
          .select('*')
          .eq('asset_id', asset_id)
          .order('period_end', { ascending: true });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`fixedAssets.listEntries: ${error.message}`);
        }
        return (data ?? []) as unknown as DepreciationEntryRow[];
      },

      async listEntriesForPeriod(company_id, from, to): Promise<DepreciationEntryRow[]> {
        const { data, error } = await client
          .from('depreciation_entries' as any)
          .select('*')
          .eq('company_id', company_id)
          .gte('period_end', from)
          .lte('period_end', to)
          .order('period_end', { ascending: true });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`fixedAssets.listEntriesForPeriod: ${error.message}`);
        }
        return (data ?? []) as unknown as DepreciationEntryRow[];
      },

      // ── phase126 — fixed asset purchase ──────────────────────────────────
      async listPurchases(company_id) {
        const { data, error } = await client.from('fixed_asset_purchases' as any)
          .select('*').eq('company_id', company_id).order('created_at', { ascending: false });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`fixedAssets.listPurchases: ${error.message}`);
        }
        return (data ?? []) as unknown as import('./adapter').FixedAssetPurchaseRow[];
      },

      async getPurchase(id) {
        const { data, error } = await client.from('fixed_asset_purchases' as any).select('*').eq('id', id).maybeSingle();
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`fixedAssets.getPurchase: ${error.message}`);
        }
        return (data ?? null) as unknown as import('./adapter').FixedAssetPurchaseRow | null;
      },

      async createPurchase(row) {
        const { data, error } = await client.from('fixed_asset_purchases' as any).insert(row as any).select().single();
        assertNoError(error, 'fixedAssets.createPurchase');
        return data as unknown as import('./adapter').FixedAssetPurchaseRow;
      },

      async updatePurchase(id, patch) {
        const { error } = await client.from('fixed_asset_purchases' as any).update(patch as any).eq('id', id);
        assertNoError(error, 'fixedAssets.updatePurchase');
      },

      async postPurchase(id) {
        const { data, error } = await client.rpc('post_fixed_asset_purchase' as any, { p_purchase_id: id } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.postPurchase: ${error.message}`);
        return data as unknown as import('./adapter').PostAssetPurchaseResult;
      },

      async reopenPurchase(id) {
        const { error } = await client.rpc('reopen_fixed_asset_purchase' as any, { p_purchase_id: id } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.reopenPurchase: ${error.message}`);
      },

      async deletePurchaseDraft(id) {
        const { error } = await client.rpc('delete_fixed_asset_purchase_draft' as any, { p_purchase_id: id } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.deletePurchaseDraft: ${error.message}`);
      },

      async runDepreciation(period_end): Promise<RunDepreciationResult> {
        const { data, error } = await client.rpc('run_depreciation' as any, { p_period_end: period_end } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.runDepreciation: ${error.message}`);
        return data as unknown as RunDepreciationResult;
      },

      async dispose(input: DisposeAssetInput): Promise<DisposeAssetResult> {
        const { data, error } = await client.rpc('dispose_fixed_asset' as any, {
          p_asset_id: input.asset_id,
          p_disposal_date: input.disposal_date,
          p_proceeds: input.proceeds,
          p_proceeds_account_code: input.proceeds_account_code,
        } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.dispose: ${error.message}`);
        return data as unknown as DisposeAssetResult;
      },

      async disposePartial(input): Promise<DisposeAssetResult> {
        const { data, error } = await client.rpc('dispose_fixed_asset_partial' as any, {
          p_asset_id: input.asset_id,
          p_quantity: input.quantity,
          p_disposal_date: input.disposal_date,
          p_proceeds: input.proceeds,
          p_proceeds_account_code: input.proceeds_account_code || null,
        } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.disposePartial: ${error.message}`);
        return data as unknown as DisposeAssetResult;
      },

      async voidAsset(asset_id, reason): Promise<void> {
        const { error } = await client.rpc('void_fixed_asset' as any, { p_asset_id: asset_id, p_reason: reason } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.voidAsset: ${error.message}`);
      },

      async reverseLast(asset_id): Promise<ReverseDepreciationResult> {
        const { data, error } = await client.rpc('reverse_last_depreciation' as any, { p_asset_id: asset_id } as any);
        if (error) throw new SupabaseDataError(`fixedAssets.reverseLast: ${error.message}`);
        return data as unknown as ReverseDepreciationResult;
      },
    },

    // ── AC-6A: Prepaid / deferred-revenue / accrual schedules ─────────────
    // Schedule CRUD via RLS (accounting.write); posting via SECURITY DEFINER
    // RPCs. Reads degrade gracefully until phase61 is applied.
    amortization: {
      async list(company_id): Promise<AmortizationScheduleRow[]> {
        const { data, error } = await client
          .from('amortization_schedules' as any)
          .select('*')
          .eq('company_id', company_id)
          .order('start_date', { ascending: false });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`amortization.list: ${error.message}`);
        }
        return (data ?? []) as unknown as AmortizationScheduleRow[];
      },

      async getById(id): Promise<AmortizationScheduleRow | null> {
        const { data, error } = await client.from('amortization_schedules' as any).select('*').eq('id', id).maybeSingle();
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`amortization.getById: ${error.message}`);
        }
        return (data ?? null) as unknown as AmortizationScheduleRow | null;
      },

      async create(company_id, row: AmortizationScheduleInsert): Promise<AmortizationScheduleRow> {
        const { data, error } = await client
          .from('amortization_schedules' as any)
          .insert({ company_id, ...row } as any)
          .select().single();
        assertNoError(error, 'amortization.create');
        return data as unknown as AmortizationScheduleRow;
      },

      async update(id, row: AmortizationScheduleUpdate): Promise<void> {
        const { error } = await client.from('amortization_schedules' as any).update(row as any).eq('id', id);
        assertNoError(error, 'amortization.update');
      },

      async remove(id): Promise<void> {
        const { error } = await client.from('amortization_schedules' as any).delete().eq('id', id);
        assertNoError(error, 'amortization.remove');
      },

      async listEntries(schedule_id): Promise<AmortizationEntryRow[]> {
        const { data, error } = await client
          .from('amortization_entries' as any)
          .select('*')
          .eq('schedule_id', schedule_id)
          .order('period_index', { ascending: true });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`amortization.listEntries: ${error.message}`);
        }
        return (data ?? []) as unknown as AmortizationEntryRow[];
      },

      async run(period_end): Promise<RunAmortizationResult> {
        const { data, error } = await client.rpc('run_amortization' as any, { p_period_end: period_end } as any);
        if (error) throw new SupabaseDataError(`amortization.run: ${error.message}`);
        return data as unknown as RunAmortizationResult;
      },

      async reverseLast(schedule_id): Promise<ReverseAmortizationResult> {
        const { data, error } = await client.rpc('reverse_last_amortization' as any, { p_schedule_id: schedule_id } as any);
        if (error) throw new SupabaseDataError(`amortization.reverseLast: ${error.message}`);
        return data as unknown as ReverseAmortizationResult;
      },

      async cancel(schedule_id, reason): Promise<CancelAmortizationResult> {
        const { data, error } = await client.rpc('cancel_amortization_schedule' as any, {
          p_schedule_id: schedule_id, p_reason: reason ?? null,
        } as any);
        if (error) throw new SupabaseDataError(`amortization.cancel: ${error.message}`);
        return data as unknown as CancelAmortizationResult;
      },
    },

    // ── AC-7A: India TDS (withholding) ────────────────────────────────────
    // Section master CRUD via RLS (accounting.write); deductions post through
    // SECURITY DEFINER RPCs. Reads degrade gracefully until phase62 is applied.
    tds: {
      async listSections(company_id): Promise<TdsSectionRow[]> {
        const { data, error } = await client
          .from('tds_sections' as any)
          .select('*')
          .eq('company_id', company_id)
          .order('code', { ascending: true });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`tds.listSections: ${error.message}`);
        }
        return (data ?? []) as unknown as TdsSectionRow[];
      },

      async createSection(company_id, row: TdsSectionInsert): Promise<TdsSectionRow> {
        const { data, error } = await client
          .from('tds_sections' as any)
          .insert({ company_id, ...row } as any)
          .select().single();
        assertNoError(error, 'tds.createSection');
        return data as unknown as TdsSectionRow;
      },

      async updateSection(id, row: TdsSectionUpdate): Promise<void> {
        const { error } = await client.from('tds_sections' as any).update(row as any).eq('id', id);
        assertNoError(error, 'tds.updateSection');
      },

      async removeSection(id): Promise<void> {
        const { error } = await client.from('tds_sections' as any).delete().eq('id', id);
        assertNoError(error, 'tds.removeSection');
      },

      async listDeductions(company_id, from, to): Promise<TdsDeductionRow[]> {
        // `as any` — a reassigned PostgREST builder collapses its generics.
        let q = (client.from('tds_deductions' as any) as any)
          .select('*').eq('company_id', company_id);
        if (from) q = q.gte('deduction_date', from);
        if (to)   q = q.lte('deduction_date', to);
        const { data, error } = await q.order('deduction_date', { ascending: false });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`tds.listDeductions: ${error.message}`);
        }
        return (data ?? []) as unknown as TdsDeductionRow[];
      },

      async listDeductionsForBill(vendor_bill_id): Promise<TdsDeductionRow[]> {
        const { data, error } = await client
          .from('tds_deductions' as any)
          .select('*')
          .eq('vendor_bill_id', vendor_bill_id)
          .order('deduction_date', { ascending: true });
        if (error) {
          if (isMissingRelation(error)) return [];
          throw new SupabaseDataError(`tds.listDeductionsForBill: ${error.message}`);
        }
        return (data ?? []) as unknown as TdsDeductionRow[];
      },

      async getWithheldMap(company_id): Promise<Record<string, number>> {
        return tdsWithheldByBill(company_id);
      },

      async ytdBaseForContact(company_id, contact_id, from, to): Promise<number> {
        const { data, error } = await (client.from('tds_deductions' as any) as any)
          .select('base_amount')
          .eq('company_id', company_id).eq('contact_id', contact_id).eq('status', 'posted')
          .gte('deduction_date', from).lte('deduction_date', to);
        if (error) {
          if (isMissingRelation(error)) return 0;
          throw new SupabaseDataError(`tds.ytdBaseForContact: ${error.message}`);
        }
        return (data ?? []).reduce((s: number, r: any) => s + Number(r.base_amount), 0);
      },

      async record(input: RecordTdsInput): Promise<RecordTdsResult> {
        const { data, error } = await client.rpc('record_tds_deduction' as any, {
          p_vendor_bill_id: input.vendor_bill_id,
          p_section_code: input.section_code,
          p_base_amount: input.base_amount,
          p_rate: input.rate,
          p_deduction_date: input.deduction_date,
          p_rate_reason: input.rate_reason ?? 'section',
        } as any);
        if (error) throw new SupabaseDataError(`tds.record: ${error.message}`);
        return data as unknown as RecordTdsResult;
      },

      async reverse(deduction_id): Promise<ReverseTdsResult> {
        const { data, error } = await client.rpc('reverse_tds_deduction' as any, {
          p_deduction_id: deduction_id,
        } as any);
        if (error) throw new SupabaseDataError(`tds.reverse: ${error.message}`);
        return data as unknown as ReverseTdsResult;
      },
    },

    // ── Phase 4: Sales Quotes ─────────────────────────────────────────────
    salesQuotes: {
      async list(company_id): Promise<SalesQuoteRow[]> {
        return listAllRows<SalesQuoteRow>('salesQuotes.list', () => client.from('sales_quotes').select('*')
          .eq('company_id', company_id)
          .order('date', { ascending: false }));
      },
      async getById(id): Promise<SalesQuoteRow | null> {
        const { data, error } = await client.from('sales_quotes').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'salesQuotes.getById');
        return data;
      },
      async getItems(quote_id): Promise<SalesQuoteItemRow[]> {
        const { data, error } = await client.from('sales_quote_items').select('*')
          .eq('quote_id', quote_id).order('sort_order');
        assertNoError(error, 'salesQuotes.getItems');
        return data ?? [];
      },
      async create(row: SalesQuoteInsert, items: SalesQuoteItemInsert[]): Promise<SalesQuoteRow> {
        const { data: q, error: qErr } = await client.from('sales_quotes').insert(row).select().single();
        assertNoError(qErr, 'salesQuotes.create header');
        const itemsWithId = items.map((it, i) => ({ ...it, quote_id: q!.id, sort_order: i }));
        const { error: iErr } = await client.from('sales_quote_items').insert(itemsWithId as Database['public']['Tables']['sales_quote_items']['Insert'][]);
        assertNoError(iErr, 'salesQuotes.create items');
        return q!;
      },
      async update(id, row: SalesQuoteUpdate, items: SalesQuoteItemInsert[]): Promise<void> {
        const { error: hErr } = await client.from('sales_quotes').update(row).eq('id', id);
        assertNoError(hErr, 'salesQuotes.update header');
        const { error: dErr } = await client.from('sales_quote_items').delete().eq('quote_id', id);
        assertNoError(dErr, 'salesQuotes.update delete items');
        const itemsWithId = items.map((it, i) => ({ ...it, quote_id: id, sort_order: i }));
        const { error: iErr } = await client.from('sales_quote_items').insert(itemsWithId as Database['public']['Tables']['sales_quote_items']['Insert'][]);
        assertNoError(iErr, 'salesQuotes.update insert items');
      },
      async convertToInvoice(quote_id): Promise<InvoiceRow> {
        const { data: q, error: qErr } = await client.from('sales_quotes').select('*').eq('id', quote_id).single();
        assertNoError(qErr, 'salesQuotes.convertToInvoice fetch quote');
        const { data: qItems, error: qiErr } = await client.from('sales_quote_items').select('*')
          .eq('quote_id', quote_id).order('sort_order');
        assertNoError(qiErr, 'salesQuotes.convertToInvoice fetch items');

        const { data: numData, error: numErr } = await client.rpc('get_next_document_number', {
          p_company_id: q!.company_id, p_prefix: 'INV',
        });
        assertNoError(numErr, 'salesQuotes.convertToInvoice number');

        const invRow: InvoiceInsert = {
          company_id: q!.company_id,
          invoice_number: numData as string,
          contact_id: q!.contact_id,
          salesperson_id: q!.salesperson_id ?? null,
          warehouse_id: null,
          date: new Date().toISOString().slice(0, 10),
          due_date: null,
          reference: q!.reference ?? null,
          price_level_id: q!.price_level_id ?? null,
          currency: q!.currency,
          exchange_rate: q!.exchange_rate,
          prices_inclusive: q!.prices_inclusive,
          subtotal: q!.subtotal,
          discount_amount: q!.discount_amount,
          tax_amount: q!.tax_amount,
          total_amount: q!.total_amount,
          status: 'draft',
          source_quote_id: quote_id,
          source_order_id: null,
          sale_channel: 'standard',
          terms: q!.terms ?? null,
          terms_ar: q!.terms_ar ?? null,
          notes: q!.notes ?? null,
          void_reason: null,
          voided_at: null,
          voided_by: null,
        };
        const { data: inv, error: invErr } = await client.from('invoices').insert(invRow as Database['public']['Tables']['invoices']['Insert']).select().single();
        assertNoError(invErr, 'salesQuotes.convertToInvoice insert invoice');

        const invItems = (qItems ?? []).map((qi, i) => ({
          invoice_id: inv!.id,
          product_id: qi.product_id,
          description: qi.description,
          description_ar: qi.description_ar,
          quantity: qi.quantity,
          unit_id: qi.unit_id,
          unit_price: qi.unit_price,
          discount_percent: qi.discount_percent,
          discount_amount: qi.discount_amount,
          tax_category: qi.tax_category,
          tax_rate: qi.tax_rate,
          tax_amount: qi.tax_amount,
          line_subtotal: qi.line_subtotal,
          line_total: qi.line_total,
          sort_order: i,
          cost_at_sale: null,
          serial_id: null,
          // phase155 — the pack comes along; 2 BOX must not become 2 PCS.
          ...((qi as { product_unit_id?: string | null }).product_unit_id
            ? { product_unit_id: (qi as { product_unit_id?: string | null }).product_unit_id } : {}),
        }));
        const { error: iiErr } = await client.from('invoice_items').insert(invItems as Database['public']['Tables']['invoice_items']['Insert'][]);
        // Nothing points at the new draft yet: do not leave it behind without lines.
        if (iiErr) await client.from('invoices').delete().eq('id', inv!.id).eq('status', 'draft');
        assertNoError(iiErr, 'salesQuotes.convertToInvoice insert invoice items');

        const { error: updErr } = await client.from('sales_quotes')
          .update({ status: 'fully_invoiced', invoiced_amount: q!.total_amount })
          .eq('id', quote_id);
        assertNoError(updErr, 'salesQuotes.convertToInvoice update quote status');

        return inv!;
      },
      async remove(id): Promise<void> {
        const { error } = await client.from('sales_quotes').delete().eq('id', id);
        assertNoError(error, 'salesQuotes.remove');
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id,
          p_prefix: 'QT',
        });
        assertNoError(error, 'salesQuotes.getNextNumber');
        return data as string;
      },
    },

    // ── Phase 4: Payments ─────────────────────────────────────────────────
    payments: {
      async list(company_id, type?): Promise<PaymentRow[]> {
        // S3 — direction alone no longer identifies the document. An inbound row
        // can be a customer receipt OR a vendor refund, so filtering on type
        // only would list supplier refunds among customer receipts. Join the
        // contact and keep the matching party.
        const party = type === 'inbound' ? ['customer', 'both']
                    : type === 'outbound' ? ['supplier', 'both']
                    : null;
        const data = await listAllRows<PaymentRow & { contacts?: unknown }>('payments.list', () => {
          let q = (client.from('payments') as any)
            .select(party ? '*, contacts!inner(type)' : '*')
            .eq('company_id', company_id);
          if (type)  q = q.eq('type', type);
          if (party) q = q.in('contacts.type', party);
          return q.order('date', { ascending: false });
        });
        // Drop the joined column so callers keep receiving a plain PaymentRow.
        return data
          .map(({ contacts: _drop, ...row }) => row as PaymentRow);
      },
      async getById(id): Promise<PaymentRow | null> {
        const { data, error } = await client.from('payments').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'payments.getById');
        return data;
      },
      async getAllocations(payment_id): Promise<PaymentAllocationRow[]> {
        const { data, error } = await client.from('payment_allocations').select('*')
          .eq('payment_id', payment_id).order('created_at');
        assertNoError(error, 'payments.getAllocations');
        return data ?? [];
      },
      async create(row: PaymentInsert, allocations?: PaymentAllocationInsert[]): Promise<PaymentRow> {
        const { data: pmt, error: pmtErr } = await client.from('payments').insert(row).select().single();
        assertNoError(pmtErr, 'payments.create');
        if (allocations && allocations.length > 0) {
          const allocsWithId = allocations.map(a => ({ ...a, payment_id: pmt!.id, company_id: row.company_id }));
          const { error: aErr } = await client.from('payment_allocations').insert(allocsWithId);
          assertNoError(aErr, 'payments.create allocations');
        }
        return pmt!;
      },
      async update(id, row, allocations): Promise<PaymentRow> {
        // Atomic update + allocation replace via update_payment_draft RPC.
        // RPC enforces status='draft', period-lock, doc/contact match,
        // doc_type/payment_type match, and total <= amount.
        // Semantics:
        //   allocations === undefined → do NOT touch existing allocations
        //   allocations === []        → clear all allocations
        //   allocations === [...]     → replace with this set
        const allocPayload =
          allocations === undefined
            ? null
            : allocations.map(a => ({
                doc_type:        a.doc_type,
                doc_id:          a.doc_id,
                amount_applied:  a.amount_applied,
                // phase178 — the post-sale discount (phase 12.23) was dropped
                // here, so re-saving a draft receipt lost it. Customer side
                // only: the RPC refuses discounts on vendor bills.
                discount_amount: a.discount_amount ?? 0,
              }));
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('update_payment_draft', {
            p_payment_id:  id,
            p_row:         row as Record<string, unknown>,
            p_allocations: allocPayload,
          });
        assertNoError(error as Error | null, 'payments.update');
        return data as PaymentRow;
      },
      async confirm(payment_id): Promise<PaymentConfirmResult> {
        const { data, error } = await client.rpc('confirm_payment', { p_payment_id: payment_id });
        assertNoError(error, 'payments.confirm');
        return data as unknown as PaymentConfirmResult;
      },
      async confirmAsPdc(payment_id, cheque) {
        // Phase 19 — route the receipt to 1250 PDC Receivable (not bank) and
        // create a linked pdc_cheques record for the Banking → PDC lifecycle.
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('confirm_pdc_payment', {
            p_payment_id: payment_id,
            p_cheque_number: cheque.cheque_number,
            p_bank_name: cheque.bank_name,
            p_due_date: cheque.due_date,
          });
        assertNoError(error as Error | null, 'payments.confirmAsPdc');
        return data as unknown as import('./adapter').ConfirmPdcResult;
      },
      async applyAdvance(payment_id, invoice_id, amount): Promise<ApplyAdvanceResult> {
        const { data, error } = await client.rpc('apply_advance', {
          p_payment_id: payment_id,
          p_invoice_id: invoice_id,
          p_amount: amount,
        });
        assertNoError(error, 'payments.applyAdvance');
        return data as unknown as ApplyAdvanceResult;
      },
      async void(payment_id, reason?): Promise<void> {
        // Phase 14 — proper GL-reversing void (mirrors void_invoice). Reverses
        // the receipt's JE, reopens any invoice it paid, marks status=void.
        const { error } = await client.rpc('void_payment' as never, {
          p_payment_id: payment_id, p_reason: reason ?? undefined,
        } as never);
        assertNoError(error, 'payments.void');
      },
      async reopen(payment_id): Promise<void> {
        // Phase 18 — reverse the posting + reopen as draft so a confirmed
        // receipt can be edited, then re-confirmed via the normal draft path.
        const { error } = await client.rpc('reopen_payment' as never, {
          p_payment_id: payment_id,
        } as never);
        assertNoError(error, 'payments.reopen');
      },
      async deleteDraft(payment_id): Promise<void> {
        // Drafts only — a draft payment has never posted to the GL, so a hard
        // delete is safe. Guard on status so a confirmed payment is never wiped.
        const { data: p, error: fErr } = await client.from('payments').select('status').eq('id', payment_id).single();
        assertNoError(fErr, 'payments.deleteDraft fetch');
        if ((p as { status?: string } | null)?.status !== 'draft') {
          throw new Error('Only draft payments can be deleted. Void a confirmed payment instead.');
        }
        await client.from('payment_allocations').delete().eq('payment_id', payment_id);
        const { error } = await client.from('payments').delete().eq('id', payment_id).eq('status', 'draft');
        assertNoError(error, 'payments.deleteDraft');
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id,
          p_prefix: 'REC',
        });
        assertNoError(error, 'payments.getNextNumber');
        return data as string;
      },
      async getAppliedMap(company_id, doc_type): Promise<Record<string, number>> {
        // Same semantics as listOpenForContact: applied = amount_applied
        // + discount (cash-discount counts as settled).
        const { data, error } = await client
          .from('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .eq('company_id', company_id)
          .eq('doc_type', doc_type);
        assertNoError(error, 'payments.getAppliedMap');
        const map: Record<string, number> = {};
        for (const a of (data ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
          map[a.doc_id] = (map[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
        }
        return map;
      },

      // ── S2/S3 — advance refunds ───────────────────────────────────────────
      // Draft + confirm are one user action, so they are one call here.
      async listRefundedDocIds(company_id, doc_type): Promise<string[]> {
        const { data, error } = await (client.from('payments') as any)
          .select('source_doc_id')
          .eq('company_id', company_id)
          .eq('source_doc_type', doc_type)
          .neq('status', 'void');
        assertNoError(error as Error | null, 'payments.listRefundedDocIds');
        return ((data ?? []) as { source_doc_id: string }[]).map(r => r.source_doc_id);
      },
      async listForDocument(doc_type, doc_id): Promise<import('./adapter').DocumentRefund[]> {
        const { data, error } = await (client.from('payments') as any)
          .select('id, payment_number, date, amount, currency, status')
          .eq('source_doc_type', doc_type)
          .eq('source_doc_id', doc_id)
          .order('date', { ascending: false });
        assertNoError(error as Error | null, 'payments.listForDocument');
        return (data ?? []) as import('./adapter').DocumentRefund[];
      },
      async refundCustomerAdvance(input): Promise<import('./adapter').RefundResult> {
        return postRefund(client, input, 'outbound', 'confirm_customer_refund', 'CRF', 'payments.refundCustomerAdvance');
      },
      async refundVendorAdvance(input): Promise<import('./adapter').RefundResult> {
        return postRefund(client, input, 'inbound', 'confirm_vendor_refund', 'VRF', 'payments.refundVendorAdvance');
      },
      async refundCustomerCredit(input): Promise<import('./adapter').RefundResult> {
        // R5a — same helper, different pot: classification 'on_account' routes
        // it to the 1200 engine instead of the 2400 one.
        return postRefund(client, input, 'outbound', 'confirm_customer_credit_refund',
                          'CCR', 'payments.refundCustomerCredit', 'on_account');
      },
      async discardRefundDraft(payment_id): Promise<void> {
        const { error } = await client.from('payments').delete().eq('id', payment_id).eq('status', 'draft');
        assertNoError(error as Error | null, 'payments.discardRefundDraft');
      },
      async refundVendorCredit(input): Promise<import('./adapter').RefundResult> {
        // P4 — INBOUND: the money is coming back to us. classification
        // 'on_account' routes it to the 2100 engine rather than the 1400 one.
        return postRefund(client, input, 'inbound', 'confirm_vendor_credit_refund',
                          'VCR', 'payments.refundVendorCredit', 'on_account');
      },
      async voidVendorCreditRefund(payment_id, reason): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
          ('void_vendor_credit_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'payments.voidVendorCreditRefund');
      },
      async voidCustomerCreditRefund(payment_id, reason): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
          ('void_customer_credit_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'payments.voidCustomerCreditRefund');
      },
      async voidCustomerRefund(payment_id, reason): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
          ('void_customer_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'payments.voidCustomerRefund');
      },
      async voidVendorRefund(payment_id, reason): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
          ('void_vendor_refund', { p_payment_id: payment_id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'payments.voidVendorRefund');
      },
    },

    // ── Phase 4: Reports ──────────────────────────────────────────────────
    reports: {
      async getProfitAndLoss(company_id, from, to): Promise<ProfitAndLoss> {
        // Note: chart_of_accounts.type uses values 'asset','liability','equity','income','expense'
        // (per the CHECK constraint). Earlier code mistakenly read account_type/'revenue';
        // fixed here to use real column names.
        // AC-1.0: exclude year-end-close JE legs. The close entry (dated at the
        // fiscal year-end) debits/credits income & expense accounts to zero them
        // into Retained Earnings; if it were counted, a closed year's P&L — whose
        // range spans the year-end — would net to ~zero. (The Balance Sheet must
        // INCLUDE the close JE, since it moves earnings into equity, so the
        // exclusion lives here in the P&L, not in the shared GL fetch.)
        type PlRow = {
          account_code: string; debit: number; credit: number;
          chart_of_accounts: unknown; journal_entries: unknown;
        };
        const data = await fetchAllPages<PlRow>(
          'reports.getProfitAndLoss',
          (f, t) => client
            .from('general_ledger')
            .select('account_code, debit, credit, chart_of_accounts!inner(name, type, sub_type), journal_entries(source_type)')
            .eq('company_id', company_id)
            .gte('date', from)
            .lte('date', to)
            .range(f, t),
          assertNoError,
        );

        const byCode: Record<string, { name: string; type: string; sub_type: string | null; debit: number; credit: number }> = {};
        for (const row of data ?? []) {
          // AC-1.0: skip year-end-close JE legs (see the select comment above).
          const je = row.journal_entries as unknown as { source_type: string } | null;
          if (je?.source_type === 'year_end_close') continue;
          const coa = row.chart_of_accounts as unknown as { name: string; type: string; sub_type: string | null };
          if (!['income', 'expense'].includes(coa.type)) continue;
          if (!byCode[row.account_code]) {
            byCode[row.account_code] = { name: coa.name, type: coa.type, sub_type: coa.sub_type, debit: 0, credit: 0 };
          }
          byCode[row.account_code].debit += Number(row.debit);
          byCode[row.account_code].credit += Number(row.credit);
        }

        const lines: ProfitAndLossLine[] = Object.entries(byCode).map(([code, v]) => ({
          account_code: code,
          account_name: v.name,
          account_type: v.type,
          sub_type: v.sub_type,
          // Income: credit balance is positive. Expense: debit balance is positive.
          amount: v.type === 'income' ? v.credit - v.debit : v.debit - v.credit,
        }));

        // Direct income (Sales) ↔ above Gross Profit. NULL sub_type defaults to direct
        // (so legacy rows still appear in the Sales section rather than disappearing).
        const isDirect = (l: ProfitAndLossLine) => l.sub_type !== 'indirect';

        const revenue   = lines.filter(l => l.account_type === 'income'  &&  isDirect(l)).reduce((s, l) => s + l.amount, 0);
        const cogs      = lines.filter(l => l.account_type === 'expense' &&  isDirect(l)).reduce((s, l) => s + l.amount, 0);
        const otherInc  = lines.filter(l => l.account_type === 'income'  && !isDirect(l)).reduce((s, l) => s + l.amount, 0);
        const opex      = lines.filter(l => l.account_type === 'expense' && !isDirect(l)).reduce((s, l) => s + l.amount, 0);

        const grossProfit = revenue - cogs;
        const netProfit   = grossProfit + otherInc - opex;

        return {
          period_start: from,
          period_end: to,
          revenue,
          cogs,
          gross_profit: grossProfit,
          other_income: otherInc,
          operating_expenses: opex,
          net_profit: netProfit,
          lines,
        };
      },

      async getBalanceSheet(company_id, as_of_date): Promise<BalanceSheet> {
        // Pull ALL GL rows up to as_of_date (asset, liability, equity, income,
        // expense). Income and expense get folded into a synthetic equity line
        // below ("Current Period Earnings") so the accounting identity
        //   Assets = Liabilities + Equity
        // holds — without that fold the BS never balances during an open period.
        // The most dangerous of the three: income and expense fold into a
        // synthetic equity line, so a truncated Balance Sheet still BALANCES
        // while every figure on it is short.
        type BsRow = {
          account_code: string; debit: number; credit: number;
          chart_of_accounts: unknown;
        };
        const data = await fetchAllPages<BsRow>(
          'reports.getBalanceSheet',
          (f, t) => client
            .from('general_ledger')
            .select('account_code, debit, credit, chart_of_accounts!inner(name, type, sub_type)')
            .eq('company_id', company_id)
            .lte('date', as_of_date)
            .range(f, t),
          assertNoError,
        );

        const byCode: Record<string, { name: string; type: string; sub_type: string | null; debit: number; credit: number }> = {};
        // Net income running total (Revenue − Expenses) over the period
        // from fiscal start to as_of_date. Year-end close JEs zero out the
        // income/expense accounts and push into retained earnings, so this
        // sum naturally tracks the un-closed period's earnings only.
        let incomeMinusExpense = 0;
        for (const row of data ?? []) {
          const coa = row.chart_of_accounts as unknown as { name: string; type: string; sub_type: string | null };
          const debit  = Number(row.debit);
          const credit = Number(row.credit);

          if (coa.type === 'income') {
            // Revenue: natural credit balance. Add (credit − debit) to net income.
            incomeMinusExpense += credit - debit;
            continue;
          }
          if (coa.type === 'expense') {
            // Expense: natural debit balance. Subtract (debit − credit) from net income.
            incomeMinusExpense -= debit - credit;
            continue;
          }
          if (!['asset', 'liability', 'equity'].includes(coa.type)) continue;

          if (!byCode[row.account_code]) {
            byCode[row.account_code] = { name: coa.name, type: coa.type, sub_type: coa.sub_type, debit: 0, credit: 0 };
          }
          byCode[row.account_code].debit  += debit;
          byCode[row.account_code].credit += credit;
        }

        const lines: BalanceSheetLine[] = Object.entries(byCode).map(([code, v]) => ({
          account_code: code,
          account_name: v.name,
          account_type: v.type,
          sub_type: v.sub_type,
          // Asset: debit balance positive. Liability/Equity: credit balance positive.
          balance: v.type === 'asset' ? v.debit - v.credit : v.credit - v.debit,
        }));

        // Synthetic equity line — the period's net income. Without this the
        // BS never balances mid-period. After year-end close this naturally
        // becomes zero (income/expense accounts get zeroed and the amount
        // is moved into a real retained-earnings equity account).
        if (Math.abs(incomeMinusExpense) > moneyEpsilon()) {
          lines.push({
            account_code: '__CPE__',
            account_name: 'Current Period Earnings',
            account_type: 'equity',
            sub_type: null,
            balance: incomeMinusExpense,
          });
        }

        // NULL/missing sub_type defaults: assets→'current', liabilities→'current'
        // (matches the migration backfill — legacy rows still appear in the
        // "Current" bucket rather than disappearing).
        const isCurrentAsset = (l: BalanceSheetLine) =>
          l.account_type === 'asset' && l.sub_type !== 'fixed';
        const isFixedAsset = (l: BalanceSheetLine) =>
          l.account_type === 'asset' && l.sub_type === 'fixed';
        const isCurrentLiab = (l: BalanceSheetLine) =>
          l.account_type === 'liability' && l.sub_type !== 'long_term';
        const isLongTermLiab = (l: BalanceSheetLine) =>
          l.account_type === 'liability' && l.sub_type === 'long_term';

        const currentAssets       = lines.filter(isCurrentAsset).reduce((s, l) => s + l.balance, 0);
        const fixedAssets         = lines.filter(isFixedAsset).reduce((s, l) => s + l.balance, 0);
        const currentLiabilities  = lines.filter(isCurrentLiab).reduce((s, l) => s + l.balance, 0);
        const longTermLiabilities = lines.filter(isLongTermLiab).reduce((s, l) => s + l.balance, 0);
        const totalAssets         = currentAssets + fixedAssets;
        const totalLiabilities    = currentLiabilities + longTermLiabilities;
        const totalEquity         = lines.filter(l => l.account_type === 'equity').reduce((s, l) => s + l.balance, 0);

        return {
          as_of_date,
          current_assets: currentAssets,
          fixed_assets: fixedAssets,
          total_assets: totalAssets,
          current_liabilities: currentLiabilities,
          long_term_liabilities: longTermLiabilities,
          total_liabilities: totalLiabilities,
          total_equity: totalEquity,
          working_capital: currentAssets - currentLiabilities,
          lines,
        };
      },

      async getControlAccountByContact(
        company_id: string,
        account_code: string,
        as_of_date: string,
      ): Promise<import('./adapter').ControlAccountContactLine[]> {
        // Phase 12.24 — used by TB / BS drill-downs. Returns one row per
        // distinct contact_id (with a synthetic "(no contact)" row for
        // any null contact_ids) showing the cumulative debits, credits
        // and net balance from fiscal start through as_of_date.
        const { data, error } = await client
          .from('general_ledger')
          .select('contact_id, debit, credit, contacts(name)')
          .eq('company_id',   company_id)
          .eq('account_code', account_code)
          .lte('date',        as_of_date);
        assertNoError(error, 'reports.getControlAccountByContact');

        type Row = { contact_id: string | null; debit: number; credit: number; contacts: { name: string } | null };
        const byContact: Record<string, { name: string; debit: number; credit: number }> = {};
        for (const r of (data ?? []) as unknown as Row[]) {
          const key = r.contact_id ?? '__no_contact__';
          if (!byContact[key]) {
            byContact[key] = {
              name: r.contact_id ? (r.contacts?.name ?? r.contact_id) : '(no contact)',
              debit: 0, credit: 0,
            };
          }
          byContact[key].debit  += Number(r.debit  ?? 0);
          byContact[key].credit += Number(r.credit ?? 0);
        }

        return Object.entries(byContact)
          .map(([key, v]) => ({
            contact_id: key === '__no_contact__' ? null : key,
            contact_name: v.name,
            debit: v.debit,
            credit: v.credit,
            balance: v.debit - v.credit,
          }))
          // Drop rows that net to zero — they shouldn't clutter the drill-down.
          .filter(r => Math.abs(r.balance) > moneyEpsilon())
          // Largest absolute balance first.
          .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
      },

      async getARAgingReport(company_id, as_of_date): Promise<ARAgingReport> {
        // Paged: PostgREST stops at 1,000 rows without saying so.
        type InvRow = { id: string; invoice_number: string; contact_id: string; due_date: string | null; total_amount: number; contacts: { name: string } | null };
        const invs = await fetchAllPages<InvRow>('reports.getARAgingReport invoices', (f, t) => rest('invoices')
          .select('id, invoice_number, contact_id, due_date, total_amount, contacts(name)')
          .eq('company_id', company_id).eq('status', 'confirmed').lte('date', as_of_date)
          .order('id').range(f, t), assertNoError);
        const allocs = await fetchAllPages<{ doc_id: string; amount_applied: number; discount_amount: number | null }>(
          'reports.getARAgingReport allocs', (f, t) => rest('payment_allocations')
            .select('doc_id, amount_applied, discount_amount')
            .eq('company_id', company_id).eq('doc_type', 'invoice').order('id').range(f, t), assertNoError);

        const allocByInv: Record<string, number> = {};
        for (const a of allocs ?? []) {
          allocByInv[a.doc_id] = (allocByInv[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
        }

        const asOf = new Date(as_of_date);
        const bucketMap: Record<string, ARAgingBucket> = {};
        // Paid above the invoice total (possible before phase178): the
        // customer's money on account, so it counts with their advances.
        const advanceByContact: Record<string, number> = {};

        for (const inv of invs ?? []) {
          const contact = inv.contacts as unknown as { name: string };
          const outstanding = Number(inv.total_amount) - (allocByInv[inv.id] ?? 0);
          if (outstanding < -moneyEpsilon()) advanceByContact[inv.contact_id] = (advanceByContact[inv.contact_id] ?? 0) - outstanding;
          if (outstanding <= 0) continue;

          const dueDate = inv.due_date ? new Date(inv.due_date) : asOf;
          const daysPast = Math.max(0, Math.floor((asOf.getTime() - dueDate.getTime()) / 86400000));

          if (!bucketMap[inv.contact_id]) {
            bucketMap[inv.contact_id] = {
              contact_id: inv.contact_id,
              contact_name: contact?.name ?? inv.contact_id,
              current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0,
              // Phase 12.24 — populated after the loop from 2400 GL.
              // Phase 94 — credit_note_credit likewise, from credit_notes.
              advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
            };
          }
          const b = bucketMap[inv.contact_id];
          if (daysPast <= 30) b.current += outstanding;
          else if (daysPast <= 60) b.days_31_60 += outstanding;
          else if (daysPast <= 90) b.days_61_90 += outstanding;
          else b.over_90 += outstanding;
          b.total += outstanding;
        }

        // Phase 12.24 — also pull the per-customer advance balance from
        // 2400, so the aging report shows the FULL position for each
        // customer (open invoices minus advance credit on file). A
        // customer with 1,000 outstanding and 200 advance owes 800 net.
        const advRows = await fetchAllPages<{ contact_id: string | null; debit: number; credit: number }>(
          'reports.getARAgingReport advances', (f, t) => rest('general_ledger')
            .select('contact_id, debit, credit').eq('company_id', company_id).eq('account_code', '2400')
            .lte('date', as_of_date).order('id').range(f, t), assertNoError);

        for (const r of advRows) {
          if (!r.contact_id) continue;
          // Liability account — credit > debit means customer credit.
          advanceByContact[r.contact_id] =
            (advanceByContact[r.contact_id] ?? 0) + (Number(r.credit ?? 0) - Number(r.debit ?? 0));
        }

        // Surface customers who have ONLY an advance (no open invoices)
        // so they don't disappear from the aging view.
        for (const [contactId, advance] of Object.entries(advanceByContact)) {
          if (Math.abs(advance) < moneyEpsilon()) continue;
          if (!bucketMap[contactId]) {
            // Look up name lazily from the invoices fetch (won't be there
            // for an advance-only customer); fall back to the contact_id.
            bucketMap[contactId] = {
              contact_id: contactId,
              contact_name: contactId, // backfill below if we have it from another query
              current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0,
              advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
            };
          }
        }

        // Phase 94 — a confirmed credit note reduces what the customer owes,
        // but ONLY while it is still unsettled. The AR control account (1200)
        // already nets this out: the note credits 1200 and a cash refund
        // debits it straight back. This report derives from documents rather
        // than from the GL, so without this block it disagreed with its own
        // control account the moment a credit note existed — overstating the
        // customer by the note's value.
        const { data: cnRows, error: cnErr } = await client
          .from('credit_notes')
          .select('id, contact_id, total_amount')
          .eq('company_id', company_id)
          .eq('status', 'confirmed')
          .lte('date', as_of_date);
        assertNoError(cnErr, 'reports.getARAgingReport credit notes');

        const cnIds = (cnRows ?? []).map(r => r.id);
        // Settled two ways: refunded in cash (a payment that names the note
        // as its source document) or applied to another document.
        const refundByCn: Record<string, number> = {};
        const appliedByCn: Record<string, number> = {};
        if (cnIds.length) {
          // `as any` per the local convention for phase90's source_doc_* columns
          // (see payments.listRefundedDocIds above): the generated DB types in
          // src/types predate that migration, so the typed builder rejects
          // columns the database definitely has. Justified inline per
          // AGENTS.md 9.1; the real fix is regenerating the types.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stale generated types, justified above
          const paymentsTbl = client.from('payments') as any;
          const { data: refunds, error: refErr } = await paymentsTbl
            .select('source_doc_id, amount')
            .eq('company_id', company_id)
            .eq('source_doc_type', 'credit_note')
            .eq('status', 'confirmed')
            .lte('date', as_of_date)
            .in('source_doc_id', cnIds);
          assertNoError(refErr, 'reports.getARAgingReport credit-note refunds');
          for (const r of (refunds ?? []) as { source_doc_id: string | null; amount: number }[]) {
            if (!r.source_doc_id) continue;
            refundByCn[r.source_doc_id] = (refundByCn[r.source_doc_id] ?? 0) + Number(r.amount ?? 0);
          }

          const { data: cnAllocs, error: cnAllocErr } = await client
            .from('payment_allocations')
            .select('doc_id, amount_applied')
            .eq('company_id', company_id)
            .eq('doc_type', 'credit_note')
            .in('doc_id', cnIds);
          assertNoError(cnAllocErr, 'reports.getARAgingReport credit-note allocations');
          for (const r of cnAllocs ?? []) {
            appliedByCn[r.doc_id] = (appliedByCn[r.doc_id] ?? 0) + Number(r.amount_applied ?? 0);
          }
        }

        const creditNoteByContact: Record<string, number> = {};
        for (const cn of cnRows ?? []) {
          if (!cn.contact_id) continue;
          const outstanding =
            Number(cn.total_amount ?? 0) - (refundByCn[cn.id] ?? 0) - (appliedByCn[cn.id] ?? 0);
          if (outstanding <= moneyEpsilon()) continue;
          creditNoteByContact[cn.contact_id] =
            (creditNoteByContact[cn.contact_id] ?? 0) + outstanding;
        }

        // A customer whose only position is a credit note would otherwise be
        // missing from the report entirely, the same way an advance-only
        // customer was before Phase 12.24.
        for (const [contactId, credit] of Object.entries(creditNoteByContact)) {
          if (Math.abs(credit) < moneyEpsilon()) continue;
          if (!bucketMap[contactId]) {
            bucketMap[contactId] = {
              contact_id: contactId,
              contact_name: contactId, // backfilled below
              current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0,
              advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
            };
          }
        }

        // phase213 (RPT-06) — cheques recorded on their own: paid on account.
        const chequeByContact = await chequesOnAccount(company_id, as_of_date, 'customer');
        for (const [contactId, chq] of Object.entries(chequeByContact)) {
          if (Math.abs(chq) < moneyEpsilon() || bucketMap[contactId]) continue;
          bucketMap[contactId] = {
            contact_id: contactId, contact_name: contactId, // backfilled below
            current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0,
            advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
          };
        }

        // Finish populating advance_credit + credit_note_credit + cheque_credit + net_due.
        for (const b of Object.values(bucketMap)) {
          const adv = advanceByContact[b.contact_id] ?? 0;
          const cnc = creditNoteByContact[b.contact_id] ?? 0;
          const chq = chequeByContact[b.contact_id] ?? 0;
          (b as ARAgingBucket).advance_credit     = +adv.toFixed(moneyDp());
          (b as ARAgingBucket).credit_note_credit = +cnc.toFixed(moneyDp());
          (b as ARAgingBucket).cheque_credit      = +chq.toFixed(moneyDp());
          (b as ARAgingBucket).net_due            = +(b.total - adv - cnc - chq).toFixed(moneyDp());
        }

        // For any new buckets created above without a contact_name, fetch
        // names in one extra round trip. Cheap; usually 0–1 contacts.
        const namelessIds = Object.values(bucketMap)
          .filter(b => b.contact_name === b.contact_id)
          .map(b => b.contact_id);
        if (namelessIds.length > 0) {
          const { data: nameRows } = await client
            .from('contacts').select('id, name').in('id', namelessIds);
          for (const r of (nameRows ?? []) as { id: string; name: string }[]) {
            if (bucketMap[r.id]) bucketMap[r.id].contact_name = r.name;
          }
        }

        const buckets = Object.values(bucketMap);
        return {
          as_of_date,
          buckets,
          total_current:  buckets.reduce((s, b) => s + b.current, 0),
          total_31_60:    buckets.reduce((s, b) => s + b.days_31_60, 0),
          total_61_90:    buckets.reduce((s, b) => s + b.days_61_90, 0),
          total_over_90:  buckets.reduce((s, b) => s + b.over_90, 0),
          grand_total:    buckets.reduce((s, b) => s + b.total, 0),
        };
      },

      async getCustomerStatement(company_id, contact_id, from, to): Promise<CustomerStatement> {
        const { data: contact, error: cErr } = await client.from('contacts').select('name')
          .eq('id', contact_id).single();
        assertNoError(cErr, 'reports.getCustomerStatement contact');

        // Phase 12.54 — query BOTH 1200 AR and 2400 Customer Advances so
        // overpayments show up on the statement. Previously the query
        // only hit 1200, which meant the AR-side of payments appeared
        // but the advance portion (cash the customer is sitting in
        // credit) didn't — closing balance overstated what they owe by
        // exactly the advance balance.
        //
        // Sign convention for the running balance (debit - credit) is
        // the same across both accounts because:
        //   1200 (AR, debit-balance): debit = customer owes more,
        //                              credit = paid
        //   2400 (Customer Advances, credit-balance): seen from the
        //                              customer's perspective, a credit
        //                              entry means they have credit
        //                              with us (we owe them), so it
        //                              reduces "amount customer owes
        //                              us". `debit - credit` produces
        //                              a NEGATIVE contribution from
        //                              advance-side credits, exactly
        //                              what we want.
        // RPT-01 — everything before `from` is the opening balance, so the
        // closing balance is what the customer really owes / is owed, not
        // just this period's movement. Both reads are paged: PostgREST stops at
        // 1,000 rows without saying so.
        const before = await fetchAllPages<{ debit: number; credit: number }>(
          'reports.getCustomerStatement opening',
          (f, t) => client.from('general_ledger').select('debit, credit')
            .eq('company_id', company_id).eq('contact_id', contact_id)
            .in('account_code', ['1200', '2400'])
            .lt('date', from).order('id').range(f, t),
          assertNoError,
        );
        const opening = roundMoneyPlain(before.reduce((sum, r) => sum + Number(r.debit) - Number(r.credit), 0));
        const glRows = await fetchAllPages(
          'reports.getCustomerStatement gl',
          (f, t) => client
            .from('general_ledger')
            .select('id, date, debit, credit, description, account_code, related_doc_type, related_doc_id, journal_entries(entry_number, source_type, reversed_by_id, reversal_of_id)')
            .eq('company_id', company_id)
            .eq('contact_id', contact_id)
            .in('account_code', ['1200', '2400'])
            .gte('date', from)
            .lte('date', to)
            .order('date')
            .order('created_at')
            .order('id')
            .range(f, t),
          assertNoError,
        );

        let balance = opening;
        // Reference and note of each source document (doc-details).
        const stmtDocs = await loadDocInfo(client as unknown as SupabaseClient, (glRows ?? [])
          .map(r => ({ type: (r as any).related_doc_type ?? '', id: (r as any).related_doc_id ?? '' })));
        const lines: CustomerStatementLine[] = (glRows ?? []).map(row => {
          const je = row.journal_entries as unknown as {
            entry_number: string;
            source_type: string | null;
            reversed_by_id: string | null;
            reversal_of_id: string | null;
          } | null;
          balance += Number(row.debit) - Number(row.credit);
          return {
            date: row.date as string,
            doc_type: row.related_doc_type ?? 'je',
            doc_number: je?.entry_number ?? row.id,
            doc_id: (row as any).related_doc_id ?? null,
            debit: Number(row.debit),
            credit: Number(row.credit),
            balance,
            source_type: je?.source_type ?? undefined,
            is_reversed: !!je?.reversed_by_id,
            is_reversal: !!je?.reversal_of_id,
            details: (row as any).related_doc_id
              ? docDetailsText(stmtDocs.get(docKey((row as any).related_doc_type ?? '', (row as any).related_doc_id)), Number(row.debit) > 0 ? 'debit' : 'credit', { withParty: false })
              : null,
            account_code: row.account_code as string | undefined,
          };
        });

        return {
          contact_id,
          contact_name: (contact as { name: string })?.name ?? contact_id,
          from_date: from,
          to_date: to,
          opening_balance: opening,
          lines,
          closing_balance: roundMoneyPlain(balance),
        };
      },

      async getMsmePayments(from, to, as_of) {
        // phase201 — worked out in the database (RLS: the caller's company only).
        const { data, error } = await client.rpc('msme_payment_report' as never, { p_from: from, p_to: to, p_as_of: as_of } as never);
        assertNoError(error, 'reports.getMsmePayments');
        return data as unknown as import('./adapter').MsmePaymentsReport;
      },

      async getAPAgingReport(company_id, as_of_date): Promise<APAgingReport> {
        // RPT-05 — aged per bill, like AR aging: each open bill (total less
        // payments, discounts and posted TDS) sits in the bucket of its own
        // due date. Supplier credits — advances (1400), open debit notes and
        // cheques issued on their own — are shown beside it and taken off in
        // net_due, so a supplier we are in credit with still appears.
        // Before, ledger lines were aged one by one: a new payment landed in
        // "current" against an old bill, and suppliers in credit were dropped.
        type BillRow = { id: string; supplier_id: string; date: string; due_date: string | null; total_amount: number; contacts: { name: string } | null };
        const bills = await fetchAllPages<BillRow>('reports.getAPAgingReport bills', (f, t) => rest('vendor_bills')
          .select('id, supplier_id, date, due_date, total_amount, contacts!vendor_bills_supplier_id_fkey(name)')
          .eq('company_id', company_id).eq('status', 'confirmed').lte('date', as_of_date)
          .order('id').range(f, t), assertNoError);
        const allocs = await fetchAllPages<{ doc_id: string; amount_applied: number; discount_amount: number | null }>(
          'reports.getAPAgingReport allocs', (f, t) => rest('payment_allocations')
            .select('doc_id, amount_applied, discount_amount')
            .eq('company_id', company_id).eq('doc_type', 'vendor_bill').order('id').range(f, t), assertNoError);
        const paid: Record<string, number> = {};
        for (const a of allocs) paid[a.doc_id] = (paid[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
        const tds = await tdsWithheldByBill(company_id);

        type Acc = APAgingBucketType;
        const by: Record<string, Acc> = {};
        const bucketFor = (id: string, name: string | null | undefined): Acc => (by[id] ??= {
          contact_id: id, contact_name: name ?? id,
          current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0,
          advance_credit: 0, debit_note_credit: 0, cheque_credit: 0, net_due: 0,
        });
        for (const b of bills) {
          const open = Number(b.total_amount) - (paid[b.id] ?? 0) - (tds[b.id] ?? 0);
          // Paid above the bill (possible before phase178): our money with the
          // supplier, so it counts with the advances.
          if (open < -moneyEpsilon()) bucketFor(b.supplier_id, b.contacts?.name).advance_credit -= open;
          if (open <= moneyEpsilon()) continue;
          const acc = bucketFor(b.supplier_id, b.contacts?.name);
          const k = apAgingBucket(b.due_date ?? b.date, as_of_date);
          acc[k === 'current' ? 'current' : k === '31_60' ? 'days_31_60' : k === '61_90' ? 'days_61_90' : 'over_90'] += open;
          acc.total += open;
        }

        // Debit notes still standing: less cash refunded and less applied.
        type DnRow = { id: string; supplier_id: string; total_amount: number; contacts: { name: string } | null };
        const dns = await fetchAllPages<DnRow>('reports.getAPAgingReport debit notes', (f, t) => rest('debit_notes')
          .select('id, supplier_id, total_amount, contacts!debit_notes_supplier_id_fkey(name)')
          .eq('company_id', company_id).eq('status', 'confirmed').lte('date', as_of_date)
          .order('id').range(f, t), assertNoError);
        if (dns.length) {
          const refunds = await fetchAllPages<{ source_doc_id: string | null; amount: number }>('reports.getAPAgingReport dn refunds', (f, t) => rest('payments')
            .select('source_doc_id, amount').eq('company_id', company_id).eq('source_doc_type', 'debit_note')
            .eq('status', 'confirmed').lte('date', as_of_date).order('id').range(f, t), assertNoError);
          const applied = await fetchAllPages<{ doc_id: string; amount_applied: number }>('reports.getAPAgingReport dn applied', (f, t) => rest('payment_allocations')
            .select('doc_id, amount_applied').eq('company_id', company_id).eq('doc_type', 'debit_note').order('id').range(f, t), assertNoError);
          const used: Record<string, number> = {};
          for (const r of refunds) if (r.source_doc_id) used[r.source_doc_id] = (used[r.source_doc_id] ?? 0) + Number(r.amount);
          for (const r of applied) used[r.doc_id] = (used[r.doc_id] ?? 0) + Number(r.amount_applied);
          for (const d of dns) {
            const open = Number(d.total_amount) - (used[d.id] ?? 0);
            if (open > moneyEpsilon()) bucketFor(d.supplier_id, d.contacts?.name).debit_note_credit += open;
          }
        }

        // Advances paid to suppliers (1400, debit balance = they owe us goods).
        const adv = await fetchAllPages<{ contact_id: string | null; debit: number; credit: number }>('reports.getAPAgingReport advances', (f, t) => rest('general_ledger')
          .select('contact_id, debit, credit').eq('company_id', company_id).eq('account_code', '1400')
          .lte('date', as_of_date).order('id').range(f, t), assertNoError);
        const advBy: Record<string, number> = {};
        for (const r of adv) if (r.contact_id) advBy[r.contact_id] = (advBy[r.contact_id] ?? 0) + Number(r.debit) - Number(r.credit);
        for (const [id, amt] of Object.entries(advBy)) if (Math.abs(amt) > moneyEpsilon()) bucketFor(id, null).advance_credit += amt;

        const chq = await chequesOnAccount(company_id, as_of_date, 'supplier');
        for (const [id, amt] of Object.entries(chq)) if (Math.abs(amt) > moneyEpsilon()) bucketFor(id, null).cheque_credit += amt;

        // Names for suppliers seen only through a credit.
        const nameless = Object.values(by).filter((b) => b.contact_name === b.contact_id).map((b) => b.contact_id);
        if (nameless.length) {
          const { data: names } = await client.from('contacts').select('id, name').in('id', nameless);
          for (const r of (names ?? []) as { id: string; name: string }[]) if (by[r.id]) by[r.id].contact_name = r.name;
        }

        const r = (n: number) => roundMoneyPlain(n);
        const buckets: APAgingBucketType[] = Object.values(by).map((b) => ({
          ...b,
          current: r(b.current), days_31_60: r(b.days_31_60), days_61_90: r(b.days_61_90), over_90: r(b.over_90), total: r(b.total),
          advance_credit: r(b.advance_credit), debit_note_credit: r(b.debit_note_credit), cheque_credit: r(b.cheque_credit),
          net_due: r(b.total - b.advance_credit - b.debit_note_credit - b.cheque_credit),
        })).filter((b) => Math.abs(b.total) > moneyEpsilon() || Math.abs(b.net_due) > moneyEpsilon())
          .sort((a, b) => b.total - a.total);

        return {
          as_of_date,
          buckets,
          total_current: r(buckets.reduce((s, b) => s + b.current, 0)),
          total_31_60:   r(buckets.reduce((s, b) => s + b.days_31_60, 0)),
          total_61_90:   r(buckets.reduce((s, b) => s + b.days_61_90, 0)),
          total_over_90: r(buckets.reduce((s, b) => s + b.over_90, 0)),
          grand_total:   r(buckets.reduce((s, b) => s + b.total, 0)),
        };
      },

      async getSupplierStatement(company_id, contact_id, from, to): Promise<SupplierStatement> {
        const { data: contact, error: cErr } = await client.from('contacts').select('name').eq('id', contact_id).single();
        assertNoError(cErr, 'reports.getSupplierStatement contact');

        // Phase 12.54 — query BOTH 2100 AP and 1400 Vendor Advances so
        // overpayments to the supplier (advances we still hold against
        // them) show up on the statement instead of leaving the closing
        // balance overstating what we owe. Sign convention `credit -
        // debit` works across both because:
        //   2100 (AP, credit-balance): credit = we owe more,
        //                              debit  = we paid
        //   1400 (Vendor Advances, asset): debit  = we prepaid (supplier
        //                              owes us → reduces "we owe
        //                              supplier"), credit = applied to
        //                              a bill (we owe more again).
        //                              `credit - debit` yields a
        //                              negative contribution from debit
        //                              entries on 1400, which is the
        //                              right effect.
        // RPT-01 — everything before `from` is the opening balance, so the
        // closing balance is what the supplier really owes / is owed, not
        // just this period's movement. Both reads are paged: PostgREST stops at
        // 1,000 rows without saying so.
        const before = await fetchAllPages<{ debit: number; credit: number }>(
          'reports.getSupplierStatement opening',
          (f, t) => client.from('general_ledger').select('debit, credit')
            .eq('company_id', company_id).eq('contact_id', contact_id)
            .in('account_code', ['2100', '2110', '2120', '1400'])
            .lt('date', from).order('id').range(f, t),
          assertNoError,
        );
        const opening = roundMoneyPlain(before.reduce((sum, r) => sum + Number(r.credit) - Number(r.debit), 0));
        const glRows = await fetchAllPages(
          'reports.getSupplierStatement gl',
          (f, t) => client
            .from('general_ledger')
            .select('id, date, debit, credit, description, account_code, related_doc_type, related_doc_id, journal_entries(entry_number, source_type, reversed_by_id, reversal_of_id)')
            .eq('company_id', company_id)
            .eq('contact_id', contact_id)
            .in('account_code', ['2100', '2110', '2120', '1400'])
            .gte('date', from)
            .lte('date', to)
            .order('date')
            .order('created_at')
            .order('id')
            .range(f, t),
          assertNoError,
        );

        let balance = opening;
        // Reference and note of each source document (doc-details).
        const stmtDocs = await loadDocInfo(client as unknown as SupabaseClient, (glRows ?? [])
          .map(r => ({ type: (r as any).related_doc_type ?? '', id: (r as any).related_doc_id ?? '' })));
        const lines: SupplierStatementLine[] = (glRows ?? []).map(row => {
          const je = row.journal_entries as unknown as {
            entry_number: string;
            source_type: string | null;
            reversed_by_id: string | null;
            reversal_of_id: string | null;
          } | null;
          balance += Number(row.credit) - Number(row.debit);
          return {
            date: row.date as string,
            doc_type: row.related_doc_type ?? 'je',
            doc_number: je?.entry_number ?? row.id,
            doc_id: (row as any).related_doc_id ?? null,
            debit: Number(row.debit),
            credit: Number(row.credit),
            balance,
            source_type: je?.source_type ?? undefined,
            is_reversed: !!je?.reversed_by_id,
            is_reversal: !!je?.reversal_of_id,
            details: (row as any).related_doc_id
              ? docDetailsText(stmtDocs.get(docKey((row as any).related_doc_type ?? '', (row as any).related_doc_id)), Number(row.debit) > 0 ? 'debit' : 'credit', { withParty: false })
              : null,
            account_code: row.account_code as string | undefined,
          };
        });

        return {
          contact_id, contact_name: (contact as { name: string })?.name ?? contact_id,
          from_date: from, to_date: to,
          opening_balance: opening, lines, closing_balance: roundMoneyPlain(balance),
        };
      },

      async getGRNReconciliation(company_id, as_of_date): Promise<GRNReconciliationReport> {
        const { data: grns, error } = await client
          .from('goods_receipts')
          .select('id, grn_number, supplier_id, date, contacts(name), goods_receipt_items(total_cost)')
          .eq('company_id', company_id)
          .eq('status', 'received')
          .lte('date', as_of_date);
        assertNoError(error, 'reports.getGRNReconciliation');

        const lines: GRNReconciliationLine[] = (grns ?? []).map(grn => {
          const contact = grn.contacts as unknown as { name: string } | null;
          const items = grn.goods_receipt_items as unknown as { total_cost: number }[] | null;
          const totalCost = (items ?? []).reduce((s, i) => s + Number(i.total_cost), 0);
          return {
            grn_id: grn.id, grn_number: grn.grn_number,
            supplier_id: grn.supplier_id, supplier_name: contact?.name ?? '',
            date: grn.date as string,
            total_cost: totalCost, billed_amount: 0, unbilled_amount: totalCost,
          };
        });

        return {
          as_of_date, lines,
          total_accrual:  lines.reduce((s, l) => s + l.total_cost, 0),
          total_billed:   0,
          total_unbilled: lines.reduce((s, l) => s + l.unbilled_amount, 0),
        };
      },

      async getStockValuation(company_id, as_of_date): Promise<StockValuationReport> {
        // Phase 12.16 fix: sum direction × quantity per (product, warehouse)
        // to get current on-hand qty. Previous version used "latest row by
        // created_at" but rows from the same transaction (e.g. void
        // reversing multiple sales at once) share identical created_at
        // and Postgres's tiebreaker is undefined — leading to wrong qty.
        const data = await fetchAllPages<unknown>(
          'reports.getStockValuation',
          (f, t) => client.from('stock_ledger')
            .select('product_id, warehouse_id, direction, quantity, running_avg_cost, products(sku, name, unit_id), warehouses(name)')
            .eq('company_id', company_id)
            .lte('date', as_of_date)
            .order('seq' as never)
            .range(f, t),
          assertNoError);

        type Row = {
          product_id: string;
          warehouse_id: string;
          direction: number | null;
          quantity: number | null;
          running_avg_cost: number | null;
          products: { sku: string; name: string; unit_id: string | null } | null;
          warehouses: { name: string } | null;
        };
        const agg: Record<string, {
          product_id: string;
          warehouse_id: string;
          product_code: string;
          product_name: string;
          warehouse_name: string;
          unit_id: string | null;
          qty: number;
        }> = {};
        // One company-wide average per product (Document 3), as E1 uses.
        const average: Record<string, number> = {};

        for (const row of data as Row[]) {
          if (!row.product_id || !row.warehouse_id) continue;
          const key = `${row.product_id}::${row.warehouse_id}`;
          if (!agg[key]) {
            agg[key] = {
              product_id:     row.product_id,
              warehouse_id:   row.warehouse_id,
              product_code:   row.products?.sku ?? '',
              product_name:   row.products?.name ?? '',
              warehouse_name: row.warehouses?.name ?? '',
              unit_id:        row.products?.unit_id ?? null,
              qty:            0,
            };
          }
          agg[key].qty += Number(row.direction ?? 0) * Number(row.quantity ?? 0);
          // Latest non-zero wins.
          const cost = Number(row.running_avg_cost ?? 0);
          if (cost > 0) average[row.product_id] = cost;
        }

        const lines: StockValuationLine[] = Object.values(agg)
          .filter(a => a.qty > 0)
          .map(a => ({
            product_id:     a.product_id,
            unit_id:        a.unit_id,
            product_code:   a.product_code,
            product_name:   a.product_name,
            warehouse_id:   a.warehouse_id,
            warehouse_name: a.warehouse_name,
            quantity:       a.qty,
            unit_cost:      average[a.product_id] ?? 0,
            total_value:    a.qty * (average[a.product_id] ?? 0),
          }));

        return {
          as_of_date,
          lines,
          total_value: lines.reduce((s, l) => s + l.total_value, 0),
        };
      },

      // Phase 6 reports ──────────────────────────────────────────────────────
      async getStockMovement(company_id, params): Promise<StockMovementLine[]> {
        // We fetch `id` + `reversal_of_id` so we can collapse reversal
        // pairs when the caller asks for a "clean" view. The stock_ledger
        // is an audit log — every void / edit_reversal leaves both the
        // original row AND its reversal row in place. When hide_reversed
        // is true we drop BOTH halves of each cancelled pair so the user
        // sees only the entries that actually contribute to the current
        // on-hand quantity.
        const data = await fetchAllPages<unknown>('reports.getStockMovement', (f, t) => {
          let q = client
            .from('stock_ledger')
            .select('id, reversal_of_id, product_id, warehouse_id, date, type, direction, quantity, unit_cost, running_qty, running_avg_cost, related_doc_type, related_doc_id, products(name, sku), warehouses(name)')
            .eq('company_id', company_id)
            .gte('date', params.date_from)
            .lte('date', params.date_to);
          if (params.product_id)   q = q.eq('product_id',   params.product_id);
          if (params.warehouse_id) q = q.eq('warehouse_id', params.warehouse_id);
          // seq breaks ties: rows of one transaction share created_at.
          return q.order('created_at').order('seq' as never).range(f, t);
        }, assertNoError);

        type Row = {
          id: string;
          reversal_of_id: string | null;
          product_id: string;
          warehouse_id: string;
          date: string;
          type: string | null;
          direction: number;
          quantity: number;
          unit_cost: number;
          running_qty: number;
          running_avg_cost: number | null;
          related_doc_type: string | null;
          related_doc_id: string | null;
          products: { name: string; sku: string } | null;
          warehouses: { name: string } | null;
        };
        let rows = data as Row[];

        if (params.hide_reversed) {
          // Step 1: collect ids of original rows that have been reversed.
          //         A reversal row carries reversal_of_id = original.id.
          const reversedOriginalIds = new Set<string>();
          for (const r of rows) {
            if (r.reversal_of_id) reversedOriginalIds.add(r.reversal_of_id);
          }
          // Step 2: keep only rows that are neither a reversal entry
          //         themselves nor an original that has been reversed.
          rows = rows.filter(r =>
            r.reversal_of_id === null && !reversedOriginalIds.has(r.id),
          );
        }

        return rows.map(r => {
          const qty  = Number(r.running_qty);
          const cost = Number(r.unit_cost);
          return {
            product_id: r.product_id, product_name: r.products?.name ?? '', sku: r.products?.sku ?? '',
            warehouse_id: r.warehouse_id, warehouse_name: r.warehouses?.name ?? '',
            date: r.date, movement_type: r.type ?? '', direction: Number(r.direction),
            quantity: Number(r.quantity), unit_cost: cost,
            running_qty: qty, running_value: qty * Number(r.running_avg_cost ?? 0),
            related_doc_type: r.related_doc_type, related_doc_id: r.related_doc_id,
          };
        });
      },

      async getSlowMoving(company_id, params): Promise<SlowMovingLine[]> {
        const today = new Date().toISOString().slice(0, 10);
        const data = await fetchAllPages<StockRow>('reports.getSlowMoving', (f, t) => rest('stock_ledger')
          .select('product_id, warehouse_id, running_qty, running_avg_cost, date, products(name, sku), warehouses(name)')
          .eq('company_id', company_id)
          .order('seq', { ascending: false }).range(f, t), assertNoError);

        const seen = new Set<string>();
        // Newest row first: its average is the product's, company-wide (Document 3).
        const average: Record<string, number> = {};
        const lines: SlowMovingLine[] = [];
        for (const row of data ?? []) {
          average[row.product_id] ??= Number(row.running_avg_cost ?? 0);
          const key = `${row.product_id}::${row.warehouse_id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const qty = Number(row.running_qty);
          if (qty <= 0) continue;
          const days = stockAgingDays(row.date as string, today);
          if (days < params.threshold_days) continue;
          const cost = average[row.product_id];
          const p = row.products as unknown as { name: string; sku: string } | null;
          const w = row.warehouses as unknown as { name: string } | null;
          lines.push({
            product_id: row.product_id, product_name: p?.name ?? '', sku: p?.sku ?? '',
            warehouse_id: row.warehouse_id, warehouse_name: w?.name ?? '',
            qty_on_hand: qty, unit_cost: cost, stock_value: qty * cost,
            last_movement_date: row.date as string,
            days_idle: days, aging_bucket: stockAgingBucket(days),
          });
        }
        return lines.sort((a, b) => b.days_idle - a.days_idle);
      },

      async getReorderReport(company_id): Promise<ReorderLine[]> {
        const data = await fetchAllPages<StockRow>('reports.getReorderReport', (f, t) => rest('stock_ledger')
          .select('product_id, warehouse_id, running_qty, running_avg_cost, products(name, sku, min_stock_level), warehouses(name)')
          .eq('company_id', company_id)
          .order('seq', { ascending: false }).range(f, t), assertNoError);

        const seen = new Set<string>();
        // Newest row first: its average is the product's, company-wide (Document 3).
        const average: Record<string, number> = {};
        const lines: ReorderLine[] = [];
        for (const row of data ?? []) {
          average[row.product_id] ??= Number(row.running_avg_cost ?? 0);
          const key = `${row.product_id}::${row.warehouse_id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const p = row.products as unknown as { name: string; sku: string; min_stock_level: number } | null;
          const w = row.warehouses as unknown as { name: string } | null;
          const qty = Number(row.running_qty);
          const min = Number(p?.min_stock_level ?? 0);
          if (qty > min) continue;
          lines.push({
            product_id: row.product_id, product_name: p?.name ?? '', sku: p?.sku ?? '',
            warehouse_id: row.warehouse_id, warehouse_name: w?.name ?? '',
            qty_on_hand: qty, unit_cost: average[row.product_id],
            min_stock_level: min, shortage: min - qty,
          });
        }
        return lines.sort((a, b) => b.shortage - a.shortage);
      },

      async getStockAging(company_id): Promise<StockAgingLine[]> {
        const today = new Date().toISOString().slice(0, 10);
        const data = await fetchAllPages<StockRow>('reports.getStockAging', (f, t) => rest('stock_ledger')
          .select('product_id, warehouse_id, running_qty, running_avg_cost, date, products(name, sku), warehouses(name)')
          .eq('company_id', company_id)
          .order('seq', { ascending: false }).range(f, t), assertNoError);

        const seen = new Set<string>();
        // Newest row first: its average is the product's, company-wide (Document 3).
        const average: Record<string, number> = {};
        const lines: StockAgingLine[] = [];
        for (const row of data ?? []) {
          average[row.product_id] ??= Number(row.running_avg_cost ?? 0);
          const key = `${row.product_id}::${row.warehouse_id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const qty = Number(row.running_qty);
          if (qty <= 0) continue;
          const cost = average[row.product_id];
          const days = stockAgingDays(row.date as string, today);
          const p = row.products as unknown as { name: string; sku: string } | null;
          const w = row.warehouses as unknown as { name: string } | null;
          lines.push({
            product_id: row.product_id, product_name: p?.name ?? '', sku: p?.sku ?? '',
            warehouse_id: row.warehouse_id, warehouse_name: w?.name ?? '',
            qty_on_hand: qty, unit_cost: cost, stock_value: qty * cost,
            last_movement_date: row.date as string,
            days_idle: days, aging_bucket: stockAgingBucket(days),
          });
        }
        return lines;
      },

      async getInventoryAdjustmentReport(company_id, params): Promise<InventoryAdjustmentReportLine[]> {
        const { data, error } = await client
          .from('inventory_adjustments')
          .select('id, adjustment_number, date, reason, warehouse_id, inventory_adjustment_items(difference, unit_cost)')
          .eq('company_id', company_id)
          .eq('status', 'confirmed')
          .gte('date', params.date_from)
          .lte('date', params.date_to)
          .order('date');
        assertNoError(error, 'reports.getInventoryAdjustmentReport');
        return (data ?? []).map(adj => {
          const items = adj.inventory_adjustment_items as unknown as { difference: number; unit_cost: number | null }[] | null ?? [];
          const totalGain = items.filter(i => Number(i.difference) > 0)
            .reduce((s, i) => s + Number(i.difference) * Number(i.unit_cost ?? 0), 0);
          const totalLoss = items.filter(i => Number(i.difference) < 0)
            .reduce((s, i) => s + Math.abs(Number(i.difference)) * Number(i.unit_cost ?? 0), 0);
          return {
            adjustment_id: adj.id,
            adjustment_number: adj.adjustment_number,
            date: adj.date as string,
            warehouse_id: adj.warehouse_id ?? '',
            reason: adj.reason,
            total_gain: totalGain,
            total_loss: totalLoss,
            net: totalGain - totalLoss,
          };
        });
      },

      // Phase 8 — Daily Cash Report
      async dailyCash(company_id, date): Promise<DailyCashLine[]> {
        const { data, error } = await client.rpc('get_daily_cash_report', {
          p_company_id: company_id,
          p_date: date,
        });
        assertNoError(error, 'reports.dailyCash');
        return (data ?? []) as DailyCashLine[];
      },

      // phase108 — project profitability. Aggregated in the database: the
      // result is one row per job, so this never approaches the PostgREST
      // 1000-row cap that a client-side aggregation over GL rows would.
      async projectProfitability(company_id, from, to): Promise<ProjectProfitabilityRow[]> {
        // rpcAny because get_project_profitability is absent from the
        // generated database types (they predate phase108) — the same helper
        // the API-key and fiscal-year RPCs already use. The RESULT is still
        // typed: it is cast to ProjectProfitabilityRow[], which the report page
        // is checked against.
        const { data, error } = await rpcAny('get_project_profitability', {
          p_company_id: company_id,
          p_from: from,
          p_to: to,
        });
        assertNoError(error as Error | null, 'reports.projectProfitability');
        return (data ?? []) as unknown as ProjectProfitabilityRow[];
      },

      // Phase 8 — Bank Reconciliation
      async bankRecon(company_id, account_id, date_from, date_to): Promise<BankReconLine[]> {
        const { data, error } = await client.rpc('get_bank_recon', {
          p_company_id: company_id,
          p_account_id: account_id,
          p_date_from: date_from,
          p_date_to: date_to,
        });
        assertNoError(error, 'reports.bankRecon');
        return (data ?? []) as BankReconLine[];
      },

      // Phase 10 reports ─────────────────────────────────────────────────────
      async getSalesByCustomer(company_id, from, to): Promise<SalesByCustomerLine[]> {
        // RPT-02/03 — opening balances are not sales; returns take back both
        // the sale and its cost; net sales = total − VAT − round-off, the
        // amount posted to revenue (phase38). Paged past 1,000 documents.
        const [invRows, cnRows] = await Promise.all([salesDocs(company_id, from, to), returnDocs(company_id, from, to)]);
        const byContact: Record<string, { name: string; count: number; gross: number; cogs: number; returns: number }> = {};
        const bucket = (id: string, name: string | undefined) =>
          (byContact[id] ??= { name: name ?? '', count: 0, gross: 0, cogs: 0, returns: 0 });
        for (const inv of invRows) {
          const b = bucket(inv.contact_id ?? '', inv.contacts?.name);
          b.count += 1;
          b.gross += docNet(inv);
          for (const it of inv.invoice_items ?? []) b.cogs += lineCogs(it);
        }
        for (const cn of cnRows) {
          const b = bucket(cn.contact_id ?? '', cn.contacts?.name);
          b.returns += docNet(cn);
          for (const it of cn.credit_note_items ?? []) b.cogs -= lineCogs(it);
        }
        return Object.entries(byContact).map(([id, b]) => {
          const net = b.gross - b.returns;
          const gp = net - b.cogs;
          return { contact_id: id, contact_name: b.name, invoice_count: b.count, gross_sales: roundMoneyPlain(b.gross), returns: roundMoneyPlain(b.returns), net_sales: roundMoneyPlain(net), gross_profit: roundMoneyPlain(gp), gp_pct: net > 0 ? Math.round(gp / net * 1000) / 10 : 0 };
        }).sort((a, b) => b.net_sales - a.net_sales);
      },

      // R6a — Returns Analysis. Aggregated client-side like every other report
      // here; no RPC and no migration. Only CONFIRMED documents count: a
      // draft has returned nothing and a void has been reversed.
      //
      // Z3 — reads BOTH sources. A return raised before the credit note became
      // the document is a sales_returns row; one raised after is a credit
      // note. Reading only the new side would empty this report of every
      // historic return on the day of the switch.
      async getSalesReturnsByReason(company_id, from, to): Promise<import('./adapter').SalesReturnReasonLine[]> {
        // Cast: restocking_fee is a phase-77 column and the generated
        // database.ts predates it.
        const { data, error } = await (client.from('sales_returns') as any)
          .select('id, credit_note_id, reason, restocking_fee, credit_notes(total_amount), sales_return_items(qty_returned, condition, unit_cost)')
          .eq('company_id', company_id)
          .eq('status', 'confirmed')
          .gte('date', from).lte('date', to);
        assertNoError(error as Error | null, 'getSalesReturnsByReason');
        const returns = (data ?? []) as (SalesReturnRaw & { credit_note_id: string | null })[];

        const { data: cnData, error: cnErr } = await (client.from('credit_notes') as any)
          .select(`id, reason, restocking_fee, total_amount, credit_note_items(quantity, condition, cost_at_sale${await getBaseCol()})`)
          .eq('company_id', company_id)
          .eq('status', 'confirmed')
          .gte('date', from).lte('date', to);
        assertNoError(cnErr as Error | null, 'getSalesReturnsByReason/creditNotes');

        // A note generated BY one of those returns is already counted on the
        // return side. Counting it here too would double every historic
        // figure — the same guard phase89's triggers use, and it retires
        // itself once no sales return is left.
        const fromReturn = new Set(returns.map(r => r.credit_note_id).filter(Boolean));
        const notes = ((cnData ?? []) as ({ id: string } & CreditNoteRaw)[])
          .filter(n => !fromReturn.has(n.id));

        return mergeReasonLines(
          foldSalesReturnsByReason(returns),
          foldCreditNotesByReason(notes),
        );
      },

      // Z6 — reads BOTH sources, as the sales side does. A return raised
      // before the debit note became the document is a purchase_returns row;
      // one raised after is a debit note.
      async getPurchaseReturnsByReason(company_id, from, to): Promise<import('./adapter').PurchaseReturnReasonLine[]> {
        // Cast: purchase_returns is a phase-75 table, absent from database.ts.
        const { data, error } = await (client.from('purchase_returns' as any) as any)
          .select('id, debit_note_id, reason, debit_notes(total_amount), purchase_return_items(qty_returned, unit_cost)')
          .eq('company_id', company_id)
          .eq('status', 'confirmed')
          .gte('date', from).lte('date', to);
        assertNoError(error as Error | null, 'getPurchaseReturnsByReason');
        const returns = (data ?? []) as (PurchaseReturnRaw & { debit_note_id: string | null })[];

        const { data: dnData, error: dnErr } = await (client.from('debit_notes') as any)
          .select(`id, reason, total_amount, debit_note_items(quantity, unit_cost${await getBaseCol()})`)
          .eq('company_id', company_id)
          .eq('status', 'confirmed')
          .gte('date', from).lte('date', to);
        assertNoError(dnErr as Error | null, 'getPurchaseReturnsByReason/debitNotes');

        // A note generated BY one of those returns is already counted on the
        // return side; counting it here too would double every historic figure.
        const fromReturn = new Set(returns.map(r => r.debit_note_id).filter(Boolean));
        const notes = ((dnData ?? []) as ({ id: string } & DebitNoteRaw)[])
          .filter(n => !fromReturn.has(n.id));

        return mergePurchaseReasonLines(
          foldPurchaseReturnsByReason(returns),
          foldDebitNotesByReason(notes),
        );
      },

      async getSalesByProduct(company_id, from, to): Promise<SalesByProductLine[]> {
        const costCol = await getCostCol();
        const data = await fetchAllPages<SalesLine>('getSalesByProduct', (f, t) => rest('invoice_items')
          .select(`product_id, quantity, unit_price, discount_percent, cost_at_sale${costCol}, products(sku, name, brands(name)), invoices!inner(company_id, status, date)`)
          .eq('invoices.company_id', company_id)
          .eq('invoices.status', 'confirmed').eq('invoices.is_opening', false)
          .gte('invoices.date', from).lte('invoices.date', to)
          .order('id').range(f, t), assertNoError);
        // RPT-03 — returned lines come off the product's quantity, sales and cost.
        const returned = await returnLines(company_id, from, to, ', products(sku, name, brands(name))');
        const byProduct: Record<string, { sku: string; name: string; brand: string; qty: number; sales: number; cogs: number }> = {};
        const addLine = (row: SalesLine, sign: 1 | -1) => {
          const p = row.products as unknown as { sku: string; name: string; brands: { name: string } | null } | null;
          const id = row.product_id ?? 'none';
          if (!byProduct[id]) byProduct[id] = { sku: p?.sku ?? '', name: p?.name ?? '', brand: p?.brands?.name ?? '', qty: 0, sales: 0, cogs: 0 };
          byProduct[id].qty += sign * lineBaseQty(row);
          byProduct[id].sales += sign * lineNet(row);
          byProduct[id].cogs += sign * lineCogs(row);
        };
        for (const row of data ?? []) addLine(row, 1);
        for (const row of returned) addLine(row, -1);
        return Object.entries(byProduct).map(([id, b]) => {
          const gp = b.sales - b.cogs;
          return { product_id: id, sku: b.sku, product_name: b.name, brand_name: b.brand, qty_sold: b.qty, net_sales: b.sales, gross_profit: gp, gp_pct: b.sales > 0 ? Math.round(gp / b.sales * 1000) / 10 : 0 };
        }).sort((a, b) => b.net_sales - a.net_sales);
      },

      async getSalesByBrand(company_id, from, to): Promise<SalesByBrandLine[]> {
        const costCol = await getCostCol();
        const data = await fetchAllPages<SalesLine>('getSalesByBrand', (f, t) => rest('invoice_items')
          .select(`quantity, unit_price, discount_percent, cost_at_sale${costCol}, products(brand_id, brands(name)), invoices!inner(company_id, status, date)`)
          .eq('invoices.company_id', company_id)
          .eq('invoices.status', 'confirmed').eq('invoices.is_opening', false)
          .gte('invoices.date', from).lte('invoices.date', to)
          .order('id').range(f, t), assertNoError);
        // RPT-03 — returned lines come off the brand's quantity, revenue and cost.
        const returned = await returnLines(company_id, from, to, ', products(brand_id, brands(name))');
        const byBrand: Record<string, { name: string; qty: number; revenue: number; cogs: number }> = {};
        const addLine = (row: SalesLine, sign: 1 | -1) => {
          const p = row.products as unknown as { brand_id: string | null; brands: { name: string } | null } | null;
          const id = p?.brand_id ?? 'none';
          if (!byBrand[id]) byBrand[id] = { name: p?.brands?.name ?? 'No Brand', qty: 0, revenue: 0, cogs: 0 };
          byBrand[id].qty += sign * lineBaseQty(row);
          byBrand[id].revenue += sign * lineNet(row);
          byBrand[id].cogs += sign * lineCogs(row);
        };
        for (const row of data ?? []) addLine(row, 1);
        for (const row of returned) addLine(row, -1);
        return Object.entries(byBrand).map(([id, b]) => {
          const gp = b.revenue - b.cogs;
          return { brand_id: id, brand_name: b.name, qty_sold: b.qty, revenue: b.revenue, gross_profit: gp, gp_pct: b.revenue > 0 ? Math.round(gp / b.revenue * 1000) / 10 : 0, stock_value: 0 };
        }).sort((a, b) => b.revenue - a.revenue);
      },

      async getSalesByVehicle(company_id, from, to): Promise<SalesByVehicleLine[]> {
        const costCol = await getCostCol();
        const data = await fetchAllPages<SalesLine>('getSalesByVehicle inv_items', (f, t) => rest('invoice_items')
          .select(`quantity, unit_price, discount_percent, cost_at_sale${costCol}, product_id, invoices!inner(company_id, status, date)`)
          .eq('invoices.company_id', company_id)
          .eq('invoices.status', 'confirmed').eq('invoices.is_opening', false)
          .gte('invoices.date', from).lte('invoices.date', to)
          .order('id').range(f, t), assertNoError);

        // RPT-03 — returned lines come off each product before the vehicle split.
        const returned = await returnLines(company_id, from, to, '');
        const productIds = [...new Set([...(data ?? []), ...returned].map(r => r.product_id).filter(Boolean) as string[])];
        if (productIds.length === 0) return [];

        const { data: compatData, error: cErr } = await client
          .from('product_compatibility')
          .select('product_id, make_id, model_id, vehicle_makes(name), vehicle_models(name)')
          .in('product_id', productIds);
        assertNoError(cErr, 'getSalesByVehicle compat');

        const itemMap: Record<string, { qty: number; sales: number; cogs: number }> = {};
        const addLine = (row: SalesLine, sign: 1 | -1) => {
          if (!row.product_id) return;
          if (!itemMap[row.product_id]) itemMap[row.product_id] = { qty: 0, sales: 0, cogs: 0 };
          itemMap[row.product_id].qty += sign * lineBaseQty(row);
          itemMap[row.product_id].sales += sign * lineNet(row);
          itemMap[row.product_id].cogs += sign * lineCogs(row);
        };
        for (const row of data ?? []) addLine(row, 1);
        for (const row of returned) addLine(row, -1);

        const byVehicle: Record<string, SalesByVehicleLine> = {};
        for (const c of compatData ?? []) {
          const make = c.vehicle_makes as unknown as { name: string } | null;
          const model = c.vehicle_models as unknown as { name: string } | null;
          const key = `${c.make_id}::${c.model_id ?? 'all'}`;
          if (!byVehicle[key]) byVehicle[key] = { make_id: c.make_id, make_name: make?.name ?? '', model_id: c.model_id, model_name: model?.name ?? null, qty: 0, revenue: 0, gross_profit: 0 };
          const m = itemMap[c.product_id];
          if (m) {
            byVehicle[key].qty += m.qty;
            byVehicle[key].revenue += m.sales;
            byVehicle[key].gross_profit += m.sales - m.cogs;
          }
        }
        return Object.values(byVehicle).sort((a, b) => b.revenue - a.revenue);
      },

      async getSalesBySalesperson(company_id, from, to): Promise<SalesBySalespersonLine[]> {
        // Phase 45 — salesperson ↔ commission wiring:
        //  • Net sales use the GL-authoritative header figure total − tax
        //    (correct for tax-inclusive pricing and header discounts, per
        //    the phase 38 doctrine) instead of re-deriving from line prices.
        //  • Confirmed credit notes are deducted from the salesperson's net
        //    sales, so returns shrink the commission base.
        //  • commission_pct from the salespeople master × the net-of-returns
        //    base = the commission column (floored at 0).
        // (Phase 12.16: salesperson_id FKs to salespeople, not profiles.)
        type SpJoin = { name: string; commission_pct: number | null } | null;
        // RPT-02/03 — no opening invoices; a return takes back its cost too.
        const [data, cns] = await Promise.all([salesDocs(company_id, from, to), returnDocs(company_id, from, to)]);

        type Acc = { name: string; pct: number | null; count: number; sales: number; returns: number; cogs: number };
        const by: Record<string, Acc> = {};
        const bucket = (spId: string | null, sp: SpJoin): Acc => {
          const key = spId ?? 'unassigned';
          if (!by[key]) {
            by[key] = {
              name: sp?.name ?? 'Unassigned',
              pct: sp ? Number(sp.commission_pct ?? 0) : null,
              count: 0, sales: 0, returns: 0, cogs: 0,
            };
          }
          return by[key];
        };

        for (const inv of data) {
          const b = bucket(inv.salesperson_id ?? null, inv.salespeople as SpJoin);
          b.count += 1;
          b.sales += docNet(inv);
          for (const it of inv.invoice_items ?? []) b.cogs += lineCogs(it);
        }
        for (const cn of cns) {
          const b = bucket(cn.salesperson_id ?? null, cn.salespeople as SpJoin);
          b.returns += docNet(cn);
          for (const it of cn.credit_note_items ?? []) b.cogs -= lineCogs(it);
        }

        return Object.entries(by).map(([id, b]) => {
          const net = b.sales - b.returns;
          const gp = net - b.cogs;
          return {
            salesperson_id: id === 'unassigned' ? null : id,
            salesperson_name: b.name,
            invoice_count: b.count,
            net_sales: roundMoneyPlain(net),
            returns_total: roundMoneyPlain(b.returns),
            gross_profit: roundMoneyPlain(gp),
            gp_pct: net > 0 ? Math.round(gp / net * 1000) / 10 : 0,
            avg_invoice_value: b.count > 0 ? roundMoneyPlain(b.sales / b.count) : 0,
            commission_pct: b.pct,
            commission: b.pct != null ? Math.max(0, Math.round(net * b.pct) / 100) : 0,
          };
        }).sort((a, b) => b.net_sales - a.net_sales);
      },

      async getSalesTrend(company_id, from, to, bucket): Promise<SalesTrendLine[]> {
        // RPT-02/03 — same rules as Sales by customer.
        const [data, cnRows] = await Promise.all([salesDocs(company_id, from, to), returnDocs(company_id, from, to)]);

        const bucketKey = (date: string) => {
          const d = new Date(date);
          if (bucket === 'day')   return date.slice(0, 10);
          if (bucket === 'week')  { const w = new Date(d); w.setDate(d.getDate() - d.getDay()); return w.toISOString().slice(0, 10); }
          return date.slice(0, 7);
        };
        const by: Record<string, { count: number; gross: number; cogs: number; returns: number }> = {};
        for (const inv of data) {
          const k = bucketKey(inv.date);
          if (!by[k]) by[k] = { count: 0, gross: 0, cogs: 0, returns: 0 };
          by[k].count += 1;
          by[k].gross += docNet(inv);
          for (const it of inv.invoice_items ?? []) by[k].cogs += lineCogs(it);
        }
        for (const cn of cnRows) {
          const k = bucketKey(cn.date);
          if (!by[k]) by[k] = { count: 0, gross: 0, cogs: 0, returns: 0 };
          by[k].returns += docNet(cn);
          for (const it of cn.credit_note_items ?? []) by[k].cogs -= lineCogs(it);
        }
        return Object.entries(by).sort(([a], [b]) => a.localeCompare(b)).map(([k, b]) => {
          const net = b.gross - b.returns;
          return { bucket: k, invoice_count: b.count, gross_sales: b.gross, returns: b.returns, net_sales: net, gross_profit: net - b.cogs };
        });
      },

      async getPurchasesBySupplier(company_id, from, to): Promise<PurchasesBySupplierLine[]> {
        // RPT-02/04 — amounts before VAT (total − VAT − round-off), opening
        // balances left out, debit notes taken off as returns. Paged.
        type Doc = { supplier_id: string; total_amount: number | null; tax_amount: number | null; round_off_amount: number | null; contacts: { name: string } | null };
        const [bills, notes] = await Promise.all([
          fetchAllPages<Doc>('getPurchasesBySupplier bills', (f, t) => rest('vendor_bills')
            .select('supplier_id, total_amount, tax_amount, round_off_amount, contacts!vendor_bills_supplier_id_fkey(name)')
            .eq('company_id', company_id).eq('status', 'confirmed').eq('is_opening', false)
            .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError),
          fetchAllPages<Doc>('getPurchasesBySupplier debit notes', (f, t) => rest('debit_notes')
            .select('supplier_id, total_amount, tax_amount, round_off_amount, contacts!debit_notes_supplier_id_fkey(name)')
            .eq('company_id', company_id).eq('status', 'confirmed')
            .gte('date', from).lte('date', to).order('id').range(f, t), assertNoError),
        ]);
        const by: Record<string, { name: string; count: number; gross: number; returns: number }> = {};
        const bucket = (d: Doc) => (by[d.supplier_id] ??= { name: d.contacts?.name ?? '', count: 0, gross: 0, returns: 0 });
        for (const b of bills) { const x = bucket(b); x.count += 1; x.gross += docNet(b); }
        for (const n of notes) bucket(n).returns += docNet(n);
        const grandNet = Object.values(by).reduce((s, x) => s + x.gross - x.returns, 0);
        return Object.entries(by).map(([id, x]) => {
          const net = x.gross - x.returns;
          return {
            contact_id: id, contact_name: x.name, bill_count: x.count,
            gross_purchases: roundMoneyPlain(x.gross), returns: roundMoneyPlain(x.returns), net_purchases: roundMoneyPlain(net),
            pct_of_total: grandNet > 0 ? Math.round(net / grandNet * 1000) / 10 : 0,
          };
        }).sort((a, b) => b.net_purchases - a.net_purchases);
      },

      async getPurchasesByProduct(company_id, from, to): Promise<PurchasesByProductLine[]> {
        // Every purchase into stock, from the stock ledger: goods receipts and
        // direct bills alike, landed cost included, voided and edited documents
        // already out. (It used to read receipts still waiting for a bill only,
        // so a purchase vanished once billed and direct bills never appeared.)
        type Row = { product_id: string; quantity: number; total_cost: number; products: { sku: string; name: string } | null };
        const rows = await fetchAllPages<Row>(
          'getPurchasesByProduct',
          (f, t) => client.from('stock_active' as 'stock_ledger')
            .select('product_id, quantity, total_cost, products(sku, name)')
            .eq('company_id', company_id)
            .eq('type', 'purchase')
            .eq('direction', 1)
            .gte('date', from).lte('date', to)
            .order('id')
            .range(f, t),
          assertNoError,
        );
        const by: Record<string, { sku: string; name: string; qty: number; cost: number }> = {};
        for (const row of rows) {
          const id = row.product_id ?? 'none';
          if (!by[id]) by[id] = { sku: row.products?.sku ?? '', name: row.products?.name ?? '', qty: 0, cost: 0 };
          by[id].qty += Number(row.quantity);
          by[id].cost += Number(row.total_cost ?? 0);
        }
        return Object.entries(by).map(([id, b]) => ({
          product_id: id, sku: b.sku, product_name: b.name, qty_purchased: b.qty, total_cost: b.cost, avg_unit_cost: b.qty > 0 ? roundMoneyPlain(b.cost / b.qty) : 0,
        })).sort((a, b) => b.total_cost - a.total_cost);
      },

      async getOutstandingPOs(company_id): Promise<OutstandingPOLine[]> {
        // A goods receipt has no stored total: its value is the sum of its lines.
        const { data, error } = await client
          .from('purchase_orders')
          .select('id, po_number, supplier_id, date, expected_delivery_date, total_amount, contacts(name), goods_receipts(status, goods_receipt_items(total_cost))')
          .eq('company_id', company_id)
          .in('status', ['draft', 'sent', 'partially_received'])
          .order('date', { ascending: false });
        assertNoError(error, 'getOutstandingPOs');
        return (data ?? []).map(po => {
          const contact = po.contacts as unknown as { name: string } | null;
          const grns = (po.goods_receipts as unknown as { status: string; goods_receipt_items: { total_cost: number | null }[] | null }[] | null) ?? [];
          const received = grns
            .filter(g => g.status === 'received' || g.status === 'billed')
            .reduce((s, g) => s + (g.goods_receipt_items ?? []).reduce((x, it) => x + Number(it.total_cost ?? 0), 0), 0);
          const total = Number(po.total_amount ?? 0);
          return { po_id: po.id, po_number: po.po_number, supplier_name: contact?.name ?? '', date: po.date as string, expected_delivery: po.expected_delivery_date as string | null, total, received_value: received, pending_value: Math.max(0, total - received) };
        });
      },

      async getVATReturn(company_id, from, to): Promise<VATReturn> {
        // Output VAT (account 2200) — credits = VAT collected on sales
        // A truncated VAT return is a wrong filing, not a wrong screen. Paged.
        type VatRow = { debit: number; credit: number; contact_id: string | null };
        const outRows = await fetchAllPages<VatRow>(
          'getVATReturn output',
          (f, t) => client
            .from('general_ledger')
            .select('debit, credit, contact_id')
            .eq('company_id', company_id)
            .eq('account_code', '2200')
            .gte('date', from).lte('date', to)
            .range(f, t),
          assertNoError,
        );

        const totalOutputVAT = (outRows ?? []).reduce((s, r) => s + Number(r.credit) - Number(r.debit), 0);

        // Input VAT (account 1500) — debits = VAT paid on purchases
        const inRows = await fetchAllPages<VatRow>(
          'getVATReturn input',
          (f, t) => client
            .from('general_ledger')
            .select('debit, credit, contact_id')
            .eq('company_id', company_id)
            .eq('account_code', '1500')
            .gte('date', from).lte('date', to)
            .range(f, t),
          assertNoError,
        );

        const totalInputVAT = (inRows ?? []).reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0);

        // ACC-03 — amounts before VAT by supply type, from the documents.
        const vat = await loadVatFacts(client as unknown as SupabaseClient<Database>, company_id, from, to, totalOutputVAT, totalInputVAT);
        const sales = vat.facts.sales, purchases = vat.facts.purchases;

        const outputBoxes: VATReturnBox[] = [
          { box: '1', label: 'Standard Rated Supplies', taxable_amount: Math.max(0, sales.standard), vat_amount: Math.max(0, totalOutputVAT) },
          // VAT201 box 4 holds zero-rated supplies, exports included.
          { box: '4', label: 'Zero Rated Supplies', taxable_amount: sales.zero_rated + sales.export, vat_amount: 0 },
          { box: '5', label: 'Exempt Supplies', taxable_amount: sales.exempt, vat_amount: 0 },
        ];
        const inputBoxes: VATReturnBox[] = [
          { box: '9', label: 'Standard Rated Expenses', taxable_amount: Math.max(0, purchases.standard), vat_amount: Math.max(0, totalInputVAT) },
        ];

        // ── Place-wise breakdown (VAT201 boxes 1a–1g) ─────────────────────
        // Group output taxable (4100) + output VAT (2200) by the CUSTOMER's
        // region, and input VAT (1500) by the SUPPLIER's region. Regions come
        // from the Phase 16 geography on contacts; AE emirates get their
        // official VAT201 box code. Contacts without a region → "Unassigned".
        const EMIRATE_BOX: Record<string, string> = {
          abudhabi: '1a', dubai: '1b', sharjah: '1c', ajman: '1d',
          ummalquwain: '1e', rasalkhaimah: '1f', fujairah: '1g',
        };
        const normName = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

        const { data: contactRows } = await (client as any)
          .from('contacts').select('id, region_id').eq('company_id', company_id);
        const regionOfContact: Record<string, string> = {};
        for (const c of (contactRows ?? []) as { id: string; region_id: string | null }[]) {
          if (c.region_id) regionOfContact[c.id] = c.region_id;
        }
        const { data: regionRows } = await (client as any)
          .from('geographic_regions').select('id, region_name');
        const regionName: Record<string, string> = {};
        for (const r of (regionRows ?? []) as { id: string; region_name: string }[]) {
          regionName[r.id] = r.region_name;
        }

        type RegionAcc = { taxable: number; vat: number };
        const groupBy = (rows: { contact_id?: string | null; debit: number; credit: number }[] | null, field: 'taxable' | 'vat', sign: 'credit' | 'debit', into: Map<string, RegionAcc>) => {
          for (const r of rows ?? []) {
            const key = (r.contact_id && regionOfContact[r.contact_id]) || '';
            const acc = into.get(key) ?? { taxable: 0, vat: 0 };
            const amt = sign === 'credit' ? Number(r.credit) - Number(r.debit) : Number(r.debit) - Number(r.credit);
            acc[field] += amt;
            into.set(key, acc);
          }
        };
        const outMap = new Map<string, RegionAcc>();
        for (const [contactId, amount] of vat.standardSalesByContact) {
          const key = (contactId && regionOfContact[contactId]) || '';
          const acc = outMap.get(key) ?? { taxable: 0, vat: 0 };
          acc.taxable += amount;
          outMap.set(key, acc);
        }
        groupBy(outRows as never, 'vat', 'credit', outMap);
        const inMap = new Map<string, RegionAcc>();
        groupBy(inRows as never, 'vat', 'debit', inMap);

        const toRegionRows = (map: Map<string, RegionAcc>): VATReturnRegionRow[] =>
          [...map.entries()]
            .filter(([, a]) => Math.abs(a.taxable) > moneyEpsilon() || Math.abs(a.vat) > moneyEpsilon())
            .map(([regionId, a]) => {
              const name = regionId ? (regionName[regionId] ?? 'Unassigned') : 'Unassigned';
              return { region_name: name, box: EMIRATE_BOX[normName(name)] ?? null, taxable_amount: a.taxable, vat_amount: a.vat };
            })
            .sort((a, b) => {
              if (a.region_name === 'Unassigned') return 1;
              if (b.region_name === 'Unassigned') return -1;
              if (a.box && b.box) return a.box.localeCompare(b.box);
              if (a.box) return -1;
              if (b.box) return 1;
              return a.region_name.localeCompare(b.region_name);
            });

        return {
          period_start: from, period_end: to,
          output_boxes: outputBoxes, total_output_vat: Math.max(0, totalOutputVAT),
          input_boxes: inputBoxes, total_input_vat: Math.max(0, totalInputVAT),
          net_vat_payable: Math.max(0, totalOutputVAT) - Math.max(0, totalInputVAT),
          untaxed_sales: sales.untaxed, untaxed_purchases: purchases.untaxed,
          output_by_region: toRegionRows(outMap),
          input_by_region: toRegionRows(inMap),
        };
      },

      async getTaxReturn(company_id, from, to): Promise<TaxReturn> {
        // Jurisdiction + its posted tax accounts (reuse the seedCOA/seedTaxRates
        // config). This recomputes NO tax — it only aggregates already-posted GL.
        const { data: company } = await client
          .from('companies').select('country_code').eq('id', company_id).maybeSingle();
        const jurisdiction = jurisdictionForCountry((company as any)?.country_code);
        const accounts = taxAccountsFor(jurisdiction);

        // GL tax movement (posted-only by construction — GL holds confirmed docs,
        // voids net to zero). output = Σ(credit − debit) over output accounts;
        // input/ITC = Σ(debit − credit) over input accounts.
        const sumGL = async (codes: string[], side: 'output' | 'input'): Promise<number> => {
          const data = await fetchAllPages<{ debit: number; credit: number }>(
            'getTaxReturn:gl',
            (f, t) => client
              .from('general_ledger').select('debit, credit')
              .eq('company_id', company_id).in('account_code', codes)
              .gte('date', from).lte('date', to)
              .range(f, t),
            assertNoError,
          );
          return (data ?? []).reduce((s, r) => s + (side === 'output'
            ? Number(r.credit) - Number(r.debit)
            : Number(r.debit) - Number(r.credit)), 0);
        };
        const glOutput = await sumGL(accounts.output, 'output');
        const glInput  = await sumGL(accounts.input,  'input');
        // ACC-03 — amounts before VAT come from the documents, by supply type.
        const vat = await loadVatFacts(client as unknown as SupabaseClient<Database>, company_id, from, to, glOutput, glInput);
        const taxableSales    = vat.facts.sales.standard;
        const taxableExpenses = vat.facts.purchases.standard;

        // Reconciliation: GL tax vs tax carried on posted source documents.
        // Equal by construction unless a manual JE hit a tax account or a
        // document's posted tax ≠ its header. Reuses document tax; recomputes none.
        const sumDocTax = async (table: string, sign: 1 | -1): Promise<number> => {
          const data = await fetchAllPages<{ tax_amount: number | null }>(
            `getTaxReturn:${table}`,
            (f, t) => rest(table).select('tax_amount').eq('company_id', company_id).eq('status', 'confirmed')
              .gte('date', from).lte('date', to).order('id').range(f, t),
            assertNoError,
          );
          return data.reduce((s, r) => s + sign * Number(r.tax_amount ?? 0), 0);
        };
        const docOutput = (await sumDocTax('invoices', 1))      + (await sumDocTax('credit_notes', -1));
        const docInput  = (await sumDocTax('vendor_bills', 1))  + (await sumDocTax('debit_notes', -1))
          + (await sumDocTax('expenses', 1));

        const outLabel = jurisdiction === 'IN_GST' ? 'Output GST (taxable outward supplies)' : 'Output VAT (standard-rated supplies)';
        const inLabel  = jurisdiction === 'IN_GST' ? 'Input Tax Credit (ITC)' : 'Input VAT (standard-rated expenses)';

        // B4 — Saudi Arabia, Bahrain and Oman: the authority's own boxes. VAT
        // stays the GL figure above; only the amounts before VAT are split by
        // supply type from the confirmed documents. UAE and India are untouched.
        const formCountry = vatFormCountry((company as { country_code?: string | null } | null)?.country_code);
        let form: TaxReturn['form'] = null;
        if (formCountry) {
          form = { country: formCountry, lines: buildVatForm(formCountry, vat.facts) };
        }

        return {
          jurisdiction, period_start: from, period_end: to,
          output_tax: glOutput, input_tax: glInput,
          net_payable: netPayable(glOutput, glInput),
          output_boxes: [{ code: 'OUT', label: outLabel, taxable_amount: taxableSales,    tax_amount: glOutput }],
          input_boxes:  [{ code: 'IN',  label: inLabel,  taxable_amount: taxableExpenses, tax_amount: glInput  }],
          reconciliation: buildReconciliation(glOutput, docOutput, glInput, docInput),
          untaxed_sales: vat.facts.sales.untaxed, untaxed_purchases: vat.facts.purchases.untaxed,
          form,
        };
      },

      async getAuditLog(company_id, params): Promise<AuditLogLine[]> {
        let q = client
          .from('audit_logs')
          .select('id, created_at, user_id, action, entity_type, entity_id, old_data, new_data, profiles(email)')
          .eq('company_id', company_id)
          .order('created_at', { ascending: false })
          .limit(params.limit ?? 500);
        if (params.from) q = q.gte('created_at', params.from);
        if (params.to)   q = q.lte('created_at', params.to + 'T23:59:59');
        const { data, error } = await q;
        assertNoError(error, 'getAuditLog');
        return (data ?? []).map(r => {
          const profile = r.profiles as unknown as { email: string } | null;
          return {
            id: r.id, created_at: r.created_at as string,
            user_id: r.user_id, user_email: profile?.email ?? r.user_id,
            action: r.action, entity_type: r.entity_type, entity_id: r.entity_id,
            old_values: r.old_data as Record<string, unknown> | null,
            new_values: r.new_data as Record<string, unknown> | null,
          };
        });
      },

      async getEntityAuditLog(company_id, entity_type, entity_id, limit): Promise<AuditLogLine[]> {
        // Per-document activity feed. Same shape as getAuditLog but
        // filtered to a single (entity_type, entity_id).
        const { data, error } = await client
          .from('audit_logs')
          .select('id, created_at, user_id, action, entity_type, entity_id, old_data, new_data, profiles(email)')
          .eq('company_id', company_id)
          .eq('entity_type', entity_type)
          .eq('entity_id', entity_id)
          .order('created_at', { ascending: false })
          .limit(limit ?? 100);
        assertNoError(error, 'getEntityAuditLog');
        return (data ?? []).map(r => {
          const profile = r.profiles as unknown as { email: string } | null;
          return {
            id: r.id, created_at: r.created_at as string,
            user_id: r.user_id, user_email: profile?.email ?? r.user_id,
            action: r.action, entity_type: r.entity_type, entity_id: r.entity_id,
            old_values: r.old_data as Record<string, unknown> | null,
            new_values: r.new_data as Record<string, unknown> | null,
          };
        });
      },

      async getDocumentActivity(company_id, kind, id): Promise<DocumentActivity> {
        // phase138 — created_by is newer than the generated database types.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = client as any;
        type Row = Record<string, unknown>;
        const TABLE: Record<ActivityDocKind, string> = {
          quote: 'sales_quotes', invoice: 'invoices', customer_payment: 'payments', credit_note: 'credit_notes',
          purchase_order: 'purchase_orders', goods_receipt: 'goods_receipts', vendor_bill: 'vendor_bills',
          vendor_payment: 'payments', debit_note: 'debit_notes', expense: 'expenses', journal_entry: 'journal_entries', stock_repack: 'stock_repacks',
        };
        // The posting functions log a few documents under more than one name
        // (expense / expenses, payment / vendor_payment, refunds).
        const AUDIT: Record<ActivityDocKind, string[]> = {
          quote: ['sales_quote'], invoice: ['invoice'],
          customer_payment: ['payment', 'customer_refund', 'customer_credit_refund'],
          credit_note: ['credit_note'], purchase_order: ['purchase_order'], goods_receipt: ['goods_receipt'],
          vendor_bill: ['vendor_bill'],
          vendor_payment: ['vendor_payment', 'payment', 'vendor_refund', 'vendor_credit_refund'],
          debit_note: ['debit_note'], expense: ['expense', 'expenses'], journal_entry: ['journal_entry'], stock_repack: ['stock_repack'],
        };
        const run = async (q: PromiseLike<{ data: unknown; error: unknown }>, what: string): Promise<Row[]> => {
          const { data, error } = await q;
          assertNoError(error as Error | null, `getDocumentActivity ${what}`);
          return (data ?? []) as Row[];
        };
        const str = (v: unknown) => (v == null ? null : String(v));
        const num = (v: unknown) => (v == null ? null : Number(v));

        const [head] = await run(db.from(TABLE[kind]).select('created_at, created_by').eq('id', id).limit(1), 'head');
        const auditRows = await run(db.from('audit_logs')
          .select('id, created_at, user_id, action, entity_type, entity_id, old_data, new_data, profiles(email)')
          .eq('company_id', company_id).in('entity_type', AUDIT[kind]).eq('entity_id', id)
          .order('created_at', { ascending: true }).limit(200), 'audit');
        const audit: AuditLogLine[] = auditRows.map((r) => ({
          id: String(r.id), created_at: String(r.created_at), user_id: str(r.user_id),
          user_email: (r.profiles as { email?: string } | null)?.email ?? str(r.user_id),
          action: String(r.action), entity_type: String(r.entity_type), entity_id: str(r.entity_id),
          old_values: (r.old_data ?? null) as Record<string, unknown> | null,
          new_values: (r.new_data ?? null) as Record<string, unknown> | null,
        }));

        const follow_ons: ActivityFollowOn[] = [];
        const docs = async (k: ActivityFollowOn['kind'], docType: string, table: string, numberCol: string,
                            amountCol: string | null, link: [string, string][]) => {
          let q = db.from(table).select(['id', numberCol, 'created_at', 'created_by', 'status',
            ...(amountCol ? [amountCol, 'currency'] : [])].join(', ')).eq('company_id', company_id);
          for (const [c, v] of link) q = q.eq(c, v);
          for (const r of await run(q.order('created_at', { ascending: true }).limit(100), table)) {
            follow_ons.push({ kind: k, doc_type: docType, doc_id: String(r.id), number: String(r[numberCol] ?? ''),
              at: String(r.created_at), user_id: str(r.created_by), amount: amountCol ? num(r[amountCol]) : null,
              currency: amountCol ? str(r.currency) : null, is_void: r.status === 'void' });
          }
        };
        // Payments applied to an invoice / bill: the allocation is the event.
        const applied = async (docType: 'invoice' | 'vendor_bill', payDocType: string) => {
          const allocs = await run(db.from('payment_allocations').select('payment_id, amount_applied, created_at')
            .eq('company_id', company_id).eq('doc_type', docType).eq('doc_id', id).limit(200), 'allocations');
          if (allocs.length === 0) return;
          const pays = await run(db.from('payments').select('id, payment_number, created_by, currency, status')
            .in('id', [...new Set(allocs.map((a) => String(a.payment_id)))]), 'payments');
          const byId = new Map(pays.map((p) => [String(p.id), p]));
          for (const a of allocs) {
            const p = byId.get(String(a.payment_id));
            if (!p) continue;
            follow_ons.push({ kind: 'payment', doc_type: payDocType, doc_id: String(p.id), number: String(p.payment_number ?? ''),
              at: String(a.created_at), user_id: str(p.created_by), amount: num(a.amount_applied),
              currency: str(p.currency), is_void: p.status === 'void' });
          }
        };

        switch (kind) {
          case 'quote':
            await docs('invoice', 'invoice', 'invoices', 'invoice_number', 'total_amount', [['source_quote_id', id]]); break;
          case 'invoice':
            await applied('invoice', 'customer_payment');
            await docs('credit_note', 'credit_note', 'credit_notes', 'credit_note_number', 'total_amount', [['linked_invoice_id', id]]); break;
          case 'credit_note':
            await docs('refund', 'customer_payment', 'payments', 'payment_number', 'amount', [['source_doc_type', 'credit_note'], ['source_doc_id', id]]); break;
          case 'purchase_order':
            await docs('goods_receipt', 'goods_receipt', 'goods_receipts', 'grn_number', null, [['purchase_order_id', id]]); break;
          case 'goods_receipt':
            await docs('vendor_bill', 'vendor_bill', 'vendor_bills', 'bill_number', 'total_amount', [['linked_grn_id', id]]); break;
          case 'vendor_bill':
            await applied('vendor_bill', 'vendor_payment');
            await docs('debit_note', 'debit_note', 'debit_notes', 'debit_note_number', 'total_amount', [['linked_bill_id', id]]); break;
          case 'debit_note':
            await docs('refund', 'vendor_payment', 'payments', 'payment_number', 'amount', [['source_doc_type', 'debit_note'], ['source_doc_id', id]]); break;
          default: break;
        }

        return { created_at: str(head?.created_at), created_by: str(head?.created_by), audit, follow_ons };
      },

      async getReversalTrail(company_id, from, to): Promise<ReversalTrailLine[]> {
        const { data, error } = await client
          .from('journal_entries')
          .select('id, entry_number, date, source_type, total_debit, reversed_by_id, reversed_je:journal_entries!reversed_by_id(entry_number, date, profiles(email))')
          .eq('company_id', company_id)
          .not('reversed_by_id', 'is', null)
          .gte('date', from).lte('date', to)
          .order('date', { ascending: false });
        assertNoError(error, 'getReversalTrail');
        return (data ?? []).map(r => {
          const rev = r.reversed_je as unknown as { entry_number: string; date: string; profiles: { email: string } | null } | null;
          return {
            original_entry_number: r.entry_number,
            original_date: r.date as string,
            reversal_entry_number: rev?.entry_number ?? '',
            reversal_date: rev?.date ?? '',
            amount: Number(r.total_debit),
            source_type: r.source_type ?? '',
            reversed_by: rev?.profiles?.email ?? '',
          };
        });
      },

      async getCashFlow(company_id, from, to): Promise<CashFlowStatement> {
        // ── Indirect cash flow ──────────────────────────────────────────────
        // Start with Net Profit, add back non-cash items (depreciation), then
        // adjust for the period CHANGE in every non-cash balance-sheet account,
        // classified Operating / Investing / Financing by its CoA type.
        //
        //   Δcash = NetProfit + Σ(cash-effect of every non-cash balance-sheet
        //           account), where cash-effect = (Σcredit − Σdebit) in the
        //           period (asset↑ consumes cash → −; liability/equity↑ → +).
        //
        // CRITICAL — exclude OPENING-BALANCE entries (every source_type that
        // starts with 'opening' — opening_balance / opening_gl / opening_bank /
        // opening_stock) from the period changes in ALL three sections.
        // Opening balances set up the books with NO cash
        // movement (Dr asset / Cr Opening Balance Equity), so counting them
        // would falsely show e.g. opening Vehicles as an Investing outflow and
        // Opening Balance Equity as a Financing inflow. Their cash leg (the
        // opening balance OF cash) is folded into Opening Cash instead. This
        // matches a normal report where opening balances precede the period;
        // it only mattered because the first period spans the go-live date.
        // Read-only — no posting/GL/customer data is changed.
        const pl = await this.getProfitAndLoss(company_id, from, to);
        const netProfit = pl.net_profit;

        const prevDay = (d: string) => { const dt = new Date(d); dt.setDate(dt.getDate() - 1); return dt.toISOString().slice(0, 10); };

        // Opening-balance journal entries for this company (small set). Their
        // legs are non-cash establishment entries, excluded from the period
        // changes; their cash leg becomes part of Opening Cash.
        const obJes = await fetchAllPages<{ id: string }>(
          'reports.getCashFlow/openingJEs',
          (f, t) => client
            .from('journal_entries')
            .select('id')
            .eq('company_id', company_id)
            .like('source_type', 'opening%')
            .range(f, t),
          assertNoError,
        );
        const obSet = new Set(obJes.map((j) => j.id));

        // Actual cash (11xx, incl. cash/bank sub-accounts) up to a date.
        const cashAsOf = async (date: string) => {
          const rows = await fetchAllPages<{ debit: number; credit: number }>(
            'reports.getCashFlow/cashAsOf',
            (f, t) => client
              .from('general_ledger')
              .select('debit, credit')
              .eq('company_id', company_id)
              .like('account_code', '11%')
              .lte('date', date)
              .range(f, t),
            assertNoError,
          );
          return rows.reduce((s, r) => s + (Number(r.debit) - Number(r.credit)), 0);
        };
        const openingCashBase = await cashAsOf(prevDay(from));
        const closingCash = await cashAsOf(to);

        // Period rows — pull journal_entry_id so we can exclude opening-balance
        // entries and detect the opening-cash leg.
        const glRows = await fetchAllPages<{
          account_code: string; debit: number; credit: number; journal_entry_id: string;
        }>(
          'reports.getCashFlow/periodRows',
          (f, t) => client
            .from('general_ledger')
            .select('account_code, debit, credit, journal_entry_id')
            .eq('company_id', company_id)
            .gte('date', from).lte('date', to)
            .range(f, t),
          assertNoError,
        );

        const move = new Map<string, { dr: number; cr: number }>();
        // Opening balance OF cash that happens to be dated inside the period —
        // treat it as part of Opening Cash, not as a period flow.
        let openingCashInPeriod = 0;
        for (const r of glRows ?? []) {
          const code = (r as { account_code: string }).account_code;
          const je   = (r as { journal_entry_id: string }).journal_entry_id;
          const isOB = obSet.has(je);
          const isCash = code.startsWith('11');
          if (isOB) {
            // Opening-balance entry: only its cash leg matters, and it belongs
            // to Opening Cash. All other legs are dropped from the sections.
            if (isCash) openingCashInPeriod += (Number(r.debit) || 0) - (Number(r.credit) || 0);
            continue;
          }
          if (isCash) continue; // real cash movements are the RESULT, not a line
          const m = move.get(code) ?? { dr: 0, cr: 0 };
          m.dr += Number(r.debit)  || 0;
          m.cr += Number(r.credit) || 0;
          move.set(code, m);
        }
        const openingCash = openingCashBase + openingCashInPeriod;

        // Classify each account by its CoA type/sub_type (fallback to prefix).
        // NOTE: query directly — `this` here is the `reports` sub-object, which
        // does not expose `coa` (that lives on the adapter root).
        const { data: coaData } = await client
          .from('chart_of_accounts')
          .select('code, name, type, sub_type')
          .eq('company_id', company_id);
        const byCode = new Map((coaData ?? []).map((a) => [(a as { code: string }).code, a]));
        type Bucket = 'cash' | 'pl' | 'operating' | 'investing' | 'financing';
        const classify = (code: string): Bucket => {
          if (code.startsWith('11')) return 'cash';
          const a = byCode.get(code) as ({ type?: string; sub_type?: string; name?: string } | undefined);
          // Accumulated depreciation / amortization is a NON-CASH add-back and
          // belongs in Operating, not Investing (where the fixed asset sits).
          if (a?.name && /deprecia|amorti/i.test(a.name)) return 'operating';
          if (a?.type) {
            if (a.type === 'income' || a.type === 'expense') return 'pl';
            if (a.type === 'equity')    return 'financing';
            if (a.type === 'liability') return a.sub_type === 'long_term' ? 'financing' : 'operating';
            if (a.type === 'asset')     return a.sub_type === 'fixed' ? 'investing' : 'operating';
          }
          if (/^[456]/.test(code)) return 'pl';
          if (code.startsWith('3'))  return 'financing';
          return 'operating';
        };
        const nameOf = (code: string) => (byCode.get(code) as { name?: string } | undefined)?.name ?? code;

        const operating: CashFlowSection[] = [];
        const investing: CashFlowSection[] = [];
        const financing: CashFlowSection[] = [];

        for (const code of Array.from(move.keys()).sort((a, b) => a.localeCompare(b))) {
          const bucket = classify(code);
          if (bucket === 'cash' || bucket === 'pl') continue; // cash is the result; P&L already in netProfit
          const m = move.get(code)!;
          const cashEffect = m.cr - m.dr;            // asset↑ → −, liability/equity↑ → +
          if (Math.abs(cashEffect) < moneyEpsilon()) continue;
          const line: CashFlowSection = { label: nameOf(code), amount: cashEffect };
          if (bucket === 'investing') investing.push(line);
          else if (bucket === 'financing') financing.push(line);
          else operating.push(line);
        }

        const sum = (arr: CashFlowSection[]) => arr.reduce((s, i) => s + i.amount, 0);
        let netOperating = netProfit + sum(operating);
        const netInvesting = sum(investing);
        const netFinancing = sum(financing);
        let netIncrease = netOperating + netInvesting + netFinancing;

        // Reconciliation guard — by construction this equals the real cash
        // delta. If a P&L quirk leaves a residual, surface it as an explicit
        // line so the statement always ties out to the GL cash movement.
        const residual = (closingCash - openingCash) - netIncrease;
        if (Math.abs(residual) > 0.01) {
          operating.push({ label: 'Unclassified / other', amount: residual });
          netOperating += residual;
          netIncrease = closingCash - openingCash;
        }

        return {
          period_start: from, period_end: to,
          net_profit: netProfit,
          operating_adjustments: [],
          working_capital_changes: operating,
          net_operating: netOperating,
          investing_activities: investing,
          net_investing: netInvesting,
          financing_activities: financing,
          net_financing: netFinancing,
          net_increase: netIncrease,
          opening_cash: openingCash,
          closing_cash: closingCash,
        };
      },

      // Phase 13.03 — dashboard cards via single RPC. Returns the four
      // datasets the React dashboard renders below the KPI tiles. The
      // RPC isn't in the generated Database['Functions'] union yet (next
      // supabase gen types run will pick it up); the cast bypasses that.
      //
      // CRITICAL — must call rpc as a method on `client` so `this` stays
      // bound. Assigning client.rpc to a local const detaches `this`
      // and supabase-js then throws "Cannot read properties of undefined
      // (reading 'rest')" because it tries to read this.rest (the REST
      // config) inside the call. Mirror the inline-cast pattern used by
      // bankReconciliations.save.
      async getDashboardCards(company_id, range): Promise<import('./adapter').DashboardCards> {
        // The picker sends '' for an unbounded end. NULL already means
        // "no window asked for" to the function, so All time is sent as an
        // explicit 1900/9999 pair rather than as NULL - otherwise the cards
        // would silently fall back to their own defaults on the one preset
        // that means "do not bound me".
        const p_from = range ? (range.from || '1900-01-01') : null;
        const p_to   = range ? (range.to   || '9999-12-31') : null;
        const call = (args: Record<string, unknown>) => (
          client.rpc as unknown as (fn: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('get_dashboard_cards', args);

        let { data, error } = await call({ p_company_id: company_id, p_from, p_to });
        // Soft until phase100 is applied. The deployed bundle is ahead of the
        // database for as long as it takes to run the migration, and during
        // that window the three-argument signature does not exist - PostgREST
        // answers PGRST202, not a date error. Falling back keeps the cards
        // working (on their own defaults) instead of showing an error panel.
        const msg = (error as { message?: string } | null)?.message ?? '';
        const code = (error as { code?: string } | null)?.code ?? '';
        if (error && (code === 'PGRST202' || /p_from|p_to|function.*does not exist|could not find the function/i.test(msg))) {
          console.warn('[getDashboardCards] phase100 not applied yet — cards keep their default periods.');
          ({ data, error } = await call({ p_company_id: company_id }));
        }
        assertNoError(error as Error | null, 'reports.getDashboardCards');
        return data as import('./adapter').DashboardCards;
      },

      async getOwnerDashboard(company_id, range): Promise<OwnerDashboard> {
        const baseCol = await getBaseCol();
        // Date helpers
        const todayDate = new Date();
        const today = todayDate.toISOString().slice(0, 10);
        const yesterday = new Date(todayDate.getTime() - 86_400_000).toISOString().slice(0, 10);
        const monthStart = today.slice(0, 7) + '-01';
        const last30 = new Date(todayDate.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);

        // Phase 40 — Today / This Month / This Year period anchors. Comparison
        // periods are the same length: MTD vs same days last month, YTD vs
        // same dates last year (day clamped, e.g. Jul 31 → Jun 30).
        const pad2 = (n: number) => String(n).padStart(2, '0');
        const clampDay = (y: number, m: number, d: number) => {
          const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); // day 0 of next month = last day of m
          return `${y}-${pad2(m)}-${pad2(Math.min(d, last))}`;
        };
        const curY = Number(today.slice(0, 4));
        const curM = Number(today.slice(5, 7));
        const curD = Number(today.slice(8, 10));
        const yearStart         = `${curY}-01-01`;
        const prevYearStart     = `${curY - 1}-01-01`;
        const prevYearSameDate  = clampDay(curY - 1, curM, curD);
        const prevMonthY        = curM === 1 ? curY - 1 : curY;
        const prevMonthM        = curM === 1 ? 12 : curM - 1;
        const prevMonthStart    = `${prevMonthY}-${pad2(prevMonthM)}-01`;
        const prevMonthSameDay  = clampDay(prevMonthY, prevMonthM, curD);

        // Phase 97 - the dropdown can ask for a window older than last
        // January, and All time asks for everything. The fetch floor has to
        // follow it or the total silently under-reports: the rows are summed
        // client-side, so a row that was never fetched is simply missing from
        // the answer, with nothing to show that it is.
        const ALL_TIME_FLOOR   = '1900-01-01';
        const ALL_TIME_CEILING = '9999-12-31';
        // All time is BOTH ends unbounded. The picker sends '' for each.
        const isAllTime = !!range && range.from === '' && range.to === '';
        const wantFrom = range ? (range.from || ALL_TIME_FLOOR) : prevYearStart;
        const flowFrom = wantFrom < prevYearStart ? wantFrom : prevYearStart;
        // Phase 99 - the ceiling used to be today even for All time, so a
        // post-dated invoice (ordinary in trade) was excluded from a total
        // labelled "all time". Nothing errors; the figure is just quietly
        // short, which is the worst way for a number to be wrong.
        const flowTo = isAllTime        ? ALL_TIME_CEILING
                     : range && range.to > today ? range.to
                     : today;

        // One paged fetch per document type covers every KPI period AND all
        // three trend charts (7-day, daily-this-month, monthly-this-year).
        // Amounts are net of VAT (total − tax) so "Revenue (excl. VAT)" is true.
        type FlowRow = { date: string; total_amount: number; tax_amount: number | null; round_off_amount?: number | null };
        const fetchFlows = async (table: 'invoices' | 'vendor_bills'): Promise<FlowRow[]> => {
          const out: FlowRow[] = [];
          const page = 1000;
          // Phase 46 — round_off_amount arrives with the phase46 migration;
          // fall back to the old column list so the dashboard keeps working
          // until it's applied.
          let cols = 'date, total_amount, tax_amount, round_off_amount';
          for (let i = 0; i < 25; i++) {
            let { data, error } = await client
              .from(table)
              .select(cols)
              .eq('company_id', company_id)
              .eq('status', 'confirmed')
              .gte('date', flowFrom)
              .lte('date', flowTo)
              .order('date', { ascending: true })
              .range(i * page, (i + 1) * page - 1);
            if (error && /round_off_amount/i.test(error.message ?? '')) {
              cols = 'date, total_amount, tax_amount';
              ({ data, error } = await client
                .from(table)
                .select(cols)
                .eq('company_id', company_id)
                .eq('status', 'confirmed')
                .gte('date', flowFrom)
                .lte('date', flowTo)
                .order('date', { ascending: true })
                .range(i * page, (i + 1) * page - 1));
            }
            assertNoError(error, 'reports.getOwnerDashboard');
            out.push(...((data ?? []) as unknown as FlowRow[]));
            if ((data ?? []).length < page) return out;
          }
          console.warn(`getOwnerDashboard: ${table} fetch capped at 25k rows — period totals may be understated`);
          return out;
        };

        // Helper: GL balance for a single account code up to a given date (inclusive).
        // normalDebit=true for asset/expense (DR-CR), false for liability/revenue (CR-DR).
        const balanceAsOf = async (code: string, asOf: string, normalDebit: boolean): Promise<number> => {
          const { data } = await client
            .from('general_ledger')
            .select('debit, credit')
            .eq('company_id', company_id)
            .eq('account_code', code)
            .lte('date', asOf);
          const net = (data ?? []).reduce((s, r) => s + (Number(r.debit) - Number(r.credit)), 0);
          return normalDebit ? net : -net;
        };
        // Same as above but matches code prefix (e.g. "11" matches 1100, 1110).
        const balanceLikeAsOf = async (prefix: string, asOf: string): Promise<number> => {
          const { data } = await client
            .from('general_ledger')
            .select('debit, credit')
            .eq('company_id', company_id)
            .like('account_code', prefix + '%')
            .lte('date', asOf);
          return (data ?? []).reduce((s, r) => s + (Number(r.debit) - Number(r.credit)), 0);
        };

        const [
          flowInvs, flowBills,
          arNow, arPrev,
          apNow, apPrev,
          invNow, invPrev,
          cashNow,
          { count: skuCountNow },
          { count: skuCountPrev },
          { data: topProds },
          { data: lowStock },
          { data: overdueInvs },
          { data: recentProds },
        ] = await Promise.all([
          fetchFlows('invoices'),
          fetchFlows('vendor_bills'),

          balanceAsOf('1200', today,  true),
          balanceAsOf('1200', last30, true),
          (async () => (await balanceAsOf('2100', today,  false)) + (await balanceAsOf('2110', today,  false)) + (await balanceAsOf('2120', today,  false)))(),
          (async () => (await balanceAsOf('2100', last30, false)) + (await balanceAsOf('2110', last30, false)) + (await balanceAsOf('2120', last30, false)))(),
          balanceAsOf('1300', today,  true),
          balanceAsOf('1300', last30, true),
          balanceLikeAsOf('11', today),

          client.from('products').select('*', { count: 'exact', head: true })
            .eq('company_id', company_id).eq('is_active', true),
          client.from('products').select('*', { count: 'exact', head: true })
            .eq('company_id', company_id).eq('is_active', true)
            .lt('created_at', last30 + 'T00:00:00'),

          rest('invoice_items').select(`product_id, quantity, unit_price, discount_percent, products(name), invoices!inner(company_id, status, date)${baseCol}`).eq('invoices.company_id', company_id).eq('invoices.status', 'confirmed').gte('invoices.date', monthStart).lte('invoices.date', today).limit(500),

          // Current stock per (product, warehouse) — pulled directly from
          // stock_ledger via SUM(direction × quantity). We used to read
          // the latest running_qty by created_at, but multiple rows in
          // one transaction (e.g. a void that reverses 4 sales at once)
          // share identical created_at, so Postgres returned them in
          // undefined order and the dedup could pick an intermediate row.
          // SUM is deterministic and self-corrects against any historical
          // chaos in the ledger.
          fetchAllPages<Record<string, unknown>>('getOwnerDashboard stock', (f, t) =>
            client.from('stock_ledger').select('product_id, warehouse_id, direction, quantity, products(min_stock_level)').eq('company_id', company_id).order('seq' as never).range(f, t) as never,
          assertNoError).then((data) => ({ data, error: null })),

          client.from('invoices').select('id, total_amount').eq('company_id', company_id).eq('status', 'confirmed').lt('due_date', today).limit(500),

          // Recent inventory: latest 5 active products + a unit code (best-effort)
          client.from('products').select('id, name, oe_number, sku, unit_id, units_of_measure(code)')
            .eq('company_id', company_id).eq('is_active', true)
            .order('created_at', { ascending: false }).limit(5),
        ]);

        // Net revenue / purchases per period (total − tax − round-off so
        // figures are excl. VAT and exclude the 5900 rounding difference).
        const net = (r: FlowRow) => Number(r.total_amount ?? 0) - Number(r.tax_amount ?? 0) - Number(r.round_off_amount ?? 0);
        const sumRange = (rows: FlowRow[], from: string, to: string) =>
          rows.reduce((s, r) => (r.date >= from && r.date <= to ? s + net(r) : s), 0);

        const todayCount     = flowInvs.filter(r => r.date === today).length;
        const todayAmount    = sumRange(flowInvs,  today, today);
        const yestAmount     = sumRange(flowInvs,  yesterday, yesterday);
        const todayPurchases = sumRange(flowBills, today, today);
        const yestPurchases  = sumRange(flowBills, yesterday, yesterday);

        const periodStats = {
          today: {
            sales: todayAmount, sales_prev: yestAmount,
            purchases: todayPurchases, purchases_prev: yestPurchases,
          },
          month: {
            sales:          sumRange(flowInvs,  monthStart, today),
            sales_prev:     sumRange(flowInvs,  prevMonthStart, prevMonthSameDay),
            purchases:      sumRange(flowBills, monthStart, today),
            purchases_prev: sumRange(flowBills, prevMonthStart, prevMonthSameDay),
          },
          year: {
            sales:          sumRange(flowInvs,  yearStart, today),
            sales_prev:     sumRange(flowInvs,  prevYearStart, prevYearSameDate),
            purchases:      sumRange(flowBills, yearStart, today),
            purchases_prev: sumRange(flowBills, prevYearStart, prevYearSameDate),
          },
        };

        // ── Phase 97 - the range the dropdown resolved to ─────────────────
        // Bounds: an empty `from` means All time, so fall back to the earliest
        // row we actually hold rather than inventing a date.
        const allDates = [...flowInvs, ...flowBills].map(r => r.date).sort();
        const selFrom = range
          ? (range.from || allDates[0] || today)
          : today;
        // Same at the top end: All time runs to the last document there is,
        // which may be later than today.
        const lastDate = allDates[allDates.length - 1];
        const selTo = isAllTime
          ? (lastDate && lastDate > today ? lastDate : today)
          : (range ? (range.to || today) : today);

        // The comparison window is the SAME LENGTH, immediately before. That
        // is the only comparison that means anything for an arbitrary range -
        // last month vs the month before it, a custom fortnight vs the
        // fortnight before it.
        const dayMs = 86_400_000;
        const spanDays = Math.max(
          0,
          Math.round((Date.parse(selTo) - Date.parse(selFrom)) / dayMs),
        );
        const shift = (iso: string, days: number) =>
          new Date(Date.parse(iso) + days * dayMs).toISOString().slice(0, 10);
        const prevTo   = shift(selFrom, -1);
        const prevFrom = shift(prevTo, -spanDays);
        // All time has nothing before it, so there is no honest delta to show.
        const hasPrev = !(range && range.from === '');

        const selectedStats = {
          sales:          sumRange(flowInvs,  selFrom, selTo),
          sales_prev:     hasPrev ? sumRange(flowInvs,  prevFrom, prevTo) : 0,
          purchases:      sumRange(flowBills, selFrom, selTo),
          purchases_prev: hasPrev ? sumRange(flowBills, prevFrom, prevTo) : 0,
        };

        // Trend buckets sized to the span: days for a short window, months
        // for a long one. A 2-year range bucketed daily is 730 unreadable
        // bars; a one-week range bucketed monthly is a single bar.
        const bucketMonthly = spanDays > 62;
        const trendMode: 'week' | 'month' | 'year' | 'range' =
          spanDays <= 8      ? 'week'
          : !bucketMonthly   ? 'month'
          : spanDays <= 370  ? 'year'
          :                    'range';
        const buckets = new Map<string, { sales: number; purchases: number }>();
        const bucketKey = (d: string) => bucketMonthly ? d.slice(0, 7) + '-01' : d;
        const addTo = (rows: FlowRow[], field: 'sales' | 'purchases') => {
          for (const r of rows) {
            if (r.date < selFrom || r.date > selTo) continue;
            const k = bucketKey(r.date);
            const cur = buckets.get(k) ?? { sales: 0, purchases: 0 };
            cur[field] += net(r);
            buckets.set(k, cur);
          }
        };
        addTo(flowInvs, 'sales');
        addTo(flowBills, 'purchases');
        const trendSelected = [...buckets.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, v]) => ({ date, sales: v.sales, purchases: v.purchases }));

        // Top products by revenue this month
        const prodRevenue: Record<string, { name: string; qty: number; rev: number }> = {};
        for (const r of (topProds ?? []) as unknown as { product_id: string | null; quantity: number; unit_price: number; discount_percent: number; products: { name: string } | null }[]) {
          const id = r.product_id ?? 'none';
          if (!prodRevenue[id]) prodRevenue[id] = { name: r.products?.name ?? '', qty: 0, rev: 0 };
          prodRevenue[id].qty += lineBaseQty(r);
          prodRevenue[id].rev += Number(r.quantity) * Number(r.unit_price) * (1 - Number(r.discount_percent ?? 0) / 100);
        }
        const topProducts = Object.entries(prodRevenue).sort(([, a], [, b]) => b.rev - a.rev).slice(0, 5).map(([id, v]) => ({ product_id: id, name: v.name, qty: v.qty, revenue: v.rev }));

        // Sum direction × quantity over all stock_ledger rows per
        // (product, warehouse). Result = current on-hand quantity. Then
        // collapse to per-product totals and apply min_stock_level for
        // the low-stock count. Authoritative and order-independent.
        type LowStockRow = {
          product_id: string | null;
          warehouse_id: string | null;
          direction: number | null;
          quantity: number | null;
          products: { min_stock_level: number | null } | null;
        };
        const perPwh: Record<string, { product_id: string; qty: number; min: number }> = {};
        for (const r of (lowStock ?? []) as LowStockRow[]) {
          if (!r.product_id) continue;
          const key = `${r.product_id}::${r.warehouse_id ?? ''}`;
          if (!perPwh[key]) {
            perPwh[key] = {
              product_id: r.product_id,
              qty:        0,
              min:        Number(r.products?.min_stock_level ?? 0),
            };
          }
          perPwh[key].qty += Number(r.direction ?? 0) * Number(r.quantity ?? 0);
        }
        const latestQtyByProduct: Record<string, number> = {};
        let lowStockCount = 0;
        for (const row of Object.values(perPwh)) {
          latestQtyByProduct[row.product_id] = (latestQtyByProduct[row.product_id] ?? 0) + row.qty;
          if (row.min > 0 && row.qty <= row.min) lowStockCount++;
        }

        // Trends — date-keyed (daily) and month-keyed maps from the same rows,
        // then iterate the calendar so every series is gap-free.
        const salesByDate: Record<string, number> = {};
        const salesByMonth: Record<string, number> = {};
        for (const r of flowInvs) {
          salesByDate[r.date] = (salesByDate[r.date] ?? 0) + net(r);
          if (r.date >= yearStart) {
            const m = r.date.slice(0, 7);
            salesByMonth[m] = (salesByMonth[m] ?? 0) + net(r);
          }
        }
        const purchasesByDate: Record<string, number> = {};
        const purchasesByMonth: Record<string, number> = {};
        for (const r of flowBills) {
          purchasesByDate[r.date] = (purchasesByDate[r.date] ?? 0) + net(r);
          if (r.date >= yearStart) {
            const m = r.date.slice(0, 7);
            purchasesByMonth[m] = (purchasesByMonth[m] ?? 0) + net(r);
          }
        }
        const trend7d: { date: string; sales: number; purchases: number }[] = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date(todayDate.getTime() - i * 86_400_000).toISOString().slice(0, 10);
          trend7d.push({ date: d, sales: salesByDate[d] ?? 0, purchases: purchasesByDate[d] ?? 0 });
        }
        // Daily series for the current month (1st → today).
        const trendMonth: { date: string; sales: number; purchases: number }[] = [];
        for (let d = 1; d <= curD; d++) {
          const key = `${today.slice(0, 7)}-${pad2(d)}`;
          trendMonth.push({ date: key, sales: salesByDate[key] ?? 0, purchases: purchasesByDate[key] ?? 0 });
        }
        // Monthly series for the current year (Jan → current month).
        const trendYear: { date: string; sales: number; purchases: number }[] = [];
        for (let m = 1; m <= curM; m++) {
          const key = `${curY}-${pad2(m)}`;
          trendYear.push({ date: `${key}-01`, sales: salesByMonth[key] ?? 0, purchases: purchasesByMonth[key] ?? 0 });
        }

        // Overdue: confirmed invoices past due AND with positive outstanding
        let overdueCount = 0;
        const overdueRows = (overdueInvs ?? []) as { id: string; total_amount: number }[];
        if (overdueRows.length > 0) {
          const ids = overdueRows.map((i) => i.id);
          const { data: allocs } = await client
            .from('payment_allocations')
            .select('doc_id, amount_applied, discount_amount')
            .in('doc_id', ids)
            .eq('doc_type', 'invoice');
          const paidByInv: Record<string, number> = {};
          for (const a of (allocs ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
            paidByInv[a.doc_id] = (paidByInv[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
          }
          overdueCount = overdueRows.filter(
            (i) => Number(i.total_amount) - (paidByInv[i.id] ?? 0) > 0.01,
          ).length;
        }

        // Recent inventory: map latest products + their current stock total
        const recentInventory = ((recentProds ?? []) as unknown as { id: string; name: string; oe_number: string | null; sku: string; units_of_measure: { code: string } | null }[]).map((p) => ({
          product_id: p.id,
          name: p.name,
          oe_number: p.oe_number,
          sku: p.sku,
          unit_code: p.units_of_measure?.code ?? 'PCS',
          quantity: latestQtyByProduct[p.id] ?? 0,
        }));

        return {
          today_sales_count: todayCount,
          today_sales_amount: todayAmount,
          today_sales_amount_prev: yestAmount,
          today_purchases_amount: todayPurchases,
          today_purchases_amount_prev: yestPurchases,
          period_stats: { ...periodStats, selected: selectedStats },
          selected_meta: {
            from: range ? range.from : today,
            to: selTo,
            prev_from: prevFrom,
            prev_to: prevTo,
            has_prev: hasPrev,
          },
          trend_selected: trendSelected,
          trend_selected_mode: trendMode,
          inventory_value: Math.max(0, invNow),
          inventory_value_prev: Math.max(0, invPrev),
          sku_count: skuCountNow ?? 0,
          sku_count_prev: skuCountPrev ?? 0,
          outstanding_ar: Math.max(0, arNow),
          outstanding_ar_prev: Math.max(0, arPrev),
          outstanding_ap: Math.max(0, apNow),
          outstanding_ap_prev: Math.max(0, apPrev),
          cash_and_bank: cashNow,
          top_products: topProducts,
          top_customers: [],
          low_stock_count: lowStockCount,
          overdue_invoices_count: overdueCount,
          trend_7d: trend7d,
          trend_month: trendMonth,
          trend_year: trendYear,
          recent_inventory: recentInventory,
        };
      },
    },

    // ── Purchase Orders ───────────────────────────────────────────────────────
    purchaseOrders: {
      async list(company_id, status) {
        return listAllRows<PurchaseOrderRow>('purchaseOrders.list', () => {
          let q = client.from('purchase_orders').select('*').eq('company_id', company_id).order('date', { ascending: false });
          if (status) q = q.eq('status', status);
          return q;
        });
      },
      async getById(id) {
        const { data, error } = await client.from('purchase_orders').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'purchaseOrders.getById');
        return data as PurchaseOrderRow;
      },
      async getItems(po_id) {
        const { data, error } = await client.from('purchase_order_items').select('*').eq('po_id', po_id).order('sort_order');
        assertNoError(error, 'purchaseOrders.getItems');
        return (data ?? []) as PurchaseOrderItemRow[];
      },
      async create(row, items) {
        const { data, error } = await client.from('purchase_orders').insert(row).select().single();
        assertNoError(error, 'purchaseOrders.create');
        const po = data as PurchaseOrderRow;
        if (items.length > 0) {
          const { error: iErr } = await client.from('purchase_order_items').insert(items.map(i => ({ ...i, po_id: po.id })) as Database['public']['Tables']['purchase_order_items']['Insert'][]);
          assertNoError(iErr, 'purchaseOrders.create items');
        }
        return po;
      },
      async update(id, row, items) {
        const { error } = await client.from('purchase_orders').update(row).eq('id', id);
        assertNoError(error, 'purchaseOrders.update');
        // A refused delete must stop here: inserting anyway would double the lines.
        const { error: dErr } = await client.from('purchase_order_items').delete().eq('po_id', id);
        assertNoError(dErr, 'purchaseOrders.update delete items');
        if (items.length > 0) {
          const { error: iErr } = await client.from('purchase_order_items').insert(items.map(i => ({ ...i, po_id: id })) as Database['public']['Tables']['purchase_order_items']['Insert'][]);
          assertNoError(iErr, 'purchaseOrders.update items');
        }
      },
      async send(id) {
        const { error } = await client.from('purchase_orders').update({ status: 'sent' }).eq('id', id);
        assertNoError(error, 'purchaseOrders.send');
      },
      async close(id) {
        const { error } = await client.from('purchase_orders').update({ status: 'closed' }).eq('id', id);
        assertNoError(error, 'purchaseOrders.close');
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'PO' });
        assertNoError(error, 'purchaseOrders.getNextNumber');
        return data as string;
      },

      // ── Phase 12.47 — convert PO to draft Vendor Bill ────────────────────
      async convertToBill(po_id): Promise<VendorBillRow> {
        // 1. Fetch the source PO + items.
        const { data: po, error: poErr } = await client
          .from('purchase_orders').select('*').eq('id', po_id).single();
        assertNoError(poErr, 'purchaseOrders.convertToBill fetch PO');
        if (!po) throw new Error('Purchase order not found');
        if (po.status === 'closed' || po.status === 'void') {
          throw new Error(`Cannot convert a ${po.status} purchase order to a bill.`);
        }

        const { data: poItems, error: piErr } = await client
          .from('purchase_order_items').select('*')
          .eq('po_id', po_id).order('sort_order');
        assertNoError(piErr, 'purchaseOrders.convertToBill fetch items');

        // 2. Allocate a fresh BILL- number.
        const { data: numData, error: numErr } = await client
          .rpc('get_next_document_number', { p_company_id: po.company_id, p_prefix: 'BILL' });
        assertNoError(numErr, 'purchaseOrders.convertToBill number');

        // 3. Insert the draft bill. Stays draft so the user can review
        //    supplier_bill_number, due_date, warehouse before confirming
        //    (which is when GL + stock posting happens via confirm_vendor_bill).
        const billRow = {
          company_id:           po.company_id,
          bill_number:          numData as string,
          supplier_id:          po.supplier_id,
          supplier_bill_number: null,
          date:                 new Date().toISOString().slice(0, 10),
          due_date:             null,
          reference:            po.reference ?? po.po_number,
          currency:             po.currency,
          exchange_rate:        po.exchange_rate,
          subtotal:             po.subtotal,
          discount_amount:      po.discount_amount,
          tax_amount:           po.tax_amount,
          total_amount:         po.total_amount,
          status:               'draft' as const,
          linked_grn_id:        null,
          notes:                po.notes ?? null,
        };
        const { data: bill, error: billErr } = await client
          .from('vendor_bills').insert(billRow).select().single();
        assertNoError(billErr, 'purchaseOrders.convertToBill insert bill');

        // 4. Copy line items 1:1 (preserves discount/tax math from the PO).
        const billItems = (poItems ?? []).map((pi, i) => ({
          bill_id:          bill!.id,
          product_id:       pi.product_id,
          description:      pi.description,
          description_ar:   pi.description_ar,
          quantity:         pi.quantity,
          unit_id:          pi.unit_id,
          unit_cost:        pi.unit_cost,
          discount_percent: pi.discount_percent,
          discount_amount:  pi.discount_amount,
          tax_category:     pi.tax_category,
          tax_rate:         pi.tax_rate,
          tax_amount:       pi.tax_amount,
          line_subtotal:    pi.line_subtotal,
          line_total:       pi.line_total,
          sort_order:       i,
          coa_account_id:   null,
          linked_grn_item_id: null,
          // phase155 — the pack comes along; 10 BOX must not become 10 PCS.
          ...((pi as { product_unit_id?: string | null }).product_unit_id
            ? { product_unit_id: (pi as { product_unit_id?: string | null }).product_unit_id } : {}),
        }));
        if (billItems.length > 0) {
          const { error: biErr } = await client.from('vendor_bill_items').insert(billItems as Database['public']['Tables']['vendor_bill_items']['Insert'][]);
          // Nothing points at the new draft yet: do not leave it behind without lines.
          if (biErr) await client.from('vendor_bills').delete().eq('id', bill!.id).eq('status', 'draft');
          assertNoError(biErr, 'purchaseOrders.convertToBill insert items');
        }

        // 5. Close the source PO so it leaves the open list. The CHECK
        //    constraint allows: draft / sent / partially_received /
        //    received / closed / void — closed is the right terminal
        //    state once the bill side is live.
        const { error: updErr } = await client
          .from('purchase_orders').update({ status: 'closed' }).eq('id', po_id);
        assertNoError(updErr, 'purchaseOrders.convertToBill close PO');

        return bill!;
      },
    },

    // ── Goods Receipts ────────────────────────────────────────────────────────
    goodsReceipts: {
      async list(company_id, status) {
        return listAllRows<GoodsReceiptRow>('goodsReceipts.list', () => {
          let q = client.from('goods_receipts').select('*').eq('company_id', company_id).order('date', { ascending: false });
          if (status) q = q.eq('status', status);
          return q;
        });
      },
      async getById(id) {
        const { data, error } = await client.from('goods_receipts').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'goodsReceipts.getById');
        return data as GoodsReceiptRow;
      },
      async getItems(grn_id) {
        const { data, error } = await client.from('goods_receipt_items').select('*').eq('grn_id', grn_id);
        assertNoError(error, 'goodsReceipts.getItems');
        return (data ?? []) as GoodsReceiptItemRow[];
      },
      async create(row, items) {
        const { data, error } = await client.from('goods_receipts').insert(row).select().single();
        assertNoError(error, 'goodsReceipts.create');
        const grn = data as GoodsReceiptRow;
        if (items.length > 0) {
          const { error: iErr } = await client.from('goods_receipt_items').insert(items.map(i => ({ ...i, grn_id: grn.id })) as Database['public']['Tables']['goods_receipt_items']['Insert'][]);
          assertNoError(iErr, 'goodsReceipts.create items');
        }
        return grn;
      },
      async update(id, row, items) {
        const { error } = await client.from('goods_receipts').update(row).eq('id', id);
        assertNoError(error, 'goodsReceipts.update');
        // A refused delete must stop here: inserting anyway would double the lines.
        const { error: dErr } = await client.from('goods_receipt_items').delete().eq('grn_id', id);
        assertNoError(dErr, 'goodsReceipts.update delete items');
        if (items.length > 0) {
          const { error: iErr } = await client.from('goods_receipt_items').insert(items.map(i => ({ ...i, grn_id: id })) as Database['public']['Tables']['goods_receipt_items']['Insert'][]);
          assertNoError(iErr, 'goodsReceipts.update items');
        }
      },
      async confirm(grn_id) {
        const { data, error } = await client.rpc('confirm_grn', { p_grn_id: grn_id });
        assertNoError(error, 'goodsReceipts.confirm');
        return data as unknown as GRNConfirmResult;
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'GRN' });
        assertNoError(error, 'goodsReceipts.getNextNumber');
        return data as string;
      },
    },

    // ── Vendor Bills ──────────────────────────────────────────────────────────
    vendorBills: {
      async list(company_id, status) {
        return listAllRows<VendorBillRow>('vendorBills.list', () => {
          let q = client.from('vendor_bills').select('*').eq('company_id', company_id).order('date', { ascending: false });
          if (status) q = q.eq('status', status);
          return q;
        });
      },
      async getById(id) {
        const { data, error } = await client.from('vendor_bills').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'vendorBills.getById');
        return data as VendorBillRow;
      },
      async getItems(bill_id) {
        const { data, error } = await client.from('vendor_bill_items').select('*').eq('bill_id', bill_id).order('sort_order');
        assertNoError(error, 'vendorBills.getItems');
        return (data ?? []) as VendorBillItemRow[];
      },
      async getLandedCosts(bill_id) {
        // Table arrives with the phase47 migration — degrade to empty until then.
        const { data, error } = await (client.from as any)('vendor_bill_landed_costs')
          .select('*').eq('bill_id', bill_id).order('sort_order');
        if (error) return [] as any;
        return (data ?? []) as any;
      },
      async create(row, items, landedCosts) {
        const { data, error } = await client.from('vendor_bills').insert(row).select().single();
        assertNoError(error, 'vendorBills.create');
        const bill = data as VendorBillRow;
        if (items.length > 0) {
          const { error: iErr } = await client.from('vendor_bill_items').insert(items.map(i => ({ ...i, bill_id: bill.id })) as Database['public']['Tables']['vendor_bill_items']['Insert'][]);
          assertNoError(iErr, 'vendorBills.create items');
        }
        if (landedCosts && landedCosts.length > 0) {
          const { error: lErr } = await (client.from as any)('vendor_bill_landed_costs')
            .insert(landedCosts.map((l, i) => ({ ...l, bill_id: bill.id, sort_order: l.sort_order ?? i })));
          assertNoError(lErr, 'vendorBills.create landedCosts');
        }
        return bill;
      },
      async update(id, row, items, landedCosts) {
        const { error } = await client.from('vendor_bills').update(row).eq('id', id);
        assertNoError(error, 'vendorBills.update');
        // A refused delete must stop here: inserting anyway would double the lines.
        const { error: dErr } = await client.from('vendor_bill_items').delete().eq('bill_id', id);
        assertNoError(dErr, 'vendorBills.update delete items');
        if (items.length > 0) {
          const { error: iErr } = await client.from('vendor_bill_items').insert(items.map(i => ({ ...i, bill_id: id })) as Database['public']['Tables']['vendor_bill_items']['Insert'][]);
          assertNoError(iErr, 'vendorBills.update items');
        }
        // Landed costs: replace wholesale (same pattern as items).
        await (client.from as any)('vendor_bill_landed_costs').delete().eq('bill_id', id);
        if (landedCosts && landedCosts.length > 0) {
          const { error: lErr } = await (client.from as any)('vendor_bill_landed_costs')
            .insert(landedCosts.map((l, i) => ({ ...l, bill_id: id, sort_order: l.sort_order ?? i })));
          assertNoError(lErr, 'vendorBills.update landedCosts');
        }
      },
      async confirm(bill_id) {
        const { data, error } = await client.rpc('confirm_vendor_bill', { p_bill_id: bill_id });
        assertNoError(error, 'vendorBills.confirm');
        return data as unknown as BillConfirmResult;
      },
      async edit(bill_id) {
        const { error } = await client.rpc('edit_vendor_bill' as never, { p_bill_id: bill_id } as never);
        assertNoError(error, 'vendorBills.edit');
      },
      async deleteDraft(bill_id) {
        // Drafts only — a draft bill has never posted to the GL or stock, so a
        // hard delete is safe. Guard on status so a confirmed bill is never wiped.
        const { data: bill, error: fErr } = await client.from('vendor_bills').select('status').eq('id', bill_id).single();
        assertNoError(fErr, 'vendorBills.deleteDraft fetch');
        if ((bill as { status?: string } | null)?.status !== 'draft') {
          throw new Error('Only draft bills can be deleted. Re-open a confirmed bill to a draft first.');
        }
        // A refused delete must stop here: inserting anyway would double the lines.
        const { error: dErr } = await client.from('vendor_bill_items').delete().eq('bill_id', bill_id);
        assertNoError(dErr, 'vendorBills.deleteDraft items');
        const { error } = await client.from('vendor_bills').delete().eq('id', bill_id).eq('status', 'draft');
        assertNoError(error, 'vendorBills.deleteDraft');
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'BILL' });
        assertNoError(error, 'vendorBills.getNextNumber');
        return data as string;
      },

      async listOpenForSupplier(company_id, supplier_id): Promise<import('./adapter').OpenVendorBill[]> {
        const { data: bills, error: bErr } = await client
          .from('vendor_bills')
          .select('*')
          .eq('company_id', company_id)
          .eq('supplier_id', supplier_id)
          .eq('status', 'confirmed')
          .order('date', { ascending: true });
        assertNoError(bErr, 'vendorBills.listOpenForSupplier bills');

        const rows = (bills ?? []) as VendorBillRow[];
        if (rows.length === 0) return [];

        const ids = rows.map(r => r.id);
        const { data: allocs, error: aErr } = await client
          .from('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .eq('company_id', company_id)
          .eq('doc_type', 'vendor_bill')
          .in('doc_id', ids);
        assertNoError(aErr, 'vendorBills.listOpenForSupplier allocations');

        const appliedById: Record<string, number> = {};
        for (const a of (allocs ?? []) as { doc_id: string; amount_applied: number; discount_amount: number }[]) {
          appliedById[a.doc_id] = (appliedById[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
        }
        const tdsById = await tdsWithheldByBill(company_id, ids);

        return rows
          .map(r => ({
            ...r,
            tds_withheld: tdsById[r.id] ?? 0,
            outstanding: Number(r.total_amount) - (appliedById[r.id] ?? 0) - (tdsById[r.id] ?? 0),
          }))
          .filter(r => r.outstanding > moneyEpsilon());
      },
    },

    // ── Vendor Payments ───────────────────────────────────────────────────────
    vendorPayments: {
      async list(company_id) {
        // S3 — an outbound row can be a vendor payment OR a customer refund.
        // Without the party join a customer refund would surface here and could
        // be confirmed through the vendor engine, posting Dr 1400 for a customer.
        const data = await listAllRows<PaymentRow & { contacts?: unknown }>('vendorPayments.list', () => (client.from('payments') as any)
          .select('*, contacts!inner(type)')
          .eq('company_id', company_id)
          .eq('type', 'outbound')
          .in('contacts.type', ['supplier', 'both'])
          .order('date', { ascending: false }));
        return data
          .map(({ contacts: _drop, ...row }) => row as PaymentRow);
      },
      async getById(id) {
        const { data, error } = await client.from('payments').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'vendorPayments.getById');
        return data as PaymentRow;
      },
      async getAllocations(payment_id) {
        const { data, error } = await client.from('payment_allocations').select('*').eq('payment_id', payment_id);
        assertNoError(error, 'vendorPayments.getAllocations');
        return (data ?? []) as PaymentAllocationRow[];
      },
      async create(row, allocations) {
        const { data, error } = await client.from('payments').insert(row).select().single();
        assertNoError(error, 'vendorPayments.create');
        const pmt = data as PaymentRow;
        if (allocations && allocations.length > 0) {
          const { error: aErr } = await client.from('payment_allocations').insert(
            allocations.map(a => ({ ...a, payment_id: pmt.id, company_id: pmt.company_id }))
          );
          assertNoError(aErr, 'vendorPayments.create allocations');
        }
        return pmt;
      },
      async update(id, row, allocations) {
        // Same RPC as customer side — the RPC checks payment.type
        // internally and validates doc_type accordingly.
        // undefined → don't touch existing allocations.
        // []        → clear all allocations.
        // [...]     → replace.
        const allocPayload =
          allocations === undefined
            ? null
            : allocations.map(a => ({
                doc_type:       a.doc_type,
                doc_id:         a.doc_id,
                amount_applied: a.amount_applied,
              }));
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('update_payment_draft', {
            p_payment_id:  id,
            p_row:         row as Record<string, unknown>,
            p_allocations: allocPayload,
          });
        assertNoError(error as Error | null, 'vendorPayments.update');
        return data as PaymentRow;
      },
      async confirm(payment_id) {
        const { data, error } = await client.rpc('confirm_vendor_payment', { p_payment_id: payment_id });
        assertNoError(error, 'vendorPayments.confirm');
        return data as unknown as VendorPaymentConfirmResult;
      },
      async confirmAsPdc(payment_id, cheque) {
        // Phase 19 — route the payment to 2450 PDC Payable (not bank) and
        // create a linked issued-cheque record for the PDC lifecycle.
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('confirm_pdc_vendor_payment', {
            p_payment_id: payment_id,
            p_cheque_number: cheque.cheque_number,
            p_bank_name: cheque.bank_name,
            p_due_date: cheque.due_date,
          });
        assertNoError(error as Error | null, 'vendorPayments.confirmAsPdc');
        return data as unknown as import('./adapter').ConfirmPdcResult;
      },
      async applyAdvance(payment_id, bill_id, amount) {
        const { data, error } = await client.rpc('apply_vendor_advance', { p_payment_id: payment_id, p_bill_id: bill_id, p_amount: amount });
        assertNoError(error, 'vendorPayments.applyAdvance');
        return data as unknown as ApplyVendorAdvanceResult;
      },
      async reopen(payment_id): Promise<void> {
        // Phase 18 — reverse the posting + reopen as draft so a confirmed
        // vendor payment can be edited, then re-confirmed via the draft path.
        const { error } = await client.rpc('reopen_vendor_payment' as never, {
          p_payment_id: payment_id,
        } as never);
        assertNoError(error, 'vendorPayments.reopen');
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'VP' });
        assertNoError(error, 'vendorPayments.getNextNumber');
        return data as string;
      },
    },

    // ── Stock Transfers ───────────────────────────────────────────────────────
    stockRepacks: {
      async list(company_id) {
        const { data, error } = await rest('stock_repacks').select('*').eq('company_id', company_id)
          .order('date', { ascending: false }).order('created_at', { ascending: false });
        if (error && isMissingRelation(error)) return [];
        assertNoError(error, 'stockRepacks.list');
        return data ?? [];
      },
      async getById(id) {
        const { data, error } = await rest('stock_repacks').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'stockRepacks.getById');
        return data ?? null;
      },
      async getItems(repack_id) {
        const { data, error } = await rest('stock_repack_items').select('*').eq('repack_id', repack_id).order('sort_order');
        assertNoError(error, 'stockRepacks.getItems');
        return data ?? [];
      },
      async getMovements(repack_id) {
        const { data, error } = await rest('stock_ledger')
          .select('product_id, type, direction, quantity, total_cost, reversal_of_id')
          .eq('related_doc_type', 'stock_repack').eq('related_doc_id', repack_id).order('seq');
        assertNoError(error, 'stockRepacks.getMovements');
        return data ?? [];
      },
      async create(row, items) {
        const { data, error } = await rest('stock_repacks').insert(row).select().single();
        assertNoError(error, 'stockRepacks.create');
        if (items.length > 0) {
          const { error: iErr } = await rest('stock_repack_items').insert(items.map(i => ({ ...i, company_id: row.company_id, repack_id: data.id })));
          if (iErr) await rest('stock_repacks').delete().eq('id', data.id);   // a draft nothing points at
          assertNoError(iErr, 'stockRepacks.create items');
        }
        return data;
      },
      async update(id, row, items) {
        const { error } = await rest('stock_repacks').update(row).eq('id', id);
        assertNoError(error, 'stockRepacks.update');
        const { error: dErr } = await rest('stock_repack_items').delete().eq('repack_id', id);
        assertNoError(dErr, 'stockRepacks.update delete items');
        if (items.length > 0) {
          const { error: iErr } = await rest('stock_repack_items').insert(items.map(i => ({ ...i, company_id: row.company_id, repack_id: id })));
          assertNoError(iErr, 'stockRepacks.update items');
        }
      },
      async deleteDraft(id) {
        const { error } = await rest('stock_repacks').delete().eq('id', id).eq('status', 'draft');
        assertNoError(error, 'stockRepacks.deleteDraft');
      },
      async confirm(id) {
        const { error } = await rpcAny('confirm_stock_repack', { p_repack_id: id });
        assertNoError(error as Error | null, 'stockRepacks.confirm');
      },
      async void(id, reason) {
        const { error } = await rpcAny('void_stock_repack', { p_repack_id: id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'stockRepacks.void');
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'RPK' });
        assertNoError(error, 'stockRepacks.getNextNumber');
        return data as string;
      },
    },
    stockTransfers: {
      async list(company_id, status) {
        return listAllRows<StockTransferRow>('stockTransfers.list', () => {
          let q = client.from('stock_transfers').select('*').eq('company_id', company_id).order('date', { ascending: false });
          if (status) q = q.eq('status', status);
          return q;
        });
      },
      async getById(id) {
        const { data, error } = await client.from('stock_transfers').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'stockTransfers.getById');
        return data as StockTransferRow;
      },
      async getItems(transfer_id) {
        const { data, error } = await client.from('stock_transfer_items').select('*').eq('transfer_id', transfer_id);
        assertNoError(error, 'stockTransfers.getItems');
        return (data ?? []) as StockTransferItemRow[];
      },
      async create(row, items) {
        const { data, error } = await client.from('stock_transfers').insert(row).select().single();
        assertNoError(error, 'stockTransfers.create');
        const transfer = data as StockTransferRow;
        if (items.length > 0) {
          const { error: iErr } = await client.from('stock_transfer_items').insert(items.map(i => ({ ...i, transfer_id: transfer.id })));
          assertNoError(iErr, 'stockTransfers.create items');
        }
        return transfer;
      },
      async update(id, row, items) {
        const { error } = await client.from('stock_transfers').update(row).eq('id', id);
        assertNoError(error, 'stockTransfers.update');
        const { error: dErr } = await client.from('stock_transfer_items').delete().eq('transfer_id', id);
        assertNoError(dErr, 'stockTransfers.update delete items');
        if (items.length > 0) {
          const { error: iErr } = await client.from('stock_transfer_items').insert(items.map(i => ({ ...i, transfer_id: id })));
          assertNoError(iErr, 'stockTransfers.update items');
        }
      },
      async confirm(transfer_id) {
        const { data, error } = await client.rpc('confirm_stock_transfer', { p_transfer_id: transfer_id });
        assertNoError(error, 'stockTransfers.confirm');
        return data as unknown as TransferConfirmResult;
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'TRF' });
        assertNoError(error, 'stockTransfers.getNextNumber');
        return data as string;
      },
    },

    // ── Inventory Adjustments ─────────────────────────────────────────────────
    inventoryAdjustments: {
      async list(company_id, status) {
        return listAllRows<InventoryAdjustmentRow>('inventoryAdjustments.list', () => {
          let q = client.from('inventory_adjustments').select('*').eq('company_id', company_id).order('date', { ascending: false });
          if (status) q = q.eq('status', status);
          return q;
        });
      },
      async getById(id) {
        const { data, error } = await client.from('inventory_adjustments').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'inventoryAdjustments.getById');
        return data as InventoryAdjustmentRow;
      },
      async getItems(adjustment_id) {
        const { data, error } = await client.from('inventory_adjustment_items').select('*').eq('adjustment_id', adjustment_id);
        assertNoError(error, 'inventoryAdjustments.getItems');
        return (data ?? []) as AdjustmentItemRow[];
      },
      async create(row, items) {
        const { data, error } = await client.from('inventory_adjustments').insert(row).select().single();
        assertNoError(error, 'inventoryAdjustments.create');
        const adj = data as InventoryAdjustmentRow;
        if (items.length > 0) {
          const { error: iErr } = await client.from('inventory_adjustment_items').insert(items.map(i => ({ ...i, adjustment_id: adj.id })));
          assertNoError(iErr, 'inventoryAdjustments.create items');
        }
        return adj;
      },
      // Saving an edited draft used to create a second adjustment with the same
      // number, which the database refuses.
      async update(id, row, items) {
        const { error } = await client.from('inventory_adjustments').update(row).eq('id', id).eq('status', 'draft');
        assertNoError(error, 'inventoryAdjustments.update');
        const { error: dErr } = await client.from('inventory_adjustment_items').delete().eq('adjustment_id', id);
        assertNoError(dErr, 'inventoryAdjustments.update delete items');
        if (items.length > 0) {
          const { error: iErr } = await client.from('inventory_adjustment_items').insert(items.map(i => ({ ...i, adjustment_id: id })));
          assertNoError(iErr, 'inventoryAdjustments.update items');
        }
      },
      async confirm(adjustment_id) {
        const { data, error } = await client.rpc('confirm_inventory_adjustment', { p_adjustment_id: adjustment_id });
        assertNoError(error, 'inventoryAdjustments.confirm');
        return data as unknown as AdjustmentConfirmResult;
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'ADJ' });
        assertNoError(error, 'inventoryAdjustments.getNextNumber');
        return data as string;
      },
    },

    // ── Product Serials ───────────────────────────────────────────────────────
    productSerials: {
      async listByProduct(company_id, product_id) {
        const { data, error } = await client.from('product_serials').select('*')
          .eq('company_id', company_id).eq('product_id', product_id).order('created_at', { ascending: false });
        assertNoError(error, 'productSerials.listByProduct');
        return (data ?? []) as ProductSerialRow[];
      },
      async listByWarehouse(company_id, warehouse_id, status) {
        let q = client.from('product_serials').select('*')
          .eq('company_id', company_id).eq('warehouse_id', warehouse_id);
        if (status) q = q.eq('status', status);
        const { data, error } = await q.order('created_at', { ascending: false });
        assertNoError(error, 'productSerials.listByWarehouse');
        return (data ?? []) as ProductSerialRow[];
      },
      async create(row) {
        const { data, error } = await client.from('product_serials').insert(row).select().single();
        assertNoError(error, 'productSerials.create');
        return data as ProductSerialRow;
      },
      async updateStatus(id, status) {
        const { error } = await client.from('product_serials').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
        assertNoError(error, 'productSerials.updateStatus');
      },
    },

    // ── POS ───────────────────────────────────────────────────────────────────
    pos: {
      async openSession(warehouse_id, opening_cash) {
        const { data, error } = await client.rpc('open_pos_session', {
          p_warehouse_id: warehouse_id,
          p_opening_cash: opening_cash,
        });
        assertNoError(error, 'pos.openSession');
        return data as unknown as OpenSessionResult;
      },
      async getOpenSession(_company_id) {
        // RLS ensures company scoping; filter by current user's open session
        const { data } = await client
          .from('pos_sessions')
          .select('*')
          .eq('status', 'open')
          .order('opened_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        return (data ?? null) as PosSessionRow | null;
      },
      async closeSession(session_id, counted_cash, variance_reason) {
        const { data, error } = await client.rpc('close_pos_session', {
          p_session_id:       session_id,
          p_counted_cash:     counted_cash,
          p_variance_reason:  variance_reason ?? undefined,
        });
        assertNoError(error, 'pos.closeSession');
        return data as unknown as CloseSessionResult;
      },
      async confirmSale(session_id, items, payment_method, customer_id, notes) {
        const { data, error } = await client.rpc('confirm_pos_sale', {
          p_session_id:     session_id,
          p_items:          items as unknown as Json,
          p_payment_method: payment_method,
          p_customer_id:    customer_id ?? undefined,
          p_notes:          notes ?? undefined,
        });
        assertNoError(error, 'pos.confirmSale');
        return data as unknown as PosSaleResult;
      },
      async getSessionSales(session_id) {
        const { data, error } = await client
          .from('invoices')
          .select('*')
          .eq('pos_session_id', session_id)
          .order('created_at', { ascending: true });
        assertNoError(error, 'pos.getSessionSales');
        return (data ?? []) as InvoiceRow[];
      },
      async listSessions(company_id, params) {
        let q = client.from('pos_sessions').select('*').eq('company_id', company_id);
        if (params?.status) q = q.eq('status', params.status);
        if (params?.date_from) q = q.gte('opened_at', params.date_from);
        if (params?.date_to)   q = q.lte('opened_at', params.date_to + 'T23:59:59');
        const { data, error } = await q.order('opened_at', { ascending: false });
        assertNoError(error, 'pos.listSessions');
        return (data ?? []) as PosSessionRow[];
      },
      async getPOSSessionReport(company_id, params) {
        let q = client
          .from('pos_sessions')
          .select('*, warehouses(name)')
          .eq('company_id', company_id);
        if (params?.date_from) q = q.gte('opened_at', params.date_from);
        if (params?.date_to)   q = q.lte('opened_at', params.date_to + 'T23:59:59');
        const { data, error } = await q.order('opened_at', { ascending: false });
        assertNoError(error, 'pos.getPOSSessionReport');
        return ((data ?? []) as Record<string, unknown>[]).map(s => ({
          session_id:           s.id as string,
          session_number:       s.session_number as string,
          opened_at:            s.opened_at as string,
          closed_at:            s.closed_at as string | null,
          warehouse_id:         s.warehouse_id as string,
          warehouse_name:       ((s.warehouses as Record<string, unknown>)?.name as string) ?? '',
          opening_cash:         (s.opening_cash as number) ?? 0,
          total_sales_amount:   (s.total_sales_amount as number) ?? 0,
          total_sales_count:    (s.total_sales_count as number) ?? 0,
          closing_cash_counted: s.closing_cash_counted as number | null,
          cash_variance:        s.cash_variance as number | null,
          status:               s.status as string,
        })) as POSSessionReportLine[];
      },
      async getDailySalesSummary(company_id, params) {
        const { data, error } = await client
          .from('invoices')
          .select('date, sale_channel, total_amount')
          .eq('company_id', company_id)
          .in('sale_channel', ['pos_cash', 'pos_card', 'pos_credit'])
          .eq('status', 'confirmed')
          .gte('date', params.date_from)
          .lte('date', params.date_to)
          .order('date');
        assertNoError(error, 'pos.getDailySalesSummary');
        // Group by date
        const byDate = new Map<string, DailySalesSummaryLine>();
        for (const row of (data ?? []) as { date: string; sale_channel: string; total_amount: number }[]) {
          const d = row.date as string;
          if (!byDate.has(d)) {
            byDate.set(d, { date: d, cash_total: 0, card_total: 0, credit_total: 0, grand_total: 0, invoice_count: 0 });
          }
          const entry = byDate.get(d)!;
          if (row.sale_channel === 'pos_cash')   entry.cash_total   += row.total_amount;
          if (row.sale_channel === 'pos_card')   entry.card_total   += row.total_amount;
          if (row.sale_channel === 'pos_credit') entry.credit_total += row.total_amount;
          entry.grand_total += row.total_amount;
          entry.invoice_count++;
        }
        return Array.from(byDate.values());
      },
    },

    // ── Phase 8: Bank Transfers ───────────────────────────────────────────────
    bankTransfers: {
      async list(company_id, params) {
        return listAllRows<BankTransferRow>('bankTransfers.list', () => {
          let q = client.from('bank_transfers').select('*').eq('company_id', company_id);
          if (params?.status)    q = q.eq('status', params.status);
          if (params?.date_from) q = q.gte('date', params.date_from);
          if (params?.date_to)   q = q.lte('date', params.date_to);
          return q.order('date', { ascending: false });
        });
      },
      async getById(id) {
        const { data, error } = await client.from('bank_transfers').select('*').eq('id', id).single();
        assertNoError(error, 'bankTransfers.getById');
        return data as BankTransferRow;
      },
      async create(data) {
        const { data: row, error } = await client.from('bank_transfers').insert(data).select().single();
        assertNoError(error, 'bankTransfers.create');
        return row as BankTransferRow;
      },
      async update(id, data) {
        const { data: row, error } = await client.from('bank_transfers').update(data).eq('id', id).select().single();
        assertNoError(error, 'bankTransfers.update');
        return row as BankTransferRow;
      },
      async confirm(id) {
        const { data, error } = await client.rpc('confirm_bank_transfer', { p_transfer_id: id });
        assertNoError(error, 'bankTransfers.confirm');
        return data as unknown as BankTransferConfirmResult;
      },
      async void(id, reason) {
        const { error } = await client.rpc('void_bank_transfer', { p_transfer_id: id, p_void_reason: reason ?? undefined });
        assertNoError(error, 'bankTransfers.void');
        return;
      },
      async reopen(id) {
        const { error } = await rpcAny('reopen_bank_transfer', { p_transfer_id: id });
        assertNoError(error as Error | null, 'bankTransfers.reopen');
        return;
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'TRF' });
        assertNoError(error, 'bankTransfers.getNextNumber');
        return data as string;
      },
    },

    // ── Phase 8: Expenses ─────────────────────────────────────────────────────
    expenses: {
      async list(company_id, params) {
        return listAllRows<ExpenseRow>('expenses.list', () => {
          let q = client.from('expenses').select('*').eq('company_id', company_id);
          if (params?.status)    q = q.eq('status', params.status);
          if (params?.date_from) q = q.gte('date', params.date_from);
          if (params?.date_to)   q = q.lte('date', params.date_to);
          return q.order('date', { ascending: false });
        });
      },
      async getById(id) {
        const { data, error } = await client.from('expenses').select('*').eq('id', id).single();
        assertNoError(error, 'expenses.getById');
        return data as ExpenseRow;
      },
      async create(data) {
        const { data: row, error } = await client.from('expenses').insert(data).select().single();
        assertNoError(error, 'expenses.create');
        return row as ExpenseRow;
      },
      async update(id, data) {
        const { data: row, error } = await client.from('expenses').update(data).eq('id', id).select().single();
        assertNoError(error, 'expenses.update');
        return row as ExpenseRow;
      },
      async confirm(id) {
        const { data, error } = await client.rpc('confirm_expense', { p_expense_id: id });
        assertNoError(error, 'expenses.confirm');
        return data as unknown as ExpenseConfirmResult;
      },
      async void(id, reason) {
        const { error } = await client.rpc('void_expense', { p_expense_id: id, p_void_reason: reason ?? undefined });
        assertNoError(error, 'expenses.void');
        return;
      },
      async reopen(id) {
        const { error } = await rpcAny('reopen_expense', { p_expense_id: id });
        assertNoError(error as Error | null, 'expenses.reopen');
      },
      async getNextNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', { p_company_id: company_id, p_prefix: 'EXP' });
        assertNoError(error, 'expenses.getNextNumber');
        return data as string;
      },
      // ── Phase 13.01 — multi-line item I/O. expense_items isn't in the
      //   generated database types yet; bypass the typed client with a
      //   raw any-cast (same pattern used by bankReconciliations.save). ──
      async getItems(expense_id) {
        const raw = client as unknown as {
          from: (t: string) => { select: (c: string) => {
            eq: (col: string, val: string) => {
              order: (col: string) => Promise<{ data: unknown; error: unknown }>
            }
          } }
        };
        const { data, error } = await raw
          .from('expense_items')
          .select('*')
          .eq('expense_id', expense_id)
          .order('sort_order');
        assertNoError(error as Error | null, 'expenses.getItems');
        return (data ?? []) as ExpenseItemRow[];
      },
      async replaceItems(expense_id, items) {
        // Delete-then-insert. Single round trip each; the inner expense
        // total is already updated by the caller so the JE postings on
        // confirm read the correct sum.
        const raw = client as unknown as {
          from: (t: string) => {
            delete: () => { eq: (col: string, val: string) => Promise<{ error: unknown }> };
            insert: (rows: unknown[]) => Promise<{ error: unknown }>;
          };
        };
        const { error: delErr } = await raw.from('expense_items').delete().eq('expense_id', expense_id);
        assertNoError(delErr as Error | null, 'expenses.replaceItems/delete');
        if (items.length === 0) return;
        const rows = items.map((i, idx) => ({ ...i, expense_id, sort_order: idx }));
        const { error: insErr } = await raw.from('expense_items').insert(rows);
        assertNoError(insErr as Error | null, 'expenses.replaceItems/insert');
      },
      async saveWithItems({ id, header, items }) {
        // Phase 14.14q — atomic header + items via single RPC. If the items
        // re-insert fails, the header insert/update rolls back too.
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('save_expense_with_items', {
          p_id:     id,
          p_header: header as unknown as Record<string, unknown>,
          p_items:  items as unknown as Record<string, unknown>[],
        });
        assertNoError(error as Error | null, 'expenses.saveWithItems');
        return data as string;
      },
      // ── phase204 — related contact + charge to customer ──────────────────
      // Charged or not is derived from invoice_items.source_expense_item_id on
      // a live invoice; nothing is stored on the expense (Rule 1).
      async chargedOn(expense_item_ids) {
        const out: Record<string, { invoice_id: string; invoice_number: string }> = {};
        if (expense_item_ids.length === 0) return out;
        const db = client as unknown as SupabaseClient;
        const { data, error } = await db.from('invoice_items')
          .select('source_expense_item_id, invoice_id, invoices!inner(invoice_number, status)')
          .in('source_expense_item_id', expense_item_ids)
          .neq('invoices.status', 'void');
        if (error && isMissingColumn(error)) return out;   // phase204 not applied yet
        assertNoError(error, 'expenses.chargedOn');
        for (const r of (data ?? []) as unknown as { source_expense_item_id: string; invoice_id: string; invoices: { invoice_number: string } }[]) {
          out[r.source_expense_item_id] = { invoice_id: r.invoice_id, invoice_number: r.invoices.invoice_number };
        }
        return out;
      },
      async listChargeable(company_id, customer_id) {
        const db = client as unknown as SupabaseClient;
        const { data, error } = await db.from('expense_items')
          .select('id, expense_id, description, line_subtotal, chart_of_accounts(name), expenses!inner(company_id, expense_number, date, status)')
          .eq('expenses.company_id', company_id)
          .eq('expenses.status', 'confirmed')
          .eq('is_billable', true)
          .eq('customer_id', customer_id);
        assertNoError(error, 'expenses.listChargeable');
        type Row = { id: string; expense_id: string; description: string | null; line_subtotal: number;
          chart_of_accounts: { name: string } | null; expenses: { expense_number: string; date: string } };
        const rows = (data ?? []) as unknown as Row[];
        const charged = await this.chargedOn(rows.map(r => r.id));
        return rows.filter(r => !charged[r.id]).map(r => ({
          expense_item_id: r.id, expense_id: r.expense_id,
          expense_number: r.expenses.expense_number, date: r.expenses.date,
          description: r.description, account_name: r.chart_of_accounts?.name ?? null,
          line_subtotal: Number(r.line_subtotal) || 0,
        })).sort((a, b) => a.date.localeCompare(b.date));
      },
      async listRelated(company_id, contact_id) {
        const db = client as unknown as SupabaseClient;
        const cols = 'id, expense_number, date, status, description, total_amount, supplier_id, related_contact_id';
        const first = await db.from('expenses').select(cols)
          .eq('company_id', company_id)
          .or(`related_contact_id.eq.${contact_id},supplier_id.eq.${contact_id}`)
          .order('date', { ascending: false }).limit(200);
        let data: unknown = first.data;
        let error = first.error;
        if (error && isMissingColumn(error)) {
          // phase204 not applied yet: paid-to only.
          const second = await db.from('expenses').select('id, expense_number, date, status, description, total_amount, supplier_id')
            .eq('company_id', company_id).eq('supplier_id', contact_id)
            .order('date', { ascending: false }).limit(200);
          data = second.data; error = second.error;
        }
        assertNoError(error, 'expenses.listRelated');
        type Row = { id: string; expense_number: string; date: string; status: string; description: string | null;
          total_amount: number; supplier_id: string | null; related_contact_id?: string | null };
        const rows = (data ?? []) as unknown as Row[];
        if (rows.length === 0) return [];
        const { data: lines, error: lErr } = await db.from('expense_items')
          .select('id, expense_id, line_subtotal')
          .in('expense_id', rows.map(r => r.id))
          .eq('is_billable', true).eq('customer_id', contact_id);
        assertNoError(lErr, 'expenses.listRelated lines');
        const chargeLines = (lines ?? []) as { id: string; expense_id: string; line_subtotal: number }[];
        const charged = await this.chargedOn(chargeLines.map(l => l.id));
        return rows.map(r => {
          const mine = chargeLines.filter(l => l.expense_id === r.id);
          return {
            id: r.id, expense_number: r.expense_number, date: r.date, status: r.status,
            description: r.description, total_amount: Number(r.total_amount) || 0,
            link: r.related_contact_id === contact_id ? 'related' as const : 'supplier' as const,
            charge_amount: mine.reduce((s, l) => s + (Number(l.line_subtotal) || 0), 0),
            charged_on: [...new Set(mine.map(l => charged[l.id]?.invoice_number).filter((n): n is string => !!n))],
          };
        });
      },
      async byRelatedContact(company_id, from, to) {
        const db = client as unknown as SupabaseClient;
        const { data, error } = await db.from('expenses')
          .select('id, amount, related_contact_id, contacts:related_contact_id(name, type), expense_items(id, is_billable, customer_id, line_subtotal)')
          .eq('company_id', company_id).eq('status', 'confirmed')
          .not('related_contact_id', 'is', null)
          .gte('date', from).lte('date', to);
        if (error && isMissingColumn(error)) return [];   // phase204 not applied yet
        assertNoError(error, 'expenses.byRelatedContact');
        type Row = { id: string; amount: number; related_contact_id: string; contacts: { name: string; type: string } | null;
          expense_items: { id: string; is_billable: boolean; customer_id: string | null; line_subtotal: number }[] };
        const rows = (data ?? []) as unknown as Row[];
        const chargeLines = rows.flatMap(r => r.expense_items.filter(l => l.is_billable && l.customer_id === r.related_contact_id));
        const charged = await this.chargedOn(chargeLines.map(l => l.id));
        const by = new Map<string, import('./adapter').ExpensesByContactLine>();
        for (const r of rows) {
          const g = by.get(r.related_contact_id) ?? {
            contact_id: r.related_contact_id, contact_name: r.contacts?.name ?? '—', contact_type: r.contacts?.type ?? '',
            expense_count: 0, cost: 0, charged: 0, to_charge: 0,
          };
          g.expense_count += 1;
          g.cost += Number(r.amount) || 0;
          for (const l of r.expense_items) {
            if (!l.is_billable || l.customer_id !== r.related_contact_id) continue;
            if (charged[l.id]) g.charged += Number(l.line_subtotal) || 0;
            else g.to_charge += Number(l.line_subtotal) || 0;
          }
          by.set(r.related_contact_id, g);
        }
        return [...by.values()].sort((a, b) => b.cost - a.cost);
      },
      async categoryBreakdown(company_id) {
        // Phase 21b — spend by expense account for confirmed expenses only.
        // Inner-join filter on the parent expense (company + status); RLS also
        // scopes to the tenant. expense_items isn't in the generated types, so
        // bypass the typed client with a raw any-cast (same as getItems).
        const raw = client as unknown as {
          from: (t: string) => { select: (c: string) => {
            eq: (col: string, val: string) => {
              eq: (col: string, val: string) => Promise<{ data: unknown; error: unknown }>
            }
          } }
        };
        const { data, error } = await raw
          .from('expense_items')
          .select('expense_account_id, line_subtotal, expenses!inner(company_id,status)')
          .eq('expenses.company_id', company_id)
          .eq('expenses.status', 'confirmed');
        assertNoError(error as Error | null, 'expenses.categoryBreakdown');
        const rows = (data ?? []) as Array<{ expense_account_id: string; line_subtotal: number }>;
        const map = new Map<string, number>();
        for (const r of rows) {
          if (!r.expense_account_id) continue;
          map.set(r.expense_account_id, (map.get(r.expense_account_id) ?? 0) + (Number(r.line_subtotal) || 0));
        }
        return [...map.entries()]
          .map(([account_id, amount]) => ({ account_id, amount }))
          .sort((a, b) => b.amount - a.amount);
      },
    },

    // ── Phase 8: PDC Cheques ──────────────────────────────────────────────────
    pdcCheques: {
      async list(company_id, params) {
        return listAllRows<PDCChequeRow>('pdcCheques.list', () => {
          let q = client.from('pdc_cheques').select('*').eq('company_id', company_id);
          if (params?.type)      q = q.eq('type', params.type);
          if (params?.status)    q = q.eq('status', params.status);
          if (params?.date_from) q = q.gte('due_date', params.date_from);
          if (params?.date_to)   q = q.lte('due_date', params.date_to);
          return q.order('due_date', { ascending: false });
        });
      },
      async getById(id) {
        const { data, error } = await client.from('pdc_cheques').select('*').eq('id', id).single();
        assertNoError(error, 'pdcCheques.getById');
        return data as PDCChequeRow;
      },
      async create(params: PDCCreateParams) {
        const { data, error } = await client.rpc('create_pdc', {
          p_type:               params.type,
          p_contact_id:         params.contact_id,
          p_cheque_number:      params.cheque_number,
          p_amount:             params.amount,
          p_issue_date:         params.issue_date,
          p_due_date:           params.due_date,
          p_bank_name:          params.bank_name ?? undefined,
          p_currency:           params.currency,
          p_deposit_account_id: params.deposit_account_id ?? undefined,
          p_linked_payment_id:  params.linked_payment_id ?? undefined,
          p_is_advance:         params.is_advance ?? false,
          p_notes:              params.notes ?? undefined,
        });
        assertNoError(error, 'pdcCheques.create');
        return data as unknown as CreatePDCResult;
      },
      async deposit(pdc_id) {
        const { data, error } = await client.rpc('deposit_pdc', { p_pdc_id: pdc_id });
        assertNoError(error, 'pdcCheques.deposit');
        return data as unknown as PDCActionResult;
      },
      async clear(pdc_id, deposit_account_id) {
        const { data, error } = await client.rpc('clear_pdc', {
          p_pdc_id:             pdc_id,
          p_deposit_account_id: deposit_account_id ?? undefined,
        });
        assertNoError(error, 'pdcCheques.clear');
        return data as unknown as PDCActionResult;
      },
      async bounce(pdc_id) {
        const { data, error } = await client.rpc('bounce_pdc', { p_pdc_id: pdc_id });
        assertNoError(error, 'pdcCheques.bounce');
        return data as unknown as PDCActionResult;
      },
      async cancel(pdc_id) {
        const { data, error } = await client.rpc('cancel_pdc', { p_pdc_id: pdc_id });
        assertNoError(error, 'pdcCheques.cancel');
        return data as unknown as PDCActionResult;
      },
    },

    // ── Phase 9: Credit Notes ─────────────────────────────────────────────────
    creditNotes: {
      async list(company_id, params): Promise<CreditNoteRow[]> {
        return listAllRows<CreditNoteRow>('creditNotes.list', () => {
          let q = client.from('credit_notes').select('*').eq('company_id', company_id);
          if (params?.status)     q = q.eq('status', params.status);
          if (params?.contact_id) q = q.eq('contact_id', params.contact_id);
          if (params?.date_from)  q = q.gte('date', params.date_from);
          if (params?.date_to)    q = q.lte('date', params.date_to);
          return q.order('date', { ascending: false });
        });
      },
      async getById(id): Promise<CreditNoteRow | null> {
        const { data, error } = await client.from('credit_notes').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'creditNotes.getById');
        return data as CreditNoteRow;
      },
      async getItems(credit_note_id): Promise<CreditNoteItemRow[]> {
        const { data, error } = await client.from('credit_note_items').select('*')
          .eq('credit_note_id', credit_note_id).order('sort_order');
        assertNoError(error, 'creditNotes.getItems');
        return (data ?? []) as CreditNoteItemRow[];
      },
      // Z1 — the credit note absorbs the sales return, so it needs the same
      // over-return cap. The view already counts credit_note_items rather than
      // sales returns, so this is the identical read the return page used.
      async getReturnableLines(invoice_id: string): Promise<import('./adapter').ReturnableLine[]> {
        const { data, error } = await (client.from('v_invoice_line_returnable' as any) as any)
          .select('*').eq('invoice_id', invoice_id);
        assertNoError(error as Error | null, 'creditNotes.getReturnableLines');
        return (data ?? []) as import('./adapter').ReturnableLine[];
      },
      async create(row: CreditNoteInsert, items: CreditNoteItemInsert[]): Promise<CreditNoteRow> {
        // Z1 — restocking_fee is a phase-88 column the generated database.ts
        // predates, and supabase-js RejectExcessProperties refuses unknown keys.
        // Same cast the sales return has used for its post-generation columns.
        const { data: cn, error: hErr } = await client.from('credit_notes')
          .insert(row as Database['public']['Tables']['credit_notes']['Insert'])
          .select().single();
        assertNoError(hErr, 'creditNotes.create header');
        const itemsWithId = items.map((it, i) => ({ ...it, credit_note_id: cn!.id, sort_order: i }));
        const { error: iErr } = await client.from('credit_note_items')
          .insert(itemsWithId as Database['public']['Tables']['credit_note_items']['Insert'][]);
        assertNoError(iErr, 'creditNotes.create items');
        return cn as CreditNoteRow;
      },
      async update(id, row: CreditNoteUpdate, items: CreditNoteItemInsert[]): Promise<void> {
        const { error: hErr } = await client.from('credit_notes')
          .update(row as Database['public']['Tables']['credit_notes']['Update']).eq('id', id);
        assertNoError(hErr, 'creditNotes.update header');
        // A refused delete must stop here: inserting anyway would double the lines.
        const { error: dErr } = await client.from('credit_note_items').delete().eq('credit_note_id', id);
        assertNoError(dErr, 'creditNotes.update delete items');
        const itemsWithId = items.map((it, i) => ({ ...it, credit_note_id: id, sort_order: i }));
        const { error: iErr } = await client.from('credit_note_items')
          .insert(itemsWithId as Database['public']['Tables']['credit_note_items']['Insert'][]);
        assertNoError(iErr, 'creditNotes.update items');
      },
      async confirm(id): Promise<CreditNoteConfirmResult> {
        const { data, error } = await client.rpc('confirm_credit_note', { p_credit_note_id: id });
        assertNoError(error, 'creditNotes.confirm');
        announceConfirmed('credit_note', id);
        return data as unknown as CreditNoteConfirmResult;
      },
      async reopen(id) {
        const { error } = await rpcAny('reopen_credit_note', { p_credit_note_id: id });
        assertNoError(error as Error | null, 'creditNotes.reopen');
      },
      async void(id, reason?): Promise<void> {
        const { error } = await client.rpc('void_credit_note', {
          p_credit_note_id: id,
          p_reason: reason ?? undefined,
        });
        assertNoError(error, 'creditNotes.void');
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id,
          p_prefix: 'CN',
        });
        assertNoError(error, 'creditNotes.getNextNumber');
        return data as string;
      },
    },

    // ── Phase 9: Sales Returns ────────────────────────────────────────────────
    salesReturns: {
      async list(company_id, params): Promise<SalesReturnRow[]> {
        return listAllRows<SalesReturnRow>('salesReturns.list', () => {
          let q = client.from('sales_returns').select('*').eq('company_id', company_id);
          if (params?.status)    q = q.eq('status', params.status);
          if (params?.date_from) q = q.gte('date', params.date_from);
          if (params?.date_to)   q = q.lte('date', params.date_to);
          return q.order('date', { ascending: false });
        });
      },
      async getById(id): Promise<SalesReturnRow | null> {
        const { data, error } = await client.from('sales_returns').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'salesReturns.getById');
        return data as SalesReturnRow;
      },
      async getItems(sales_return_id): Promise<SalesReturnItemRow[]> {
        const { data, error } = await client.from('sales_return_items').select('*')
          .eq('sales_return_id', sales_return_id);
        assertNoError(error, 'salesReturns.getItems');
        return (data ?? []) as SalesReturnItemRow[];
      },
      async create(row: SalesReturnInsert, items: SalesReturnItemInsert[]): Promise<SalesReturnRow> {
        const { data: sr, error: hErr } = await client.from('sales_returns')
          .insert(row as Database['public']['Tables']['sales_returns']['Insert'])
          .select().single();
        assertNoError(hErr, 'salesReturns.create header');
        const itemsWithId = items.map(it => ({ ...it, sales_return_id: sr!.id }));
        // R2b — invoice_item_id is a phase-72 column; the generated database.ts
        // predates it, and supabase-js RejectExcessProperties refuses unknown
        // keys. Same cast pattern used for the other post-generation columns.
        const { error: iErr } = await client.from('sales_return_items')
          .insert(itemsWithId as Database['public']['Tables']['sales_return_items']['Insert'][]);
        assertNoError(iErr, 'salesReturns.create items');
        return sr as SalesReturnRow;
      },
      // R5 — edit a saved draft in place. The editor had only create(), so
      // re-saving a draft minted a second return_number and orphaned the
      // first row at its old values. return_number is deliberately NOT part
      // of the update: the document keeps the identity it was saved with.
      async update(id, row: SalesReturnUpdate, items: SalesReturnItemInsert[]): Promise<void> {
        const { data: cur, error: sErr } = await client.from('sales_returns')
          .select('status').eq('id', id).single();
        assertNoError(sErr, 'salesReturns.update status');
        if ((cur as { status?: string } | null)?.status !== 'draft') {
          throw new Error('Only draft sales returns can be edited. Re-open a confirmed return first.');
        }
        // The status filter repeats the check inside the write itself, so a
        // return confirmed between the read and the update is not overwritten.
        const { error: hErr } = await client.from('sales_returns')
          .update(row as Database['public']['Tables']['sales_returns']['Update'])
          .eq('id', id).eq('status', 'draft');
        assertNoError(hErr, 'salesReturns.update header');
        const { error: dErr } = await client.from('sales_return_items')
          .delete().eq('sales_return_id', id);
        assertNoError(dErr, 'salesReturns.update clear items');
        const itemsWithId = items.map(it => ({ ...it, sales_return_id: id }));
        const { error: iErr } = await client.from('sales_return_items')
          .insert(itemsWithId as Database['public']['Tables']['sales_return_items']['Insert'][]);
        assertNoError(iErr, 'salesReturns.update items');
      },
      async confirm(id) {
        const { data, error } = await rpcAny('confirm_sales_return', { p_sales_return_id: id });
        assertNoError(error as Error | null, 'salesReturns.confirm');
        return data as { credit_note_id: string; credit_note_number: string };
      },
      async void(id, reason) {
        const { error } = await rpcAny('void_sales_return', { p_sales_return_id: id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'salesReturns.void');
      },
      async reopen(id) {
        const { error } = await rpcAny('reopen_sales_return', { p_sales_return_id: id });
        assertNoError(error as Error | null, 'salesReturns.reopen');
      },
      async deleteDraft(id): Promise<void> {
        // Drafts only — a draft return has never produced a credit note, so a
        // hard delete posts nothing and reverses nothing. Guard on status so a
        // confirmed return can never be wiped: that one has a credit note
        // behind it and must go through void_sales_return, which reverses the
        // GL and the restock at the voucher date.
        const { data: row, error: fErr } = await client
          .from('sales_returns').select('status').eq('id', id).single();
        assertNoError(fErr, 'salesReturns.deleteDraft fetch');
        if ((row as { status?: string } | null)?.status !== 'draft') {
          throw new Error('Only draft returns can be deleted. Void a confirmed return instead.');
        }
        const { error: itErr } = await client
          .from('sales_return_items').delete().eq('sales_return_id', id);
        assertNoError(itErr, 'salesReturns.deleteDraft items');
        const { error } = await client
          .from('sales_returns').delete().eq('id', id).eq('status', 'draft');
        assertNoError(error, 'salesReturns.deleteDraft');
      },
      // R2a — what is still returnable on each line of an invoice. Reads the
      // view rather than recomputing, so the UI and the confirm-time guard can
      // never disagree about what is left.
      async getReturnableLines(invoice_id: string): Promise<import('./adapter').ReturnableLine[]> {
        const { data, error } = await (client.from('v_invoice_line_returnable' as any) as any)
          .select('*').eq('invoice_id', invoice_id);
        assertNoError(error as Error | null, 'salesReturns.getReturnableLines');
        return (data ?? []) as import('./adapter').ReturnableLine[];
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id,
          p_prefix: 'SR',
        });
        assertNoError(error, 'salesReturns.getNextNumber');
        return data as string;
      },
    },

    // ── Phase 9: Debit Notes ──────────────────────────────────────────────────
    // ── R3 — Purchase Returns ───────────────────────────────────────────────
    // purchase_returns is a phase-75 table, so it is absent from the generated
    // types; `as any` on the builder is the same pattern used for every other
    // post-generation table here.
    purchaseReturns: {
      async deleteDraft(id): Promise<void> {
        // Mirror of the sales side. Drafts only: a draft purchase return has
        // never produced a debit note, so nothing was posted and nothing needs
        // reversing. A confirmed one must go through void_purchase_return,
        // which unwinds the debit note and the stock movement.
        const { data: row, error: fErr } = await (client.from('purchase_returns' as any) as any)
          .select('status').eq('id', id).single();
        assertNoError(fErr as Error | null, 'purchaseReturns.deleteDraft fetch');
        if ((row as { status?: string } | null)?.status !== 'draft') {
          throw new Error('Only draft returns can be deleted. Void a confirmed return instead.');
        }
        const { error: itErr } = await (client.from('purchase_return_items' as any) as any)
          .delete().eq('purchase_return_id', id);
        assertNoError(itErr as Error | null, 'purchaseReturns.deleteDraft items');
        const { error } = await (client.from('purchase_returns' as any) as any)
          .delete().eq('id', id).eq('status', 'draft');
        assertNoError(error as Error | null, 'purchaseReturns.deleteDraft');
      },
      async list(company_id): Promise<import('./adapter').PurchaseReturnRow[]> {
        const { data, error } = await (client.from('purchase_returns' as any) as any)
          .select('*').eq('company_id', company_id).order('date', { ascending: false });
        assertNoError(error as Error | null, 'purchaseReturns.list');
        return (data ?? []) as import('./adapter').PurchaseReturnRow[];
      },
      async getById(id): Promise<import('./adapter').PurchaseReturnRow | null> {
        const { data, error } = await (client.from('purchase_returns' as any) as any)
          .select('*').eq('id', id).single();
        if ((error as { code?: string } | null)?.code === 'PGRST116') return null;
        assertNoError(error as Error | null, 'purchaseReturns.getById');
        return data as import('./adapter').PurchaseReturnRow;
      },
      async getItems(purchase_return_id): Promise<import('./adapter').PurchaseReturnItemRow[]> {
        const { data, error } = await (client.from('purchase_return_items' as any) as any)
          .select('*').eq('purchase_return_id', purchase_return_id).order('created_at');
        assertNoError(error as Error | null, 'purchaseReturns.getItems');
        return (data ?? []) as import('./adapter').PurchaseReturnItemRow[];
      },
      async create(row, items): Promise<import('./adapter').PurchaseReturnRow> {
        const { data: pr, error: hErr } = await (client.from('purchase_returns' as any) as any)
          .insert(row).select().single();
        assertNoError(hErr as Error | null, 'purchaseReturns.create header');
        const withId = items.map(it => ({ ...it, purchase_return_id: (pr as { id: string }).id }));
        const { error: iErr } = await (client.from('purchase_return_items' as any) as any).insert(withId);
        assertNoError(iErr as Error | null, 'purchaseReturns.create items');
        return pr as import('./adapter').PurchaseReturnRow;
      },
      async confirm(id): Promise<{ debit_note_id: string; debit_note_number: string }> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('confirm_purchase_return', { p_purchase_return_id: id });
        assertNoError(error as Error | null, 'purchaseReturns.confirm');
        return data as { debit_note_id: string; debit_note_number: string };
      },
      async void(id, reason): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
          ('void_purchase_return', { p_purchase_return_id: id, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'purchaseReturns.void');
      },
      async reopen(id): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>)
          ('reopen_purchase_return', { p_purchase_return_id: id });
        assertNoError(error as Error | null, 'purchaseReturns.reopen');
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id, p_prefix: 'PR',
        });
        assertNoError(error, 'purchaseReturns.getNextNumber');
        return data as string;
      },
    },

    debitNotes: {
      // R2c — what is still returnable on each line of a vendor bill. Reads the
      // same view confirm_debit_note checks, so screen and server agree.
      async getReturnableBillLines(bill_id: string): Promise<import('./adapter').ReturnableBillLine[]> {
        const { data, error } = await (client.from('v_bill_line_returnable' as any) as any)
          .select('*').eq('bill_id', bill_id);
        assertNoError(error as Error | null, 'debitNotes.getReturnableBillLines');
        return (data ?? []) as import('./adapter').ReturnableBillLine[];
      },
      async list(company_id, params): Promise<DebitNoteRow[]> {
        return listAllRows<DebitNoteRow>('debitNotes.list', () => {
          let q = client.from('debit_notes').select('*').eq('company_id', company_id);
          if (params?.status)      q = q.eq('status', params.status);
          if (params?.supplier_id) q = q.eq('supplier_id', params.supplier_id);
          if (params?.date_from)   q = q.gte('date', params.date_from);
          if (params?.date_to)     q = q.lte('date', params.date_to);
          return q.order('date', { ascending: false });
        });
      },
      async getById(id): Promise<DebitNoteRow | null> {
        const { data, error } = await client.from('debit_notes').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'debitNotes.getById');
        return data as DebitNoteRow;
      },
      async getItems(debit_note_id): Promise<DebitNoteItemRow[]> {
        const { data, error } = await client.from('debit_note_items').select('*')
          .eq('debit_note_id', debit_note_id).order('sort_order');
        assertNoError(error, 'debitNotes.getItems');
        return (data ?? []) as DebitNoteItemRow[];
      },
      async create(row: DebitNoteInsert, items: DebitNoteItemInsert[]): Promise<DebitNoteRow> {
        const { data: dn, error: hErr } = await client.from('debit_notes').insert(row).select().single();
        assertNoError(hErr, 'debitNotes.create header');
        const itemsWithId = items.map((it, i) => ({ ...it, debit_note_id: dn!.id, sort_order: i }));
        // R2c — vendor_bill_item_id is a phase-72 column; the generated
        // database.ts predates it and RejectExcessProperties refuses unknown
        // keys. Same cast pattern as the other post-generation columns.
        const { error: iErr } = await client.from('debit_note_items')
          .insert(itemsWithId as Database['public']['Tables']['debit_note_items']['Insert'][]);
        assertNoError(iErr, 'debitNotes.create items');
        return dn as DebitNoteRow;
      },
      async update(id, row: DebitNoteUpdate, items: DebitNoteItemInsert[]): Promise<void> {
        const { error: hErr } = await client.from('debit_notes').update(row).eq('id', id);
        assertNoError(hErr, 'debitNotes.update header');
        // A refused delete must stop here: inserting anyway would double the lines.
        const { error: dErr } = await client.from('debit_note_items').delete().eq('debit_note_id', id);
        assertNoError(dErr, 'debitNotes.update delete items');
        const itemsWithId = items.map((it, i) => ({ ...it, debit_note_id: id, sort_order: i }));
        // R2c — vendor_bill_item_id is a phase-72 column; the generated
        // database.ts predates it and RejectExcessProperties refuses unknown
        // keys. Same cast pattern as the other post-generation columns.
        const { error: iErr } = await client.from('debit_note_items')
          .insert(itemsWithId as Database['public']['Tables']['debit_note_items']['Insert'][]);
        assertNoError(iErr, 'debitNotes.update items');
      },
      async confirm(id): Promise<DebitNoteConfirmResult> {
        const { data, error } = await client.rpc('confirm_debit_note', { p_debit_note_id: id });
        assertNoError(error, 'debitNotes.confirm');
        return data as unknown as DebitNoteConfirmResult;
      },
      async reopen(id) {
        const { error } = await rpcAny('reopen_debit_note', { p_debit_note_id: id });
        assertNoError(error as Error | null, 'debitNotes.reopen');
      },
      async void(id, reason?): Promise<void> {
        const { error } = await client.rpc('void_debit_note', {
          p_debit_note_id: id,
          p_reason: reason ?? undefined,
        });
        assertNoError(error, 'debitNotes.void');
      },
      async getNextNumber(company_id): Promise<string> {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id,
          p_prefix: 'DN',
        });
        assertNoError(error, 'debitNotes.getNextNumber');
        return data as string;
      },
    },

    // ── Phase 10: System Health ───────────────────────────────────────────────
    systemHealth: {
      async check(company_id, as_of_date): Promise<InvariantResult[]> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('verify_invariants', {
            p_company_id: company_id,
            p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
          });
        assertNoError(error as Error | null, 'systemHealth.check');
        return (data as InvariantResult[]) ?? [];
      },
      async findMalformedJEs(company_id, as_of_date): Promise<import('./adapter').MalformedJE[]> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('find_malformed_jes', {
            p_company_id: company_id,
            p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
          });
        assertNoError(error as Error | null, 'systemHealth.findMalformedJEs');
        return (data as import('./adapter').MalformedJE[]) ?? [];
      },
      async repairVendorBillJE(je_id): Promise<import('./adapter').RepairResult> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('repair_vendor_bill_je', { p_je_id: je_id });
        assertNoError(error as Error | null, 'systemHealth.repairVendorBillJE');
        return data as import('./adapter').RepairResult;
      },
      async findArMismatches(company_id, as_of_date): Promise<import('./adapter').ArMismatch[]> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('find_ar_mismatches', {
            p_company_id: company_id,
            p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
          });
        assertNoError(error as Error | null, 'systemHealth.findArMismatches');
        return (data as import('./adapter').ArMismatch[]) ?? [];
      },
      async findStockMismatches(company_id, as_of_date): Promise<import('./adapter').StockMismatch[]> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('find_stock_mismatches', {
            p_company_id: company_id,
            p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
          });
        assertNoError(error as Error | null, 'systemHealth.findStockMismatches');
        return (data as import('./adapter').StockMismatch[]) ?? [];
      },

      // ── AC-V2c — deferred-COGS repairs ────────────────────────────────────
      // Both RPCs resolve the tenant from auth.uid(), so they only work inside
      // a signed-in session — which is exactly why they need a UI rather than
      // a SQL-editor command. Neither takes a company_id: passing one would
      // reopen the cross-tenant hole phase65 just closed.
      async repairCogsSubledger(dry_run): Promise<import('./adapter').SubledgerRepairResult> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('repair_flushed_cogs_subledger', { p_dry_run: dry_run });
        assertNoError(error as Error | null, 'systemHealth.repairCogsSubledger');
        return data as import('./adapter').SubledgerRepairResult;
      },
      async repairStrandedDeferredCogs(dry_run): Promise<import('./adapter').DeferredCogsRepairResult> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('flush_stranded_deferred_cogs', { p_dry_run: dry_run });
        assertNoError(error as Error | null, 'systemHealth.repairStrandedDeferredCogs');
        return data as import('./adapter').DeferredCogsRepairResult;
      },
    },

    // ── Phase 12.12: Bank Reconciliation ──────────────────────────────────────
    bankReconciliations: {
      async list(company_id, bank_account_id): Promise<import('./adapter').BankReconciliationRow[]> {
        // Use raw client cast since bank_reconciliations isn't in the
        // generated types yet (added in Phase 12.12 migration).
        const c = client as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              eq: (k: string, v: unknown) => {
                eq: (k: string, v: unknown) => { order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }> };
                order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }>;
              };
            };
          };
        };
        const base = c.from('bank_reconciliations').select('*').eq('company_id', company_id);
        const q = bank_account_id ? base.eq('bank_account_id', bank_account_id) : base;
        const { data, error } = await q.order('statement_end_date', { ascending: false });
        assertNoError(error as Error | null, 'bankReconciliations.list');
        return (data as import('./adapter').BankReconciliationRow[]) ?? [];
      },

      async getById(id): Promise<import('./adapter').BankReconciliationRow | null> {
        const { data, error } = await (client.from as unknown as (t: string) => { select: (c: string) => { eq: (col: string, val: unknown) => { single: () => Promise<{ data: unknown; error: { code?: string } | null }> } } })('bank_reconciliations')
          .select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error as Error | null, 'bankReconciliations.getById');
        return data as import('./adapter').BankReconciliationRow;
      },

      async listGlLines(company_id, bank_account_id, up_to_date, opts): Promise<import('./adapter').ReconGlLine[]> {
        // Read general_ledger joined to journal_entries for je_number +
        // source_type, filtered to the bank account's COA, dated <=
        // statement end. By default we exclude lines reconciled under
        // OTHER recons; lines reconciled under THIS recon (if editing)
        // are included so the user sees their existing matches.
        // The bank-account-to-COA lookup is done with a sub-select.
        const includeAll = opts?.include_all_reconciled === true;
        const reconId    = opts?.reconciliation_id ?? null;

        // Step 1: get bank's COA id.
        const { data: ba, error: baErr } = await (client.from as unknown as (t: string) => { select: (c: string) => { eq: (col: string, val: unknown) => { single: () => Promise<{ data: unknown; error: unknown }> } } })('bank_accounts')
          .select('coa_account_id').eq('id', bank_account_id).single();
        assertNoError(baErr as Error | null, 'bankReconciliations.listGlLines/bank lookup');
        const coa = (ba as { coa_account_id: string } | null)?.coa_account_id;
        if (!coa) throw new Error('Bank account has no GL account mapped');

        // Step 2: pull GL lines on that COA up to the statement date.
        const filters: Record<string, unknown> = {
          company_id,
          account_id: coa,
        };
        // We can't easily express "lte date" + optional "reconciliation_id IS NULL OR = X"
        // through the typed client. Use the raw any-cast pattern (same as other
        // dynamic queries elsewhere in this adapter).
        const rawClient = client as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              match: (m: Record<string, unknown>) => {
                lte: (col: string, val: string) => {
                  order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }>;
                };
              };
            };
          };
        };
        // Phase 12.53 — DO NOT select `source_type` at the top level here.
        // That column lives on `journal_entries`, NOT on `general_ledger`,
        // so PostgREST 400's the entire query and the user sees no rows
        // (the "cannot find the data" symptom on the Bank Reconciliation
        // page). The nested `journal_entries(...source_type, source_id)`
        // is the correct source; the mapper below already prefers it.
        const { data, error } = await rawClient
          .from('general_ledger')
          .select(`
            id, date, debit, credit, description,
            related_doc_type, related_doc_id, reconciliation_id,
            journal_entries:journal_entry_id ( entry_number, source_type, source_id )
          `)
          .match(filters)
          .lte('date', up_to_date)
          .order('date', { ascending: true });
        assertNoError(error as Error | null, 'bankReconciliations.listGlLines/gl select');

        const rows = (data ?? []) as Array<{
          id: string; date: string; debit: number; credit: number;
          description: string | null;
          related_doc_type: string | null;
          related_doc_id: string | null;
          reconciliation_id: string | null;
          journal_entries: { entry_number: string; source_type: string; source_id: string | null } | null;
        }>;

        // Who / reference / note of each source document (doc-details).
        const reconDocs = await loadDocInfo(client as unknown as SupabaseClient, rows.map(r => ({
          type: r.related_doc_type || r.journal_entries?.source_type || '',
          id: r.related_doc_id || r.journal_entries?.source_id || '',
        })));

        return rows
          .filter(r => {
            if (includeAll) return true;
            if (r.reconciliation_id === null) return true;
            if (reconId && r.reconciliation_id === reconId) return true;
            return false;
          })
          .map(r => ({
            id:                 r.id,
            date:               r.date,
            je_number:          r.journal_entries?.entry_number ?? '',
            // source_type / source_id come from the nested journal_entries
            // join only (they don't exist on general_ledger).
            source_type:        r.journal_entries?.source_type ?? '',
            source_id:          r.journal_entries?.source_id ?? null,
            related_doc_type:   r.related_doc_type,
            related_doc_id:     r.related_doc_id,
            description:        r.description,
            details:            docDetailsText(reconDocs.get(docKey(
              r.related_doc_type || r.journal_entries?.source_type || '',
              r.related_doc_id || r.journal_entries?.source_id || '')), Number(r.debit) > 0 ? 'debit' : 'credit'),
            debit:              Number(r.debit),
            credit:             Number(r.credit),
            reconciliation_id:  r.reconciliation_id,
          }));
      },

      async save(input): Promise<import('./adapter').BankReconciliationRow> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('save_bank_reconciliation', {
            p_company_id:                input.company_id,
            p_bank_account_id:           input.bank_account_id,
            p_statement_end_date:        input.statement_end_date,
            p_statement_closing_balance: input.statement_closing_balance,
            p_gl_line_ids:               input.gl_line_ids,
            p_notes:                     input.notes ?? null,
            p_lock:                      input.lock ?? false,
          });
        assertNoError(error as Error | null, 'bankReconciliations.save');
        return data as import('./adapter').BankReconciliationRow;
      },

      async delete(id): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('delete_bank_reconciliation', { p_id: id });
        assertNoError(error as Error | null, 'bankReconciliations.delete');
      },

      async listReconciledPaymentIds(company_id): Promise<string[]> {
        // Pulls the set of payment IDs that have at least one
        // general_ledger line stamped with a reconciliation_id.
        // related_doc_type='payment' covers BOTH customer (inbound)
        // and vendor (outbound) payments since they share the
        // payments table and the confirm_* RPCs both write
        // related_doc_type='payment' on the bank-account GL line.
        const c = client as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              eq: (k: string, v: unknown) => {
                eq: (k: string, v: unknown) => {
                  not: (k: string, op: string, v: unknown) => Promise<{ data: unknown; error: unknown }>;
                };
              };
            };
          };
        };
        const { data, error } = await c
          .from('general_ledger')
          .select('related_doc_id')
          .eq('company_id', company_id)
          .eq('related_doc_type', 'payment')
          .not('reconciliation_id', 'is', null);
        assertNoError(error as Error | null, 'bankReconciliations.listReconciledPaymentIds');
        const ids = ((data ?? []) as Array<{ related_doc_id: string | null }>)
          .map(r => r.related_doc_id)
          .filter((id): id is string => !!id);
        return Array.from(new Set(ids));
      },
    },

    // ── Phase 12.13: Admin / destructive operations ───────────────────────
    admin: {
      async resetCompanyData(company_id, confirmation): Promise<import('./adapter').ResetCompanyDataResult> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
          ('reset_company_data', {
            company_id:   company_id,
            confirmation: confirmation,
          });
        assertNoError(error as Error | null, 'admin.resetCompanyData');
        return data as import('./adapter').ResetCompanyDataResult;
      },
      // Phase 20 — platform-owner (cross-tenant) metrics.
      async isPlatformAdmin(): Promise<boolean> {
        const { data, error } = await (client.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('is_platform_admin');
        if (error) return false;   // fail closed
        return data === true;
      },
      async getDashboard(): Promise<import('./adapter').AdminDashboard> {
        const { data, error } = await (client.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('get_admin_dashboard');
        assertNoError(error as Error | null, 'admin.getDashboard');
        return data as import('./adapter').AdminDashboard;
      },
      // phase141 — owner-only insights.
      async overview(days) {
        const { data, error } = await rpcAny('admin_overview', { p_days: days });
        assertNoError(error as Error | null, 'admin.overview');
        return data as import('./adapter').AdminOverview;
      },
      async listUsers(p) {
        const { data, error } = await rpcAny('admin_list_users', {
          p_search: p.search || null, p_filter: p.filter ?? 'all', p_limit: p.limit ?? 50, p_offset: p.offset ?? 0 });
        assertNoError(error as Error | null, 'admin.listUsers');
        return data as import('./adapter').AdminPage<import('./adapter').AdminUserRow>;
      },
      async listCompanies(p) {
        const { data, error } = await rpcAny('admin_list_companies', {
          p_search: p.search || null, p_filter: p.filter ?? 'all', p_country: p.country ?? null,
          p_limit: p.limit ?? 50, p_offset: p.offset ?? 0 });
        assertNoError(error as Error | null, 'admin.listCompanies');
        return data as import('./adapter').AdminPage<import('./adapter').AdminCompanyRow>;
      },
      async companyDetail(id) {
        const { data, error } = await rpcAny('admin_company_detail', { p_company: id });
        assertNoError(error as Error | null, 'admin.companyDetail');
        return (data ?? null) as import('./adapter').AdminCompanyDetail | null;
      },
      async recentSignups(since) {
        const { data, error } = await rpcAny('admin_recent_signups', { p_since: since });
        if (error) return [];   // not an owner, or not applied yet: no alerts
        return (data ?? []) as import('./adapter').AdminSignup[];
      },
      // phase142 — Control Center.
      async overviewRange(from, to) {
        const { data, error } = await rpcAny('admin_overview_range', { p_from: from, p_to: to });
        assertNoError(error as Error | null, 'admin.overviewRange');
        return data as import('./adapter').AdminOverviewRange;
      },
      async businesses(q) {
        const { data, error } = await rpcAny('admin_businesses', {
          p_search: q.search || null, p_filter: q.filter ?? 'all', p_country: q.country ?? null,
          p_activities: q.activities && q.activities.length ? q.activities : null,
          p_from: q.from || null, p_to: q.to || null, p_sort: q.sort ?? 'created_at', p_dir: q.dir ?? 'desc',
          p_limit: q.limit ?? 50, p_offset: q.offset ?? 0 });
        assertNoError(error as Error | null, 'admin.businesses');
        return data as import('./adapter').AdminBusinessesPage;
      },
      async businessDetail(id) {
        const { data, error } = await rpcAny('admin_business_detail', { p_company: id });
        assertNoError(error as Error | null, 'admin.businessDetail');
        return (data ?? null) as import('./adapter').AdminBusinessDetail | null;
      },
      async companyAccess(id) {
        const { data, error } = await rpcAny('platform_company_access', { p_company: id });
        // Before phase151 is applied the panel simply hides.
        if (error) return null;
        return (data ?? null) as import('./adapter').CompanyAccess | null;
      },
      async extendFreePeriod(id, until, reason) {
        const { data, error } = await rpcAny('platform_extend_free_period', { p_company: id, p_until: until, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'admin.extendFreePeriod');
        return data as import('./adapter').CompanyAccess;
      },
      async setBillingExempt(id, exempt, reason) {
        const { data, error } = await rpcAny('platform_set_billing_exempt', { p_company: id, p_exempt: exempt, p_reason: reason ?? null });
        assertNoError(error as Error | null, 'admin.setBillingExempt');
        return data as import('./adapter').CompanyAccess;
      },
    },

    // ── Phase 12.16: Salespeople master ───────────────────────────────────
    salespeople: {
      async list(company_id, opts) {
        const c = client as unknown as {
          from: (t: string) => {
            select: (cols: string) => {
              eq: (k: string, v: unknown) => {
                eq: (k: string, v: unknown) => { order: (col: string) => Promise<{ data: unknown; error: unknown }> };
                order: (col: string) => Promise<{ data: unknown; error: unknown }>;
              };
            };
          };
        };
        const base = c.from('salespeople').select('*').eq('company_id', company_id);
        const q = opts?.include_inactive ? base : base.eq('is_active', true);
        const { data, error } = await q.order('name');
        assertNoError(error as Error | null, 'salespeople.list');
        return (data as import('./adapter').SalespersonRow[]) ?? [];
      },
      async getById(id) {
        const { data, error } = await (client.from as unknown as (t: string) => { select: (c: string) => { eq: (k: string, v: unknown) => { single: () => Promise<{ data: unknown; error: { code?: string } | null }> } } })('salespeople')
          .select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error as Error | null, 'salespeople.getById');
        return data as import('./adapter').SalespersonRow;
      },
      async create(row) {
        const { data, error } = await (client.from as unknown as (t: string) => { insert: (r: unknown) => { select: () => { single: () => Promise<{ data: unknown; error: unknown }> } } })('salespeople')
          .insert(row).select().single();
        assertNoError(error as Error | null, 'salespeople.create');
        return data as import('./adapter').SalespersonRow;
      },
      async update(id, row) {
        const { error } = await (client.from as unknown as (t: string) => { update: (r: unknown) => { eq: (k: string, v: unknown) => Promise<{ error: unknown }> } })('salespeople')
          .update(row).eq('id', id);
        assertNoError(error as Error | null, 'salespeople.update');
      },
      async deactivate(id) {
        const { error } = await (client.from as unknown as (t: string) => { update: (r: unknown) => { eq: (k: string, v: unknown) => Promise<{ error: unknown }> } })('salespeople')
          .update({ is_active: false }).eq('id', id);
        assertNoError(error as Error | null, 'salespeople.deactivate');
      },
      async activate(id) {
        const { error } = await (client.from as unknown as (t: string) => { update: (r: unknown) => { eq: (k: string, v: unknown) => Promise<{ error: unknown }> } })('salespeople')
          .update({ is_active: true }).eq('id', id);
        assertNoError(error as Error | null, 'salespeople.activate');
      },
    },

    // ── Phase 14.09 / 14.09b: Opening Balances ─────────────────────────────
    openingBalances: {
      async post(input) {
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('post_opening_balance', {
          p_type:       input.type,
          p_contact_id: input.contact_id,
          p_doc_number: input.doc_number,
          p_date:       input.date,
          p_due_date:   input.due_date ?? null,
          p_amount:     input.amount,
          p_currency:   input.currency ?? 'AED',
          p_notes:      input.notes ?? null,
        });
        assertNoError(error as Error | null, 'openingBalances.post');
        return data as unknown as import('./adapter').OpeningBalanceResult;
      },
      async postGl(input) {
        // Phase 14.09b — direct GL opening; Dr/Cr any CoA account.
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('post_gl_opening_balance', {
          p_account_id: input.account_id,
          p_direction:  input.direction,
          p_amount:     input.amount,
          p_date:       input.date,
          p_notes:      input.notes ?? null,
        });
        assertNoError(error as Error | null, 'openingBalances.postGl');
        return data as unknown as import('./adapter').GLOpeningBalanceResult;
      },
      async postBank(input) {
        // Phase 14.09c — bank-specific opening; resolves to bank's CoA +
        // updates bank_accounts.opening_balance for the recon report.
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('post_bank_opening_balance', {
          p_bank_account_id: input.bank_account_id,
          p_direction:       input.direction,
          p_amount:          input.amount,
          p_date:            input.date,
          p_notes:           input.notes ?? null,
        });
        assertNoError(error as Error | null, 'openingBalances.postBank');
        return data as unknown as import('./adapter').BankOpeningBalanceResult;
      },
      async void(doc_id, doc_type, reason) {
        // Phase 14.09c — reverse the opening JE + mark source doc void.
        const { error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('void_opening_balance', {
          p_doc_id:   doc_id,
          p_doc_type: doc_type,
          p_reason:   reason ?? null,
        });
        assertNoError(error as Error | null, 'openingBalances.void');
      },
      async edit(input) {
        // Phase 14.14n — atomic void + re-post under a single Postgres
        // transaction. Strips `kind` from the payload (it's a discriminant
        // for the frontend only; the RPC takes it as a separate parameter).
        const { kind, ...rest } = input.payload;
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('edit_opening_balance', {
          p_doc_id:        input.doc_id,
          p_void_doc_type: input.void_doc_type,
          p_kind:          kind,
          p_payload:       rest,
        });
        assertNoError(error as Error | null, 'openingBalances.edit');
        return data as import('./adapter').EditOpeningBalanceResult;
      },
      async get3010Balance(company_id) {
        const { data, error } = await (
          client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
        )('opening_balance_3010', { p_company_id: company_id });
        assertNoError(error as Error | null, 'openingBalances.get3010Balance');
        return Number(data ?? 0);
      },
      async getBankOpeningJE(bank_account_id) {
        // Phase 14.14p — targeted lookup by source_id so the bank-accounts
        // edit form can distinguish edit() vs postBank() without a full
        // listPosted() round-trip (avoids race conditions on slow connections).
        //
        // Two-step query: JE header first, then GL lines separately.
        // CRITICAL: must call client.from() as a method on `client` so `this`
        // stays bound. Extracting to a variable (const f = client.from; f(...))
        // detaches `this` and supabase-js throws "reading 'rest'".

        // Step 1: find the active (non-voided, non-reversal) opening JE for this bank account.
        // BOTH conditions required — matches the invariant in post_bank_opening_balance (14.14r):
        //   reversed_by_id IS NULL  → JE has NOT been voided
        //   reversal_of_id  IS NULL → JE IS NOT itself a void/reversal entry
        // reverse_journal_entry() copies source_type + source_id onto the void JE, so without
        // the second filter .maybeSingle() can see both the void entry and the active repost
        // and throw "multiple rows returned" → TanStack catches → existingBankOb=undefined → "Post" shown.
        const { data: jeData, error: jeError } = await (client.from('journal_entries') as any)
          .select('id, entry_number, date')
          .eq('source_type', 'opening_bank')
          .eq('source_id', bank_account_id)
          .is('reversed_by_id', null)
          .is('reversal_of_id', null)
          .maybeSingle();
        assertNoError(jeError as Error | null, 'openingBalances.getBankOpeningJE/je');
        if (!jeData) return null;

        const je = jeData as { id: string; entry_number: string; date: string };

        // Step 2: fetch the GL lines for that JE separately
        const { data: glData, error: glError } = await (client.from('general_ledger') as any)
          .select('account_code, debit, credit')
          .eq('journal_entry_id', je.id);
        assertNoError(glError as Error | null, 'openingBalances.getBankOpeningJE/lines');

        const lines = (glData ?? []) as Array<{ account_code: string; debit: number; credit: number }>;
        // The non-3010 line is the bank-account side (debit for positive OB).
        const target = lines.find((l) => l.account_code !== '3010');
        if (!target) return null;
        const isDebit = Number(target.debit ?? 0) > 0;
        const amount  = isDebit ? Number(target.debit) : Number(target.credit);
        return { doc_id: je.id, doc_number: je.entry_number, date: je.date, amount };
      },

      async listPosted(company_id) {
        // Union the three sources (opening invoices, opening bills, opening
        // payments) and enrich with the contact name. Each table carries
        // is_opening so the filter is cheap thanks to the partial indexes
        // from the 14.09 migration.
        // CRITICAL: call client.from() as a method (not detached to a variable)
        // so `this` stays bound inside supabase-js. Extracting to a local
        // const loses the binding and causes "Cannot read properties of undefined
        // (reading 'rest')" — see getDashboardCards comment for full explanation.
        const [invR, billR, payR] = await Promise.all([
          (client.from('invoices') as any)
            .select('id, invoice_number, contact_id, contacts:contact_id (name), date, due_date, total_amount, currency, status, created_at, is_opening')
            .eq('company_id', company_id).eq('is_opening', true),
          (client.from('vendor_bills') as any)
            .select('id, bill_number, supplier_id, contacts:supplier_id (name), date, due_date, total_amount, currency, status, created_at, is_opening')
            .eq('company_id', company_id).eq('is_opening', true),
          (client.from('payments') as any)
            .select('id, payment_number, contact_id, contacts:contact_id (name), date, amount, currency, status, created_at, type, is_opening')
            .eq('company_id', company_id).eq('is_opening', true),
        ]);
        assertNoError(invR.error  as Error | null, 'openingBalances.listPosted/invoices');
        assertNoError(billR.error as Error | null, 'openingBalances.listPosted/bills');
        assertNoError(payR.error  as Error | null, 'openingBalances.listPosted/payments');

        type RawInv  = { id: string; invoice_number: string; contact_id: string;
                         contacts?: { name: string } | null; date: string; due_date: string | null;
                         total_amount: number; currency: string; status: string; created_at: string };
        type RawBill = { id: string; bill_number: string; supplier_id: string;
                         contacts?: { name: string } | null; date: string; due_date: string | null;
                         total_amount: number; currency: string; status: string; created_at: string };
        type RawPay  = { id: string; payment_number: string; contact_id: string;
                         contacts?: { name: string } | null; date: string; amount: number;
                         currency: string; status: string; created_at: string; type: 'inbound' | 'outbound' };
        const out: import('./adapter').OpeningBalanceListed[] = [];
        // Phase 14.09c — listPosted now hides voided rows from the
        // wizard by default (status === 'void' means the operator has
        // already reversed it).
        for (const r of (invR.data as RawInv[] ?? [])) {
          if (r.status === 'void') continue;
          out.push({
            type: 'ar_owed', doc_id: r.id, void_doc_type: 'invoice',
            doc_number: r.invoice_number,
            contact_id: r.contact_id, contact_name: r.contacts?.name ?? '—',
            date: r.date, due_date: r.due_date,
            amount: Number(r.total_amount), currency: r.currency,
            outstanding: Number(r.total_amount),
            status: r.status, posted_at: r.created_at,
          });
        }
        for (const r of (billR.data as RawBill[] ?? [])) {
          if (r.status === 'void') continue;
          out.push({
            type: 'ap_owed', doc_id: r.id, void_doc_type: 'vendor_bill',
            doc_number: r.bill_number,
            contact_id: r.supplier_id, contact_name: r.contacts?.name ?? '—',
            date: r.date, due_date: r.due_date,
            amount: Number(r.total_amount), currency: r.currency,
            outstanding: Number(r.total_amount),
            status: r.status, posted_at: r.created_at,
          });
        }
        for (const r of (payR.data as RawPay[] ?? [])) {
          if (r.status === 'void') continue;
          out.push({
            type: r.type === 'outbound' ? 'vendor_credit' : 'customer_credit',
            doc_id: r.id, void_doc_type: 'payment',
            doc_number: r.payment_number,
            contact_id: r.contact_id, contact_name: r.contacts?.name ?? '—',
            date: r.date, due_date: null,
            amount: Number(r.amount), currency: r.currency,
            outstanding: Number(r.amount),
            status: r.status, posted_at: r.created_at,
          });
        }

        // Phase 14.09b + 14.09c — pure-GL + bank-specific openings.
        // Two-step query: JE headers first, then GL lines separately.
        // Avoids the PostgREST embedded-join syntax `table (cols)` which
        // silently returns null lines. reversed_by_id IS NULL filters voided JEs.
        // CRITICAL: client.from() called as a method (not extracted to a variable)
        // so `this` remains bound — see getDashboardCards comment.
        const jeQR = await (client.from('journal_entries') as any)
          .select('id, entry_number, date, description, source_type, source_id, currency, created_at')
          .eq('company_id', company_id)
          .in('source_type', ['opening_gl', 'opening_bank'])
          .is('reversed_by_id', null)
          .is('reversal_of_id', null);  // exclude void/reversal JEs (they copy source_type+source_id)
        assertNoError(jeQR.error as Error | null, 'openingBalances.listPosted/gl+bank/je');

        type RawOpenJE = {
          id: string; entry_number: string; date: string; description: string;
          source_type: 'opening_gl' | 'opening_bank';
          source_id: string | null; currency: string | null; created_at: string;
        };
        const openingJEs: RawOpenJE[] = jeQR.data ?? [];

        if (openingJEs.length > 0) {
          const jeIds = openingJEs.map((j: RawOpenJE) => j.id);

          // Fetch GL lines for those JE IDs separately (avoids embedded join)
          const glQR = await (client.from('general_ledger') as any)
            .select('journal_entry_id, account_id, account_code, debit, credit')
            .in('journal_entry_id', jeIds);
          assertNoError(glQR.error as Error | null, 'openingBalances.listPosted/gl+bank/lines');

          type RawGLLine = {
            journal_entry_id: string; account_id: string;
            account_code: string; debit: number; credit: number;
          };
          const glByJeId: Record<string, RawGLLine[]> = {};
          for (const gl of (glQR.data ?? []) as RawGLLine[]) {
            if (!glByJeId[gl.journal_entry_id]) glByJeId[gl.journal_entry_id] = [];
            glByJeId[gl.journal_entry_id].push(gl);
          }

          // Bank names for bank-type openings
          const bankIds = openingJEs
            .filter((j: RawOpenJE) => j.source_type === 'opening_bank' && j.source_id)
            .map((j: RawOpenJE) => j.source_id as string);
          const bankNameById: Record<string, string> = {};
          if (bankIds.length > 0) {
            const bankR = await (client.from('bank_accounts') as any).select('id, name').in('id', bankIds);
            for (const b of (bankR.data ?? []) as Array<{ id: string; name: string }>) {
              bankNameById[b.id] = b.name;
            }
          }

          for (const je of openingJEs) {
            const lines = glByJeId[je.id] ?? [];
            const target = lines.find((l: RawGLLine) => l.account_code !== '3010');
            if (!target) continue;
            const isDebit = Number(target.debit ?? 0) > 0;
            const amount  = isDebit ? Number(target.debit) : Number(target.credit);

            if (je.source_type === 'opening_bank') {
              const bankName = je.source_id ? bankNameById[je.source_id] ?? '' : '';
              out.push({
                type: isDebit ? 'bank_debit' : 'bank_credit',
                doc_id: je.id, void_doc_type: 'opening_bank',
                doc_number: je.entry_number,
                contact_id: '', contact_name: '',
                account_code: target.account_code,
                account_name: bankName || target.account_code,
                date: je.date, due_date: null,
                amount, currency: je.currency ?? '',
                outstanding: amount,
                status: 'confirmed',
                posted_at: je.created_at,
              });
            } else {
              // opening_gl
              out.push({
                type: isDebit ? 'gl_debit' : 'gl_credit',
                doc_id: je.id, void_doc_type: 'opening_gl',
                doc_number: je.entry_number,
                contact_id: '', contact_name: '',
                account_code: target.account_code,
                account_name: (je.description ?? '').replace(/^Opening balance — \d+ /, '') || target.account_code,
                date: je.date, due_date: null,
                amount, currency: je.currency ?? '',
                outstanding: amount,
                status: 'confirmed',
                posted_at: je.created_at,
              });
            }
          }
        }

        return out.sort((a, b) => (b.posted_at ?? '').localeCompare(a.posted_at ?? ''));
      },
    },

    // ── Payroll P1 (owner override 2026-06-13) ───────────────────────────
    // phase135 — Terms / Privacy agreement. The server decides what is owed
    // and records acceptance only for the caller and the current versions.
    legal: {
      async status() {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('legal_status');
        if (error) throw new SupabaseDataError(`legal.status: ${error.message}`);
        return data as import('./adapter').LegalStatus;
      },
      async accept(items, opts) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('accept_legal', {
          p_items: items, p_on_behalf_of_company: opts.onBehalfOfCompany,
          p_platform: opts.platform, p_app_version: opts.appVersion ?? null,
        });
        if (error) throw new SupabaseDataError(error.message);
        return data as import('./adapter').LegalStatus;
      },
      async decline(opts) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('decline_legal', { p_platform: opts.platform, p_app_version: opts.appVersion ?? null });
        if (error) throw new SupabaseDataError(error.message);
        return data as import('./adapter').LegalStatus;
      },
    },

    // phase133 — Help & Support. Reads go through RLS (own tickets, or every
    // ticket for an operator); every write is a server function that takes
    // the user and company from the session. Files live in a PRIVATE bucket.
    support: {
      async createTicket(input) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_create_ticket', {
          p_category: input.category, p_subject: input.subject, p_description: input.description,
          p_module: input.module ?? null, p_contact_preference: input.contact_preference ?? 'in_app',
          p_client_request_id: input.client_request_id,
        });
        if (error) throw new SupabaseDataError(error.message);
        return data as { id: string; ticket_number: string; duplicate: boolean };
      },
      async listMyTickets() {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- table not in generated types yet
        const { data, error } = await (client.from as unknown as (t: string) => any)('support_tickets').select('*').order('updated_at', { ascending: false }).limit(200);
        assertNoError(error, 'support.listMyTickets');
        return (data ?? []) as import('./adapter').SupportTicketRow[];
      },
      async getTicket(id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- table not in generated types yet
        const { data, error } = await (client.from as unknown as (t: string) => any)('support_tickets').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'support.getTicket');
        return (data ?? null) as import('./adapter').SupportTicketRow | null;
      },
      async listMessages(ticket_id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- table not in generated types yet
        const { data, error } = await (client.from as unknown as (t: string) => any)('support_messages').select('*').eq('ticket_id', ticket_id).order('created_at').limit(1000);
        assertNoError(error, 'support.listMessages');
        return (data ?? []) as import('./adapter').SupportMessageRow[];
      },
      async listAttachments(ticket_id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- table not in generated types yet
        const { data, error } = await (client.from as unknown as (t: string) => any)('support_attachments').select('*').eq('ticket_id', ticket_id).order('created_at');
        assertNoError(error, 'support.listAttachments');
        return (data ?? []) as import('./adapter').SupportAttachmentRow[];
      },
      async listActivity(ticket_id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- table not in generated types yet
        const { data, error } = await (client.from as unknown as (t: string) => any)('support_activity').select('*').eq('ticket_id', ticket_id).order('created_at');
        assertNoError(error, 'support.listActivity');
        return (data ?? []) as import('./adapter').SupportActivityRow[];
      },
      async addMessage(ticket_id, message) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_add_message', { p_ticket_id: ticket_id, p_message: message });
        if (error) throw new SupabaseDataError(error.message);
        return data as { id: string; status: import('./adapter').SupportStatus };
      },
      async uploadAttachment(ticket_id, message_id, file, mime) {
        const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
        // The server accepts only '<ticket_id>/<uuid>.<ext>': no user-chosen names in paths.
        const path = `${ticket_id}/${crypto.randomUUID()}.${ext}`;
        const up = await client.storage.from('support-attachments').upload(path, file, { contentType: mime, upsert: false });
        if (up.error) throw new SupabaseDataError(`support.upload: ${up.error.message}`);
        const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_register_attachment', {
          p_ticket_id: ticket_id, p_message_id: message_id, p_storage_path: path,
          p_filename: file.name, p_mime_type: mime, p_file_size: file.size,
        });
        if (error) throw new SupabaseDataError(error.message);
      },
      async attachmentUrl(storage_path) {
        const { data, error } = await client.storage.from('support-attachments').createSignedUrl(storage_path, 300);
        if (error || !data?.signedUrl) throw new SupabaseDataError(`support.attachmentUrl: ${error?.message ?? 'no url'}`);
        return data.signedUrl;
      },
      async markRead(ticket_id) {
        const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_mark_read', { p_ticket_id: ticket_id });
        if (error) throw new SupabaseDataError(error.message);
      },
      async unreadCounts() {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_unread_counts');
        if (error) throw new SupabaseDataError(error.message);
        const d = (data ?? {}) as { mine?: number; inbox?: number; is_operator?: boolean };
        return { mine: Number(d.mine ?? 0), inbox: Number(d.inbox ?? 0), is_operator: !!d.is_operator };
      },
      async userSetStatus(ticket_id, action) {
        const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_user_set_status', { p_ticket_id: ticket_id, p_action: action });
        if (error) throw new SupabaseDataError(error.message);
      },
      async inbox(f) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_inbox', {
          p_status: f.status || null, p_category: f.category || null, p_priority: f.priority || null,
          p_search: f.search || null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0,
        });
        if (error) throw new SupabaseDataError(error.message);
        return (data ?? []) as import('./adapter').SupportInboxRow[];
      },
      async operatorUpdate(ticket_id, patch) {
        const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_operator_update', {
          p_ticket_id: ticket_id, p_status: patch.status ?? null, p_priority: patch.priority ?? null,
          p_assign: !!patch.assign, p_assigned_to: patch.assigned_to ?? null,
        });
        if (error) throw new SupabaseDataError(error.message);
      },
      async ticketContext(ticket_id) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_ticket_context', { p_ticket_id: ticket_id });
        if (error) throw new SupabaseDataError(error.message);
        return data as import('./adapter').SupportTicketContext;
      },
    },

    // phase129 — staff identity. Server functions only: they scope to the
    // caller's company, check the role permission, and never expose salary.
    staff: {
      async search(query) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('search_staff', { p_query: query });
        if (error) throw new SupabaseDataError(`staff.search: ${error.message}`);
        return (data ?? []) as import('./adapter').StaffSearchRow[];
      },
      async list(role, includeInactive = false) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('list_staff', { p_role: role, p_include_inactive: includeInactive });
        if (error) throw new SupabaseDataError(`staff.list: ${error.message}`);
        return (data ?? []) as import('./adapter').StaffListRow[];
      },
      async create(input) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('create_staff', {
          p_name: input.name, p_name_ar: input.name_ar ?? null, p_phone: input.phone ?? null,
          p_email: input.email ?? null, p_role: input.role, p_commission_pct: input.commission_pct ?? 0,
        });
        if (error) throw new SupabaseDataError(`staff.create: ${error.message}`);
        return data as import('./adapter').StaffCreateResult;
      },
      async assignRole(employee_id, role, on, commission_pct) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('assign_staff_role', {
          p_employee_id: employee_id, p_role: role, p_on: on, p_commission_pct: commission_pct ?? null,
        });
        if (error) throw new SupabaseDataError(`staff.assignRole: ${error.message}`);
        return { salesperson_id: ((data as { salesperson_id?: string | null } | null)?.salesperson_id) ?? null };
      },
      async updateBasic(employee_id, input) {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('update_staff_basic', {
          p_employee_id: employee_id, p_name: input.name, p_name_ar: input.name_ar ?? null,
          p_phone: input.phone ?? null, p_email: input.email ?? null, p_commission_pct: input.commission_pct ?? null,
        });
        if (error) throw new SupabaseDataError(`staff.updateBasic: ${error.message}`);
      },
      async deleteEmployee(employee_id) {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('delete_employee', { p_employee_id: employee_id });
        if (error) throw new SupabaseDataError(`staff.deleteEmployee: ${error.message}`);
      },
    },

    team: (() => {
      // bind: a detached client.rpc loses `this` ("reading 'rest'").
      const rpc = client.rpc.bind(client) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
      const call = async (fn: string, args: Record<string, unknown>, label: string) => {
        const { data, error } = await rpc(fn, args);
        if (error) throw new SupabaseDataError(`team.${label}: ${error.message}`);
        return data;
      };
      return {
        async list(includeInactive = false) {
          return ((await call('list_team', { p_include_inactive: includeInactive }, 'list')) ?? []) as import('./adapter').TeamMember[];
        },
        async nextCode() {
          return String((await call('next_employee_code', {}, 'nextCode')) ?? '');
        },
        async setManager(employee_id, manager_id) {
          await call('set_employee_manager', { p_employee_id: employee_id, p_manager_id: manager_id }, 'setManager');
        },
        async setTop(employee_id) {
          await call('set_team_top', { p_employee_id: employee_id }, 'setTop');
        },
        async updatePosition(employee_id, designation, department) {
          await call('update_employee_position', { p_employee_id: employee_id, p_designation: designation, p_department: department }, 'updatePosition');
        },
        async linkUser(employee_id, user_id) {
          await call('link_employee_user', { p_employee_id: employee_id, p_user_id: user_id }, 'linkUser');
        },
      };
    })(),

    approvals: (() => {
      // bind: a detached client.rpc loses `this`.
      const rpc = client.rpc.bind(client) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
      const call = async (fn: string, args: Record<string, unknown>, label: string) => {
        const { data, error } = await rpc(fn, args);
        if (error) throw new SupabaseDataError(`approvals.${label}: ${error.message}`);
        return data;
      };
      type A = import('./adapter').ApprovalsAPI;
      const api: A = {
        async config() { return (await call('approval_config', {}, 'config')) as import('./adapter').ApprovalConfig; },
        async saveRule(doc_type, enabled, min_amount) { await call('save_approval_rule', { p_doc_type: doc_type, p_enabled: enabled, p_min_amount: min_amount }, 'saveRule'); },
        async setAuthority(employee_id, doc_type, max_amount) { await call('set_approval_authority', { p_employee_id: employee_id, p_doc_type: doc_type, p_max_amount: max_amount }, 'setAuthority'); },
        async removeAuthority(id) { await call('remove_approval_authority', { p_id: id }, 'removeAuthority'); },
        async listApprovers(doc_type) { return ((await call('list_approvers', { p_doc_type: doc_type }, 'listApprovers')) ?? []) as import('./adapter').ApproverRow[]; },
        async submit(doc_type, doc_id, assignee, note, confirm_args) {
          return String(await call('submit_for_approval', { p_doc_type: doc_type, p_doc_id: doc_id, p_assignee: assignee, p_note: note ?? null, p_confirm_args: confirm_args ?? {} }, 'submit'));
        },
        async approve(request_id, next_employee_id, note) {
          return (await call('approve_request', { p_request_id: request_id, p_next: next_employee_id ?? null, p_note: note ?? null }, 'approve')) as { status: 'approved' | 'pending'; next_employee_id?: string };
        },
        async reject(request_id, reason) { await call('reject_request', { p_request_id: request_id, p_reason: reason }, 'reject'); },
        async forward(request_id, to, note) { await call('forward_request', { p_request_id: request_id, p_to: to, p_note: note ?? null }, 'forward'); },
        async cancel(request_id) { await call('cancel_approval_request', { p_request_id: request_id }, 'cancel'); },
        async docState(doc_type, doc_id) { return (await call('doc_approval_state', { p_doc_type: doc_type, p_doc_id: doc_id }, 'docState')) as import('./adapter').DocApprovalState; },
        async docSteps(doc_id) { return ((await call('doc_approval_steps', { p_doc_id: doc_id }, 'docSteps')) ?? []) as import('./adapter').ApprovalStepRow[]; },
        async list(scope, all = false) { return ((await call('list_approval_requests', { p_scope: scope, p_all: all }, 'list')) ?? []) as import('./adapter').ApprovalRequestRow[]; },
        async pendingJournal(doc_id) { return ((await call('pending_journal', { p_doc_id: doc_id }, 'pendingJournal')) ?? null) as import('./adapter').PendingJournal | null; },
      };
      return api;
    })(),

    employees: {
      async list(company_id, opts) {
        let q = client.from('employees').select('*')
          .eq('company_id', company_id)
          .order('code', { ascending: true });
        if (!opts?.includeInactive) q = q.eq('is_active', true);
        const { data, error } = await q;
        assertNoError(error, 'employees.list');
        return data ?? [];
      },
      async create(row) {
        const { data, error } = await client.from('employees').insert(row).select().single();
        assertNoError(error, 'employees.create');
        return data!;
      },
      async update(id, row) {
        const { error } = await client.from('employees')
          .update({ ...row, updated_at: new Date().toISOString() })
          .eq('id', id);
        assertNoError(error, 'employees.update');
      },
      // phase144 — the server follows the company's code format (Settings → Team).
      async getNextCode(_company_id) {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('next_employee_code', {});
        if (error) throw new SupabaseDataError(`employees.getNextCode: ${error.message}`);
        return String(data ?? '');
      },
      async get(id) {
        const { data, error } = await client.from('employees').select('*').eq('id', id).maybeSingle();
        assertNoError(error, 'employees.get');
        return data ?? null;
      },
      // phase163 — files live in the private 'employee-files' bucket under
      // <company>/<employee>/<random>.<ext>: no user-chosen names in paths.
      async uploadPhoto(company_id, employee_id, file) {
        const path = await uploadEmployeeFile(company_id, employee_id, file, 'photo');
        await setEmployeePhoto(employee_id, path, 'employees.uploadPhoto');
        return path;
      },
      async removePhoto(employee_id, photo_path) {
        await setEmployeePhoto(employee_id, null, 'employees.removePhoto');
        // The record no longer points at it; a leftover file is harmless, so don't fail on it.
        const rm = await client.storage.from('employee-files').remove([photo_path]);
        if (rm.error) console.warn('employees.removePhoto: file not removed', rm.error.message);
      },
      async listDocuments(employee_id) {
        const { data, error } = await client.from('employee_documents').select('*')
          .eq('employee_id', employee_id).order('created_at', { ascending: false });
        assertNoError(error, 'employees.listDocuments');
        return data ?? [];
      },
      async uploadDocument(company_id, employee_id, doc_type, file, leave_request_id) {
        const path = await uploadEmployeeFile(company_id, employee_id, file, leave_request_id ? 'leave' : 'doc');
        // No .select(): an employee attaching to their own leave may add the row but not read the table.
        const { error } = await rest('employee_documents').insert({
          company_id, employee_id, doc_type, file_name: file.name.slice(0, 200) || 'file',
          storage_path: path, mime_type: file.type, file_size: file.size, leave_request_id: leave_request_id ?? null,
        });
        if (error) {
          // Don't leave an unlisted file behind.
          await client.storage.from('employee-files').remove([path]);
          assertNoError(error, 'employees.uploadDocument');
        }
      },
      async removeDocument(doc) {
        const { error } = await client.from('employee_documents').delete().eq('id', doc.id);
        assertNoError(error, 'employees.removeDocument');
        const rm = await client.storage.from('employee-files').remove([doc.storage_path]);
        if (rm.error) console.warn('employees.removeDocument: file not removed', rm.error.message);
      },
      async fileUrl(storage_path) {
        const { data, error } = await client.storage.from('employee-files').createSignedUrl(storage_path, 300);
        if (error || !data?.signedUrl) throw new SupabaseDataError(`employees.fileUrl: ${error?.message ?? 'no url'}`);
        return data.signedUrl;
      },
      async payrollHistory(employee_id) {
        const { data, error } = await client.from('payroll_run_items')
          .select('id, run_id, basic_salary, housing_allowance, transport_allowance, other_allowance, overtime, bonus, deductions, loan_repayment, social_employee, payroll_runs!inner(run_number, period_year, period_month, status, date)')
          .eq('employee_id', employee_id).limit(240);
        assertNoError(error, 'employees.payrollHistory');
        type Raw = { id: string; run_id: string; basic_salary: number; housing_allowance: number; transport_allowance: number;
          other_allowance: number; overtime: number; bonus: number; deductions: number; loan_repayment: number; social_employee?: number;
          payroll_runs: { run_number: string; period_year: number; period_month: number; status: string; date: string } };
        return ((data ?? []) as unknown as Raw[]).map((r) => ({
          id: r.id, run_id: r.run_id, run_number: r.payroll_runs.run_number, period_year: r.payroll_runs.period_year,
          period_month: r.payroll_runs.period_month, run_status: r.payroll_runs.status, date: r.payroll_runs.date,
          basic_salary: Number(r.basic_salary), housing_allowance: Number(r.housing_allowance),
          transport_allowance: Number(r.transport_allowance), other_allowance: Number(r.other_allowance),
          overtime: Number(r.overtime), bonus: Number(r.bonus), deductions: Number(r.deductions), loan_repayment: Number(r.loan_repayment),
          social_employee: Number(r.social_employee ?? 0),
        })).sort((a, b) => (b.period_year - a.period_year) || (b.period_month - a.period_month));
      },
      async history(employee_id) {
        // phase169 — through employee_history(): HR without payroll gets the
        // history with salary events and figures removed. Before phase169 the
        // function does not exist: read the table as before.
        const viaFn = await rpcAny('employee_history', { p_employee: employee_id });
        let data: import('./adapter').EmployeeEventRow[] | null = null;
        if (!viaFn.error) data = (viaFn.data ?? []) as import('./adapter').EmployeeEventRow[];
        else if (!/employee_history|PGRST202|schema cache/i.test(String((viaFn.error as { message?: string; code?: string }).message ?? '') + String((viaFn.error as { code?: string }).code ?? ''))) {
          throw new SupabaseDataError(`employees.history: ${(viaFn.error as { message: string }).message}`);
        } else {
          const { data: rows, error } = await client.from('employee_events').select('*')
            .eq('employee_id', employee_id).order('created_at', { ascending: false }).limit(500);
          // Before phase164 the table does not exist: an empty history, not an error.
          if (error && isMissingRelation(error)) return [];
          assertNoError(error, 'employees.history');
          data = rows as import('./adapter').EmployeeEventRow[];
        }
        // Same-moment rows (an import sets the manager right after joining):
        // the start of the history always comes last.
        const first = (t: string) => (t === 'joined' || t === 'baseline' ? 1 : 0);
        return (data ?? []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at) || first(a.event_type) - first(b.event_type));
      },
      async listHr(includeInactive) {
        const { data, error } = await rpcAny('hr_employees', { p_id: null, p_include_inactive: includeInactive ?? false });
        if (error) throw new SupabaseDataError(`employees.listHr: ${(error as { message: string }).message}`);
        return (data ?? []) as import('./adapter').EmployeeRow[];
      },
      async getHr(id) {
        const { data, error } = await rpcAny('hr_employees', { p_id: id, p_include_inactive: true });
        if (error) throw new SupabaseDataError(`employees.getHr: ${(error as { message: string }).message}`);
        return ((data ?? []) as import('./adapter').EmployeeRow[])[0] ?? null;
      },
      async hrSave(id, fields) {
        const { data, error } = await rpcAny('hr_save_employee', { p_id: id, p_fields: fields });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as string;
      },
      async importRows(rows) {
        const { data, error } = await rpcAny('import_employees', { p_rows: rows });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as import('./adapter').EmployeeImportResult;
      },
    },
    // phase165/166 — leave engine. Writes go through the database functions.
    leave: (() => {
      const call = async <T,>(fn: string, args: Record<string, unknown>, ctx: string): Promise<T> => {
        const { data, error } = await rpcAny(fn, args);
        if (error) throw new SupabaseDataError((error as { message: string }).message || ctx);
        return data as T;
      };
      const rows = async <T,>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>, ctx: string): Promise<T[]> => {
        const { data, error } = await q;
        if (error) throw new SupabaseDataError(`${ctx}: ${error.message}`);
        return (data ?? []) as T[];
      };
      const ok = async (q: PromiseLike<{ error: { message: string } | null }>, ctx: string) => {
        const { error } = await q;
        if (error) throw new SupabaseDataError(`${ctx}: ${error.message}`);
      };
      const api: import('./adapter').LeaveAPI = {
        context: () => call('my_hr_context', {}, 'leave.context'),
        myLeave: () => call('my_leave', {}, 'leave.myLeave'),
        balance: (e, t, d) => call('leave_balance', { p_employee: e, p_type: t, ...(d ? { p_as_of: d } : {}) }, 'leave.balance'),
        countDays: async (e, t, f, to, h) => Number(await call('leave_count_days', { p_employee: e, p_type: t, p_from: f, p_to: to, p_half: h }, 'leave.countDays')),
        submit: (i) => call('submit_leave', { p_employee: i.employee_id, p_type: i.leave_type_id, p_from: i.date_from, p_to: i.date_to, p_half: i.half_day, p_reason: i.reason ?? null }, 'leave.submit'),
        act: (id, action, note, to) => call('act_on_leave', { p_request: id, p_action: action, p_note: note ?? null, p_to_employee: to ?? null }, 'leave.act'),
        resubmit: async (id, f, to, h, r) => { await call('resubmit_leave', { p_request: id, p_from: f, p_to: to, p_half: h, p_reason: r ?? null }, 'leave.resubmit'); },
        cancel: async (id, note) => { await call('cancel_leave', { p_request: id, p_note: note ?? null }, 'leave.cancel'); },
        record: (i) => call('record_leave', { p_employee: i.employee_id, p_type: i.leave_type_id, p_from: i.date_from, p_to: i.date_to, p_half: i.half_day, p_reason: i.reason ?? null }, 'leave.record'),
        adjust: async (e, t, kind, days, date, note) => { await call('adjust_leave_balance', { p_employee: e, p_type: t, p_kind: kind, p_days: days, p_date: date, p_note: note }, 'leave.adjust'); },
        inbox: () => call('leave_inbox', {}, 'leave.inbox'),
        calendar: (f, to, b) => call('leave_calendar', { p_from: f, p_to: to, p_branch: b ?? null }, 'leave.calendar'),
        listRequests: (f, to) => rows(rest('leave_requests').select('id, employee_id, leave_type_id, date_from, date_to, half_day, days, reason, status, current_step, chain, created_at, decided_at')
          .lte('date_from', to).gte('date_to', f).order('created_at', { ascending: false }).limit(1000), 'leave.listRequests'),
        listForEmployee: (id) => rows(rest('leave_requests').select('id, employee_id, leave_type_id, date_from, date_to, half_day, days, reason, status, current_step, chain, created_at, decided_at')
          .eq('employee_id', id).order('date_from', { ascending: false }).limit(200), 'leave.listForEmployee'),
        steps: (id) => rows(rest('leave_request_steps').select('*').eq('request_id', id).order('created_at'), 'leave.steps'),
        listTypes: () => rows(rest('leave_types').select('*').order('sort_order').order('name'), 'leave.listTypes'),
        saveType: async (r) => { await ok(r.id ? rest('leave_types').update({ ...r, updated_at: new Date().toISOString() }).eq('id', r.id) : rest('leave_types').insert(r), 'leave.saveType'); },
        listPolicies: () => rows(rest('leave_policies').select('*').order('created_at'), 'leave.listPolicies'),
        savePolicy: async (r) => { await ok(r.id ? rest('leave_policies').update({ ...r, updated_at: new Date().toISOString() }).eq('id', r.id) : rest('leave_policies').insert(r), 'leave.savePolicy'); },
        deletePolicy: async (id) => { await ok(rest('leave_policies').delete().eq('id', id), 'leave.deletePolicy'); },
        listHolidays: (y) => rows(rest('holidays').select('*').gte('date', `${y}-01-01`).lte('date', `${y}-12-31`).order('date'), 'leave.listHolidays'),
        addHoliday: async (r) => { await ok(rest('holidays').insert(r), 'leave.addHoliday'); },
        deleteHoliday: async (id) => { await ok(rest('holidays').delete().eq('id', id), 'leave.deleteHoliday'); },
        getSettings: async () => (await rows<import('./adapter').HrSettings>(rest('hr_settings').select('*').limit(1), 'leave.getSettings'))[0] ?? null,
        saveSettings: async (r) => { await ok(rest('hr_settings').upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: 'company_id' }), 'leave.saveSettings'); },
        installTemplate: (pack) => call('install_leave_template', { p_pack: pack }, 'leave.installTemplate'),
        setEmergencyLeave: (days) => call('set_emergency_leave', { p_days: days }, 'leave.setEmergencyLeave'),
        setBranchManager: async (b, e) => { await ok(rest('branches').update({ manager_employee_id: e }).eq('id', b), 'leave.setBranchManager'); },
      };
      return api;
    })(),
    payroll: {
      async listRuns(company_id) {
        const { data, error } = await client.from('payroll_runs').select('*')
          .eq('company_id', company_id)
          .order('period_year', { ascending: false })
          .order('period_month', { ascending: false });
        assertNoError(error, 'payroll.listRuns');
        return data ?? [];
      },
      async getRun(id) {
        const { data, error } = await client.from('payroll_runs').select('*').eq('id', id).single();
        if (error?.code === 'PGRST116') return null;
        assertNoError(error, 'payroll.getRun');
        return data;
      },
      async getItems(run_id) {
        const { data, error } = await client.from('payroll_run_items').select('*')
          .eq('run_id', run_id).order('created_at');
        assertNoError(error, 'payroll.getItems');
        return data ?? [];
      },
      async createRun(run, items) {
        const { data, error } = await client.from('payroll_runs').insert(run).select().single();
        assertNoError(error, 'payroll.createRun');
        if (items.length > 0) {
          const withRun = items.map(i => ({ ...i, run_id: data!.id }));
          const { error: e2 } = await client.from('payroll_run_items').insert(withRun as never);   // phase184 hours columns are not in the generated types
          assertNoError(e2, 'payroll.createRun.items');
        }
        return data!;
      },
      async updateRun(id, items, notes) {
        // Guard client-side; the RPCs guard server-side too.
        const { data: run } = await client.from('payroll_runs').select('status, company_id').eq('id', id).single();
        if (run?.status !== 'draft') throw new Error('Only draft payroll runs can be edited');
        // phase167 — update lines in place (one row per employee per run) so the
        // branch, the builder's breakdown and the component lines stay with them.
        // Only removed employees' lines are deleted.
        const keep = items.map(i => i.employee_id);
        let del = client.from('payroll_run_items').delete().eq('run_id', id);
        if (keep.length > 0) del = del.not('employee_id', 'in', `(${keep.join(',')})`);
        const { error: eDel } = await del;
        assertNoError(eDel, 'payroll.updateRun.clear');
        if (items.length > 0) {
          const withRun = items.map(({ id: _drop, ...i }) => ({ ...i, run_id: id }));
          const { error: eIns } = await client.from('payroll_run_items')
            .upsert(withRun as never, { onConflict: 'run_id,employee_id', defaultToNull: false });
          assertNoError(eIns, 'payroll.updateRun.items');
        }
        const { error: eUpd } = await client.from('payroll_runs')
          .update({ notes: notes ?? null, updated_at: new Date().toISOString() })
          .eq('id', id);
        assertNoError(eUpd, 'payroll.updateRun');
      },
      async removeRun(id) {
        const { data: run } = await client.from('payroll_runs').select('status').eq('id', id).single();
        if (run?.status !== 'draft') throw new Error('Only draft payroll runs can be deleted');
        const { error } = await client.from('payroll_runs').delete().eq('id', id);
        assertNoError(error, 'payroll.removeRun');
      },
      async confirmRun(run_id) {
        const { data, error } = await client.rpc('confirm_payroll_run' as never, { p_run_id: run_id } as never);
        assertNoError(error, 'payroll.confirmRun');
        return data as unknown as import('./adapter').PayrollConfirmResult;
      },
      async payRun(run_id, bank_account_id, date) {
        const { data, error } = await client.rpc('pay_payroll_run' as never, {
          p_run_id: run_id, p_bank_account_id: bank_account_id, p_date: date ?? null,
        } as never);
        assertNoError(error, 'payroll.payRun');
        return data as unknown as import('./adapter').PayrollPayResult;
      },
      async voidRun(run_id, reason) {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('void_payroll_run', { p_run_id: run_id, p_reason: reason });
        if (error) throw new SupabaseDataError(`payroll.voidRun: ${error.message}`);
      },
      async getNextRunNumber(company_id) {
        const { data, error } = await client.rpc('get_next_document_number', {
          p_company_id: company_id, p_prefix: 'PAY',
        });
        assertNoError(error, 'payroll.getNextRunNumber');
        return data as string;
      },
      async buildRun(run_id) {
        const { data, error } = await rpcAny('build_payroll_run', { p_run_id: run_id });
        if (error) throw new SupabaseDataError(`payroll.buildRun: ${(error as { message: string }).message}`);
        return data as import('./adapter').PayrollBuildResult;
      },
      async lineComponents(run_id) {
        const { data: its, error: e1 } = await client.from('payroll_run_items').select('id').eq('run_id', run_id);
        assertNoError(e1, 'payroll.lineComponents.items');
        const ids = (its ?? []).map(r => r.id);
        if (ids.length === 0) return [];
        const out: import('./adapter').PayrollLineComponent[] = [];
        for (let i = 0; i < ids.length; i += 150) {   // keep the URL short
          const { data, error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('payroll_line_components')
            .select('id, run_item_id, component_id, code, name, kind, amount').in('run_item_id', ids.slice(i, i + 150));
          if (error) throw new SupabaseDataError(`payroll.lineComponents: ${error.message}`);
          out.push(...((data ?? []) as unknown as import('./adapter').PayrollLineComponent[]));
        }
        return out;
      },
      async listComponents() {
        const { data, error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('salary_components')
          .select('*').order('sort_order').order('name');
        if (error) throw new SupabaseDataError(`payroll.listComponents: ${error.message}`);
        return (data ?? []) as unknown as import('./adapter').SalaryComponent[];
      },
      async saveComponent(row) {
        const q = (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('salary_components');
        const { error } = row.id
          ? await q.update({ ...row, updated_at: new Date().toISOString() } as never).eq('id', row.id)
          : await q.insert(row as never);
        if (error) throw new SupabaseDataError(`payroll.saveComponent: ${error.message}`);
      },
      async salaryHistory(employee_id) {
        const { data, error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('employee_salary')
          .select('*').eq('employee_id' as never, employee_id as never).order('effective_from', { ascending: false });
        if (error) throw new SupabaseDataError(`payroll.salaryHistory: ${error.message}`);
        return (data ?? []) as unknown as import('./adapter').EmployeeSalaryRow[];
      },
      async setSalary(a) {
        const { data, error } = await rpcAny('set_employee_salary', {
          p_employee: a.employee_id, p_from: a.from, p_basic: a.basic, p_housing: a.housing, p_transport: a.transport,
          p_other: a.other, p_components: a.components, p_note: a.note ?? null,
        });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as string;
      },
      async listLoans(employee_id) {
        let q = (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('employee_loans')
          .select('id, company_id, employee_id, date, amount, monthly_installment, status, kind, bank_account_id, journal_entry_id, notes, created_at')
          .order('date', { ascending: false });
        if (employee_id) q = q.eq('employee_id' as never, employee_id as never);
        const { data, error } = await q;
        if (error) throw new SupabaseDataError(`payroll.listLoans: ${error.message}`);
        return (data ?? []) as unknown as import('./adapter').EmployeeLoanRow[];
      },
      async loanBalance(employee_id) {
        const { data, error } = await rpcAny('employee_loan_balance', { p_employee: employee_id });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return Number(data ?? 0);
      },
      async giveLoan(a) {
        const { data, error } = await rpcAny('give_employee_loan', {
          p_employee: a.employee_id, p_amount: a.amount, p_installment: a.installment, p_date: a.date,
          p_bank_account_id: a.bank_account_id, p_kind: a.kind, p_note: a.note ?? null,
        });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as { loan_id: string; je_id: string; entry_number: string };
      },
      async voidLoan(loan_id, reason) {
        const { error } = await rpcAny('void_employee_loan', { p_loan: loan_id, p_reason: reason });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
      },
      // ── phase182: social insurance ──
      async listSocialSchemes() {
        const { data, error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('social_schemes')
          .select('*').order('sort_order').order('code');
        if (error) throw new SupabaseDataError(`payroll.listSocialSchemes: ${error.message}`);
        return (data ?? []) as unknown as import('./adapter').SocialScheme[];
      },
      async saveSocialScheme(row) {
        const { id, ...rest } = row;
        const tbl = (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('social_schemes');
        const { error } = id
          ? await tbl.update({ ...rest, updated_at: new Date().toISOString() } as never).eq('id', id)
          : await tbl.insert(rest as never);
        if (error) throw new SupabaseDataError(`payroll.saveSocialScheme: ${error.message}`);
      },
      async installSocialSchemes() {
        const { data, error } = await rpcAny('install_social_schemes', {});
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as { added: number; country: string };
      },
      async socialContributions(run_id) {
        const { data, error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('payroll_social_contributions')
          .select('id, run_id, run_item_id, employee_id, scheme_code, scheme_name, wage, employee_pct, employer_pct, employee_amount, employer_amount')
          .eq('run_id' as never, run_id as never);
        if (error) throw new SupabaseDataError(`payroll.socialContributions: ${error.message}`);
        return (data ?? []) as unknown as import('./adapter').SocialContribution[];
      },
      async socialOwed() {
        const { data, error } = await rpcAny('social_insurance_owed', {});
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return ((data ?? []) as import('./adapter').SocialOwed[]).map((r) => ({ ...r,
          employee_share: Number(r.employee_share), employer_share: Number(r.employer_share), paid: Number(r.paid), owed: Number(r.owed) }));
      },
      async listSocialPayments() {
        const { data, error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('social_insurance_payments')
          .select('id, number, scheme_code, date, amount, bank_account_id, reference, status, journal_entry_id, void_reason, created_at')
          .order('date', { ascending: false }).order('number', { ascending: false });
        if (error) throw new SupabaseDataError(`payroll.listSocialPayments: ${error.message}`);
        return (data ?? []) as unknown as import('./adapter').SocialPayment[];
      },
      async paySocialInsurance(a) {
        const { data, error } = await rpcAny('pay_social_insurance', {
          p_scheme: a.scheme_code, p_amount: a.amount, p_bank_account_id: a.bank_account_id, p_date: a.date, p_reference: a.reference ?? null,
        });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as { id: string; number: string; je_id: string; entry_number: string };
      },
      async getExit(employee_id) {
        // employee_exits is not in the generated types yet: a narrow query shape.
        type Q = { eq(c: string, v: string): Q; neq(c: string, v: string): Q; order(c: string, o: { ascending: boolean }): Q;
                   limit(n: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
        const { data, error } = await (client.from as unknown as (t: string) => { select(c: string): Q })('employee_exits')
          .select('id, employee_id, exit_type, notice_date, last_working_day, status, checklist, notes, cancel_reason, settlement, settled_at, created_at')
          .eq('employee_id', employee_id).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1);
        if (error) throw new SupabaseDataError(`payroll.getExit: ${error.message}`);
        return ((data ?? [])[0] ?? null) as unknown as import('./adapter').EmployeeExit | null;
      },
      async startExit(employee_id, f) {
        const { data, error } = await rpcAny('start_exit', { p_employee: employee_id, p_type: f.exit_type, p_notice_date: f.notice_date,
          p_last_day: f.last_working_day, p_notes: f.notes ?? null });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as string;
      },
      async updateExit(exit_id, f) {
        const { error } = await rpcAny('update_exit', { p_exit: exit_id, p_type: f.exit_type, p_notice_date: f.notice_date,
          p_last_day: f.last_working_day, p_notes: f.notes ?? null });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
      },
      async setExitCheck(exit_id, key, done) {
        const { error } = await rpcAny('set_exit_check', { p_exit: exit_id, p_key: key, p_done: done });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
      },
      async cancelExit(exit_id, reason) {
        const { error } = await rpcAny('cancel_exit', { p_exit: exit_id, p_reason: reason });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
      },
      async exitSheet(exit_id) {
        const { data, error } = await rpcAny('exit_settlement_sheet', { p_exit: exit_id });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        const d = data as Record<string, unknown>;
        const n = (v: unknown) => Number(v ?? 0);
        const run = d.final_run as Record<string, unknown> | null;
        return { ...(d as unknown as import('./adapter').ExitSheet),
          final_run: run ? { ...(run as unknown as import('./adapter').ExitFinalRun),
            net: run.net == null ? null : n(run.net), loan_repayment: run.loan_repayment == null ? null : n(run.loan_repayment) } : null,
          leave_days: n(d.leave_days), daily_rate: n(d.daily_rate), leave_amount: n(d.leave_amount),
          gratuity: d.gratuity ? normGratuityDue(d.gratuity as Record<string, unknown>) : null,
          loan_owed: n(d.loan_owed), loan_from_gratuity: n(d.loan_from_gratuity) };
      },
      async settleExit(a) {
        const { data, error } = await rpcAny('settle_exit', { p_exit: a.exit_id, p_bank_account_id: a.bank_account_id, p_date: a.date,
          p_leave_days: a.leave_days, p_leave_amount: a.leave_amount, p_gratuity: a.gratuity, p_reason: a.reason ?? null,
          p_release: a.release ?? false, p_loan_ack: a.loan_ack ?? false });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return data as import('./adapter').ExitSettlement;
      },
      async voidSocialPayment(id, reason) {
        const { error } = await rpcAny('void_social_insurance_payment', { p_id: id, p_reason: reason });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
      },
      async setLoanInstallment(loan_id, installment) {
        const { error } = await (client.from as unknown as (t: string) => ReturnType<typeof client.from>)('employee_loans')
          .update({ monthly_installment: installment, updated_at: new Date().toISOString() } as never).eq('id', loan_id);
        if (error) throw new SupabaseDataError(`payroll.setLoanInstallment: ${error.message}`);
      },
      async settleGratuity(employee_id, amount, bank_account_id, opts) {
        const { data, error } = await client.rpc('settle_gratuity' as never, {
          p_employee_id: employee_id, p_amount: amount, p_bank_account_id: bank_account_id,
          p_date: opts?.date ?? null, p_deactivate: opts?.deactivate ?? true,
          p_loan_ack: opts?.loan_ack ?? false, p_reason: opts?.reason ?? null,
          p_leaving_reason: opts?.leaving_reason ?? null, p_release: opts?.release ?? false,
        } as never);
        assertNoError(error, 'payroll.settleGratuity');
        return data as unknown as { je_id: string; entry_number: string };
      },
      async gratuityDue(employee_id, as_of, leaving_reason) {
        const { data, error } = await rpcAny('gratuity_entitlement', { p_employee: employee_id, p_as_of: as_of, p_leaving_reason: leaving_reason ?? null });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return normGratuityDue(data as Record<string, unknown>);
      },
      async overtimeRates(run_id) {
        const { data, error } = await rpcAny('payroll_overtime_rates', { p_run: run_id });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
          employee_id: String(r.employee_id), hourly: Number(r.hourly ?? 0), rate_normal: Number(r.rate_normal ?? 0),
          rate_rest: Number(r.rate_rest ?? 0), rate_holiday: Number(r.rate_holiday ?? 0),
        }));
      },
      async overtimeDefaults() {
        const { data, error } = await rpcAny('overtime_settings', {});
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        const d = (data as { defaults?: Record<string, unknown> } | null)?.defaults;
        return d ? ({
          wage_basis: d.wage_basis, days_per_month: Number(d.days_per_month), hours_per_day: Number(d.hours_per_day),
          rate_normal: Number(d.rate_normal), rate_rest: Number(d.rate_rest), rate_holiday: Number(d.rate_holiday),
        } as import('./adapter').OvertimeParams) : null;
      },
      async gratuityRuleDefaults(rule) {
        const { data, error } = await rpcAny('gratuity_rule_defaults', { p_rule: rule ?? null });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return (data ?? null) as GratuityParams | null;
      },
      async gratuityEstimates(as_of) {
        const { data, error } = await rpcAny('gratuity_estimates', as_of ? { p_as_of: as_of } : {});
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
          employee_id: String(r.employee_id), amount: Number(r.amount ?? 0), eligible: !!r.eligible, years: Number(r.years ?? 0) }));
      },
      async dailyRate(employee_id, on) {
        const { data, error } = await rpcAny('payroll_daily_rate', { p_employee: employee_id, p_on: on });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
        return Number(data ?? 0);
      },
      async listLeaveSalary(company_id) {
        const { data, error } = await client.from('leave_salary_payments').select('*')
          .eq('company_id', company_id).order('date', { ascending: false });
        assertNoError(error, 'payroll.listLeaveSalary');
        return data ?? [];
      },
      async createLeaveSalary(row) {
        const { data, error } = await client.from('leave_salary_payments').insert(row).select().single();
        assertNoError(error, 'payroll.createLeaveSalary');
        return data!;
      },
      async payLeaveSalary(id) {
        const { data, error } = await client.rpc('pay_leave_salary' as never, { p_id: id } as never);
        assertNoError(error, 'payroll.payLeaveSalary');
        return data as unknown as { je_id: string; entry_number: string };
      },
      async voidLeaveSalary(id, reason) {
        const { error } = await rpcAny('void_leave_salary', { p_id: id, p_reason: reason });
        if (error) throw new SupabaseDataError((error as { message: string }).message);
      },
      async removeLeaveSalary(id) {
        const { data: row } = await client.from('leave_salary_payments').select('status').eq('id', id).single();
        if (row?.status === 'paid') throw new Error('Paid leave salary cannot be deleted');
        const { error } = await client.from('leave_salary_payments').delete().eq('id', id);
        assertNoError(error, 'payroll.removeLeaveSalary');
      },
    },

    // ── phase174 — e-invoicing service provider ──────────────────────────
    eInvoiceProviders: {
      async get(): Promise<EInvoiceProviderAccount | null> {
        const { data, error } = await (client.from('einvoice_provider_accounts' as never) as unknown as {
          select: (c: string) => { maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }> };
        }).select('company_id, provider, environment, participant_id, status, connected_at').maybeSingle();
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`eInvoiceProviders.get: ${error.message}`);
        }
        return (data ?? null) as EInvoiceProviderAccount | null;
      },
      async connect(input): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>)(
          'set_einvoice_provider', {
            p_provider: input.provider, p_environment: input.environment,
            p_api_key: input.api_key ?? null, p_participant_id: input.participant_id ?? null,
          });
        assertNoError(error, 'eInvoiceProviders.connect');
      },
      async disconnect(): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string) => Promise<{ error: { message: string } | null }>)('disconnect_einvoice_provider');
        assertNoError(error, 'eInvoiceProviders.disconnect');
      },
    },

    // ── phase202 — India e-way bill ──────────────────────────────────────
    ewayBills: (() => {
      type Q = {
        select: (c: string) => Q; eq: (c: string, v: unknown) => Q; neq: (c: string, v: unknown) => Q;
        insert: (r: Record<string, unknown>) => Q; update: (r: Record<string, unknown>) => Q;
        maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
        single: () => Promise<{ data: unknown; error: { message: string } | null }>;
        then: Promise<{ error: { message: string } | null }>['then'];
      };
      const tbl = () => client.from('eway_bills' as never) as unknown as Q;
      return {
        async getForInvoice(invoice_id: string) {
          const { data, error } = await tbl().select('*').eq('invoice_id', invoice_id).neq('status', 'cancelled').maybeSingle();
          assertNoError(error, 'ewayBills.getForInvoice');
          return (data ?? null) as EwayBillRow | null;
        },
        async saveDraft(input: { company_id: string; invoice_id: string; id?: string | null; transport: EwayBillTransportInput; payload: unknown }) {
          const fields = { ...input.transport, payload: input.payload };
          const { data, error } = input.id
            ? await tbl().update(fields).eq('id', input.id).select('*').single()
            : await tbl().insert({ ...fields, company_id: input.company_id, invoice_id: input.invoice_id }).select('*').single();
          assertNoError(error, 'ewayBills.saveDraft');
          return data as EwayBillRow;
        },
        async markGenerated(id: string, input: { ewb_number: string; ewb_date: string; valid_until: string | null }) {
          const { data, error } = await tbl().update({ ...input, status: 'generated' }).eq('id', id).select('*').single();
          assertNoError(error, 'ewayBills.markGenerated');
          return data as EwayBillRow;
        },
        async cancel(id: string) {
          const { error } = await tbl().update({ status: 'cancelled' }).eq('id', id);
          assertNoError(error, 'ewayBills.cancel');
        },
      };
    })(),

    // ── phase195 — ZATCA (Saudi) onboarding ──────────────────────────────
    // The device row is readable without its Vault ids (column grants);
    // onboarding runs in a Vercel function (api/zatca/onboard), which makes
    // the signing key and talks to ZATCA.
    zatca: {
      async getDevice(): Promise<ZatcaDevice | null> {
        const { data, error } = await (client.from('zatca_devices' as never) as unknown as {
          select: (c: string) => { maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }> };
        }).select('environment, status, invoice_counter, certificate_expires_at, onboarded_at, checks, last_error, last_attempt_at, auto_retry').maybeSingle();
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`zatca.getDevice: ${error.message}`);
        }
        return (data ?? null) as ZatcaDevice | null;
      },
      async onboard(input): Promise<ZatcaOnboardResult> {
        const { data } = await client.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new SupabaseDataError('Not signed in.');
        const base = isNative() ? WEB_ORIGIN : '';
        let res: Response;
        try {
          res = await fetch(`${base}/api/zatca/onboard`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(input),
          });
        } catch {
          throw new SupabaseDataError('zatca:unreachable');
        }
        const json = await res.json().catch(() => ({})) as ZatcaOnboardResult & { error?: string; detail?: string; checks?: ZatcaCheckResult[] };
        if (!res.ok) throw new ZatcaOnboardError(json.error ?? `zatca:failed:http_${res.status}`, json.detail ?? null, json.checks ?? []);
        return json;
      },
      // phase196 (Z4) — send through api/zatca/send; errors are 'zatca:<code>'.
      async send(input): Promise<ZatcaSendResult> {
        const { data } = await client.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new SupabaseDataError('Not signed in.');
        const base = isNative() ? WEB_ORIGIN : '';
        let res: Response;
        try {
          res = await fetch(`${base}/api/zatca/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(input),
          });
        } catch {
          throw new SupabaseDataError('zatca:unreachable');
        }
        const json = await res.json().catch(() => ({})) as ZatcaSendResult & { error?: string };
        if (!res.ok) throw new SupabaseDataError(json.error ?? `zatca:failed:http_${res.status}`);
        return json;
      },
      async getDocument(kind, id): Promise<ZatcaDocumentState | null> {
        const { data, error } = await client
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- e_invoice_documents is not in the generated types (same as eInvoices above)
          .from('e_invoice_documents' as any)
          .select('id, status, reference_number, error_message, zatca_kind, zatca_icv, zatca_environment, submitted_at, created_at, qr_data')
          .eq('jurisdiction', 'SA_VAT')
          .eq(kind === 'invoice' ? 'invoice_id' : 'credit_note_id', id)
          .order('created_at', { ascending: false })
          .limit(1);
        if (error) {
          if (isMissingRelation(error)) return null;
          throw new SupabaseDataError(`zatca.getDocument: ${error.message}`);
        }
        return ((data ?? [])[0] ?? null) as unknown as ZatcaDocumentState | null;
      },
      async pending(limit = 50): Promise<ZatcaPendingDocument[]> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(
          'zatca_pending_documents', { p_limit: limit });
        if (error) {
          if (isMissingRelation(error) || /zatca_pending_documents/.test(error.message)) return [];
          throw new SupabaseDataError(`zatca.pending: ${error.message}`);
        }
        return (data ?? []) as ZatcaPendingDocument[];
      },
      async setAutoRetry(on): Promise<void> {
        const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>)(
          'zatca_set_auto_retry', { p_on: on });
        assertNoError(error, 'zatca.setAutoRetry');
      },
    },

    // ── phase175 (E4) — received supplier e-invoices ────────────────────
    // Read-only table; every change goes through the purchasing.write RPCs.
    eInvoiceInbox: (() => {
      const INBOX_COLS = 'id, company_id, provider, provider_message_id, kind, supplier_endpoint, supplier_tax_id, supplier_name, document_number, issue_date, due_date, currency, tax_amount, total_amount, parsed, supplier_id, status, vendor_bill_id, ignore_reason, handled_at, received_at';
      // The table is newer than the generated types.
      const table = () => client.from('einvoice_inbound_documents' as never) as unknown as {
        select: (c: string) => {
          eq: (k: string, v: string) => {
            order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> };
            maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
          };
          order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> };
        };
      };
      const rpc = client.rpc.bind(client) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      const toDoc = (r: Record<string, unknown>) => ({
        ...r,
        tax_amount: r.tax_amount == null ? null : Number(r.tax_amount),
        total_amount: r.total_amount == null ? null : Number(r.total_amount),
      }) as unknown as EInvoiceInboundDocument;
      return {
        async list(status) {
          const q = table().select(INBOX_COLS);
          const { data, error } = await (status ? q.eq('status', status) : q).order('received_at', { ascending: false }).limit(500);
          if (error) {
            if (isMissingRelation(error)) return [];
            throw new SupabaseDataError(`eInvoiceInbox.list: ${error.message}`);
          }
          return ((data ?? []) as Record<string, unknown>[]).map(toDoc);
        },
        async getById(id) {
          const { data, error } = await table().select(INBOX_COLS).eq('id', id).maybeSingle();
          if (error) throw new SupabaseDataError(`eInvoiceInbox.getById: ${error.message}`);
          return data ? toDoc(data as Record<string, unknown>) : null;
        },
        async getPayload(id) {
          const { data, error } = await table().select('payload').eq('id', id).maybeSingle();
          if (error) throw new SupabaseDataError(`eInvoiceInbox.getPayload: ${error.message}`);
          return ((data as { payload?: string } | null)?.payload) ?? '';
        },
        async record(id, vendor_bill_id) {
          const { error } = await rpc('record_inbound_einvoice', { p_inbound_id: id, p_vendor_bill_id: vendor_bill_id ?? null });
          assertNoError(error, 'eInvoiceInbox.record');
        },
        async ignore(id, reason) {
          const { error } = await rpc('ignore_inbound_einvoice', { p_inbound_id: id, p_reason: reason });
          assertNoError(error, 'eInvoiceInbox.ignore');
        },
        async restore(id) {
          const { error } = await rpc('restore_inbound_einvoice', { p_inbound_id: id });
          assertNoError(error, 'eInvoiceInbox.restore');
        },
      };
    })(),

    // ── phase176 (E5) — e-invoicing compliance overview (read-only RPC) ──
    eInvoiceCompliance: {
      async get(from, to): Promise<EInvoiceCompliance> {
        const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(
          'einvoice_compliance', { p_from: from, p_to: to });
        assertNoError(error, 'eInvoiceCompliance.get');
        const r = data as EInvoiceCompliance;
        return {
          ...r,
          problems: (r.problems ?? []).map((p) => ({ ...p, total_amount: Number(p.total_amount) })),
          customers: r.customers ?? [],
          inbox_waiting: Number(r.inbox_waiting ?? 0),
        };
      },
    },

    // ── Header search (Ctrl+K), 2026-12-03 ──────────────────────────────
    globalSearch: {
      async documents(company_id, query, kinds, per_kind = 5) {
        type Hit = import('./adapter').GlobalSearchHit;
        const pat = searchPatterns(query);
        if (!pat || kinds.length === 0) return [];
        const want = new Set(kinds);
        const or = (codeCols: string[], textCols: string[]) => [
          ...codeCols.map(c => `${c}.ilike."${pat.code}"`),
          ...textCols.map(c => `${c}.ilike."${pat.text}"`),
        ].join(',');

        const docJobs = GLOBAL_DOC_SPECS
          .filter(sp => sp.kinds.some(k => want.has(k)))
          .map(async (sp): Promise<Hit[]> => {
            const cols = ['id', 'date', 'status', sp.number, ...sp.text, sp.amount, sp.currency ? 'currency' : null,
              sp.table === 'payments' ? 'type' : null,
              `party:${sp.party} (name, type)`].filter(Boolean).join(', ');
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the table and its embedded join are picked at run time; the generated row types cannot follow
            let q = (client.from(sp.table as 'invoices') as any)
              .select(cols)
              .eq('company_id', company_id)
              .or(or([sp.number], sp.text));
            // A payment's page follows its direction; when both kinds are not
            // wanted, ask only for the wanted direction.
            if (sp.table === 'payments' && !(want.has('customer_payment') && want.has('vendor_payment'))) {
              q = q.eq('type', want.has('customer_payment') ? 'inbound' : 'outbound');
            }
            // Ask for more than shown: the loose number pattern over-matches and
            // rankMatches keeps the close ones (newest first within each).
            const { data, error } = await q.order('date', { ascending: false }).limit(per_kind * 4);
            assertNoError(error as Error | null, `globalSearch.${sp.table}`);
            const rows = rankMatches((data ?? []) as Array<Record<string, unknown>>, pat.key,
              r => [sp.number, ...sp.text].map(c => r[c] as string | null), per_kind);
            return rows.map((r) => {
              const party = r.party as { name?: string | null } | null;
              const kind: import('./adapter').GlobalSearchKind = sp.table === 'payments'
                ? (r.type === 'inbound' ? 'customer_payment' : 'vendor_payment')
                : sp.kinds[0];
              return {
                kind, id: String(r.id), title: String(r[sp.number] ?? ''),
                party: party?.name ?? null,
                date: (r.date as string | null) ?? null,
                amount: sp.amount ? Number(r[sp.amount] ?? 0) : null,
                currency: sp.currency ? ((r.currency as string | null) ?? null) : null,
                status: (r.status as string | null) ?? null,
              };
            }).filter(h => want.has(h.kind));
          });

        const empJob = want.has('employee') ? (async (): Promise<Hit[]> => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the table and its embedded join are picked at run time; the generated row types cannot follow
          const { data, error } = await (client.from('employees') as any)
            .select('id, code, name, name_ar, phone, email')
            .eq('company_id', company_id)
            .or(or(['code'], ['name', 'name_ar', 'phone', 'email']))
            .order('name')
            .limit(per_kind * 4);
          assertNoError(error as Error | null, 'globalSearch.employees');
          type Emp = { id: string; code: string | null; name: string; name_ar: string | null; phone: string | null; email: string | null };
          const rows = rankMatches((data ?? []) as Emp[], pat.key, e => [e.code, e.name, e.name_ar, e.phone, e.email], per_kind);
          return rows.map(e => ({
            kind: 'employee' as const, id: e.id, title: e.name, party: e.code,
            date: null, amount: null, currency: null, status: null,
          }));
        })() : Promise.resolve([] as Hit[]);

        return (await Promise.all([...docJobs, empJob])).flat();
      },
    },

    // ── Document numbering settings (2026-06-13) ─────────────────────────
    documentSequences: {
      async list(company_id) {
        const { data, error } = await client.from('document_sequences').select('*')
          .eq('company_id', company_id).order('prefix');
        assertNoError(error, 'documentSequences.list');
        return data ?? [];
      },
      async save(company_id, prefix, patch) {
        const { error } = await client.from('document_sequences').upsert({
          company_id, prefix,
          format: patch.format,
          pad_zeros: patch.pad_zeros,
          reset_yearly: patch.reset_yearly,
          current_value: patch.current_value,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'company_id,prefix' });
        assertNoError(error, 'documentSequences.save');
      },
    },
  };
}
