/**
 * Expense editor — Phase 13.02, redesigned 2026-12.
 *
 * Two cards, one column:
 *
 *   ┌ ← Expenses   New expense              Cancel  [Save expense] ┐
 *   ├ Details ──────────────────────────────────────────────────────┤
 *   │  Date | Paid from * | Vendor                                  │
 *   │  Reference | Project                                          │
 *   │  Notes                                                        │
 *   ├ What was it for? ─────────────── Amounts are [Excl | Incl] ──┤
 *   │  Category | Description | Amount | Tax % | Total | ×          │
 *   │  ☐ Bill back to customer                                     │
 *   │  + Add line                         Subtotal / Tax / Total    │
 *   └───────────────────────────────────────────────────────────────┘
 *
 * The 2026-12 redesign dropped the "split" mode: one line and five lines use
 * the same row, so there is no second layout to learn. Every field is 44 px,
 * there is one Save, and the totals sit under the lines they add up.
 * On phones each line stacks (category, description, then amount/tax/total).
 *
 * Saving is unchanged: header + items in one RPC (saveWithItems), then
 * confirm_expense posts it — or it goes for approval when a rule applies.
 */
import { rawMessage } from '@/lib/plain-error';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useDocumentPayments } from '@/hooks/use-document-payments';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useProjectsEnabled } from '@/hooks/use-company-currency';
import { useCompanyCurrency, useCompanyCountry } from '@/hooks/use-company-currency';
import { defaultTaxRate } from '@/lib/locale';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useHasPermission } from '@/hooks/use-permissions';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { Pencil, Printer, Eye, Plus, X, Ban } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { SearchableSelect } from '@/ui/searchable-select';
import { ContactPicker } from '@/components/contact-picker';
import { ProjectPicker } from '@/components/project-picker';
import { CoaQuickCreate } from '@/components/quick-create/coa-quick-create';
// Phase 14.06 — Signature template view mode for saved expenses.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { expenseToDocumentData, withPaymentDetails } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import type {
  BankAccountRow, CoaRow, ExpenseRow, ExpenseItemRow,
  ExpenseItemInsert, ContactRow, Company,
} from '@/data/adapter';

import { moneyFractionDigits, moneyStep, roundMoneyPlain } from '@/lib/money';
const fmt = (n: number) =>
  n.toLocaleString('en-US', moneyFractionDigits());
const round2 = (n: number) => roundMoneyPlain(n);

// ── Line state ─────────────────────────────────────────────────────────────
interface LineRow {
  _key: number;
  expense_account_id: string;
  description: string;
  quantity: string;
  unit_amount: string;
  tax_rate: string;
  is_billable: boolean;
  customer_id: string;
}

let _keySeq = 0;
const newLine = (): LineRow => ({
  _key: ++_keySeq,
  expense_account_id: '',
  description: '',
  quantity: '1',
  unit_amount: '0',
  tax_rate: '0',
  is_billable: false,
  customer_id: '',
});

function calcLine(l: LineRow, inclusive = false) {
  const qty = parseFloat(l.quantity) || 0;
  const unit = parseFloat(l.unit_amount) || 0;
  const rate = parseFloat(l.tax_rate) || 0;
  const amount = round2(qty * unit);
  if (inclusive) {
    // The entered amount already INCLUDES tax — back out the net + tax.
    const sub = round2(amount / (1 + rate / 100));
    return { line_subtotal: sub, tax_amount: round2(amount - sub), line_total: amount };
  }
  // Tax-exclusive: the entered amount is the net; tax is added on top.
  const tax = round2(amount * (rate / 100));
  return { line_subtotal: amount, tax_amount: tax, line_total: round2(amount + tax) };
}

// ── Uniform field styling (Phase 28b — tidy the "messy containers") ──────────
// One height, one border, one radius for every control in the form.
function fld(editable: boolean): React.CSSProperties {
  return {
    // ~30px tall to line up with the SearchableSelect / ContactPicker triggers
    // (which render compact at py-1 text-xs) so each Details row aligns.
    width: '100%', height: '44px', padding: '0 12px', fontSize: '15px',
    border: '1px solid var(--sb-border)', borderRadius: '10px', outline: 'none',
    background: editable ? 'var(--t-input-bg)' : 'var(--sb-background)', color: 'var(--sb-text)',
  };
}
// Labelled field cell for the details grid.
function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minWidth: 0 }}>
      <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--sb-text-secondary)' }}>{label}</label>
      {children}
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function ExpenseEditorPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const printTemplate = useResolvedPrintTemplate('purchase_invoice');
  const companyCurrency = useCompanyCurrency();   // Issue 1 — localize money to tenant currency
  const companyCountry = useCompanyCountry();     // Phase 21 — default tax to the country's standard rate
  // Country's standard tax rate (5% GCC / 18% India). '0' until the company loads.
  const stdTaxRate = companyCountry ? String(defaultTaxRate(companyCountry)) : '0';
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k
  const canEditExpenses = useHasPermission('purchasing.write');   // Phase 25 — gate Edit
  const { company_id } = useAuthStore();
  const projectsEnabled = useProjectsEnabled();
  const isNew = !id || id === 'new';
  const today = new Date().toISOString().slice(0, 10);

  // Header state
  // A bank statement line (bank reconciliation) opens this with its figures;
  // that amount is what was paid, so tax is inside it.
  const [preselectParams] = useSearchParams();
  const seedAmount = isNew ? preselectParams.get('amount') : null;
  const [date, setDate]           = useState(() => (isNew && preselectParams.get('date')) || today);
  const [paidFromId, setPaidFromId] = useState(() => (isNew && preselectParams.get('bank')) || '');
  const [supplierId, setSupplierId] = useState('');
  // 2026-12 — the project page's "New expense" button opens ?project=<id>.
  const [projectId, setProjectId]   = useState(() => (isNew ? preselectParams.get('project') ?? '' : ''));
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  // phase204 — "Related to": the customer or supplier this cost was for. A tag
  // only; with a customer, lines can also be marked to charge back to them.
  const [relatedKind, setRelatedKind] = useState<'customer' | 'supplier'>('customer');
  const [relatedId, setRelatedId] = useState('');
  const [voidReason, setVoidReason] = useState('');

  // Lines (always at least 1 — the "primary" expense category)
  const [lines, setLines]   = useState<LineRow[]>(() => [{ ...newLine(), ...(seedAmount ? { unit_amount: seedAmount } : {}) }]);
  // Whether the entered amount already includes tax (vs tax added on top).
  const [taxInclusive, setTaxInclusive] = useState(!!seedAmount);

  // Phase 21 — on a NEW expense, default the tax pill to the country's standard
  // rate (5% GCC / 18% India) once the company loads. Touches only the pristine
  // primary line (no account picked, still 0%), runs once, never on an existing
  // expense or a rate the user already changed.
  const seededDefaultRate = useRef(false);
  useEffect(() => {
    if (!isNew || seededDefaultRate.current || stdTaxRate === '0') return;
    seededDefaultRate.current = true;
    setLines(prev => prev.map((l, i) =>
      (i === 0 && l.expense_account_id === '' && l.tax_rate === '0')
        ? { ...l, tax_rate: stdTaxRate }
        : l));
  }, [isNew, stdTaxRate]);

  const [error, setError]   = useState<string | null>(null);
  const [dirty, setDirty]   = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);

  // Quick-create CoA state
  const [coaQcOpen,    setCoaQcOpen]    = useState(false);
  const [coaQcSeed,    setCoaQcSeed]    = useState('');
  const [coaQcLineKey, setCoaQcLineKey] = useState<number | null>(null);

  // Reference data
  const { data: bankAccounts = [] } = useQuery<BankAccountRow[]>({
    queryKey: ['bank_accounts', company_id],
    queryFn:  () => getAdapter().bankAccounts.list(company_id!),
    enabled: !!company_id,
  });
  const { data: coa = [] } = useQuery<CoaRow[]>({
    queryKey: ['coa', company_id],
    queryFn:  () => getAdapter().coa.list(company_id!),
    enabled:  !!company_id,
  });
  // Phase 14.06 — reference data for Signature template.
  const { data: suppliers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn:  () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled:  !!company_id,
  });
  const { data: companyRow } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn:  () => getAdapter().companies.getById(company_id!),
    enabled:  !!company_id,
  });

  // Phase 14.06 — view-first mode for saved expenses.
  const [viewMode, setViewMode] = useState(!isNew);

  // Existing record (edit mode)
  const { data: expense } = useQuery<ExpenseRow>({
    queryKey: ['expense', id],
    queryFn:  () => getAdapter().expenses.getById(id!),
    enabled:  !isNew && !!id,
  });
  const { data: items = [] } = useQuery<ExpenseItemRow[]>({
    queryKey: ['expense_items', id],
    queryFn:  () => getAdapter().expenses.getItems(id!),
    enabled:  !isNew && !!id,
  });
  const { data: nextNumber } = useQuery<string>({
    queryKey: ['next_number', 'EXP', company_id],
    queryFn:  () => getAdapter().expenses.getNextNumber(company_id!),
    enabled:  !!company_id && isNew,
  });

  // Populate state when loaded
  useEffect(() => {
    if (!expense) return;
    setDate(expense.date);
    setPaidFromId(expense.paid_from_account_id);
    setSupplierId(expense.supplier_id ?? '');
    setProjectId((expense as { project_id?: string | null }).project_id ?? '');
    setReference(expense.reference ?? '');
    setDescription(expense.description ?? '');
    setRelatedId(expense.related_contact_id ?? '');
  }, [expense]);

  // The related contact's kind, for an existing expense. Lines already marked
  // to charge (or a legacy line billed back before phase204) mean a customer.
  useEffect(() => {
    if (!expense) return;
    const billedTo = items.find(it => it.is_billable && it.customer_id)?.customer_id ?? '';
    const rel = expense.related_contact_id ?? '';
    if (!rel && billedTo) { setRelatedKind('customer'); setRelatedId(billedTo); return; }
    if (!rel || billedTo) { setRelatedKind('customer'); return; }
    let live = true;
    void getAdapter().contacts.getById(rel).then(c => {
      if (live && c) setRelatedKind(c.type === 'supplier' ? 'supplier' : 'customer');
    });
    return () => { live = false; };
  }, [expense, items]);

  // phase204 — lines already charged on a live invoice (derived, not stored).
  const { data: chargedOn = {} } = useQuery({
    queryKey: ['expense_charged_on', id, items.map(i => i.id).join(',')],
    queryFn:  () => getAdapter().expenses.chargedOn(items.filter(i => i.is_billable).map(i => i.id)),
    enabled:  !isNew && items.some(i => i.is_billable),
  });
  const chargedNumbers = [...new Set(Object.values(chargedOn).map(c => c.invoice_number))];
  const canCharge = relatedKind === 'customer' && !!relatedId;
  const { data: relatedContact } = useQuery({
    queryKey: ['contact', relatedId],
    queryFn:  () => getAdapter().contacts.getById(relatedId),
    enabled:  !!relatedId,
  });

  useEffect(() => {
    if (items.length > 0) {
      const mapped = items.map(it => ({
        _key: ++_keySeq,
        expense_account_id: it.expense_account_id,
        description: it.description ?? '',
        quantity: String(it.quantity),
        unit_amount: String(it.unit_amount),
        tax_rate: String(it.tax_rate),
        is_billable: it.is_billable,
        customer_id: it.customer_id ?? '',
      }));
      setLines(mapped);
      return;
    }
    // No line items → legacy single-line expense (e.g. one created in the
    // old Banking → Expenses screen before the merge). Seed one line from
    // the expense header so it opens correctly here.
    if (expense?.expense_account_id) {
      const amt = Number(expense.amount) || 0;
      const taxAmt = Number(expense.tax_amount) || 0;
      const rate = amt > 0 ? Math.round((taxAmt / amt) * 10000) / 100 : 0;
      setLines([{
        _key: ++_keySeq,
        expense_account_id: expense.expense_account_id,
        description: expense.description ?? '',
        quantity: '1',
        unit_amount: String(amt),
        tax_rate: String(rate),
        is_billable: false,
        customer_id: '',
      }]);
    }
  }, [items, expense]);

  // Computed totals
  const totals = useMemo(() => {
    let sub = 0, tax = 0;
    for (const l of lines) {
      const c = calcLine(l, taxInclusive);
      sub += c.line_subtotal;
      tax += c.tax_amount;
    }
    return { subtotal: round2(sub), tax: round2(tax), total: round2(sub + tax) };
  }, [lines, taxInclusive]);

  // Reference options
  const isDraft = isNew || expense?.status === 'draft';
  const isConfirmed = expense?.status === 'confirmed';
  // phase145 — approvals: Save submits instead of confirming when a rule applies.
  const gate = useApprovalGate('expense');
  const appr = useDocApproval('expense', isNew ? null : id);
  const approvalLocked = appr.approved && !appr.isAdmin;
  const isVoid  = expense?.status === 'void';

  const bankOpts = bankAccounts.map(b => ({ value: b.id, label: `${b.name} · ${b.account_type === 'cash' ? t('rcptOcean.cash') : t('rcptOcean.bank')}` }));
  // Group-sorted by sub_type then code (Phase 13.02c). Direct accounts first
  // so the eye sees COGS-style entries before operating expenses.
  const subOrder = (st: string | null) =>
    st === 'direct' ? 0 : st === 'indirect' ? 1 : 2;
  const expenseAccountOpts = coa
    .filter(a => a.is_active && a.type === 'expense')
    .sort((a, b) => {
      const d = subOrder(a.sub_type) - subOrder(b.sub_type);
      return d !== 0 ? d : a.code.localeCompare(b.code);
    })
    .map(a => ({
      value: a.id,
      label: `${a.code}  ${a.name}${a.sub_type ? `  ·  ${a.sub_type}` : ''}`,
    }));
  // A quantity column only for records that use one (older expenses could
  // carry qty × unit); new expenses enter one amount per line.
  const showQty = lines.some(l => (parseFloat(l.quantity) || 0) !== 1);

  // ── Mutations ────────────────────────────────────────────────────────────
  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      if (!paidFromId) throw new Error(t('expOcean.err_paid_from'));
      if (lines.length === 0) throw new Error(t('expOcean.err_line'));
      for (const l of lines) {
        if (!l.expense_account_id) throw new Error(t('expOcean.err_category'));
      }

      const itemInserts: ExpenseItemInsert[] = lines.map((l, idx) => {
        const c = calcLine(l, taxInclusive);
        return {
          sort_order: idx,
          expense_account_id: l.expense_account_id,
          description: l.description || null,
          quantity: parseFloat(l.quantity) || 0,
          unit_amount: parseFloat(l.unit_amount) || 0,
          tax_rate: parseFloat(l.tax_rate) || 0,
          tax_amount: c.tax_amount,
          line_subtotal: c.line_subtotal,
          line_total: c.line_total,
          // Charging needs a customer in "Related to"; every charged line goes to them.
          is_billable: canCharge && l.is_billable,
          customer_id: canCharge && l.is_billable ? relatedId : null,
        };
      });

      const headerCommon = {
        company_id:           company_id!,
        date,
        paid_from_account_id: paidFromId,
        supplier_id:          supplierId || null,
        project_id:           projectId || null,
        related_contact_id:   relatedId || null,
        reference:            reference || null,
        // Notes, else the first line's description, so the list never shows a blank.
        description:          description.trim() || lines[0]?.description.trim() || '(no description)',
        expense_account_id:   itemInserts[0].expense_account_id,
        amount:               totals.subtotal,
        tax_amount:           totals.tax,
        total_amount:         totals.total,
      };

      // Phase 14.14q — atomic header + items via single RPC. Replaces the
      // previous three-call pattern (create/update header → replaceItems)
      // that could leave a header in the DB with stale or no items if the
      // item-replace failed. Now both halves run in one Postgres
      // transaction — either both commit or both roll back.
      // The RPC accepts a partial header for the update path (header
      // columns are merged onto the existing row), so we cast through
      // `unknown` — the update path doesn't need expense_number.
      const header = isNew
        ? { ...headerCommon, expense_number: nextNumber! }
        : (headerCommon as unknown as Parameters<ReturnType<typeof getAdapter>['expenses']['saveWithItems']>[0]['header']);
      let expenseId: string;
      try {
        expenseId = await getAdapter().expenses.saveWithItems({
          id: isNew ? null : id!,
          header,
          items: itemInserts,
        });
      } catch (e) {
        // phase204 — a line already on an invoice cannot be replaced.
        if (/source_expense_item/i.test(rawMessage(e))) throw new Error(t('expOcean.err_charged'));
        throw e;
      }
      // phase145 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(totals.total)) return { expenseId, submit: true };
      // Save = persist then immediately post (single-step). Failed post leaves
      // a saved draft; a new doc routes to its record so retry won't duplicate.
      try {
        await getAdapter().expenses.confirm(expenseId);
      } catch (e) {
        if (isNew) navigate(`/purchasing/expenses/${expenseId}`);
        throw e;
      }
      return { expenseId, submit: false };
    },
    onSuccess: async ({ expenseId, submit }) => {
      setDirty(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['expenses', company_id] });
      qc.invalidateQueries({ queryKey: ['expense', expenseId] });
      qc.invalidateQueries({ queryKey: ['expense_items', expenseId] });
      if (submit) {
        const toRecord = () => { if (isNew) navigate(`/purchasing/expenses/${expenseId}`); };
        gate.open({ docId: expenseId, onSent: toRecord, onClosed: toRecord });
        return;
      }
      if (isNew) navigate('/purchasing/expenses');
    },
    onError: (e: Error) => setError(e.message),
  });

  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: async () => { await getAdapter().expenses.void(id!, voidReason || undefined); },
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['expenses', company_id] });
      qc.invalidateQueries({ queryKey: ['expense', id] });
    },
    onError: (e: Error) => setError(e.message),
  });

  // Phase 25 — reverse a confirmed expense's posting and reopen it as a draft.
  const reopenMutation = useMutation({
    meta: { success: 'toastOk.reopened' },
    mutationFn: async () => { await getAdapter().expenses.reopen(id!); },
    onSuccess: async () => {
      await invalidateBooks();
      await qc.invalidateQueries({ queryKey: ['expense', id] });
      qc.invalidateQueries({ queryKey: ['expenses', company_id] });
      qc.invalidateQueries({ queryKey: ['expense_items', id] });
      setViewMode(false);   // drop into the editable draft
    },
    onError: (e: Error) => setError(e.message),
  });

  // Line helpers
  const setLine = (k: number, patch: Partial<LineRow>) => {
    setLines(prev => prev.map(l => l._key === k ? { ...l, ...patch } : l));
    setDirty(true);
  };
  const removeLine = (k: number) => {
    setLines(prev => prev.length > 1 ? prev.filter(l => l._key !== k) : prev);
    setDirty(true);
  };
  const addLine = () => { setLines(prev => [...prev, { ...newLine(), tax_rate: stdTaxRate }]); setDirty(true); };

  // Ocean Teal — status uses the shared translated badge.
  const statusPill = (st?: string) => st ? <StatusBadge status={st} /> : null;

  // Phase 14.06 — view-mode renderer (Signature template).
  // Drafts open in the editable form (single Save posts them); only posted
  // expenses show the read-only template view.
  // Verified payments / refunds / bank-cash lines for the Payment details section.
  const docPayments = useDocumentPayments('expense', expense?.id, !!expense && expense.status !== 'draft');
  // phase126 — an expense that carries a fixed-asset purchase is reopened from
  // that purchase (which also removes the register rows), never from here.
  // phase137 — drafts too: posting or deleting one from here would skip the
  // register, so a linked draft opens read-only (the database refuses it too).
  const { data: assetPurchases = [] } = useQuery({
    queryKey: ['fixed_asset_purchases', company_id],
    queryFn: () => getAdapter().fixedAssets.listPurchases(company_id!),
    enabled: !!company_id && !!expense,
  });
  const assetPurchase = expense ? assetPurchases.find(p => p.doc_type === 'expense' && p.doc_id === expense.id) : undefined;
  if (viewMode && !isNew && expense && (expense.status !== 'draft' || assetPurchase)) {
    const docBase = expenseToDocumentData({
      expense,
      items,
      supplier: expense.supplier_id ? suppliers.find(s => s.id === expense.supplier_id) ?? null : null,
      company:  companyRow ?? null,
      coa,
      bankAccounts,
    });
    const doc = withPaymentDetails(docBase, 'expense', docPayments);
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed expense.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="expense-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/purchasing/expenses" label={t('banking.expenses_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{expense.expense_number}</bdi>
            {statusPill(expense.status)}
          </div>
          <div className="sb-doc-bar-actions">
            {isDraft && !assetPurchase && (
              <Button size="sm" onClick={() => setViewMode(false)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {assetPurchase && (
              <Button size="sm" onClick={() => navigate(`/accounting/fixed-assets/purchase/${assetPurchase.id}`)}>
                {t('expOcean.open_asset_purchase')}
              </Button>
            )}
            {isConfirmed && !assetPurchase && canEditExpenses && !approvalLocked && (
              <Button size="sm" disabled={reopenMutation.isPending} onClick={() => {
                if (window.confirm(t('expOcean.reopen_confirm'))) reopenMutation.mutate();
              }}>
                <Pencil size={15} aria-hidden="true" /> {reopenMutation.isPending ? t('billOcean.reopening') : (t('common.edit') || 'Edit')}
              </Button>
            )}
            {/* Void lives here: a confirmed expense always opens in this view, and
                Edit reopens it as a draft, so the editor's own Void was never reached. */}
            {isConfirmed && !assetPurchase && canEditExpenses && !approvalLocked && (
              <Button variant="danger" size="sm" disabled={voidMutation.isPending} data-testid="expense-void" onClick={() => {
                const r = prompt(t('expOcean.void_prompt'));
                setVoidReason(r ?? '');
                if (r !== null) voidMutation.mutate();
              }}>
                <Ban size={15} aria-hidden="true" /> {t('common.void')}
              </Button>
            )}
            {expense?.id && (
              <Button variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
          </div>
        </div>
        {error && <p data-print-hide className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <ApprovalPanel docType="expense" docId={expense.id} isDraft={isDraft}
          onChanged={() => { void invalidateBooks(); qc.invalidateQueries({ queryKey: ['expense', expense.id] }); qc.invalidateQueries({ queryKey: ['expenses', company_id] }); }} />
        {assetPurchase && (
          <p data-print-hide className="sb-info-note" data-testid="expense-asset-note">
            {isDraft ? t('expOcean.asset_purchase_draft_note') : t('expOcean.asset_purchase_note')}
          </p>
        )}
        {/* phase204 — who the cost was for, and what was charged on (screen only). */}
        {relatedContact && (() => {
          const toCharge = items.filter(it => it.is_billable && !chargedOn[it.id]);
          return (
            <div data-print-hide className="sb-card sb-exp-related-note" data-testid="expense-related-note">
              <span>{t('expOcean.related_to')}: <strong>{relatedContact.name}</strong></span>
              {chargedNumbers.length > 0 && <span className="sb-form-hint" style={{ display: 'inline' }}> · {t('expOcean.charged_on', { list: chargedNumbers.join(', ') })}</span>}
              {isConfirmed && toCharge.length > 0 && (
                <Button size="sm" data-testid="expense-create-invoice"
                  onClick={() => navigate(`/sales/invoices/new?contact=${relatedContact.id}&charge_expense=${expense.id}`)}>
                  {t('expOcean.create_invoice')}
                </Button>
              )}
            </div>
          );
        })()}
        {isVoid && expense.void_reason && (
          <p data-print-hide className="sb-alert sb-alert-warn"><strong>{t('expOcean.void_reason')}</strong> {expense.void_reason}</p>
        )}
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="expense" id={expense.id} />
      </div>
    );
  }

  const lockedStyle = !isDraft;
  return (
    // Expense editor (redesign 2026-12): one column — Details, then the lines
    // table with its totals. One Save, every field the same height, and the
    // same line layout whether there is one category or five.
    <div className="sb-ocean sb-docx sb-docx-edit sb-exp-editor" data-testid="expense-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/expenses" label={t('banking.expenses_title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('purchOcean.new_expense')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{expense?.expense_number ?? '…'}</bdi>}
          {!isNew && statusPill(expense?.status)}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && expense && expense.status !== 'draft' && (
            <Button variant="ghost" size="sm" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/purchasing/expenses'); }}>
            {t('common.cancel')}
          </Button>
          {isDraft && (
            <Button size="sm" data-testid="expense-save" onClick={() => { setError(null); saveMutation.mutate(); }} disabled={saveMutation.isPending || appr.pending}>
              {saveMutation.isPending ? t('common.saving') : gate.needs(totals.total) ? t('apprOcean.save_submit') : t('expOcean.save_expense')}
            </Button>
          )}
          {isConfirmed && !approvalLocked && (
            <Button variant="danger" size="sm" onClick={() => {
              const r = prompt(t('expOcean.void_prompt'));
              setVoidReason(r ?? '');
              if (r !== null) voidMutation.mutate();
            }}>{t('common.void')}</Button>
          )}
        </div>
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {!isNew && id && (
        <ApprovalPanel docType="expense" docId={id} isDraft={isDraft}
          onChanged={() => { void invalidateBooks(); qc.invalidateQueries({ queryKey: ['expense', id] }); qc.invalidateQueries({ queryKey: ['expenses', company_id] }); }} />
      )}
      {gate.modal}

      {/* ── Details ── */}
      <section className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('expOcean.details')}</h2>
        <div className="sb-exp-grid">
          <Field label={t('common.date')}>
            <input type="date" value={date} disabled={lockedStyle}
              onChange={e => { setDate(e.target.value); setDirty(true); }} style={fld(isDraft)} />
          </Field>
          <Field label={<>{t('expOcean.paid_from')} <span style={{ color: 'var(--sb-danger)' }}>*</span></>}>
            <SearchableSelect size="md" options={bankOpts} value={paidFromId}
              onChange={(v) => { setPaidFromId(v); setDirty(true); }}
              disabled={lockedStyle} placeholder={t('expOcean.bank_cash')} panelWidth={260} />
          </Field>
          <Field label={t('expOcean.vendor')}>
            <ContactPicker type="supplier" value={supplierId}
              onChange={(v) => { setSupplierId(v ?? ''); setDirty(true); }}
              disabled={lockedStyle} placeholder={t('expOcean.optional')} />
          </Field>
          <Field label={t('expOcean.related_to')}>
            <div className="sb-exp-related">
              <div className="sb-exp-seg" role="group" aria-label={t('expOcean.related_to')}>
                {(['customer', 'supplier'] as const).map(k => (
                  <button key={k} type="button" disabled={lockedStyle}
                    aria-pressed={relatedKind === k} className={relatedKind === k ? 'active' : ''}
                    data-testid={`expense-related-${k}`}
                    onClick={() => { if (relatedKind !== k) { setRelatedKind(k); setRelatedId(''); setDirty(true); } }}
                  >{k === 'customer' ? t('expOcean.related_customer') : t('expOcean.related_supplier')}</button>
                ))}
              </div>
              <ContactPicker key={relatedKind} type={relatedKind} value={relatedId}
                onChange={(v) => { setRelatedId(v ?? ''); setDirty(true); }}
                disabled={lockedStyle} placeholder={t('expOcean.optional')} />
            </div>
          </Field>
          <Field label={t('expOcean.reference')}>
            <input type="text" value={reference} disabled={lockedStyle} placeholder={t('expOcean.reference_ph')}
              onChange={e => { setReference(e.target.value); setDirty(true); }} style={fld(isDraft)} />
          </Field>
          {/* ProjectPicker renders nothing when the module is off; the flag is
              read here too so no empty labelled cell is left behind. */}
          {projectsEnabled && (
            <Field label={t('projects.singular')}>
              <ProjectPicker noLabel value={projectId} disabled={lockedStyle}
                onChange={(v) => { setProjectId(v); setDirty(true); }} />
            </Field>
          )}
          <div className="sb-exp-grid-wide">
            <Field label={t('common.notes')}>
              <input type="text" value={description} disabled={lockedStyle} placeholder={t('expOcean.notes_ph')}
                onChange={e => { setDescription(e.target.value); setDirty(true); }} style={fld(isDraft)} />
            </Field>
          </div>
        </div>
      </section>

      {/* ── Lines + totals ── */}
      <section className="sb-card sb-doc-card sb-exp-lines-card" data-testid="expense-lines">
        <div className="sb-exp-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('expOcean.what_for')}</h2>
          <div className="sb-exp-taxmode">
            <span>{t('expOcean.tax_mode')}</span>
            <div className="sb-exp-seg" role="group" aria-label={t('expOcean.tax_mode')}>
              {([
                { v: false, label: t('expOcean.excl_tax_short'), title: t('expOcean.excl_tax') },
                { v: true,  label: t('expOcean.incl_tax_short'), title: t('expOcean.incl_tax') },
              ] as const).map(opt => (
                <button key={String(opt.v)} type="button" disabled={lockedStyle}
                  aria-pressed={taxInclusive === opt.v} title={opt.title}
                  className={taxInclusive === opt.v ? 'active' : ''}
                  onClick={() => { setTaxInclusive(opt.v); setDirty(true); }}
                >{opt.label}</button>
              ))}
            </div>
          </div>
        </div>

        <div className={`sb-exp-cols${showQty ? ' has-qty' : ''}`} aria-hidden="true">
          <span>{t('expOcean.col_category')}</span>
          <span>{t('common.description')}</span>
          {showQty && <span className="is-num">{t('expOcean.qty')}</span>}
          <span className="is-num">{t('common.amount')}</span>
          <span className="is-num">{t('expOcean.tax_pct')}</span>
          <span className="is-num">{t('common.total')}</span>
          <span />
        </div>

        <div className="sb-exp-lines">
          {lines.map((line, idx) => {
            const c = calcLine(line, taxInclusive);
            return (
              <div key={line._key} className={`sb-exp-line${showQty ? ' has-qty' : ''}`} data-testid={`expense-line-${idx}`}>
                <div className="sb-exp-c-cat">
                  <SearchableSelect size="md" options={expenseAccountOpts} value={line.expense_account_id}
                    onChange={(v) => setLine(line._key, { expense_account_id: v })}
                    disabled={lockedStyle} placeholder={t('expOcean.pick_category')} panelWidth={400}
                    addNew={isDraft ? {
                      noun: 'expense account',
                      onClick: (q) => { setCoaQcLineKey(line._key); setCoaQcSeed(q); setCoaQcOpen(true); },
                    } : undefined} />
                </div>
                <div className="sb-exp-c-desc">
                  <input type="text" value={line.description} disabled={lockedStyle} placeholder={t('expOcean.line_desc_ph')}
                    aria-label={t('common.description')}
                    onChange={e => setLine(line._key, { description: e.target.value })} style={fld(isDraft)} />
                </div>
                {showQty && (
                  <label className="sb-exp-c-qty">
                    <span className="sb-exp-mlabel">{t('expOcean.qty')}</span>
                    <input type="number" min="0" step="0.001" dir="ltr" value={line.quantity} disabled={lockedStyle}
                      onChange={e => setLine(line._key, { quantity: e.target.value })} style={{ ...fld(isDraft), textAlign: 'end' }} />
                  </label>
                )}
                <label className="sb-exp-c-amt">
                  <span className="sb-exp-mlabel">{t('common.amount')}</span>
                  <input type="number" min="0" step={moneyStep()} dir="ltr" inputMode="decimal" placeholder="0.00"
                    value={line.unit_amount === '0' ? '' : line.unit_amount} disabled={lockedStyle}
                    aria-label={t('common.amount')}
                    onChange={e => setLine(line._key, { unit_amount: e.target.value || '0' })} style={{ ...fld(isDraft), textAlign: 'end' }} />
                </label>
                <label className="sb-exp-c-tax">
                  <span className="sb-exp-mlabel">{t('expOcean.tax_pct')}</span>
                  <input type="number" min="0" max="100" step="0.01" dir="ltr" value={line.tax_rate} disabled={lockedStyle}
                    aria-label={t('expOcean.tax_pct')}
                    onChange={e => setLine(line._key, { tax_rate: e.target.value })} style={{ ...fld(isDraft), textAlign: 'end' }} />
                </label>
                <div className="sb-exp-c-tot">
                  <span className="sb-exp-mlabel">{t('common.total')}</span>
                  <bdi dir="ltr" className="sb-exp-line-total">{fmt(c.line_total)}</bdi>
                </div>
                <div className="sb-exp-c-del">
                  {isDraft && lines.length > 1 && (
                    <button type="button" onClick={() => removeLine(line._key)} className="sb-doc-line-del"
                      title={t('expOcean.remove_line')} aria-label={t('expOcean.remove_line')}>
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {/* phase204 — only with a customer in "Related to". */}
                {canCharge && (
                  <div className="sb-exp-c-bill">
                    <label className="sb-exp-bill-check">
                      <input type="checkbox" checked={line.is_billable} disabled={lockedStyle}
                        data-testid="expense-line-charge"
                        onChange={e => setLine(line._key, { is_billable: e.target.checked })} />
                      <span>{t('expOcean.charge_to', { name: relatedContact?.name ?? '' })}</span>
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="sb-exp-foot">
          {isDraft ? (
            <button type="button" onClick={addLine} className="sb-row-link text-brand-600" data-testid="expense-add-line">
              <Plus size={15} aria-hidden="true" /> {t('expOcean.add_line')}
            </button>
          ) : <span />}
          <div className="sb-doc-summary-rows sb-exp-totals" data-testid="expense-summary">
            <div className="flex justify-between text-ink-secondary">
              <span>{t('purchasing.subtotal')}</span>
              <bdi dir="ltr" className="sb-exp-num">{fmt(totals.subtotal)}</bdi>
            </div>
            <div className="flex justify-between text-ink-secondary">
              <span>{t('common.tax')}</span>
              <bdi dir="ltr" className="sb-exp-num">{fmt(totals.tax)}</bdi>
            </div>
            <div className="sb-doc-grand">
              <span>{t('expOcean.total_to_pay')}</span>
              <bdi dir="ltr">{ccyLabel(companyCurrency)} {fmt(totals.total)}</bdi>
            </div>
          </div>
        </div>
        {/* Phones: the top bar is a long scroll away, so Save sits here too. */}
        {isDraft && (
          <div className="sb-exp-mobile-save">
            <Button onClick={() => { setError(null); saveMutation.mutate(); }} disabled={saveMutation.isPending || appr.pending}>
              {saveMutation.isPending ? t('common.saving') : gate.needs(totals.total) ? t('apprOcean.save_submit') : t('expOcean.save_expense')}
            </Button>
          </div>
        )}
      </section>

      {isVoid && expense?.void_reason && (
        <p className="sb-alert sb-alert-danger" style={{ fontWeight: 400 }}>
          <strong>{t('expOcean.void_reason')}</strong> {expense.void_reason}
        </p>
      )}

      {/* Phase 13.02b — quick-create CoA modal */}
      <CoaQuickCreate
        open={coaQcOpen}
        defaultPreset="indirect_expense"
        initialName={coaQcSeed}
        onClose={() => setCoaQcOpen(false)}
        onCreated={(row) => {
          setCoaQcOpen(false);
          if (coaQcLineKey !== null) setLine(coaQcLineKey, { expense_account_id: row.id });
          setCoaQcLineKey(null);
        }}
      />
    </div>
  );
}
