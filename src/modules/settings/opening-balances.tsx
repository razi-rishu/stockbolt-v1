/**
 * Opening Balances wizard — Phase 14.09.
 *
 * Where the operator migrates pre-existing customer / supplier balances
 * from a prior system (Tally, QuickBooks, spreadsheet, etc.) into
 * StockBolt without faking them as real invoices.
 *
 * Each row in the grid represents ONE migrated document:
 *
 *   - ar_owed         Customer owes us X (unpaid invoice carried over)
 *   - ap_owed         We owe supplier X (unpaid bill carried over)
 *   - customer_credit Customer overpaid us in old system (credit on file)
 *   - vendor_credit   We overpaid supplier in old system (advance with them)
 *
 * Each row is its own posting (own JE, own date) so aging reports show
 * the REAL age of the debt — a 60-day-old invoice ages from 60 days
 * ago, not from today.
 *
 * Workflow:
 *   1. Add draft rows in the grid.
 *   2. Review the totals strip (per-type subtotals + 3010 net).
 *   3. Hit "Post all" — wizard loops one row at a time, calling
 *      post_opening_balance(). Each row posted is marked ✓ done.
 *   4. Posted rows move to the "Already posted" panel below; the draft
 *      grid clears for the next batch.
 *
 * No locks — additive throughout the company lifecycle.
 *
 * Contra account: every row offsets to 3010 Opening Balance Equity.
 * After all rows are entered, the bookkeeper journal-entries 3010 into
 * 3100 Retained Earnings to close out the migration.
 */
import { useMemo, useRef, useState } from 'react';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useCompanyCurrency } from '@/hooks/use-company-currency';
import { downloadBlob } from '@/lib/io-export';
import { Button } from '@/ui/button';
import { BackButton } from '@/ui/back-button';
import { useTranslation } from 'react-i18next';
import { OceanPage } from '@/components/ocean-list';
import { Tabs } from '@/ui/tabs';
import { buildCoaTreeOptions, coaOptionLabel } from '@/core/seeds/coa-tree';
import type {
  ContactRow, OpeningBalanceType, OpeningBalanceInput,
  OpeningBalanceListed, CoaRow, GLOpeningBalanceInput,
  BankOpeningBalanceInput, BankAccountRow,
  ProductRow, WarehouseRow,
} from '@/data/adapter';

// ── Local types ─────────────────────────────────────────────────────────────
interface DraftRow {
  _key: string;
  type:        OpeningBalanceType;
  contact_id:  string;
  doc_number:  string;
  date:        string;            // YYYY-MM-DD
  due_date:    string;            // YYYY-MM-DD or ''
  amount:      string;            // raw input
  notes:       string;
  status:      'draft' | 'posting' | 'done' | 'error';
  error?:      string;
}

// Phase 14.09b — direct GL opening balance row (fixed assets, long-term,
// capital, retained earnings, cash, etc.).
// Phase 14.09c — when target='bank', `bank_account_id` carries the chosen
// bank and the RPC resolves the CoA + updates bank_accounts.opening_balance.
interface GlDraftRow {
  _key:       string;
  /** 'coa' = normal CoA pick (postGl). 'bank' = specific bank account (postBank). */
  target:     'coa' | 'bank';
  account_id: string;      // populated for target='coa'
  bank_account_id: string; // populated for target='bank'
  direction:  'debit' | 'credit';
  amount:     string;
  date:       string;
  notes:      string;
  status:     'draft' | 'posting' | 'done' | 'error';
  error?:     string;
}

let _kSeq = 0;
const newKey = () => `k${++_kSeq}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

const emptyDraft = (): DraftRow => ({
  _key: newKey(), type: 'ar_owed',
  contact_id: '', doc_number: '', date: todayIso(), due_date: '',
  amount: '', notes: '', status: 'draft',
});

const emptyGlDraft = (): GlDraftRow => ({
  _key: newKey(),
  target: 'coa', account_id: '', bank_account_id: '',
  direction: 'debit',
  amount: '', date: todayIso(), notes: '', status: 'draft',
});

// Phase 14.15 — one row in the Opening Inventory grid.
interface InvDraftRow {
  _key:         string;
  product_id:   string;
  warehouse_id: string;
  date:         string;
  quantity:     string;   // raw input
  unit_cost:    string;   // raw input
  status:       'draft' | 'posting' | 'done' | 'error';
  error?:       string;
}

const emptyInvDraft = (): InvDraftRow => ({
  _key: newKey(), product_id: '', warehouse_id: '',
  date: todayIso(), quantity: '', unit_cost: '', status: 'draft',
});

// Phase 14.15b — CSV template columns for bulk inventory upload.
const INV_CSV_HEADERS = ['SKU', 'Warehouse', 'Date (YYYY-MM-DD)', 'Quantity', 'Unit Cost'];

function downloadInvTemplate() {
  const rows = [INV_CSV_HEADERS.join(','), 'BRK-001,Main Warehouse,2026-01-01,1500,100.00'];
  downloadBlob(rows.join('\n'), 'opening_inventory_template.csv', 'text/csv');
}

// Phase 14.09b — default direction based on account type. Normal balance:
// assets + expenses = debit; liabilities + equity + income = credit.
//
// Phase 14.17 — contra-equity exception: Owner's Drawings (and similar
// withdrawal / drawings accounts) have a DEBIT normal balance even though
// they are classified as equity type. They reduce equity on the Balance
// Sheet. Detect by name pattern so the direction toggle pre-selects Debit.
const CONTRA_EQUITY_PATTERN = /drawing|drawings|withdrawal|withdrawals|owner.*draw|draw.*owner/i;

function defaultDirection(account: CoaRow | undefined): 'debit' | 'credit' {
  if (!account) return 'debit';
  // Contra-equity accounts (Drawings, Withdrawals) have debit normal balance.
  if (account.type === 'equity' && CONTRA_EQUITY_PATTERN.test(account.name)) return 'debit';
  return account.type === 'asset' || account.type === 'expense' ? 'debit' : 'credit';
}

// Phase 14.14s — codes moved to src/core/seeds/control-accounts.ts so the
// frontend, RPCs, and any future code path can refer to one source.
import {
  CONTROL_ACCOUNT_CODE_SET as CONTROL_ACCOUNT_CODES,
  CONTROL_ACCOUNT_CODES as CONTROL_CODE,
} from '@/core/seeds/control-accounts';

function fmt(n: number) {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── Type metadata — labels, colors, sign convention ─────────────────────────
const TYPE_META: Record<OpeningBalanceType, {
  label:      string;
  short:      string;
  description: string;
  contactType: 'customer' | 'supplier';
  /** Sign on the customer/supplier balance: +1 owes us, -1 we owe them. */
  signOnUs:   1 | -1;
  /** Color band on the row. */
  tint:       string;
  border:     string;
  text:       string;
}> = {
  ar_owed: {
    label: 'Customer owes us', short: 'AR',
    description: 'Unpaid invoice carried from the old system.',
    contactType: 'customer', signOnUs: 1,
    tint: 'var(--t-warn-soft)', border: 'var(--t-warn-border)', text: 'var(--t-warn)',
  },
  ap_owed: {
    label: 'We owe supplier', short: 'AP',
    description: 'Unpaid vendor bill carried from the old system.',
    contactType: 'supplier', signOnUs: -1,
    tint: 'var(--t-danger-soft)', border: 'var(--t-danger-border)', text: 'var(--sb-danger)',
  },
  customer_credit: {
    label: 'Customer credit on file', short: 'CUST CR',
    description: 'Customer overpaid us in the old system; sits as advance.',
    contactType: 'customer', signOnUs: -1,
    tint: 'var(--t-success-soft)', border: 'var(--t-success-border)', text: 'var(--sb-success)',
  },
  vendor_credit: {
    label: 'Our credit with supplier', short: 'SUPP CR',
    description: 'We overpaid the supplier in the old system; we hold the credit.',
    contactType: 'supplier', signOnUs: 1,
    tint: 'var(--t-info-soft)', border: 'var(--t-info-border)', text: 'var(--t-info)',
  },
};

// ── Phase 14.16b: VoidableStockRow — inventory "already posted" row with Void ──
function VoidableStockRow({
  row,
  onVoided,
}: {
  row: {
    stock_ledger_id: string;
    sku: string;
    product_name: string;
    warehouse_name: string;
    date: string;
    quantity: number;
    unit_cost: number;
    total_cost: number;
  };
  onVoided: () => void;
}) {
  const [voiding, setVoiding] = useState(false);
  const [error,   setError]   = useState<string | null>(null);

  async function handleVoid() {
    if (!window.confirm(
      `Void opening stock for ${row.product_name}?\n\n` +
      `This will reverse the GL journal entry and clear the stock record so ` +
      `you can re-post it with the correct equity account (3010).`
    )) return;
    setError(null);
    setVoiding(true);
    try {
      await getAdapter().stockLedger.voidOpeningStock(row.stock_ledger_id);
      onVoided();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Void failed');
    } finally {
      setVoiding(false);
    }
  }

  return (
    <tr className="border-b border-border-subtle last:border-0">
      <td className="px-5 py-2 font-mono text-brand-600">{row.sku}</td>
      <td className="px-5 py-2 text-ink-primary">{row.product_name}</td>
      <td className="px-5 py-2 text-ink-secondary">{row.warehouse_name}</td>
      <td className="px-5 py-2 text-ink-secondary">{row.date}</td>
      <td className="px-5 py-2 text-end font-mono">{row.quantity.toLocaleString()}</td>
      <td className="px-5 py-2 text-end font-mono">
        {row.unit_cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </td>
      <td className="px-5 py-2 text-end font-mono font-semibold text-ink-primary">
        {row.total_cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </td>
      <td className="px-5 py-2 text-end">
        {error ? (
          <span className="text-xs text-red-700" title={error}>Error</span>
        ) : (
          <button
            type="button"
            onClick={handleVoid}
            disabled={voiding}
            className="text-xs text-red-500 hover:text-red-700 hover:underline disabled:opacity-40"
          >
            {voiding ? '…' : 'Void'}
          </button>
        )}
      </td>
    </tr>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function OpeningBalancesPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const companyCurrency = useCompanyCurrency();   // Issue 1 — localize money to tenant currency
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: customers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn:  () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled:  !!company_id,
  });
  const { data: suppliers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn:  () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled:  !!company_id,
  });
  const { data: posted = [], isLoading: postedLoading, isError: postedError, error: postedErrorObj } = useQuery<OpeningBalanceListed[]>({
    queryKey: ['opening_balances_posted', company_id],
    queryFn:  () => getAdapter().openingBalances.listPosted(company_id!),
    enabled:  !!company_id,
  });
  // Phase 14.09b — chart of accounts + 3010 zero-check.
  const { data: coa = [] } = useQuery<CoaRow[]>({
    queryKey: ['coa', company_id],
    queryFn:  () => getAdapter().coa.list(company_id!),
    enabled:  !!company_id,
  });
  const { data: live3010 = 0 } = useQuery<number>({
    queryKey: ['ob_3010_balance', company_id],
    queryFn:  () => getAdapter().openingBalances.get3010Balance(company_id!),
    enabled:  !!company_id,
  });
  // Phase 14.09c — bank accounts for the per-bank opening picker.
  const { data: banks = [] } = useQuery<BankAccountRow[]>({
    queryKey: ['bank_accounts', company_id],
    queryFn:  () => getAdapter().bankAccounts.list(company_id!),
    enabled:  !!company_id,
  });

  // Phase 14.15 — products + warehouses for the Opening Inventory grid.
  const { data: allProducts = [] } = useQuery<ProductRow[]>({
    queryKey: ['products', company_id],
    queryFn:  () => getAdapter().products.list(company_id!),
    enabled:  !!company_id,
  });
  // Only goods-type products can hold stock.
  const goodsProducts = useMemo(
    () => allProducts.filter(p => p.type === 'goods' && p.is_active),
    [allProducts],
  );
  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn:  () => getAdapter().warehouses.list(company_id!),
    enabled:  !!company_id,
  });
  const {
    data: postedStock = [],
    isLoading: postedStockLoading,
    isError: postedStockError,
    refetch: refetchPostedStock,
  } = useQuery({
    queryKey: ['opening_stock_posted', company_id],
    queryFn:  () => getAdapter().stockLedger.listOpeningStock(company_id!),
    enabled:  !!company_id,
  });

  const coaById = useMemo(() => {
    const m: Record<string, CoaRow> = {};
    for (const a of coa) m[a.id] = a;
    return m;
  }, [coa]);

  // ── Drafts ────────────────────────────────────────────────────────────────
  const [rows, setRows] = useState<DraftRow[]>([emptyDraft()]);
  const [glRows, setGlRows] = useState<GlDraftRow[]>([emptyGlDraft()]);
  const [posting, setPosting] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  // Section tabs — the three migration grids are heavy; one at a time
  // keeps the page scannable instead of a 4-screen scroll.
  const [section, setSection] = useState<'arap' | 'gl' | 'inv'>('arap');

  const updateRow = (key: string, patch: Partial<DraftRow>) => {
    setRows(prev => prev.map(r => r._key === key ? { ...r, ...patch } : r));
  };
  const addRow    = () => setRows(prev => [...prev, emptyDraft()]);
  const removeRow = (key: string) => setRows(prev => prev.length === 1 ? prev : prev.filter(r => r._key !== key));
  const clearDone = () => setRows(prev => prev.filter(r => r.status !== 'done'));

  // Phase 14.09b — GL row mutators (mirror of the subsidiary helpers).
  const updateGlRow = (key: string, patch: Partial<GlDraftRow>) => {
    setGlRows(prev => prev.map(r => r._key === key ? { ...r, ...patch } : r));
  };
  const addGlRow    = () => setGlRows(prev => [...prev, emptyGlDraft()]);
  const removeGlRow = (key: string) => setGlRows(prev => prev.length === 1 ? prev : prev.filter(r => r._key !== key));
  const clearGlDone = () => setGlRows(prev => prev.filter(r => r.status !== 'done'));

  // Phase 14.15 — Inventory opening stock row state + mutators.
  const [invRows, setInvRows] = useState<InvDraftRow[]>([emptyInvDraft()]);
  const [invPosting, setInvPosting] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);

  const updateInvRow = (key: string, patch: Partial<InvDraftRow>) =>
    setInvRows(prev => prev.map(r => r._key === key ? { ...r, ...patch } : r));
  const addInvRow    = () => setInvRows(prev => [...prev, emptyInvDraft()]);
  const removeInvRow = (key: string) =>
    setInvRows(prev => prev.length === 1 ? prev : prev.filter(r => r._key !== key));
  const clearInvDone = () => setInvRows(prev => prev.filter(r => r.status !== 'done'));

  const isInvRowEmpty = (r: InvDraftRow) =>
    !r.product_id && !r.warehouse_id && !r.quantity.trim() && !r.unit_cost.trim();

  const validateInvRow = (r: InvDraftRow): string | null => {
    if (isInvRowEmpty(r)) return null;
    if (!r.product_id)   return 'Select a product';
    if (!r.warehouse_id) return 'Select a warehouse';
    const qty  = parseFloat(r.quantity);
    const cost = parseFloat(r.unit_cost);
    if (!isFinite(qty)  || qty  <= 0) return 'Quantity must be > 0';
    if (!isFinite(cost) || cost < 0)  return 'Unit cost cannot be negative';
    if (!r.date) return 'Date required';
    return null;
  };

  const invDraftRows   = invRows.filter(r => r.status !== 'done');
  const invValidations = invDraftRows.map(validateInvRow);
  const postableInv    = invDraftRows.filter(r => !isInvRowEmpty(r));
  const canPostInv     = postableInv.length > 0
    && invValidations.every(v => v === null)
    && !invPosting;

  const invTotal = useMemo(() =>
    invRows.reduce((s, r) => {
      if (r.status === 'done') return s;
      const qty  = parseFloat(r.quantity)   || 0;
      const cost = parseFloat(r.unit_cost)  || 0;
      return s + qty * cost;
    }, 0),
    [invRows],
  );

  async function postInvAll() {
    setInvError(null);
    setInvPosting(true);
    try {
      for (const r of [...invRows]) {
        if (r.status === 'done') continue;
        if (isInvRowEmpty(r))   continue;
        updateInvRow(r._key, { status: 'posting', error: undefined });
        try {
          await getAdapter().stockLedger.postOpeningStock({
            product_id:   r.product_id,
            warehouse_id: r.warehouse_id,
            quantity:     parseFloat(r.quantity),
            unit_cost:    parseFloat(r.unit_cost),
            date:         r.date,
          });
          updateInvRow(r._key, { status: 'done' });
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Failed';
          updateInvRow(r._key, { status: 'error', error: msg });
          setInvError(`Row failed: ${msg}. Earlier rows are saved. Fix and retry.`);
          setInvPosting(false);
          await refetchPostedStock();
          return;
        }
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['opening_stock_posted', company_id] }),
        qc.invalidateQueries({ queryKey: ['trial_balance'] }),
        qc.invalidateQueries({ queryKey: ['balance_sheet'] }),
        qc.invalidateQueries({ queryKey: ['dashboard_cards', company_id] }),
        qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] }),
      ]);
    } finally {
      setInvPosting(false);
    }
  }

  // Phase 14.15b — CSV bulk import for Opening Inventory.
  const [csvImportError, setCsvImportError] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  function handleInvCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    setCsvImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset so the same file can be re-uploaded after a fix.
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const lines = text.trim().split(/\r?\n/);
      if (lines.length < 2) {
        setCsvImportError('CSV is empty or has no data rows.');
        return;
      }

      // Detect delimiter (comma or semicolon)
      const header = lines[0];
      const delim  = header.includes(';') ? ';' : ',';

      // Build SKU → product lookup (case-insensitive)
      const skuMap = new Map<string, string>(); // sku.lower → product_id
      for (const p of goodsProducts) skuMap.set(p.sku.trim().toLowerCase(), p.id);

      // Build warehouse name → id lookup (case-insensitive)
      const whMap = new Map<string, string>(); // name.lower → warehouse_id
      for (const w of warehouses) whMap.set(w.name.trim().toLowerCase(), w.id);

      const newRows: InvDraftRow[] = [];
      const errors: string[] = [];

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        // Handle quoted fields with commas inside (simple CSV parse)
        const cols: string[] = [];
        let cur = '', inQ = false;
        for (let c = 0; c < line.length; c++) {
          const ch = line[c];
          if (ch === '"')       { inQ = !inQ; }
          else if (ch === delim && !inQ) { cols.push(cur.trim()); cur = ''; }
          else                  { cur += ch; }
        }
        cols.push(cur.trim());

        const [rawSku, rawWh, rawDate, rawQty, rawCost] = cols;

        const skuKey  = (rawSku  ?? '').trim().toLowerCase();
        const whKey   = (rawWh   ?? '').trim().toLowerCase();
        const dateVal = (rawDate ?? '').trim();
        const qty     = parseFloat(rawQty  ?? '');
        const cost    = parseFloat(rawCost ?? '');

        const rowLabel = `Row ${i + 1}`;
        const product_id   = skuMap.get(skuKey)  ?? '';
        const warehouse_id = whMap.get(whKey)    ?? '';

        if (!product_id)   errors.push(`${rowLabel}: SKU "${rawSku ?? ''}" not found in products.`);
        if (!warehouse_id) errors.push(`${rowLabel}: Warehouse "${rawWh ?? ''}" not found.`);
        if (!isFinite(qty)  || qty  <= 0) errors.push(`${rowLabel}: Quantity must be > 0.`);
        if (!isFinite(cost) || cost <  0) errors.push(`${rowLabel}: Unit cost cannot be negative.`);
        if (dateVal && !/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) errors.push(`${rowLabel}: Date must be YYYY-MM-DD.`);

        newRows.push({
          _key:        newKey(),
          product_id:  product_id  || '',
          warehouse_id: warehouse_id || '',
          date:        dateVal || todayIso(),
          quantity:    isFinite(qty)  ? String(qty)  : (rawQty  ?? ''),
          unit_cost:   isFinite(cost) ? String(cost) : (rawCost ?? ''),
          status:      'draft',
          error:       (!product_id || !warehouse_id) ? 'Lookup failed — fix above' : undefined,
        });
      }

      if (errors.length > 0) {
        setCsvImportError(errors.join(' • '));
      }

      if (newRows.length > 0) {
        // Replace any single blank starter row; otherwise append
        setInvRows(prev => {
          const hasOnlyBlank = prev.length === 1 && isInvRowEmpty(prev[0]) && prev[0].status === 'draft';
          return hasOnlyBlank ? newRows : [...prev, ...newRows];
        });
      }
    };
    reader.readAsText(file);
  }

  // Phase 14.09c — void a posted opening row.
  const [voidingId, setVoidingId] = useState<string | null>(null);
  async function voidRow(p: OpeningBalanceListed) {
    if (!p.void_doc_type) {
      setTopError('Cannot void this row (no doc-type tag). Reload and retry.');
      return;
    }
    const label = p.contact_name || p.account_name || p.doc_number;
    const reason = window.prompt(
      `Void opening row "${label}" (${p.doc_number})?\n\n` +
      'This reverses the underlying journal entry and marks the source ' +
      'document as void. The 3010 balance will return to where it was ' +
      'before this row was posted.\n\n' +
      'Optional reason for the audit log:',
    );
    if (reason === null) return;  // user cancelled
    setVoidingId(p.doc_id);
    setTopError(null);
    try {
      await getAdapter().openingBalances.void(p.doc_id, p.void_doc_type, reason || undefined);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['opening_balances_posted', company_id] }),
        qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] }),
        qc.invalidateQueries({ queryKey: ['bank_accounts', company_id] }),
        qc.invalidateQueries({ queryKey: ['invoices', company_id] }),
        qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] }),
        qc.invalidateQueries({ queryKey: ['payments', company_id] }),
        qc.invalidateQueries({ queryKey: ['open_invoices'] }),
        qc.invalidateQueries({ queryKey: ['open_bills'] }),
        qc.invalidateQueries({ queryKey: ['trial_balance'] }),
        qc.invalidateQueries({ queryKey: ['balance_sheet'] }),
      ]);
    } catch (e) {
      setTopError(`Void failed: ${e instanceof Error ? e.message : 'Unknown error'}`);
    } finally {
      setVoidingId(null);
    }
  }

  // ── Phase 14.14i — Edit a posted opening row ──────────────────────────────
  // Small-business reality: opening balances get tuned 5–10 times during
  // migration before the trial balance reconciles against the source data.
  // Forcing "void + add new draft + Post" every time is friction.
  //
  // What edit really does under the hood (preserves accounting integrity):
  //   1. Voids the original posted opening (reverses the JE — full audit
  //      trail, void reason captured as "Edited: replaced by new row").
  //   2. Re-posts a fresh opening with the new values (date / amount /
  //      doc# / notes — type and account/contact stay fixed; to change
  //      those, use void + new row).
  //
  // The result the operator sees: same row, new number. The result an
  // auditor sees: void JE + replacement JE, both timestamped and linked
  // via void reason. ACCA / CPA happy: no in-place mutation of any JE.
  const [editingPosted, setEditingPosted] = useState<OpeningBalanceListed | null>(null);
  const [editAmount, setEditAmount]   = useState('');
  const [editDate, setEditDate]       = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDocNum, setEditDocNum]   = useState('');
  const [editNotes, setEditNotes]     = useState('');
  const [editSaving, setEditSaving]   = useState(false);
  const [editError, setEditError]     = useState<string | null>(null);

  function openEdit(p: OpeningBalanceListed) {
    setEditingPosted(p);
    setEditAmount(String(p.amount));
    setEditDate(p.date);
    setEditDueDate(p.due_date ?? '');
    setEditDocNum(p.doc_number);
    setEditNotes('');
    setEditError(null);
  }

  function closeEdit() {
    setEditingPosted(null);
    setEditError(null);
  }

  async function saveEdit() {
    if (!editingPosted) return;
    const p = editingPosted;
    if (!p.void_doc_type) {
      setEditError('Cannot edit this row (no void tag). Please refresh.');
      return;
    }
    const newAmount = parseFloat(editAmount);
    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      setEditError('Amount must be a positive number.');
      return;
    }
    if (!editDate) {
      setEditError('Date is required.');
      return;
    }

    const isGl     = p.type === 'gl_debit'   || p.type === 'gl_credit';
    const isBank   = p.type === 'bank_debit' || p.type === 'bank_credit';
    const isAR     = p.type === 'ar_owed';
    const isAP     = p.type === 'ap_owed';
    const isSubsid = !isGl && !isBank;

    if (isSubsid && !editDocNum.trim()) {
      setEditError('Document number is required.');
      return;
    }

    setEditSaving(true);
    setEditError(null);
    try {
      const adapter = getAdapter();

      // Phase 14.14n — atomic void+repost via the new edit_opening_balance RPC.
      // Replaces the previous two-call orchestration that could leave the
      // operator with a voided original and no replacement if the second
      // call failed. Now both halves run inside one Postgres transaction —
      // either both commit or both roll back.
      if (isGl) {
        const direction: 'debit' | 'credit' = p.type === 'gl_debit' ? 'debit' : 'credit';
        const account = coa.find(c => c.code === p.account_code);
        if (!account) throw new Error(`Original GL account ${p.account_code} not found anymore`);
        await adapter.openingBalances.edit({
          doc_id:        p.doc_id,
          void_doc_type: p.void_doc_type,
          payload: {
            kind:       'gl',
            account_id: account.id,
            direction,
            amount:     newAmount,
            date:       editDate,
            notes:      editNotes.trim() || null,
          },
        });
      } else if (isBank) {
        const direction: 'debit' | 'credit' = p.type === 'bank_debit' ? 'debit' : 'credit';
        const account = coa.find(c => c.code === p.account_code);
        if (!account) throw new Error(`Bank's CoA account ${p.account_code} not found anymore`);
        const bank = banks.find(b => b.coa_account_id === account.id);
        if (!bank) throw new Error(`Bank account for ${p.account_code} not found anymore`);
        await adapter.openingBalances.edit({
          doc_id:        p.doc_id,
          void_doc_type: p.void_doc_type,
          payload: {
            kind:            'bank',
            bank_account_id: bank.id,
            direction,
            amount:          newAmount,
            date:            editDate,
            notes:           editNotes.trim() || null,
          },
        });
      } else {
        await adapter.openingBalances.edit({
          doc_id:        p.doc_id,
          void_doc_type: p.void_doc_type,
          payload: {
            kind:       'subsidiary',
            type:       p.type as OpeningBalanceType,
            contact_id: p.contact_id,
            doc_number: editDocNum.trim(),
            date:       editDate,
            due_date:   (isAR || isAP) ? (editDueDate || null) : null,
            amount:     newAmount,
            currency:   p.currency,
          },
        });
      }

      // Refresh everything affected.
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['opening_balances_posted', company_id] }),
        qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] }),
        qc.invalidateQueries({ queryKey: ['bank_accounts', company_id] }),
        qc.invalidateQueries({ queryKey: ['invoices', company_id] }),
        qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] }),
        qc.invalidateQueries({ queryKey: ['payments', company_id] }),
        qc.invalidateQueries({ queryKey: ['open_invoices'] }),
        qc.invalidateQueries({ queryKey: ['open_bills'] }),
        qc.invalidateQueries({ queryKey: ['trial_balance'] }),
        qc.invalidateQueries({ queryKey: ['balance_sheet'] }),
        qc.invalidateQueries({ queryKey: ['general_ledger'] }),
      ]);
      closeEdit();
    } catch (e) {
      // Phase 14.14n — atomic edit. If we got here, Postgres rolled back
      // both void and re-post; the original row is untouched. So the
      // 14.13i "original is voided, no replacement" footgun no longer applies.
      setEditError(
        e instanceof Error
          ? e.message
          : 'Edit failed. The original row was not touched — try again.'
      );
    } finally {
      setEditSaving(false);
    }
  }

  // Totals — group by type so the operator can see what they're about to post.
  const totals = useMemo(() => {
    const t = { ar_owed: 0, ap_owed: 0, customer_credit: 0, vendor_credit: 0 };
    for (const r of rows) {
      if (r.status === 'done') continue;
      const amt = parseFloat(r.amount) || 0;
      t[r.type] += amt;
    }
    // Subsidiary effect on 3010 (this batch only):
    //   ar_owed         Dr AR     Cr 3010   → -ar_owed         (Cr to 3010)
    //   ap_owed         Cr AP     Dr 3010   → +ap_owed         (Dr to 3010)
    //   customer_credit Cr 2400   Dr 3010   → +customer_credit (Dr to 3010)
    //   vendor_credit   Dr 1400   Cr 3010   → -vendor_credit   (Cr to 3010)
    const subsidiaryNet3010 = -t.ar_owed + t.ap_owed + t.customer_credit - t.vendor_credit;

    // Phase 14.09b — GL openings effect on 3010:
    //   debit  side → Dr account / Cr 3010  → -amount on 3010
    //   credit side → Cr account / Dr 3010  → +amount on 3010
    let glDebit = 0;
    let glCredit = 0;
    for (const r of glRows) {
      if (r.status === 'done') continue;
      const amt = parseFloat(r.amount) || 0;
      if (r.direction === 'debit') glDebit += amt;
      else glCredit += amt;
    }
    const glNet3010 = -glDebit + glCredit;
    const batchNet3010 = subsidiaryNet3010 + glNet3010;

    // After-post projection: where 3010 lands once this batch is posted.
    const projected3010 = (live3010 ?? 0) + batchNet3010;

    return { ...t, glDebit, glCredit, subsidiaryNet3010, glNet3010, batchNet3010, projected3010 };
  }, [rows, glRows, live3010]);

  // Phase 14.13c — "empty / untouched" detector. An empty row is one the
  // operator hasn't filled in yet (default first row, accidentally-added
  // extra row). We skip these during validation AND during postAll so a
  // half-filled wizard doesn't block the rest of the batch.
  //   Subsidiary: no contact picked AND no doc# AND no amount typed
  //   GL: no account/bank picked AND no amount typed
  const isSubsidiaryRowEmpty = (r: DraftRow): boolean =>
    !r.contact_id && !r.doc_number.trim() && !r.amount.trim();
  const isGlRowEmpty = (r: GlDraftRow): boolean =>
    !r.account_id && !r.bank_account_id && !r.amount.trim();

  // Per-row validation. The Post button is enabled when every NON-EMPTY
  // draft row passes — empty rows are skipped silently. Partial posts get
  // messy when one row fails halfway through, but skipping an obviously
  // untouched row is safe.
  const validateRow = (r: DraftRow): string | null => {
    if (isSubsidiaryRowEmpty(r)) return null;            // skipped, not invalid
    if (!r.contact_id) return 'Pick a contact';
    if (!r.doc_number.trim()) return 'Document number is required';
    if (!r.date) return 'Date is required';
    const amt = parseFloat(r.amount);
    if (!isFinite(amt) || amt <= 0) return 'Amount must be a positive number';
    if (r.date > todayIso()) return 'Date cannot be in the future';
    if (r.due_date && r.due_date < r.date) return 'Due date is before the document date';
    return null;
  };
  const draftRows = rows.filter(r => r.status !== 'done');
  const validations = draftRows.map(validateRow);

  // Phase 14.09b — GL row validation. Stricter than subsidiary: amount
  // must be positive, an account must be picked. Date must not be in
  // the future. Control-account warning is non-blocking (returns null
  // here; UI surfaces a soft warning separately).
  // Phase 14.13c — same empty-row skip applies here too.
  const validateGlRow = (r: GlDraftRow): string | null => {
    if (isGlRowEmpty(r)) return null;
    if (r.target === 'bank') {
      if (!r.bank_account_id) return 'Pick a bank account';
    } else {
      if (!r.account_id) return 'Pick a GL account';
      const acct = coaById[r.account_id];
      if (acct?.code === CONTROL_CODE.OPENING_EQUITY) return 'Cannot post against 3010 (it IS the contra account)';
    }
    if (!r.date) return 'Date is required';
    const amt = parseFloat(r.amount);
    if (!isFinite(amt) || amt <= 0) return 'Amount must be positive';
    if (r.date > todayIso()) return 'Date cannot be in the future';
    return null;
  };
  const glDraftRows = glRows.filter(r => r.status !== 'done');
  const glValidations = glDraftRows.map(validateGlRow);

  // Phase 14.13c — POSTABLE = draft & non-empty & validation OK. The
  // button label and count come from this number; empty rows stay in
  // the UI for the operator to fill in or remove, but don't block post.
  const postableSubsidiary = draftRows.filter(r => !isSubsidiaryRowEmpty(r));
  const postableGl         = glDraftRows.filter(r => !isGlRowEmpty(r));
  const totalDraft = postableSubsidiary.length + postableGl.length;
  const canPost = totalDraft > 0
    && validations.every(v => v === null)
    && glValidations.every(v => v === null)
    && !posting;

  // ── Post-all loop ────────────────────────────────────────────────────────
  // Posts each draft row one at a time so a mid-batch failure doesn't lose
  // earlier successes. Errors are captured per-row; the user can fix and retry.
  async function postAll() {
    setTopError(null);
    setPosting(true);
    const adapter = getAdapter();
    try {
      // ── 1. Subsidiary rows (AR / AP / advances) ──────────────────────────
      for (const r of [...rows]) {
        if (r.status === 'done') continue;
        // Phase 14.13c — skip untouched rows silently so a half-filled
        // wizard still posts the rows that ARE filled in.
        if (isSubsidiaryRowEmpty(r)) continue;
        setRows(prev => prev.map(x => x._key === r._key ? { ...x, status: 'posting', error: undefined } : x));
        try {
          const input: OpeningBalanceInput = {
            type:       r.type,
            contact_id: r.contact_id,
            doc_number: r.doc_number.trim(),
            date:       r.date,
            due_date:   r.due_date || null,
            amount:     parseFloat(r.amount),
            // Without this the RPC's own default ('AED') tagged an Indian
            // company's opening invoices, bills and payments as dirhams.
            currency:   companyCurrency,
            notes:      r.notes.trim() || null,
          };
          await adapter.openingBalances.post(input);
          setRows(prev => prev.map(x => x._key === r._key ? { ...x, status: 'done' } : x));
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Failed';
          setRows(prev => prev.map(x => x._key === r._key ? { ...x, status: 'error', error: msg } : x));
          setTopError(`Row "${r.doc_number || '(empty)'}" failed: ${msg}. Earlier rows are saved. Fix this row and re-Post.`);
          setPosting(false);
          await qc.invalidateQueries({ queryKey: ['opening_balances_posted', company_id] });
          await qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] });
          return;
        }
      }

      // ── 2. GL rows (Phase 14.09b + 14.09c bank variant) ──────────────────
      for (const r of [...glRows]) {
        if (r.status === 'done') continue;
        // Phase 14.13c — same empty-row skip on the GL side.
        if (isGlRowEmpty(r)) continue;
        setGlRows(prev => prev.map(x => x._key === r._key ? { ...x, status: 'posting', error: undefined } : x));
        try {
          if (r.target === 'bank') {
            const input: BankOpeningBalanceInput = {
              bank_account_id: r.bank_account_id,
              direction:       r.direction,
              amount:          parseFloat(r.amount),
              date:            r.date,
              notes:           r.notes.trim() || null,
            };
            await adapter.openingBalances.postBank(input);
          } else {
            const input: GLOpeningBalanceInput = {
              account_id: r.account_id,
              direction:  r.direction,
              amount:     parseFloat(r.amount),
              date:       r.date,
              notes:      r.notes.trim() || null,
            };
            await adapter.openingBalances.postGl(input);
          }
          setGlRows(prev => prev.map(x => x._key === r._key ? { ...x, status: 'done' } : x));
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Failed';
          setGlRows(prev => prev.map(x => x._key === r._key ? { ...x, status: 'error', error: msg } : x));
          const label = r.target === 'bank'
            ? (banks.find(b => b.id === r.bank_account_id)?.name ?? '?')
            : (() => { const a = coaById[r.account_id]; return `${a?.code ?? '?'} ${a?.name ?? ''}`; })();
          setTopError(`GL row "${label}" failed: ${msg}. Earlier rows are saved. Fix and re-Post.`);
          setPosting(false);
          await qc.invalidateQueries({ queryKey: ['opening_balances_posted', company_id] });
          await qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] });
          return;
        }
      }

      // ── 3. Refresh caches so the UI reflects new balances everywhere. ─
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['opening_balances_posted', company_id] }),
        qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] }),
        qc.invalidateQueries({ queryKey: ['invoices', company_id] }),
        qc.invalidateQueries({ queryKey: ['vendor_bills', company_id] }),
        qc.invalidateQueries({ queryKey: ['payments', company_id] }),
        qc.invalidateQueries({ queryKey: ['open_invoices'] }),
        qc.invalidateQueries({ queryKey: ['open_bills'] }),
        qc.invalidateQueries({ queryKey: ['trial_balance'] }),
        qc.invalidateQueries({ queryKey: ['balance_sheet'] }),
      ]);
    } finally {
      setPosting(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    // Ocean Teal (UI v1.1): page frame only — the wizard below (tabs, rows,
    // 3010 check, posting, voids) is unchanged and follows the scoped teal
    // palette.
    <OceanPage
      testid="opening-balances-ocean"
      back={<BackButton to="/settings" label={t('settingsNav.title')} />}
      title={t('settingsNav.items.opening_balances.title')}
      subtitle={<><span className="sb-pill" style={{ marginInlineEnd: 8 }}>{t('settingsPages.ob.migration')}</span>{t('settingsNav.items.opening_balances.desc')}</>}
      actions={<>
        <button
          type="button"
          className="sb-secondary-btn"
          onClick={() => navigate('/settings/import-export?module=openingBalances')}
          title={t('settingsPages.ob.bulk_title')}
        >
          ⤓ {t('settingsPages.ob.bulk')}
        </button>
        {/* Posts AR/AP + GL draft rows together (inventory has its own
            Post button inside its tab). Lives in the header so it stays
            reachable from any tab. */}
        <button type="button" className="sb-primary-btn" onClick={postAll} disabled={!canPost}>
          {posting ? t('settingsPages.ob.posting') : t('settingsPages.ob.post', { count: totalDraft })}
        </button>
      </>}
    >
      <div className="sb-ob-body">

      {/* ── 3010 migration check — the page's "am I done?" indicator ─────── */}
      <div className="rounded-card border border-border-subtle bg-surface-card px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-ink-tertiary ">
              3010 Opening Balance Equity — migration check
            </div>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="text-xs text-ink-secondary">Now:</span>
              <span className="font-mono text-sm font-medium text-ink-primary">
                {ccyLabel(companyCurrency)} {fmt(live3010)}
              </span>
              {(totals.batchNet3010 !== 0) && (
                <>
                  <span className="text-xs text-ink-secondary">After post:</span>
                  <span
                    className="font-mono text-sm font-semibold"
                    style={{ color: Math.abs(totals.projected3010) < 0.005 ? 'var(--sb-success)' : 'var(--sb-warning)' }}
                  >
                    {ccyLabel(companyCurrency)} {fmt(totals.projected3010)}
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex-1 max-w-md">
            {Math.abs(live3010) < 0.005 && totals.batchNet3010 === 0 ? (
              <div className="rounded-input bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                ✓ 3010 is at zero — your migration is fully balanced. Bookkeeper can now clear 3010 → 3100 Retained Earnings.
              </div>
            ) : Math.abs(totals.projected3010) < 0.005 && totals.batchNet3010 !== 0 ? (
              <div className="rounded-input bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                ✓ This batch will zero out 3010 — your trial balance migration becomes complete on post.
              </div>
            ) : (
              <div className="rounded-input bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                3010 is non-zero. After all opening balances are entered, this should sit at zero (the source TB was already balanced). Common things missing: cash on hand, bank openings, fixed assets, retained earnings.
              </div>
            )}
          </div>
        </div>
      </div>

      {topError && (
        <div className="rounded-card border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          {topError}
        </div>
      )}

      {/* ── Section tabs ──────────────────────────────────────────────────── */}
      <Tabs
        value={section}
        onChange={(v) => setSection(v as typeof section)}
        items={[
          { value: 'arap', label: 'Receivables & Payables', badge: postableSubsidiary.length || undefined },
          { value: 'gl',   label: 'GL & Bank Balances',     badge: postableGl.length || undefined },
          { value: 'inv',  label: 'Opening Inventory',      badge: postableInv.length || undefined },
        ]}
      />

      {section === 'arap' && (<>
      {/* Explainer card */}
      <div className="rounded-card border border-border-subtle bg-surface-card p-5 text-sm text-ink-secondary">
        <p>
          Use this wizard to enter <strong className="text-ink-primary">unpaid invoices, unpaid bills, or
          credits on file</strong> that already existed before you started using StockBolt.
        </p>
        <p className="mt-2">
          Each row posts as its own journal entry keyed to the <strong className="text-ink-primary">original document
          date</strong>, so AR / AP aging reports show the real age of the debt. Every entry offsets
          to <strong className="text-ink-primary">3010 Opening Balance Equity</strong> — the standard
          equity-holding account for migrations.
        </p>
        <p className="mt-2 text-xs text-ink-tertiary">
          No Revenue, COGS, VAT, or stock movement is posted. Re-run this wizard anytime to add more rows.
        </p>
      </div>

      {/* Totals strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {(['ar_owed','ap_owed','customer_credit','vendor_credit'] as OpeningBalanceType[]).map(t => {
          const meta = TYPE_META[t];
          const val  = totals[t];
          return (
            <div key={t} style={{
              border: `1px solid ${meta.border}`, background: meta.tint, color: meta.text,
              borderRadius: '12px', padding: '12px 14px',
            }}>
              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: 0 }}>
                {meta.short}
              </div>
              <div style={{ marginTop: '4px', fontSize: '17px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                {ccyLabel(companyCurrency)} {fmt(val)}
              </div>
              <div style={{ marginTop: '2px', fontSize: '12px', opacity: 0.85 }}>
                {meta.label}
              </div>
            </div>
          );
        })}
        <div style={{
          border: '1px solid var(--sb-primary)', background: 'var(--sb-primary-soft)', color: 'var(--sb-primary-dark)',
          borderRadius: '12px', padding: '12px 14px',
        }}>
          <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: 0 }}>
            Subsidiary net (this batch)
          </div>
          <div style={{ marginTop: '4px', fontSize: '17px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            {-totals.subsidiaryNet3010 >= 0 ? '+' : '−'}{ccyLabel(companyCurrency)} {fmt(Math.abs(totals.subsidiaryNet3010))}
          </div>
          <div style={{ marginTop: '2px', fontSize: '12px', opacity: 0.85 }}>
            {-totals.subsidiaryNet3010 >= 0
              ? 'net debit — customers / supplier-credits dominate'
              : 'net credit — supplier debts / customer-credits dominate'}
          </div>
        </div>
      </div>

      {/* Draft grid */}
      <div className="rounded-card border border-border-subtle bg-surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
          <h2 className="text-sm font-semibold text-ink-primary">Draft entries</h2>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={addRow} disabled={posting}>+ Add row</Button>
            {rows.some(r => r.status === 'done') && (
              <Button size="sm" variant="ghost" onClick={clearDone} disabled={posting}>Clear completed</Button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-muted text-xs text-ink-tertiary">
                <th className="px-3 py-2 text-start font-medium w-[170px]">Type</th>
                <th className="px-3 py-2 text-start font-medium w-[220px]">Contact</th>
                <th className="px-3 py-2 text-start font-medium w-[140px]">Doc #</th>
                <th className="px-3 py-2 text-start font-medium w-[130px]">Original date</th>
                <th className="px-3 py-2 text-start font-medium w-[130px]">Due date</th>
                <th className="px-3 py-2 text-end   font-medium w-[120px]">Amount</th>
                <th className="px-3 py-2 text-start font-medium">Notes</th>
                <th className="px-3 py-2 text-end   font-medium w-[80px]"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const meta = TYPE_META[r.type];
                const contacts = meta.contactType === 'customer' ? customers : suppliers;
                const err = r.status === 'draft' ? validations[draftRows.indexOf(r)] : null;
                // Phase 14.13c — show a faint "skip" hint on empty rows so the
                // operator understands they won't be posted.
                const isEmpty = r.status === 'draft' && isSubsidiaryRowEmpty(r);
                const isDone   = r.status === 'done';
                const isPosting = r.status === 'posting';
                const isError  = r.status === 'error';
                return (
                  <tr key={r._key} className="border-b border-border-subtle last:border-0"
                      style={{ opacity: isDone ? 0.55 : 1, background: isError ? 'var(--t-danger-soft)' : undefined }}>
                    <td className="px-3 py-2">
                      <select
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.type}
                        disabled={isDone || isPosting}
                        onChange={e => updateRow(r._key, {
                          type: e.target.value as OpeningBalanceType,
                          contact_id: '',   // reset contact when type changes
                        })}
                      >
                        <option value="ar_owed">Customer owes us (AR)</option>
                        <option value="ap_owed">We owe supplier (AP)</option>
                        <option value="customer_credit">Customer credit on file</option>
                        <option value="vendor_credit">Our credit with supplier</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.contact_id}
                        disabled={isDone || isPosting}
                        onChange={e => updateRow(r._key, { contact_id: e.target.value })}
                      >
                        <option value="">— select {meta.contactType} —</option>
                        {contacts.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        placeholder="INV-OLD-441"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm font-mono"
                        value={r.doc_number}
                        disabled={isDone || isPosting}
                        onChange={e => updateRow(r._key, { doc_number: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.date}
                        disabled={isDone || isPosting}
                        onChange={e => updateRow(r._key, { date: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.due_date}
                        disabled={isDone || isPosting || r.type === 'customer_credit' || r.type === 'vendor_credit'}
                        onChange={e => updateRow(r._key, { due_date: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number" step="0.01" min="0"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm text-end font-mono"
                        value={r.amount}
                        disabled={isDone || isPosting}
                        onChange={e => updateRow(r._key, { amount: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        placeholder="Optional"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.notes}
                        disabled={isDone || isPosting}
                        onChange={e => updateRow(r._key, { notes: e.target.value })}
                      />
                      {err && (
                        <div className="mt-1 text-xs text-red-700">{err}</div>
                      )}
                      {isError && r.error && (
                        <div className="mt-1 text-xs text-red-700 font-medium">{r.error}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-end">
                      {isDone ? (
                        <span className="rounded-pill bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          ✓ Posted
                        </span>
                      ) : isPosting ? (
                        <span className="text-xs text-ink-tertiary">…</span>
                      ) : (
                        <div className="flex flex-col items-end gap-0.5">
                          {isEmpty && (
                            <span
                              className="text-xs text-ink-tertiary italic"
                              title="No data entered — this row will be skipped on Post"
                            >Empty · will skip</span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeRow(r._key)}
                            disabled={rows.length === 1}
                            className="text-xs text-ink-tertiary hover:text-red-700 disabled:opacity-40"
                            title={rows.length === 1 ? 'Keep at least one row' : 'Remove row'}
                          >Remove</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      </>)}

      {/* ── Phase 14.09b: GL opening balances grid ────────────────────────── */}
      {section === 'gl' && (<>
      <div className="rounded-card border border-border-subtle bg-surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-ink-primary">General ledger balances</h2>
            <span className="rounded-pill bg-surface-muted px-2 py-0.5 text-xs font-semibold text-ink-secondary ">
              Fixed · Long-term · Capital
            </span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={addGlRow} disabled={posting}>+ Add GL row</Button>
            {glRows.some(r => r.status === 'done') && (
              <Button size="sm" variant="ghost" onClick={clearGlDone} disabled={posting}>Clear completed</Button>
            )}
          </div>
        </div>

        <div className="px-5 py-3 text-xs text-ink-tertiary border-b border-border-subtle bg-surface-muted">
          Direct postings against any chart-of-accounts row — cash on hand, bank
          balances, fixed assets, accumulated depreciation, long-term loans,
          owner&apos;s capital, retained earnings. Each row posts Dr/Cr the
          account with the opposite leg landing on 3010 Opening Balance Equity.
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-muted text-xs text-ink-tertiary">
                <th className="px-3 py-2 text-start font-medium w-[320px]">Account / Bank</th>
                <th className="px-3 py-2 text-start font-medium w-[130px]">Date</th>
                <th className="px-3 py-2 text-start font-medium w-[160px]">Direction</th>
                <th className="px-3 py-2 text-end   font-medium w-[140px]">Amount</th>
                <th className="px-3 py-2 text-start font-medium">Notes</th>
                <th className="px-3 py-2 text-end   font-medium w-[80px]"></th>
              </tr>
            </thead>
            <tbody>
              {glRows.map(r => {
                const acct = coaById[r.account_id];
                const err = r.status === 'draft' ? glValidations[glDraftRows.indexOf(r)] : null;
                const isControlAccount = r.target === 'coa' && acct && CONTROL_ACCOUNT_CODES.has(acct.code);
                const isDone   = r.status === 'done';
                const isPosting = r.status === 'posting';
                const isError  = r.status === 'error';
                const isEmpty  = r.status === 'draft' && isGlRowEmpty(r);
                return (
                  <tr key={r._key} className="border-b border-border-subtle last:border-0"
                      style={{ opacity: isDone ? 0.55 : 1, background: isError ? 'var(--t-danger-soft)' : undefined }}>
                    <td className="px-3 py-2">
                      {/* Phase 14.09c — segmented toggle: CoA vs Bank account */}
                      <div className="mb-1 inline-flex rounded border border-border-strong overflow-hidden text-xs font-semibold">
                        <button
                          type="button"
                          disabled={isDone || isPosting}
                          onClick={() => updateGlRow(r._key, {
                            target: 'coa', bank_account_id: '',
                          })}
                          style={{
                            padding: '7px 12px',
                            background: r.target === 'coa' ? 'var(--sb-primary-soft)' : 'var(--sb-surface)',
                            color:      r.target === 'coa' ? 'var(--sb-primary-dark)' : 'var(--sb-text-secondary)',
                            cursor: isDone || isPosting ? 'not-allowed' : 'pointer',
                          }}
                        >CoA account</button>
                        <button
                          type="button"
                          disabled={isDone || isPosting || banks.length === 0}
                          onClick={() => updateGlRow(r._key, {
                            target: 'bank', account_id: '',
                          })}
                          title={banks.length === 0 ? 'Add a bank account in Settings → Bank Accounts first' : 'Pick a specific bank account'}
                          style={{
                            padding: '7px 12px', borderInlineStart: '1px solid rgb(var(--c-border-strong))',
                            background: r.target === 'bank' ? 'var(--t-success-soft)' : 'var(--sb-surface)',
                            color:      r.target === 'bank' ? 'var(--sb-success)' : 'var(--sb-text-secondary)',
                            cursor: isDone || isPosting || banks.length === 0 ? 'not-allowed' : 'pointer',
                            opacity: banks.length === 0 ? 0.5 : 1,
                          }}
                        >Bank account</button>
                      </div>
                      {r.target === 'bank' ? (
                        <select
                          className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                          value={r.bank_account_id}
                          disabled={isDone || isPosting}
                          onChange={e => updateGlRow(r._key, {
                            bank_account_id: e.target.value,
                            direction: 'debit',           // bank openings are nearly always Dr
                          })}
                        >
                          <option value="">— select bank account —</option>
                          {banks.map(b => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                          ))}
                        </select>
                      ) : (
                        <select
                          className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                          value={r.account_id}
                          disabled={isDone || isPosting}
                          onChange={e => {
                            const id = e.target.value;
                            const a = coaById[id];
                            updateGlRow(r._key, {
                              account_id: id,
                              direction: defaultDirection(a),
                            });
                          }}
                        >
                          <option value="">— select GL account —</option>
                          {/* Phase 14.13b — tree-sort within each type group so
                                sub-accounts appear indented under their parent. */}
                          {(['asset','liability','equity','income','expense'] as const).map(group => {
                            const accountsInGroup = coa.filter(a => a.type === group && a.is_active);
                            if (accountsInGroup.length === 0) return null;
                            const tree = buildCoaTreeOptions(accountsInGroup);
                            return (
                              <optgroup key={group} label={group[0].toUpperCase() + group.slice(1) + 's'}>
                                {tree.map(({ row, depth }) => (
                                  <option key={row.id} value={row.id}>
                                    {coaOptionLabel(row, depth)}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </select>
                      )}
                      {isControlAccount && acct && (
                        <div className="mt-1 text-xs text-amber-700">
                          ⚠ {acct.code} is a control account.{' '}
                          {acct.code === CONTROL_CODE.AR                && 'Use the AR rows above for per-customer detail.'}
                          {acct.code === CONTROL_CODE.AP                && 'Use the AP rows above for per-supplier detail.'}
                          {acct.code === CONTROL_CODE.CUSTOMER_ADVANCES && 'Use Customer-credit rows above.'}
                          {acct.code === CONTROL_CODE.VENDOR_ADVANCES   && 'Use Vendor-credit rows above.'}
                          {acct.code === CONTROL_CODE.INVENTORY         && 'Use the inventory wizard so MAC + stock_ledger stay consistent.'}
                          {acct.code === '1100' && 'Pick the specific bank via the Bank-account toggle so the recon report stays in sync.'}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.date}
                        disabled={isDone || isPosting}
                        onChange={e => updateGlRow(r._key, { date: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-3 text-sm">
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            checked={r.direction === 'debit'}
                            disabled={isDone || isPosting}
                            onChange={() => updateGlRow(r._key, { direction: 'debit' })}
                          />
                          <span style={{ color: 'var(--sb-primary-dark)', fontWeight: r.direction === 'debit' ? 600 : 400 }}>Debit</span>
                        </label>
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            checked={r.direction === 'credit'}
                            disabled={isDone || isPosting}
                            onChange={() => updateGlRow(r._key, { direction: 'credit' })}
                          />
                          <span style={{ color: 'var(--t-warn)', fontWeight: r.direction === 'credit' ? 600 : 400 }}>Credit</span>
                        </label>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number" step="0.01" min="0"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm text-end font-mono"
                        value={r.amount}
                        disabled={isDone || isPosting}
                        onChange={e => updateGlRow(r._key, { amount: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        placeholder="Optional (e.g. 'Toyota Hilux purchased 2024')"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.notes}
                        disabled={isDone || isPosting}
                        onChange={e => updateGlRow(r._key, { notes: e.target.value })}
                      />
                      {err && (
                        <div className="mt-1 text-xs text-red-700">{err}</div>
                      )}
                      {isError && r.error && (
                        <div className="mt-1 text-xs text-red-700 font-medium">{r.error}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-end">
                      {isDone ? (
                        <span className="rounded-pill bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          ✓ Posted
                        </span>
                      ) : isPosting ? (
                        <span className="text-xs text-ink-tertiary">…</span>
                      ) : (
                        <div className="flex flex-col items-end gap-0.5">
                          {isEmpty && (
                            <span
                              className="text-xs text-ink-tertiary italic"
                              title="No data entered — this row will be skipped on Post"
                            >Empty · will skip</span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeGlRow(r._key)}
                            disabled={glRows.length === 1}
                            className="text-xs text-ink-tertiary hover:text-red-700 disabled:opacity-40"
                            title={glRows.length === 1 ? 'Keep at least one row' : 'Remove row'}
                          >Remove</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {/* Sum row */}
              {glDraftRows.length > 0 && (
                <tr className="bg-surface-muted">
                  <td className="px-3 py-2 text-xs text-ink-tertiary font-semibold" colSpan={2}>
                    GL openings — this batch
                  </td>
                  <td className="px-3 py-2 text-xs text-ink-secondary">
                    Dr <span className="font-mono">{fmt(totals.glDebit)}</span>
                    <span className="mx-2 text-ink-tertiary">·</span>
                    Cr <span className="font-mono">{fmt(totals.glCredit)}</span>
                  </td>
                  <td className="px-3 py-2 text-end text-xs text-ink-secondary">
                    Net <span className="font-mono font-semibold">{fmt(Math.abs(totals.glDebit - totals.glCredit))}</span>
                    {totals.glDebit !== totals.glCredit && (
                      <span className="ml-1 text-amber-700">
                        ({totals.glDebit > totals.glCredit ? 'Dr heavy' : 'Cr heavy'})
                      </span>
                    )}
                  </td>
                  <td />
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      </>)}

      {/* ── Phase 14.15: Opening Inventory grid ──────────────────────────── */}
      {section === 'inv' && (<>
      <div className="rounded-card border border-border-subtle bg-surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-ink-primary">Opening Inventory</h2>
            <span className="rounded-pill bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ">
              Stock · COGS
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm" variant="ghost"
              onClick={() => csvInputRef.current?.click()}
              disabled={invPosting}
              title="Upload a CSV file to populate rows"
            >
              ↑ Upload CSV
            </Button>
            <Button
              size="sm" variant="ghost"
              onClick={downloadInvTemplate}
              title="Download a CSV template to fill in"
            >
              ↓ Template
            </Button>
            <Button size="sm" variant="ghost" onClick={addInvRow} disabled={invPosting}>+ Add row</Button>
            {invRows.some(r => r.status === 'done') && (
              <Button size="sm" variant="ghost" onClick={clearInvDone} disabled={invPosting}>Clear done</Button>
            )}
            <Button size="sm" onClick={postInvAll} disabled={!canPostInv}>
              {invPosting
                ? 'Posting…'
                : `Post ${postableInv.length} item${postableInv.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>

        {/* Hidden CSV file input */}
        <input
          ref={csvInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={handleInvCsvUpload}
        />

        {/* Accounting warning — only show when no items posted yet */}
        {postedStock.length === 0 && (
          <div className="mx-5 mt-4 rounded-card border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <p className="font-semibold mb-1">⚠️ Important — void your lump-sum entry first</p>
            <p>
              If you already posted a 300,000 lump-sum GL entry for inventory (e.g. JE-1003),{' '}
              <strong>void it first</strong> from the Already posted panel on the GL &amp; Bank Balances tab.
              Then post item-level entries here. Failing to void first will double-count
              the inventory value on your Balance Sheet.
            </p>
          </div>
        )}

        <div className="px-5 py-3 text-xs text-ink-tertiary border-b border-border-subtle bg-surface-muted">
          Enter each inventory item with its opening quantity and unit cost. Each row posts a
          {' '}<strong className="text-ink-secondary">stock_ledger entry</strong> (sets qty + MAC cost) and
          a <strong className="text-ink-secondary">GL journal entry</strong> (Dr 1300 Inventory / Cr 3200 Owner's Equity).
          One-shot per product — if a product already has stock history, use Inventory Adjustment instead.
          {' '}For many items, use <strong className="text-ink-secondary">Upload CSV</strong>.
        </div>

        {invError && (
          <div className="mx-5 mt-3 rounded-card border border-red-300 bg-red-50 px-4 py-2 text-xs text-red-800">
            {invError}
          </div>
        )}

        {csvImportError && (
          <div className="mx-5 mt-3 rounded-card border border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            <p className="font-semibold mb-1">CSV import issues — rows were still loaded, fix highlighted fields:</p>
            <p className="whitespace-pre-wrap">{csvImportError.split(' • ').join('\n')}</p>
            <button
              type="button"
              className="mt-2 text-amber-700 underline"
              onClick={() => setCsvImportError(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-muted text-xs text-ink-tertiary">
                <th className="px-3 py-2 text-start font-medium w-[260px]">Product</th>
                <th className="px-3 py-2 text-start font-medium w-[170px]">Warehouse</th>
                <th className="px-3 py-2 text-start font-medium w-[130px]">Date</th>
                <th className="px-3 py-2 text-end   font-medium w-[110px]">Qty</th>
                <th className="px-3 py-2 text-end   font-medium w-[120px]">Unit Cost</th>
                <th className="px-3 py-2 text-end   font-medium w-[120px]">Total</th>
                <th className="px-3 py-2 text-end   font-medium w-[80px]"></th>
              </tr>
            </thead>
            <tbody>
              {invRows.map((r) => {
                const err      = r.status === 'draft' ? invValidations[invDraftRows.indexOf(r)] : null;
                const isDone   = r.status === 'done';
                const isPosting = r.status === 'posting';
                const isError  = r.status === 'error';
                const isEmpty  = r.status === 'draft' && isInvRowEmpty(r);
                const qty      = parseFloat(r.quantity)  || 0;
                const cost     = parseFloat(r.unit_cost) || 0;
                const rowTotal = qty * cost;
                // Products already in "done" rows of this session or already posted
                // should be greyed out in the dropdown (not blocked — let DB guard fire).
                return (
                  <tr key={r._key} className="border-b border-border-subtle last:border-0"
                      style={{ opacity: isDone ? 0.55 : 1, background: isError ? 'var(--t-danger-soft)' : undefined }}>
                    {/* Product */}
                    <td className="px-3 py-2">
                      <select
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.product_id}
                        disabled={isDone || isPosting}
                        onChange={e => updateInvRow(r._key, { product_id: e.target.value })}
                      >
                        <option value="">— select product —</option>
                        {goodsProducts.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.sku} — {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    {/* Warehouse */}
                    <td className="px-3 py-2">
                      <select
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.warehouse_id}
                        disabled={isDone || isPosting}
                        onChange={e => updateInvRow(r._key, { warehouse_id: e.target.value })}
                      >
                        <option value="">— select —</option>
                        {warehouses.map(w => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                    </td>
                    {/* Date */}
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm"
                        value={r.date}
                        disabled={isDone || isPosting}
                        onChange={e => updateInvRow(r._key, { date: e.target.value })}
                      />
                    </td>
                    {/* Qty */}
                    <td className="px-3 py-2">
                      <input
                        type="number" step="0.001" min="0"
                        placeholder="0"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm text-end font-mono"
                        value={r.quantity}
                        disabled={isDone || isPosting}
                        onChange={e => updateInvRow(r._key, { quantity: e.target.value })}
                      />
                    </td>
                    {/* Unit Cost */}
                    <td className="px-3 py-2">
                      <input
                        type="number" step="0.01" min="0"
                        placeholder="0.00"
                        className="w-full border border-border-strong rounded px-2 py-1 text-sm text-end font-mono"
                        value={r.unit_cost}
                        disabled={isDone || isPosting}
                        onChange={e => updateInvRow(r._key, { unit_cost: e.target.value })}
                      />
                    </td>
                    {/* Total (computed) */}
                    <td className="px-3 py-2 text-end font-mono text-sm text-ink-secondary">
                      {rowTotal > 0 ? fmt(rowTotal) : '—'}
                    </td>
                    {/* Actions */}
                    <td className="px-3 py-2 text-end">
                      {isDone ? (
                        <span className="rounded-pill bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          ✓ Posted
                        </span>
                      ) : isPosting ? (
                        <span className="text-xs text-ink-tertiary">…</span>
                      ) : (
                        <div className="flex flex-col items-end gap-0.5">
                          {isEmpty && (
                            <span className="text-xs text-ink-tertiary italic">Empty · skip</span>
                          )}
                          {err && (
                            <span className="text-xs text-red-700">{err}</span>
                          )}
                          {isError && r.error && (
                            <span className="text-xs text-red-700 font-medium">{r.error}</span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeInvRow(r._key)}
                            disabled={invRows.length === 1}
                            className="text-xs text-ink-tertiary hover:text-red-700 disabled:opacity-40"
                          >Remove</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {/* Totals footer */}
              {postableInv.length > 0 && (
                <tr className="bg-surface-muted border-t-2 border-border-subtle">
                  <td colSpan={4} className="px-3 py-2 text-xs font-semibold text-ink-tertiary ">
                    {postableInv.length} item{postableInv.length === 1 ? '' : 's'} — inventory total
                  </td>
                  <td />
                  <td className="px-3 py-2 text-end font-mono font-semibold text-sm text-ink-primary">
                    {fmt(invTotal)}
                  </td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Already-posted inventory sub-panel */}
        <div className="border-t border-border-subtle">
          <div className="flex items-center justify-between px-5 py-3 bg-surface-muted/50">
            <span className="text-xs font-semibold text-ink-secondary ">
              Already posted — inventory
            </span>
            <span className="text-xs text-ink-tertiary">
              {postedStock.length} item{postedStock.length === 1 ? '' : 's'}
              {postedStock.length > 0 && (
                <> · Total {fmt(postedStock.reduce((s, r) => s + r.total_cost, 0))}</>
              )}
            </span>
          </div>
          {postedStockLoading ? (
            <p className="px-5 py-3 text-xs text-ink-tertiary">Loading…</p>
          ) : postedStockError ? (
            <p className="px-5 py-3 text-xs text-red-700">
              Failed to load. Refresh the page.
            </p>
          ) : postedStock.length === 0 ? (
            <p className="px-5 py-3 text-xs text-ink-tertiary">
              No opening stock posted yet. Add items above and click Post.
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-tertiary">
                  <th className="px-5 py-2 text-start font-medium">SKU</th>
                  <th className="px-5 py-2 text-start font-medium">Product</th>
                  <th className="px-5 py-2 text-start font-medium">Warehouse</th>
                  <th className="px-5 py-2 text-start font-medium">Date</th>
                  <th className="px-5 py-2 text-end   font-medium">Qty</th>
                  <th className="px-5 py-2 text-end   font-medium">Unit Cost</th>
                  <th className="px-5 py-2 text-end   font-medium">Total</th>
                  <th className="px-5 py-2 text-end   font-medium w-16"></th>
                </tr>
              </thead>
              <tbody>
                {postedStock.map(s => (
                  <VoidableStockRow
                    key={s.stock_ledger_id}
                    row={s}
                    onVoided={() => {
                      qc.invalidateQueries({ queryKey: ['opening_stock_posted', company_id] });
                      qc.invalidateQueries({ queryKey: ['trial_balance'] });
                      qc.invalidateQueries({ queryKey: ['balance_sheet'] });
                      qc.invalidateQueries({ queryKey: ['dashboard_cards', company_id] });
                      qc.invalidateQueries({ queryKey: ['ob_3010_balance', company_id] });
                    }}
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      </>)}

      {/* Already posted panel — lists subsidiary + GL + bank docs, so it
          accompanies both the AR/AP and GL tabs. */}
      {section !== 'inv' && (
      <div className="rounded-card border border-border-subtle bg-surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
          <h2 className="text-sm font-semibold text-ink-primary">Already posted</h2>
          <span className="text-xs text-ink-tertiary">{posted.length} document{posted.length === 1 ? '' : 's'}</span>
        </div>
        {postedLoading ? (
          <p className="px-5 py-4 text-sm text-ink-secondary">Loading…</p>
        ) : postedError ? (
          <p className="px-5 py-4 text-sm text-red-700">
            Failed to load posted entries: {String((postedErrorObj as Error)?.message ?? postedErrorObj)}.
            {' '}Please refresh the page.
          </p>
        ) : posted.length === 0 ? (
          <p className="px-5 py-4 text-sm text-ink-tertiary">
            Nothing posted yet. Add rows above and click <strong>Post</strong> to migrate them.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-muted text-xs text-ink-tertiary">
                <th className="px-3 py-2 text-start font-medium">Type</th>
                <th className="px-3 py-2 text-start font-medium">Contact / Account</th>
                <th className="px-3 py-2 text-start font-medium">Doc #</th>
                <th className="px-3 py-2 text-start font-medium">Date</th>
                <th className="px-3 py-2 text-end   font-medium">Amount</th>
                <th className="px-3 py-2 text-start font-medium">Status</th>
                <th className="px-3 py-2 text-end   font-medium w-[80px]"></th>
              </tr>
            </thead>
            <tbody>
              {posted.map(p => {
                // Pill style per type. GL + bank rows have no contact; show
                // the CoA account / bank name in the "Contact" column.
                const isGl   = p.type === 'gl_debit'   || p.type === 'gl_credit';
                const isBank = p.type === 'bank_debit' || p.type === 'bank_credit';
                const pill = isGl
                  ? {
                      short: p.type === 'gl_debit' ? 'GL Dr' : 'GL Cr',
                      tint:   p.type === 'gl_debit' ? 'var(--sb-primary-soft)' : 'var(--t-warn-soft)',
                      border: p.type === 'gl_debit' ? 'rgb(var(--c-brand-300))' : 'var(--t-warn-border)',
                      text:   p.type === 'gl_debit' ? 'var(--sb-primary-dark)' : 'var(--sb-warning)',
                    }
                  : isBank
                  ? {
                      short: p.type === 'bank_debit' ? 'BANK Dr' : 'BANK Cr',
                      tint:   p.type === 'bank_debit' ? 'var(--t-success-soft)' : 'var(--t-danger-soft)',
                      border: p.type === 'bank_debit' ? 'var(--t-success-border)' : 'var(--t-danger-border)',
                      text:   p.type === 'bank_debit' ? 'var(--sb-success)' : 'var(--sb-danger)',
                    }
                  : TYPE_META[p.type as OpeningBalanceType];
                const subjectLabel = isGl
                  ? `${p.account_code ?? ''} — ${p.account_name ?? ''}`.replace(/^—\s+/, '').trim()
                  : isBank
                  ? (p.account_name || p.account_code || '—')
                  : p.contact_name;
                const canVoid = !!p.void_doc_type;
                const isVoiding = voidingId === p.doc_id;
                return (
                  <tr key={p.doc_id} className="border-b border-border-subtle last:border-0"
                      style={{ opacity: isVoiding ? 0.5 : 1 }}>
                    <td className="px-3 py-2">
                      <span style={{
                        display: 'inline-block', padding: '2px 8px',
                        borderRadius: '999px', fontSize: '12px', fontWeight: 600,
                        background: pill.tint, color: pill.text, border: `1px solid ${pill.border}`,
                      }}>{pill.short}</span>
                    </td>
                    <td className="px-3 py-2 text-ink-secondary">{subjectLabel || '—'}</td>
                    <td className="px-3 py-2 font-mono text-xs text-brand-600">{p.doc_number}</td>
                    <td className="px-3 py-2 text-ink-secondary">{p.date}</td>
                    <td className="px-3 py-2 text-end font-mono text-ink-primary">
                      {ccyLabel(p.currency)} {fmt(p.amount)}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-tertiary capitalize">{p.status}</td>
                    <td className="px-3 py-2 text-end">
                      <div className="flex items-center justify-end gap-3">
                        {canVoid && p.status !== 'void' && (
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            disabled={isVoiding}
                            className="text-xs text-brand-600 hover:text-brand-800 font-medium disabled:opacity-40"
                            title="Edit amount / date — voids the original and posts a replacement (full audit trail)"
                          >Edit</button>
                        )}
                        {canVoid && (
                          <button
                            type="button"
                            onClick={() => voidRow(p)}
                            disabled={isVoiding}
                            className="text-xs text-red-700 hover:text-red-800 font-medium disabled:opacity-40"
                            title="Reverse this opening row + mark the underlying doc void"
                          >{isVoiding ? '…' : 'Void'}</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      )}

      {/* ── Phase 14.14i — Edit-posted modal ──────────────────────────────
            Edits an already-posted opening row via void + repost. Clean
            audit trail (both JEs preserved) but the operator just sees a
            single row that "updated" — the right balance between
            accounting purity and small-business UX. */}
      {editingPosted && (() => {
        const p = editingPosted;
        const isGl     = p.type === 'gl_debit'   || p.type === 'gl_credit';
        const isBank   = p.type === 'bank_debit' || p.type === 'bank_credit';
        const isAR     = p.type === 'ar_owed';
        const isAP     = p.type === 'ap_owed';
        const isSubsid = !isGl && !isBank;
        const subjectLabel = isGl || isBank
          ? `${p.account_code ?? ''} — ${p.account_name ?? ''}`.replace(/^—\s+/, '').trim()
          : p.contact_name;
        const direction = (p.type === 'gl_debit' || p.type === 'bank_debit')
          ? 'Debit'
          : (p.type === 'gl_credit' || p.type === 'bank_credit')
          ? 'Credit'
          : null;
        return (
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => { if (e.target === e.currentTarget && !editSaving) closeEdit(); }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-card border border-border-subtle bg-surface-card shadow-2xl">
              <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3">
                <h3 className="text-sm font-semibold text-ink-primary">Edit opening balance</h3>
                <button
                  type="button"
                  onClick={closeEdit}
                  disabled={editSaving}
                  className="text-ink-tertiary hover:text-ink-primary disabled:opacity-40"
                  aria-label="Close"
                >×</button>
              </div>

              <div className="px-5 py-4 space-y-4">
                <div className="rounded-card bg-surface-muted/60 px-3 py-2 text-xs text-ink-secondary">
                  <div><strong className="text-ink-primary">{subjectLabel || '—'}</strong></div>
                  <div className="mt-0.5">
                    Original: <span className="font-mono">{p.doc_number}</span>
                    {direction && <> · <span>{direction}</span></>}
                    {' · '}
                    <span className="font-mono">{ccyLabel(p.currency)} {p.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="mt-1 text-ink-tertiary">
                    Saving voids the original and posts a replacement. Both stay in the audit trail.
                  </div>
                </div>

                {isSubsid && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">Document #</label>
                    <input
                      type="text"
                      value={editDocNum}
                      onChange={(e) => setEditDocNum(e.target.value)}
                      disabled={editSaving}
                      placeholder="INV-OLD-441"
                      className="h-9 w-full rounded-card border border-border-subtle bg-surface-card px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">Date</label>
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      disabled={editSaving}
                      className="h-9 w-full rounded-card border border-border-subtle bg-surface-card px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  {(isAR || isAP) && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-secondary">Due date</label>
                      <input
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        disabled={editSaving}
                        className="h-9 w-full rounded-card border border-border-subtle bg-surface-card px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-secondary">
                    Amount <span className="text-ink-tertiary">({p.currency})</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    disabled={editSaving}
                    className="h-9 w-full rounded-card border border-border-subtle bg-surface-card px-3 text-sm text-ink-primary font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                {(isGl || isBank) && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">Notes (optional)</label>
                    <input
                      type="text"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      disabled={editSaving}
                      placeholder="e.g. Corrected per source TB"
                      className="h-9 w-full rounded-card border border-border-subtle bg-surface-card px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                )}

                {editError && (
                  <p className="rounded-card bg-red-50 px-3 py-2 text-xs text-red-700">{editError}</p>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-border-subtle px-5 py-3">
                <button
                  type="button"
                  onClick={closeEdit}
                  disabled={editSaving}
                  className="rounded-pill border border-border-strong px-4 py-2 text-sm font-medium text-ink-primary hover:bg-surface-muted disabled:opacity-50"
                >Cancel</button>
                <button
                  type="button"
                  onClick={saveEdit}
                  disabled={editSaving}
                  className="rounded-pill bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                >{editSaving ? 'Saving…' : 'Save changes'}</button>
              </div>
            </div>
          </div>
        );
      })()}
      </div>
    </OceanPage>
  );
}
