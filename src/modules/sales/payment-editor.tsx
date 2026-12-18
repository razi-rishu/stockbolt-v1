import { useState, useEffect, useMemo } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { useCompanyCurrency } from '@/hooks/use-company-currency';
import { Button } from '@/ui/button';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { Pencil, Printer, Eye, AlertTriangle } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { ContactPicker } from '@/components/contact-picker';
import { Modal } from '@/ui/modal';
import { AccountingPreview, buildCustomerPaymentPreview } from '@/components/accounting-preview';
import { DocumentActivity } from '@/components/document-activity';
import { theme } from '@/ui/theme';
// Phase 14.05 — Signature template view mode for saved payments.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { paymentToDocumentData } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import type { PaymentRow, BankAccountRow, OpenInvoice, PaymentAllocationInsert, Company, ContactRow, PaymentMethodRow, InvoiceRow } from '@/data/adapter';

import { moneyDp, moneyEpsilon, moneyFractionDigits, moneyStep } from '@/lib/money';
function fmt(n: number) {
  return n.toLocaleString('en-US', moneyFractionDigits());
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

interface PmtHeader {
  contact_id: string;
  date: string;
  amount: string;
  currency: string;
  bank_account_id: string;
  payment_method_id: string;
  classification: 'against_invoice' | 'advance' | 'on_account';
  reference: string;
  notes: string;
}

export default function PaymentEditorPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const companyCurrency = useCompanyCurrency();   // Phase 14.14m
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const printTemplate = useResolvedPrintTemplate('payment_receipt');
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k — TB/BS/aging/GL sweep
  const [searchParams] = useSearchParams();
  const isNew = id === 'new';
  // Phase 14.08 — deep-link from customer-detail "Apply credit" banner.
  // Auto-opens the apply-advance modal and skips the view-first template.
  const autoApply = searchParams.get('apply') === '1';
  // Deep-link from a saved invoice's "Receive Payment" CTA — pre-selects the
  // customer so the user lands ready to allocate against their open invoices.
  const seedContact = searchParams.get('contact');

  // contacts list removed — customer picker uses ContactPicker (D3).
  const { data: bankAccounts = [] } = useQuery<BankAccountRow[]>({
    queryKey: ['bankAccounts', company_id],
    queryFn: () => getAdapter().bankAccounts.list(company_id!),
    enabled: !!company_id,
  });

  const { data: existing } = useQuery<PaymentRow | null>({
    queryKey: ['payment', id],
    queryFn: () => getAdapter().payments.getById(id!),
    enabled: !isNew && !!id,
  });

  // Existing allocations — needed so drafts can be re-edited without losing
  // the previous allocation rows. Confirmed payments also show this list
  // (separate read-only section further down).
  const { data: existingAllocations = [] } = useQuery({
    queryKey: ['payment_allocations', id],
    queryFn: () => getAdapter().payments.getAllocations(id!),
    enabled: !isNew && !!id,
  });

  // Reconciled-payment IDs from Batch C — single batched query, cached
  // app-wide. Used to show a "Reconciled" badge in the header.
  const { data: reconciledIds = [] } = useQuery({
    queryKey: ['reconciled_payment_ids', company_id],
    queryFn: () => getAdapter().bankReconciliations.listReconciledPaymentIds(company_id!),
    enabled: !!company_id && !isNew,
  });
  const isReconciled = !!id && reconciledIds.includes(id);

  // Phase 14.05 — reference data for Signature template view.
  const { data: companyRow } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn:  () => getAdapter().companies.getById(company_id!),
    enabled:  !!company_id,
  });
  const { data: customers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn:  () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled:  !!company_id,
  });
  const { data: paymentMethods = [] } = useQuery<PaymentMethodRow[]>({
    queryKey: ['paymentMethods', company_id],
    queryFn: async () => {
      const { data, error } = await (await import('@/data/supabase-client')).getSupabaseClient()
        .from('payment_methods').select('*').eq('company_id', company_id!);
      if (error) throw error;
      return (data ?? []) as PaymentMethodRow[];
    },
    enabled:  !!company_id,
  });
  const { data: allInvoices = [] } = useQuery<InvoiceRow[]>({
    queryKey: ['invoices', company_id],
    queryFn:  () => getAdapter().invoices.list(company_id!),
    enabled:  !!company_id,
  });

  // Phase 14.05 — view-first mode for saved payments.
  const [viewMode, setViewMode] = useState(!isNew);

  // Open invoices (with computed outstanding) for the allocation panel and advance modal
  const [selectedContact, setSelectedContact] = useState('');
  const { data: openInvoices = [] } = useQuery<OpenInvoice[]>({
    queryKey: ['open_invoices', company_id, selectedContact],
    queryFn: () => getAdapter().invoices.listOpenForContact(company_id!, selectedContact),
    enabled: !!company_id && !!selectedContact,
  });

  // Per-invoice apply amounts entered by the user on the New Payment form.
  // Only used when classification === 'against_invoice' AND status is draft (or new).
  // Map: invoice_id -> string (raw input for editing precision).
  const [applyAmounts, setApplyAmounts] = useState<Record<string, string>>({});
  // Phase 12.23 — per-invoice post-sale discount. Settles part of the
  // invoice as Discount Allowed (6850, Indirect Expense) instead of cash.
  // SUM(amount_applied + discount_amount) per allocation = total closed
  // on that invoice. Empty string is treated as 0.
  const [discountAmounts, setDiscountAmounts] = useState<Record<string, string>>({});

  const [header, setHeader] = useState<PmtHeader>({
    contact_id: '',
    // A bank statement line (bank reconciliation) opens this with its figures.
    date: (isNew && searchParams.get('date')) || todayIso(),
    amount: (isNew && searchParams.get('amount')) || '',
    currency: companyCurrency ?? 'AED',
    bank_account_id: (isNew && searchParams.get('bank')) || '',
    payment_method_id: '',
    classification: 'against_invoice',
    reference: '',
    notes: '',
  });
  const [applyInvId, setApplyInvId] = useState('');
  const [applyAmt, setApplyAmt] = useState('');
  const [applyModal, setApplyModal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [deleteModal, setDeleteModal] = useState(false);
  const [voidModal, setVoidModal] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  // Phase 18 — edit a confirmed receipt: reverse the posting + reopen as draft.
  const [reopenModal, setReopenModal] = useState(false);
  // Phase 19 — PDC: mark this receipt as a post-dated cheque. When ticked the
  // money routes to 1250 PDC Receivable (not bank) and a linked cheque is
  // created for the Banking → PDC Received lifecycle.
  const [isPdc, setIsPdc] = useState(false);
  const [chequeNumber, setChequeNumber] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [chequeDueDate, setChequeDueDate] = useState('');
  const confirmLeave = useUnsavedChangesGuard(dirty);

  // Phase 14.08 — auto-open the apply-advance modal when the user
  // arrives from the customer-detail "Apply credit" CTA. Only fires
  // once after the existing payment has loaded and is confirmed.
  useEffect(() => {
    if (autoApply && existing?.status === 'confirmed') {
      setApplyModal(true);
    }
  }, [autoApply, existing?.status]);

  // New payment opened from a saved invoice — pre-select that customer.
  useEffect(() => {
    if (isNew && seedContact) {
      setHeader(h => ({ ...h, contact_id: seedContact }));
      setSelectedContact(seedContact);
    }
  }, [isNew, seedContact]);

  useEffect(() => {
    if (existing) {
      setHeader({
        contact_id:      existing.contact_id,
        date:            existing.date as string,
        amount:          String(existing.amount),
        currency:        existing.currency,
        bank_account_id: existing.bank_account_id ?? '',
        payment_method_id: existing.payment_method_id ?? '',
        classification:  existing.classification as PmtHeader['classification'],
        reference:       existing.reference ?? '',
        notes:           existing.notes ?? '',
      });
      setSelectedContact(existing.contact_id);
    }
  }, [existing]);

  // Pre-fill the apply panel from existing allocations on DRAFT mount.
  // For confirmed/void payments the panel is hidden, so this is a no-op
  // visually. We only do this once per draft load.
  const [appliedSeed, setAppliedSeed] = useState(false);
  useEffect(() => {
    if (!appliedSeed && existing && existing.status === 'draft' && existingAllocations.length > 0) {
      const seed: Record<string, string> = {};
      const discSeed: Record<string, string> = {};
      for (const a of existingAllocations) {
        if (a.doc_type === 'invoice') {
          seed[a.doc_id] = Number(a.amount_applied).toFixed(moneyDp());
          // Phase 12.23 — also pull any discount already saved.
          const d = Number((a as { discount_amount?: number }).discount_amount ?? 0);
          if (d > 0) discSeed[a.doc_id] = d.toFixed(moneyDp());
        }
      }
      setApplyAmounts(seed);
      setDiscountAmounts(discSeed);
      setAppliedSeed(true);
    }
  }, [existing, existingAllocations, appliedSeed]);

  // FIFO auto-fill: when the payment Amount changes (or invoices load), distribute
  // the amount across open invoices oldest-first. Skip rows the user has already
  // manually overridden in this session.
  function autoFillFIFO(amountStr: string, invoices: OpenInvoice[]) {
    const amt = parseFloat(amountStr);
    if (!isFinite(amt) || amt <= 0) {
      setApplyAmounts({});
      return;
    }
    let remaining = amt;
    const next: Record<string, string> = {};
    for (const inv of invoices) {
      if (remaining <= moneyEpsilon()) break;
      const apply = Math.min(remaining, inv.outstanding);
      next[inv.id] = apply.toFixed(moneyDp());
      remaining -= apply;
    }
    setApplyAmounts(next);
  }

  // The amount can be typed before the open invoices arrive, or before the party
  // is picked. Fill then too, or the payment would quietly be saved as an
  // advance. Never over amounts already entered.
  useEffect(() => {
    if (isNew && header.classification === 'against_invoice' && header.amount
        && openInvoices.length > 0 && Object.keys(applyAmounts).length === 0) {
      autoFillFIFO(header.amount, openInvoices);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the list arrives
  }, [openInvoices]);

  // Sum of per-row apply amounts (the live "Total to apply" value in the panel).
  // This is the CASH portion that ties back to payment.amount — discount is
  // separate and lives in totalDiscount.
  const totalToApply = useMemo(() => {
    return Object.values(applyAmounts).reduce((s, v) => s + (parseFloat(v) || 0), 0);
  }, [applyAmounts]);
  // Phase 12.23 — total discount across all rows. Hits 6850 Discount Allowed
  // on confirm_payment; doesn't reduce the cash side.
  const totalDiscount = useMemo(() => {
    return Object.values(discountAmounts).reduce((s, v) => s + (parseFloat(v) || 0), 0);
  }, [discountAmounts]);

  // Panel renders for any editable payment (new or existing draft) with
  // against_invoice classification, a chosen contact, and at least one
  // open invoice. Confirmed/void payments hide the panel — they already
  // have a separate read-only allocations section.
  const isDraftLike = isNew || existing?.status === 'draft';
  const showAllocationPanel = isDraftLike
    && header.classification === 'against_invoice'
    && !!header.contact_id
    && openInvoices.length > 0;

  // Stale-allocation guard: an existing allocation may reference an
  // invoice that's no longer in the open list (e.g. it was voided after
  // the draft was saved). Surface a warning so the user knows those
  // entries will be dropped on Save.
  const staleAllocations = useMemo(() => {
    if (!isDraftLike) return [];
    const openIds = new Set(openInvoices.map(i => i.id));
    return existingAllocations.filter(a => a.doc_type === 'invoice' && !openIds.has(a.doc_id));
  }, [isDraftLike, existingAllocations, openInvoices]);

  // Build + persist the draft (create or update) and return the row. Shared by
  // the normal Save and the Phase 19 "Confirm as PDC" flow.
  const persistDraft = async (): Promise<PaymentRow> => {
      if (!header.contact_id) throw new Error(t('payments.error_contact_required'));
      if (!header.amount || isNaN(parseFloat(header.amount))) throw new Error(t('payments.error_amount_required'));
      if (parseFloat(header.amount) <= 0) throw new Error(t('rcptOcean.err_amount'));
      if (!header.bank_account_id) throw new Error('Bank / cash account is required — every receipt must hit a real GL account');

      // Build allocations from the panel inputs — for both new payments
      // and existing drafts that are still in against_invoice mode.
      // Phase 12.23 — also pulls discount_amount per row. A row qualifies
      // if amount_applied + discount_amount > 0 (an allocation with only
      // a discount and no cash is still valid — write-off case).
      const allocations: PaymentAllocationInsert[] = [];
      if (isDraftLike && header.classification === 'against_invoice') {
        // Union of all invoice ids that have either an apply amount or a
        // discount amount entered. Pure-discount rows wouldn't show up if
        // we only iterated applyAmounts.
        const allKeys = new Set<string>([
          ...Object.keys(applyAmounts),
          ...Object.keys(discountAmounts),
        ]);
        for (const doc_id of allKeys) {
          const amt  = parseFloat(applyAmounts[doc_id]    ?? '') || 0;
          const disc = parseFloat(discountAmounts[doc_id] ?? '') || 0;
          if (amt <= 0 && disc <= 0) continue;
          const inv = openInvoices.find(i => i.id === doc_id);
          if (!inv) continue; // stale entry
          // Per-row over-settlement guard — apply + discount can't exceed
          // the outstanding (otherwise AR goes negative for this invoice).
          const settled = +(amt + disc).toFixed(moneyDp());
          if (settled > inv.outstanding + moneyEpsilon()) {
            throw new Error(
              `Invoice ${inv.invoice_number}: applied ${amt.toFixed(moneyDp())} + discount ${disc.toFixed(moneyDp())} = ${settled.toFixed(moneyDp())} exceeds outstanding ${inv.outstanding.toFixed(moneyDp())}`,
            );
          }
          allocations.push({
            company_id:      company_id!,
            payment_id:      '', // adapter fills in the new payment id
            doc_id,
            doc_type:        'invoice',
            amount_applied:  +amt.toFixed(moneyDp()),
            discount_amount: +disc.toFixed(moneyDp()),
          });
        }
        // Reject if cash-applied total > payment amount (overpayment of cash)
        const totalCashApplied = allocations.reduce((s, a) => s + a.amount_applied, 0);
        const payAmt = parseFloat(header.amount);
        if (totalCashApplied > payAmt + moneyEpsilon()) {
          throw new Error(`Cash applied (${totalCashApplied.toFixed(moneyDp())}) exceeds payment amount (${payAmt.toFixed(moneyDp())})`);
        }
      }

      if (isNew) {
        const num = await getAdapter().payments.getNextNumber(company_id!);
        return getAdapter().payments.create(
          {
            company_id:        company_id!,
            payment_number:    num,
            type:              'inbound',
            contact_id:        header.contact_id,
            date:              header.date,
            amount:            parseFloat(header.amount),
            currency:          header.currency,
            exchange_rate:     1,
            bank_account_id:   header.bank_account_id || null,
            reference:         header.reference || null,
            classification:    header.classification,
            status:            'draft',
            notes:             header.notes || null,
            // Recorded so the receipt shows how it was paid (it was always null before).
            payment_method_id: header.payment_method_id || null,
            void_reason:       null,
            voided_at:         null,
            voided_by:         null,
          },
          allocations.length > 0 ? allocations : undefined,
        );
      }

      // Existing draft: update via RPC, atomically replacing allocations.
      // Allocation rules (RPC also enforces):
      //   classification = against_invoice → send the panel's allocations
      //     (may be empty — empty array means "no allocations, leftover
      //     becomes a customer advance on confirm").
      //   classification != against_invoice → send [] to clear any stale
      //     allocations from a previous against_invoice session.
      const updateAllocations =
        header.classification === 'against_invoice' ? allocations : [];
      return getAdapter().payments.update(id!, {
        contact_id:        header.contact_id,
        date:              header.date,
        amount:            parseFloat(header.amount),
        currency:          header.currency,
        bank_account_id:   header.bank_account_id || null,
        payment_method_id: header.payment_method_id || null,
        reference:         header.reference || null,
        classification:    header.classification,
        notes:             header.notes || null,
      }, updateAllocations);
  };

  // Save = persist the draft then immediately post it (single-step). Failed
  // post leaves a saved draft; a new receipt routes to its record so a retry
  // updates+posts instead of duplicating.
  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      const saved = await persistDraft();
      const pid = isNew ? saved.id : id!;
      // phase146 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(parseFloat(header.amount) || 0)) return { saved, pid, submit: true };
      try {
        await getAdapter().payments.confirm(pid);
      } catch (e) {
        if (isNew) navigate(`/sales/payments/${pid}`);
        throw e;
      }
      return { saved, pid, submit: false };
    },
    onSuccess: async ({ saved: data, pid, submit }) => {
      setDirty(false);
      if (submit) {
        qc.invalidateQueries({ queryKey: ['payments', company_id] });
        qc.invalidateQueries({ queryKey: ['payment', pid] });
        const toRecord = () => { if (isNew) navigate(`/sales/payments/${pid}`); };
        gate.open({ docId: pid, onSent: toRecord, onClosed: toRecord });
        return;
      }
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['payments', company_id] });
      qc.invalidateQueries({ queryKey: ['payment', id] });
      qc.invalidateQueries({ queryKey: ['payment_allocations', id] });
      qc.invalidateQueries({ queryKey: ['open_invoices', company_id, selectedContact] });
      if (isNew && data) navigate('/sales/payments');
    },
    onError: (e: Error) => setError(e.message),
  });

  // Phase 19 — save the draft then confirm it as a PDC (posts to 1250, creates
  // the linked cheque). One click from the editor.
  const pdcMutation = useMutation({
    mutationFn: async () => {
      if (!chequeNumber.trim()) throw new Error(t('rcptOcean.err_cheque_no'));
      if (!chequeDueDate) throw new Error(t('rcptOcean.err_cheque_due'));
      const saved = await persistDraft();
      const pid = isNew ? saved.id : id!;
      const cheque = { cheque_number: chequeNumber.trim(), bank_name: chequeBank.trim(), due_date: chequeDueDate };
      // phase146 — the approver's Approve records the cheque with these details.
      if (gate.needs(parseFloat(header.amount) || 0)) return { pid, cheque, submit: true };
      await getAdapter().payments.confirmAsPdc(pid, cheque);
      return { pid, cheque, submit: false };
    },
    onSuccess: async ({ pid, cheque, submit }) => {
      setDirty(false);
      if (submit) {
        qc.invalidateQueries({ queryKey: ['payments', company_id] });
        qc.invalidateQueries({ queryKey: ['payment', pid] });
        const toRecord = () => { if (isNew) navigate(`/sales/payments/${pid}`); };
        gate.open({ docId: pid, confirmArgs: cheque, onSent: toRecord, onClosed: toRecord });
        return;
      }
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['payments', company_id] });
      navigate('/banking/pdc-received');
    },
    onError: (e: Error) => setError(e.message),
  });


  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: () => getAdapter().payments.deleteDraft(id!),
    onSuccess: async () => {
      setDeleteModal(false);
      qc.invalidateQueries({ queryKey: ['payments', company_id] });
      navigate('/sales/payments');
    },
    onError: (e: Error) => { setDeleteModal(false); setError(e.message); },
  });

  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: () => getAdapter().payments.void(id!, voidReason || undefined),
    onSuccess: async () => {
      setVoidModal(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['payments', company_id] });
      qc.invalidateQueries({ queryKey: ['payment', id] });
    },
    onError: (e: Error) => { setVoidModal(false); setError(e.message); },
  });

  // Phase 18 — reverse a confirmed receipt's posting and reopen it as a draft,
  // then drop the user into the edit form to change + re-confirm.
  const reopenMutation = useMutation({
    meta: { success: 'toastOk.reopened' },
    mutationFn: () => getAdapter().payments.reopen(id!),
    onSuccess: async () => {
      setReopenModal(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['payment', id] });
      qc.invalidateQueries({ queryKey: ['payment_allocations', id] });
      qc.invalidateQueries({ queryKey: ['payments', company_id] });
      setViewMode(false);
    },
    onError: (e: Error) => { setReopenModal(false); setError(e.message); },
  });

  const applyMutation = useMutation({
    meta: { success: 'toastOk.applied' },
    mutationFn: () => getAdapter().payments.applyAdvance(id!, applyInvId, parseFloat(applyAmt)),
    onSuccess: async () => {
      setApplyModal(false);
      setApplyInvId('');
      setApplyAmt('');
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['payment', id] });
    },
    onError: (e: Error) => { setApplyModal(false); setError(e.message); },
  });

  const status = existing?.status ?? 'draft';
  const isConfirmed = status === 'confirmed';
  const isVoid = status === 'void';
  // phase146 — approvals: Save submits instead of confirming when a rule applies.
  const gate = useApprovalGate('customer_receipt');
  const appr = useDocApproval('customer_receipt', isNew ? null : id);
  const approvalLocked = appr.approved && !appr.isAdmin;
  const refreshReceipt = () => {
    void invalidateBooks();
    qc.invalidateQueries({ queryKey: ['payments', company_id] });
    qc.invalidateQueries({ queryKey: ['payment', id] });
    qc.invalidateQueries({ queryKey: ['payment_allocations', id] });
  };
  const canEdit = (isNew || status === 'draft') && !appr.pending;

  // Delete-draft + Void confirmations — shared between the view template and
  // the editor form so a receipt can be removed/reversed from either place.
  const dangerModalsEl = (
    <>
      <Modal size="dialog" open={deleteModal} onClose={() => setDeleteModal(false)} title={t('payments.delete_payment')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="text-sm text-ink-secondary">{t('payments.delete_confirm_text')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDeleteModal(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" size="sm" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? '…' : t('common.delete')}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal size="dialog" open={voidModal} onClose={() => setVoidModal(false)} title={t('payments.void_payment')}>
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="text-sm text-ink-secondary">{t('payments.void_confirm_text')}</p>
          <Input label={t('payments.void_reason')} value={voidReason} onChange={e => setVoidReason(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setVoidModal(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" size="sm" onClick={() => voidMutation.mutate()} disabled={voidMutation.isPending}>
              {voidMutation.isPending ? '…' : t('payments.void_payment')}
            </Button>
          </div>
        </div>
      </Modal>
      {/* Phase 18 — confirm before reversing a posted receipt for editing. */}
      <Modal size="dialog" open={reopenModal} onClose={() => setReopenModal(false)} title={t('payments.edit_payment') || 'Edit payment'}>
        <div className="sb-ocean sb-form sb-modal-form">
          <p className="text-sm text-ink-secondary">
            {t('payments.reopen_confirm_text') || 'Editing this payment reverses its posted journal entries and reopens it as a draft. Any invoices it paid will reopen. You can change it and confirm again.'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setReopenModal(false)}>{t('common.cancel')}</Button>
            <Button size="sm" onClick={() => { setError(null); reopenMutation.mutate(); }} disabled={reopenMutation.isPending}>
              {reopenMutation.isPending ? '…' : (t('payments.reopen_to_edit') || 'Reverse & edit')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );

  // contactOpts removed — customer picker uses ContactPicker (D3).
  const bankOpts = [
    { value: '', label: t('payments.select_bank') },
    ...bankAccounts.map(b => ({
      value: b.id,
      label: `${b.name} · ${b.account_type === 'cash' ? t('rcptOcean.cash') : t('rcptOcean.bank')}`,
    })),
  ];
  const classOpts = [
    { value: 'against_invoice', label: t('payments.against_invoice') },
    { value: 'advance',         label: t('payments.advance') },
    { value: 'on_account',      label: t('payments.on_account') },
  ];
  // Phase 14.08b — show OUTSTANDING (what's left to pay), not gross total,
  // and skip invoices with nothing left to collect. The label flips to the
  // outstanding number so the user picks based on what's actually owed.
  const applyTargets = openInvoices
    .filter(inv => inv.contact_id === header.contact_id)
    .filter(inv => inv.outstanding > moneyEpsilon());
  const invoiceOpts = [
    { value: '', label: t('payments.select_invoice') },
    ...applyTargets.map(inv => ({
      value: inv.id,
      label: t('rcptOcean.inv_option', { no: inv.invoice_number, amount: `${ccyLabel(inv.currency)} ${fmt(inv.outstanding)}` }),
    })),
  ];

  // Phase 14.08b — available credit on THIS payment. This is the chunk the
  // user can still allocate from the source advance: payment.amount minus
  // everything that's already been applied to other invoices.
  const alreadyApplied = existingAllocations.reduce(
    (s, a) => s + Number((a as { amount_applied?: number }).amount_applied ?? 0),
    0,
  );
  const availableCredit = Math.max(0, Number(existing?.amount ?? 0) - alreadyApplied);
  const selectedInvoice = applyTargets.find(inv => inv.id === applyInvId);
  const suggestedApply = selectedInvoice
    ? Math.min(availableCredit, selectedInvoice.outstanding)
    : 0;

  // Sample-style status pill helper
  const pill = (text: string, tone: string) => <span className={`sb-pill ${tone}`} style={{ marginTop: 0 }}>{text}</span>;

  // Phase 14.05 — view-mode renderer (Signature template).
  // Phase 14.08 — bypass when the user landed via ?apply=1 so the editor
  // hosts the apply-advance modal immediately.
  // Drafts open in the editable form (single Save posts them); only posted
  // receipts show the read-only template view.
  if (viewMode && !autoApply && !isNew && existing && existing.status !== 'draft') {
    const doc = paymentToDocumentData({
      payment: existing,
      allocations: existingAllocations,
      contact: customers.find(c => c.id === existing.contact_id) ?? null,
      company: companyRow ?? null,
      bankAccounts,
      paymentMethods,
      invoices: allInvoices.map(i => ({ id: i.id, invoice_number: i.invoice_number, date: i.date as unknown as string, total_amount: i.total_amount })),
    });
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed receipt.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="receipt-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/sales/payments" label={t('payments.title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existing.payment_number}</bdi>
            <StatusBadge status={status} />
          </div>
          <div className="sb-doc-bar-actions">
            {canEdit && (
              <Button variant="ghost" size="sm" onClick={() => setViewMode(false)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {/* Phase 18 — a confirmed receipt can be edited by reversing its
                posting and reopening it as a draft (un-reconcile first). */}
            {isConfirmed && !isReconciled && !approvalLocked && (
              <Button variant="ghost" size="sm" onClick={() => setReopenModal(true)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {/* Only when there's unallocated credit left to apply. A fully
                against-invoice receipt has none, so the button is hidden. */}
            {isConfirmed && availableCredit > moneyEpsilon() && (
              <Button size="sm" onClick={() => setApplyModal(true)}>
                {t('payments.apply_advance')}
              </Button>
            )}
            {existing?.id && (
              <Button variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
            {isConfirmed && !isReconciled && !approvalLocked && (
              <Button variant="danger" size="sm" onClick={() => setVoidModal(true)}>
                {t('payments.void_payment')}
              </Button>
            )}
            {status === 'draft' && (
              <Button variant="danger" size="sm" onClick={() => setDeleteModal(true)}>
                {t('common.delete')}
              </Button>
            )}
          </div>
        </div>
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <ApprovalPanel docType="customer_receipt" docId={existing.id} isDraft={existing.status === 'draft'} onChanged={refreshReceipt} />
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate data={doc} template={printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="customer_payment" id={existing.id} />
        {dangerModalsEl}
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, allocation (FIFO
    // auto-fill), discounts, PDC, save / confirm / void / delete / apply
    // advance and previews as before.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="receipt-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/sales/payments" label={t('payments.title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('payments.new_payment')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.payment_number ?? '…'}</bdi>}
          {!isNew && (
            <>
              <StatusBadge status={status} />
              {(() => {
                const alloc = (existing as (PaymentRow & { allocation_status?: 'unallocated' | 'partial' | 'full' | null }) | null | undefined)?.allocation_status;
                if (status !== 'confirmed' || !alloc) return null;
                if (alloc === 'unallocated') return pill(t('salesOcean.alloc_advance'), '');
                if (alloc === 'partial')     return pill(t('salesOcean.alloc_partial'), 'sb-pill-warn');
                if (alloc === 'full')        return pill(t('salesOcean.alloc_full'), 'sb-pill-good');
                return null;
              })()}
              {isReconciled && status === 'confirmed' && pill(t('salesOcean.reconciled'), 'sb-pill-good')}
            </>
          )}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && existing && existing.status !== 'draft' && (
            <Button variant="ghost" size="sm" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {canEdit && (
            <>
              <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/sales/payments'); }}>
                {t('common.cancel')}
              </Button>
              {isPdc ? (
                <Button size="sm" onClick={() => { setError(null); pdcMutation.mutate(); }} disabled={pdcMutation.isPending}>
                  {pdcMutation.isPending ? '…' : gate.needs(parseFloat(header.amount) || 0) ? t('apprOcean.save_submit') : (t('payments.confirm_as_pdc') || 'Confirm as PDC')}
                </Button>
              ) : (
                <Button size="sm" onClick={() => { setError(null); saveMutation.mutate(); }} disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? t('common.saving') : gate.needs(parseFloat(header.amount) || 0) ? t('apprOcean.save_submit') : t('common.save')}
                </Button>
              )}
            </>
          )}
          {!isNew && status === 'draft' && (
            <Button variant="danger" size="sm" onClick={() => setDeleteModal(true)}>
              {t('common.delete')}
            </Button>
          )}
          {isConfirmed && availableCredit > moneyEpsilon() && (
            <Button variant="ghost" size="sm" onClick={() => setApplyModal(true)}>
              {t('payments.apply_advance')}
            </Button>
          )}
          {isConfirmed && !isReconciled && !approvalLocked && (
            <Button variant="danger" size="sm" onClick={() => setVoidModal(true)}>
              {t('payments.void_payment')}
            </Button>
          )}
        </div>
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {!isNew && id && <ApprovalPanel docType="customer_receipt" docId={id} isDraft={status === 'draft'} onChanged={refreshReceipt}
        confirmArgs={isPdc ? { cheque_number: chequeNumber.trim(), bank_name: chequeBank.trim(), due_date: chequeDueDate } : undefined} />}
      {gate.modal}

      {staleAllocations.length > 0 && (
        <p className="sb-alert sb-alert-warn" style={{ fontWeight: 400 }} role="status">
          <AlertTriangle size={16} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-3px', marginInlineEnd: 6 }} />
          <strong>{t('rcptOcean.stale_title')}</strong>{' '}{t('rcptOcean.stale_body', { count: staleAllocations.length })}
        </p>
      )}

      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('payments.payment_details')}</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <label className="mb-1 block text-sm font-medium text-ink-primary">
              {t('payments.customer')} <span className="text-danger-500">*</span>
            </label>
            <ContactPicker
              type="customer"
              value={header.contact_id}
              disabled={!canEdit || isVoid}
              onChange={(id) => {
                const v = id ?? '';
                setHeader(h => ({ ...h, contact_id: v }));
                setSelectedContact(v);
                setApplyAmounts({});
                setDiscountAmounts({});
                setDirty(true);
              }}
              placeholder={t('payments.select_contact')}
              panelWidth={380}
            />
          </div>
          <Input
            label={t('payments.date')}
            type="date"
            required
            value={header.date}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, date: e.target.value }))}
          />
          <Input
            label={t('payments.amount')}
            type="number"
            min="0"
            step={moneyStep()}
            required
            value={header.amount}
            disabled={!canEdit || isVoid}
            onChange={e => {
              const v = e.target.value;
              setHeader(h => ({ ...h, amount: v }));
              setDirty(true);
              // FIFO auto-fill — only when allocation panel is shown.
              // We re-read showAllocationPanel based on the OUTGOING state
              // (classification + contact + open invoices length already known).
              if (isNew && header.classification === 'against_invoice' && header.contact_id) {
                autoFillFIFO(v, openInvoices);
              }
            }}
          />
          <div>
            <Select
              label={t('payments.bank_account')}
              required
              options={bankOpts}
              value={header.bank_account_id}
              disabled={!canEdit || isVoid}
              onChange={e => setHeader(h => ({ ...h, bank_account_id: e.target.value }))}
            />
            {/* Phase 14.13h — empty-state hint for brand-new tenants.
                 Since onboarding no longer creates a first bank account,
                 a fresh company will have an empty picker. Tell the
                 operator exactly where to set one up. */}
            {canEdit && !isVoid && bankAccounts.length === 0 && (
              <p className="mt-1 text-xs text-ink-tertiary">
                {t('rcptOcean.no_banks')}{' '}
                <a href="/banking/bank-accounts" className="text-brand-600 underline">
                  {t('rcptOcean.bank_accounts_link')}
                </a>{' '}
                {t('rcptOcean.no_banks_cash')}
              </p>
            )}
          </div>
          <Select
            label={t('purchasing.payment_method')}
            options={[{ value: '', label: '—' }, ...paymentMethods.filter(m => m.is_active || m.id === header.payment_method_id).map(m => ({ value: m.id, label: m.name }))]}
            value={header.payment_method_id}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, payment_method_id: e.target.value }))}
          />
          <Select
            label={t('payments.classification')}
            required
            options={classOpts}
            value={header.classification}
            disabled={!canEdit || isVoid}
            onChange={e => {
              const v = e.target.value as PmtHeader['classification'];
              setHeader(h => ({ ...h, classification: v }));
              // Switching away from against_invoice clears any pending allocations
              if (v !== 'against_invoice') { setApplyAmounts({}); setDiscountAmounts({}); }
              else if (header.amount) autoFillFIFO(header.amount, openInvoices);
            }}
          />
          <Input
            label={t('payments.reference')}
            value={header.reference}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, reference: e.target.value }))}
          />
        </div>
        <div className="mt-3">
          <Input
            label={t('payments.notes')}
            value={header.notes}
            disabled={!canEdit || isVoid}
            onChange={e => setHeader(h => ({ ...h, notes: e.target.value }))}
          />
        </div>

        {/* Phase 19 — Post-dated cheque (PDC). When ticked, the receipt routes
             to PDC Receivable (not bank) and a linked cheque is created. */}
        {canEdit && isNew && (
          <div className="sb-hw-test" style={{ marginTop: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={isPdc} onChange={e => setIsPdc(e.target.checked)} />
              <span style={{ fontSize: '13px', fontWeight: 600, color: theme.ink }}>{t('payments.is_pdc') || 'Post-dated cheque (PDC)'}</span>
              <span style={{ fontSize: '11px', color: theme.inkFaint }}>{t('payments.pdc_hint') || '— money goes to PDC Receivable, not the bank, until the cheque clears'}</span>
            </label>
            {isPdc && (
              <div className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-3">
                <Input
                  label={t('payments.cheque_number') || 'Cheque number'}
                  required
                  value={chequeNumber}
                  onChange={e => setChequeNumber(e.target.value)}
                />
                <Input
                  label={t('payments.drawee_bank') || 'Drawee bank'}
                  value={chequeBank}
                  onChange={e => setChequeBank(e.target.value)}
                />
                <Input
                  label={t('payments.cheque_due_date') || 'Cheque due date'}
                  type="date"
                  required
                  value={chequeDueDate}
                  onChange={e => setChequeDueDate(e.target.value)}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Apply to Invoices panel ─────────────────────────────────────────
           Shown only on a NEW draft when classification is "against_invoice"
           and the chosen customer has open invoices. Auto-fills oldest-first
           when the payment Amount changes; user can override per row. */}
      {showAllocationPanel && (() => {
        const payAmt    = parseFloat(header.amount) || 0;
        const difference = +(payAmt - totalToApply).toFixed(moneyDp());
        return (
          <div className="sb-card sb-doc-card sb-doc-lines">
            <div className="sb-doc-lines-head" style={{ display: 'block' }}>
              <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('rcptOcean.apply_title')}</h2>
              <p className="sb-form-hint" style={{ margin: '4px 0 0' }}>{t('rcptOcean.apply_hint', { count: openInvoices.length })}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    {[
                      { l: t('rcptOcean.c_invoice'),     a: 'start' as const, w: undefined as string | undefined },
                      { l: t('rcptOcean.c_date'),        a: 'start' as const, w: undefined },
                      { l: t('rcptOcean.c_total'),       a: 'end'   as const, w: undefined },
                      { l: t('rcptOcean.c_outstanding'), a: 'end'   as const, w: undefined },
                      { l: t('rcptOcean.c_apply'),       a: 'end'   as const, w: '112px' },
                      { l: t('rcptOcean.c_discount'),    a: 'end'   as const, w: '112px' },
                    ].map(c => (
                      <th key={c.l} className="px-4 py-3" style={{ textAlign: c.a, width: c.w, whiteSpace: 'nowrap' }}>{c.l}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {openInvoices.map((inv) => {
                    const applyVal    = applyAmounts[inv.id]    ?? '';
                    const discountVal = discountAmounts[inv.id] ?? '';
                    const applyNum    = parseFloat(applyVal)    || 0;
                    const discountNum = parseFloat(discountVal) || 0;
                    // Over-settlement = cash applied + discount > outstanding.
                    // Either column alone or the sum exceeding the outstanding
                    // triggers the red highlight.
                    const overSettled = (applyNum + discountNum) > inv.outstanding + moneyEpsilon();
                    return (
                      <tr key={inv.id} className="border-b border-border-subtle last:border-0">
                        <td className="px-4 py-2 font-mono text-xs text-ink-primary">{inv.invoice_number}</td>
                        <td className="px-4 py-2 text-ink-secondary">{inv.date as unknown as string}</td>
                        <td className="px-4 py-2 text-end font-mono text-ink-secondary">{fmt(Number(inv.total_amount))}</td>
                        <td className="px-4 py-2 text-end font-mono text-ink-primary">{fmt(inv.outstanding)}</td>
                        <td className="px-4 py-2">
                          <input
                            type="number"
                            min="0"
                            step={moneyStep()}
                            value={applyVal}
                            placeholder="0.00"
                            className={`w-full rounded border bg-surface-subtle px-2 py-1 text-end text-xs ${overSettled ? 'border-red-400 text-red-700' : 'border-border-strong text-ink-primary'}`}
                            onChange={(e) => setApplyAmounts(prev => ({ ...prev, [inv.id]: e.target.value }))}
                          />
                        </td>
                        <td className="px-4 py-2">
                          <input
                            type="number"
                            min="0"
                            step={moneyStep()}
                            value={discountVal}
                            placeholder="0.00"
                            title={t('rcptOcean.discount_title')}
                            className={`w-full rounded border bg-surface-subtle px-2 py-1 text-end text-xs ${overSettled ? 'border-red-400 text-red-700' : 'border-border-strong text-ink-primary'}`}
                            onChange={(e) => setDiscountAmounts(prev => ({ ...prev, [inv.id]: e.target.value }))}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="sb-doc-quote-total">
              <div className="sb-doc-summary-rows" style={{ marginInlineStart: 'auto', width: 'min(100%, 320px)' }}>
                <div className="flex justify-between text-ink-secondary">
                  <span>{t('rcptOcean.payment_amount')}</span>
                  <span className="font-mono">{fmt(payAmt)}</span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>{t('rcptOcean.total_to_apply')}</span>
                  <span className="font-mono">{fmt(totalToApply)}</span>
                </div>
                {totalDiscount > 0 && (
                  <div className="flex justify-between text-ink-secondary">
                    <span title={t('rcptOcean.discount_total_title')}>
                      {t('rcptOcean.total_discount')}
                    </span>
                    <span className="font-mono">{fmt(totalDiscount)}</span>
                  </div>
                )}
                <div className={`flex justify-between font-semibold ${
                  difference < 0 ? 'text-red-600' : difference > 0 ? 'text-amber-600' : 'text-green-700'
                }`}>
                  <span>{difference < 0 ? t('rcptOcean.over_applied') : difference > 0 ? t('rcptOcean.unallocated') : t('rcptOcean.fully_allocated')}</span>
                  <span className="font-mono">{fmt(Math.abs(difference))}</span>
                </div>
                {difference > 0 && (
                  <p className="pt-1 text-xs text-ink-tertiary">
                    {t('rcptOcean.unallocated_hint')}
                  </p>
                )}
                {totalDiscount > 0 && (
                  <p className="pt-1 text-xs text-ink-tertiary">
                    {t('rcptOcean.discount_hint')}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Accounting preview — shown for drafts (and new) so the user
           can sanity-check the JE before clicking Confirm. Lives outside
           the allocation panel so it shows even for advance/on_account. */}
      {isDraftLike && parseFloat(header.amount) > 0 && (() => {
        const bank = bankAccounts.find(b => b.id === header.bank_account_id);
        const lines = buildCustomerPaymentPreview({
          amount:             parseFloat(header.amount) || 0,
          classification:     header.classification,
          bank_account_name:  bank?.name,
          allocated_total:    totalToApply,
          payment_number:     existing?.payment_number,
        });
        return <AccountingPreview lines={lines} currency={header.currency || 'AED'} />;
      })()}

      {dangerModalsEl}

      {/* Apply advance modal — Phase 14.08b: shows the available credit on
           this payment, the outstanding on the chosen invoice, and pre-fills
           the amount field with min(available, outstanding) so the operator
           almost never has to type. */}
      <Modal open={applyModal} onClose={() => setApplyModal(false)} title={t('payments.apply_advance')}>
        <div className="sb-ocean sb-form sb-modal-form">
          {/* Available credit panel — the missing context the user needed. */}
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '12px',
            padding: '12px 14px',
            background: 'var(--sb-primary-soft)',
            border: '1px solid var(--sb-primary-light)',
            borderRadius: 'var(--sb-radius-md)',
          }}>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--sb-success)', letterSpacing: 0 }}>
                {t('rcptOcean.available_credit')}
              </div>
              <div style={{ marginTop: '2px', fontSize: '17px', fontWeight: 600, color: 'var(--sb-success)', fontVariantNumeric: 'tabular-nums' }}>
                {ccyLabel(header.currency || 'AED')} {fmt(availableCredit)}
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--sb-success)' }}>
                {alreadyApplied > moneyEpsilon()
                  ? t('rcptOcean.credit_split', { payment: fmt(Number(existing?.amount ?? 0)), applied: fmt(alreadyApplied) })
                  : t('rcptOcean.credit_unallocated')}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--sb-success)', letterSpacing: 0 }}>
                {t('rcptOcean.invoice_outstanding')}
              </div>
              <div style={{ marginTop: '2px', fontSize: '17px', fontWeight: 600, color: selectedInvoice ? '#065f46' : '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
                {selectedInvoice
                  ? `${ccyLabel(selectedInvoice.currency)} ${fmt(selectedInvoice.outstanding)}`
                  : '—'}
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--sb-success)' }}>
                {selectedInvoice ? selectedInvoice.invoice_number : t('rcptOcean.pick_invoice')}
              </div>
            </div>
          </div>

          <Select
            label={t('payments.invoice')}
            options={invoiceOpts}
            value={applyInvId}
            onChange={e => {
              const next = e.target.value;
              setApplyInvId(next);
              // Phase 14.08b — auto-fill the amount with whichever is
              // smaller: available credit or invoice outstanding. Saves the
              // operator from mental arithmetic and is what they'd type 99%
              // of the time.
              const inv = applyTargets.find(i => i.id === next);
              if (inv) {
                setApplyAmt(Math.min(availableCredit, inv.outstanding).toFixed(moneyDp()));
              } else {
                setApplyAmt('');
              }
            }}
          />
          <div>
            <Input
              label={t('payments.apply_amount')}
              type="number"
              min="0"
              max={Math.min(availableCredit, selectedInvoice?.outstanding ?? availableCredit).toFixed(moneyDp())}
              step={moneyStep()}
              value={applyAmt}
              onChange={e => setApplyAmt(e.target.value)}
            />
            {selectedInvoice && parseFloat(applyAmt || '0') > 0 && (() => {
              const amt = parseFloat(applyAmt) || 0;
              const overCredit = amt > availableCredit + moneyEpsilon();
              const overInvoice = amt > selectedInvoice.outstanding + moneyEpsilon();
              if (overCredit) {
                return (
                  <p style={{ marginTop: '6px', fontSize: '11.5px', color: 'var(--sb-danger)', fontWeight: 500 }}>
                    {t('rcptOcean.over_credit', { amount: `${ccyLabel(header.currency || 'AED')} ${fmt(availableCredit)}` })}
                  </p>
                );
              }
              if (overInvoice) {
                return (
                  <p style={{ marginTop: '6px', fontSize: '11.5px', color: 'var(--sb-danger)', fontWeight: 500 }}>
                    {t('rcptOcean.over_invoice', { amount: `${ccyLabel(selectedInvoice.currency)} ${fmt(selectedInvoice.outstanding)}` })}
                  </p>
                );
              }
              const remaining = availableCredit - amt;
              if (remaining > moneyEpsilon()) {
                return (
                  <p style={{ marginTop: '6px', fontSize: '11.5px', color: 'var(--sb-text-secondary)' }}>
                    {t('rcptOcean.remaining', { amount: `${ccyLabel(header.currency || 'AED')} ${fmt(remaining)}` })}
                  </p>
                );
              }
              return (
                <p style={{ marginTop: '6px', fontSize: '11.5px', color: 'var(--sb-success)', fontWeight: 500 }}>
                  {t('rcptOcean.applying_full')}
                </p>
              );
            })()}
            <button
              type="button"
              onClick={() => setApplyAmt(suggestedApply.toFixed(moneyDp()))}
              disabled={!selectedInvoice || suggestedApply <= 0}
              style={{
                marginTop: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: !selectedInvoice || suggestedApply <= 0 ? '#94a3b8' : 'var(--sb-primary-dark)',
                background: 'transparent',
                border: 'none',
                cursor: !selectedInvoice || suggestedApply <= 0 ? 'not-allowed' : 'pointer',
                padding: 0,
              }}
            >
              {selectedInvoice
                ? t('rcptOcean.use_max', { amount: `${ccyLabel(header.currency || 'AED')} ${fmt(suggestedApply)}` })
                : t('rcptOcean.pick_for_suggest')}
            </button>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setApplyModal(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              disabled={
                !applyInvId ||
                !applyAmt ||
                parseFloat(applyAmt) <= 0 ||
                parseFloat(applyAmt) > availableCredit + moneyEpsilon() ||
                (selectedInvoice && parseFloat(applyAmt) > selectedInvoice.outstanding + moneyEpsilon()) ||
                applyMutation.isPending
              }
              onClick={() => applyMutation.mutate()}
            >
              {applyMutation.isPending ? '…' : t('payments.apply')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Activity log — every confirm/void writes an audit_logs row.
           Hidden for new payments (nothing to show yet). */}
      {!isNew && id && <DocumentActivity kind="customer_payment" id={id} />}
    </div>
  );
}
