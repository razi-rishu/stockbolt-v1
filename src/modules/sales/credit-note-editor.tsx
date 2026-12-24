import { useState, useEffect } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { useDocumentPayments } from '@/hooks/use-document-payments';
import { useZatcaRecord } from '@/hooks/use-zatca-record';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useCompanyCurrency, useCompanyCountry, useCompanyRoundingStep, useVatApplies } from '@/hooks/use-company-currency';
import { applyRoundOff } from '@/core/sales/invoice-calc';
import { defaultTaxRate } from '@/lib/locale';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { CreditNoteEInvoicePanel, useEInvoiceSent } from './einvoice-panel';
import { BackButton } from '@/ui/back-button';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { SearchableSelect } from '@/ui/searchable-select';
import { StatusBadge } from '@/ui/status-badge';
import { Modal } from '@/ui/modal';
import { Pencil, Printer, Eye, X } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
// Phase 14.04 — Signature template view mode for saved credit notes.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { creditNoteToDocumentData, withPaymentDetails } from '@/modules/print/_signature/adapters';
import { RefundDueBanner } from '@/components/refund-due-banner';
import { RefundedBadge, RefundedPill } from '@/components/refunded-badge';
import '@/modules/print/_signature/print.css';
import { usePacks } from '@/hooks/use-packs';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import { fmtQty, lineFactor, linePackOf, NO_PACK, packColumn, packInput, type LinePack } from '@/lib/packs';
import type { CreditNoteRow, CreditNoteItemInsert, CreditNoteItemRow, ContactRow, InvoiceRow, InvoiceItemRow, Company, ProductRow, ReturnableLine, WarehouseRow } from '@/data/adapter';

import { moneyDp, moneyEpsilon, moneyFractionDigits, moneyStep, roundMoneyPlain } from '@/lib/money';
const today = () => new Date().toISOString().slice(0, 10);
const fmt   = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

interface LineItem extends LinePack {
  /** phase155 — the pack the invoice line was sold in, to credit in it or in single units. */
  sold_pack: LinePack;
  product_id:       string | null;
  description:      string;
  quantity:         number;
  unit_price:       number;
  discount_percent: number;
  tax_rate:         number;
  cost_at_sale:     number | null;
  /** Z1 — the invoice line this came back from. Set only when the note is
   *  raised against an invoice; a standalone rebate or goodwill credit has
   *  no source line and leaves it null. v_invoice_line_returnable counts
   *  these, so it is what stops the same goods being credited twice. */
  invoice_item_id:  string | null;
  /** How much of that invoice line is still returnable, in BASE units (PCS,
   *  KG) — display + input cap. 0 when there is no source line, which means
   *  uncapped. */
  qty_returnable:   number;
  /** R4a — damaged goods come back into stock and are then written off.
   *  Only meaningful when the note restocks. */
  condition:        'resellable' | 'damaged';
  /** P3 — where these goods physically go. Null = the note's warehouse. */
  restock_warehouse_id: string | null;
}

/** Every new line starts here, so a field added above cannot be forgotten. */
const BLANK_RETURN_FIELDS = {
  ...NO_PACK,
  sold_pack: NO_PACK,
  invoice_item_id: null,
  qty_returnable: 0,
  condition: 'resellable' as const,
  restock_warehouse_id: null,
};

function calcLine(l: LineItem) {
  const sub   = l.quantity * l.unit_price;
  const disc  = roundMoneyPlain(sub * (l.discount_percent / 100));
  const net   = sub - disc;
  const tax   = roundMoneyPlain(net * (l.tax_rate / 100));
  return { line_subtotal: net, discount_amount: disc, tax_amount: tax, line_total: net + tax };
}

export default function CreditNoteEditorPage() {
  const { id }      = useParams<{ id: string }>();
  const isNew       = !id || id === 'new';
  const { t }       = useTranslation();
  const navigate    = useNavigate();
  const printTemplate = useResolvedPrintTemplate('credit_note');
  const qc          = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k
  const companyCurrency = useCompanyCurrency();    // Phase 14.14m
  const companyCountry  = useCompanyCountry();      // Phase 21 — new lines default to country tax rate
  const { company_id } = useAuthStore();

  // Header state
  const [contactId,    setContactId]    = useState('');

  // Arriving from a contact's page already names the party; making you pick
  // them again is the kind of small friction that adds up. Only on a NEW
  // document, and only as a starting value — changing it afterwards works
  // exactly as before.
  const [preselectParams] = useSearchParams();
  useEffect(() => {
    const pre = preselectParams.get('contact');
    if (!isNew || !pre) return;
      setContactId(prev => prev || pre);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [linkedInvId,  setLinkedInvId]  = useState('');
  const [date,         setDate]         = useState(today());
  const [reason,       setReason]       = useState<string>('return');
  const [restock,      setRestock]      = useState(true);
  const [notes,        setNotes]        = useState('');
  // R4b — kept out of the credit, entered inclusive of tax.
  const [restockingFee, setRestockingFee] = useState(0);
  // Phase 46 — null = automatic rounding from Settings; a string = manual.
  const [roundOffOverride, setRoundOffOverride] = useState<string | null>(null);
  const [lines,        setLines]        = useState<LineItem[]>([]);
  // phase123 — no tax column for a no-VAT company (Kuwait / Qatar), unless a
  // line already carries tax (existing records are never hidden).
  const showTax = useVatApplies() || lines.some(l => Number(l.tax_rate) > 0);
  // Plan 6.6 — warn before leaving with typed changes that were not saved.
  const [dirty, setDirty] = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);
  const edited = <T,>(set: (v: T) => void) => (v: T) => { set(v); setDirty(true); };
  const editLines = edited(setLines);
  const [voidReason,   setVoidReason]   = useState('');
  const [showVoidDlg,  setShowVoidDlg]  = useState(false);

  // Remote data
  const { data: contacts = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn:  () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled:  !!company_id,
  });
  const { data: invoices = [] } = useQuery<InvoiceRow[]>({
    queryKey: ['invoices_confirmed', company_id],
    queryFn:  () => getAdapter().invoices.list(company_id!, 'confirmed'),
    enabled:  !!company_id,
  });
  const { data: existing } = useQuery<CreditNoteRow | null>({
    queryKey: ['credit_note', id],
    queryFn:  () => getAdapter().creditNotes.getById(id!),
    enabled:  !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery<CreditNoteItemRow[]>({
    queryKey: ['credit_note_items', id],
    queryFn:  () => getAdapter().creditNotes.getItems(id!),
    enabled:  !isNew && !!id,
  });
  // Phase 14.04 — reference data for Signature template.
  const { data: companyRow } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn:  () => getAdapter().companies.getById(company_id!),
    enabled:  !!company_id,
  });
  const { data: products = [] } = useQuery<ProductRow[]>({
    queryKey: ['products', company_id],
    queryFn:  () => getAdapter().products.list(company_id!),
    enabled:  !!company_id,
  });

  // Phase 14.04 — view-first mode (saved credit notes open in template view).
  const [viewMode, setViewMode] = useState(!isNew);

  // Populate form from existing
  useEffect(() => {
    if (existing) {
      setContactId(existing.contact_id);
      setLinkedInvId(existing.linked_invoice_id ?? '');
      setDate(existing.date);
      setReason(existing.reason ?? 'return');
      setRestock(existing.restock);
      setNotes(existing.notes ?? '');
      setRestockingFee(Number(existing.restocking_fee ?? 0));
      // Freeze the stored round-off on edit; "Auto" re-rounds on demand.
      setRoundOffOverride(String(Number((existing as { round_off_amount?: number }).round_off_amount ?? 0)));
    }
  }, [existing]);
  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(it => ({
        product_id:       it.product_id ?? null,
        description:      it.description ?? '',
        quantity:         Number(it.quantity),
        unit_price:       Number(it.unit_price),
        discount_percent: Number(it.discount_percent),
        tax_rate:         Number(it.tax_rate ?? 0),
        cost_at_sale:     it.cost_at_sale !== undefined ? Number(it.cost_at_sale) : null,
        invoice_item_id:  it.invoice_item_id ?? null,
        // A saved line has already consumed its own quantity, so add it back
        // to show what this note may still claim.
        qty_returnable:   Number(it.base_quantity ?? it.quantity),
        ...linePackOf(it),
        sold_pack:        linePackOf(it),
        condition:        (it.condition ?? 'resellable') as 'resellable' | 'damaged',
        restock_warehouse_id: it.restock_warehouse_id ?? null,
      })));
    }
  }, [existingItems]);

  // When linked invoice changes, offer to import its items
  const { data: invItems = [] } = useQuery<InvoiceItemRow[]>({
    queryKey: ['invoice_items_for_cn', linkedInvId],
    queryFn:  () => getAdapter().invoices.getItems(linkedInvId),
    enabled:  !!linkedInvId,
  });

  // Z1 — what is still returnable per line, from the same view the confirm-—
  // time guard reads, so the screen and the server always agree.
  const { data: returnable = [] } = useQuery<ReturnableLine[]>({
    queryKey: ['returnable_lines', linkedInvId],
    queryFn:  () => getAdapter().creditNotes.getReturnableLines(linkedInvId),
    enabled:  !!linkedInvId,
  });
  const returnableById = new Map(returnable.map(r => [r.invoice_item_id, r]));

  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
    enabled: !!company_id,
  });

  // Another note already raised against this invoice. The returnable view
  // counts CONFIRMED notes only — correct for the over-return guard, but it
  // means two DRAFTS each believe the full quantity is still available, and
  // nothing catches that until the second is confirmed. A warning, not a
  // block: crediting two lines of an invoice on separate days is ordinary.
  const { data: allNotes = [] } = useQuery<CreditNoteRow[]>({
    queryKey: ['credit_notes', company_id],
    queryFn: () => getAdapter().creditNotes.list(company_id!),
    enabled: !!company_id,
  });
  const siblingNotes = allNotes.filter(n =>
    n.linked_invoice_id === linkedInvId && n.id !== existing?.id && n.status !== 'void');

  // R4b — the fee is INCLUSIVE of tax at the rate of the invoice's
  // highest-value line, which is how the posting engine splits it too: one
  // side rounded, the other derived by subtraction so the two always sum to
  // the fee. A preview — the server recomputes and is authoritative.
  const feeTaxRate = [...invItems]
    .sort((a, b) => Number(b.line_total ?? 0) - Number(a.line_total ?? 0)
                 || Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
    .map(it => Number(it.tax_rate ?? 0))[0] ?? 0;
  const feeNet = feeTaxRate > 0
    ? roundMoneyPlain((restockingFee / (1 + feeTaxRate / 100)))
    : restockingFee;
  const feeVat = roundMoneyPlain((restockingFee - feeNet));

  // Z1 — import each invoice LINE at what is still RETURNABLE, not at the
  // full original quantity, and skip lines already fully credited. Before
  // this it pulled every line at full qty, so a second note could re-credit
  // goods that had already come back — the confirm guard would refuse it, but
  // only after the operator had filled the whole form in.
  function importFromInvoice() {
    if (invItems.length === 0) return;
    editLines(invItems.map(it => {
      const left = Number(returnableById.get(it.id)?.qty_returnable ?? it.base_quantity ?? it.quantity);
      // phase155 — sold in a pack: credited in it while what is left fills whole
      // packs, else in single units at the price of one (3 pieces of a box of 12).
      const sold = linePackOf(it);
      const whole = sold.product_unit_id && Number.isInteger(+(left / lineFactor(sold)).toFixed(6));
      const pack = whole && packs.on ? sold : NO_PACK;
      return {
        product_id:       it.product_id ?? null,
        description:      it.description ?? '',
        quantity:         +(left / lineFactor(pack)).toFixed(3),
        unit_price:       pack === sold || !sold.product_unit_id ? Number(it.unit_price) : +(Number(it.unit_price) / lineFactor(sold)).toFixed(moneyDp()),
        discount_percent: Number(it.discount_percent),
        tax_rate:         Number(it.tax_rate ?? 0),
        cost_at_sale:     it.cost_at_sale !== undefined ? Number(it.cost_at_sale) : null,
        ...BLANK_RETURN_FIELDS,
        ...pack,
        sold_pack:        sold,
        invoice_item_id:  it.id,
        qty_returnable:   left,
      };
    }).filter(l => l.qty_returnable > 0));
  }

  function addLine() {
    // A hand-typed line names no invoice line, so it is uncapped and cannot
    // be counted against what was sold — which is correct for a rebate or a
    // goodwill credit, the cases that have no goods behind them at all.
    editLines(prev => [...prev, { product_id: null, description: '', quantity: 1, unit_price: 0, discount_percent: 0, tax_rate: defaultTaxRate(companyCountry), cost_at_sale: null, ...BLANK_RETURN_FIELDS }]);
  }
  function removeLine(i: number) {
    editLines(prev => prev.filter((_, idx) => idx !== i));
  }
  function updateLine<K extends keyof LineItem>(i: number, key: K, val: LineItem[K]) {
    editLines(prev => prev.map((l, idx) => idx === i ? { ...l, [key]: val } : l));
  }

  // phase155 — packs. Nothing here runs while the company has them off.
  const packs = usePacks();
  const packGate = usePackGate({ loading: packs.loading });
  const unitOf = (pid: string | null) => packs.unitCode(products.find(p => p.id === pid)?.unit_id) || t('packs.piece');
  /** Same goods, other unit: quantity and price are converted together. */
  function switchPack(i: number, toPack: boolean) {
    editLines(prev => prev.map((l, idx) => {
      if (idx !== i) return l;
      const next = toPack ? l.sold_pack : NO_PACK;
      const k = lineFactor(l) / lineFactor(next);
      // Back to the pack: the invoice's own price, not 12 × a rounded piece price.
      const sold = Number(invItems.find(it => it.id === l.invoice_item_id)?.unit_price);
      const untouched = toPack && Math.abs(l.unit_price - +(sold / lineFactor(next)).toFixed(moneyDp())) < moneyEpsilon();
      return { ...l, ...next, quantity: +(l.quantity * k).toFixed(3), unit_price: untouched ? sold : +(l.unit_price / k).toFixed(moneyDp()) };
    }));
  }
  const packLines = !packs.on ? [] : lines.flatMap(l => packInput(
    { ...l, net_price: null }, products.find(p => p.id === l.product_id), packs, null, null) ?? []);
  const askSave = () => packGate.ask(packLines, () => saveMutation.mutate());

  const totals = lines.reduce((acc, l) => {
    const c = calcLine(l);
    return { subtotal: acc.subtotal + c.line_subtotal + c.discount_amount, discount: acc.discount + c.discount_amount, tax: acc.tax + c.tax_amount, total: acc.total + c.line_total };
  }, { subtotal: 0, discount: 0, tax: 0, total: 0 });
  // Phase 46 — round the credit total like invoices, so refunds match what
  // the customer actually paid on a rounded invoice. Auto from Settings;
  // typing a value (±1.00) overrides it manually.
  const roundingStep = useCompanyRoundingStep();
  const autoRoundOff = applyRoundOff(totals.total, roundingStep).round_off;
  const roundOff     = roundOffOverride !== null
    ? Math.max(-1, Math.min(1, parseFloat(roundOffOverride) || 0))
    : autoRoundOff;
  const roundedTotal = +(totals.total + roundOff).toFixed(moneyDp());

  function buildItems(): CreditNoteItemInsert[] {
    return lines.map((l, i) => {
      const c = calcLine(l);
      return {
        product_id:      l.product_id ?? undefined,
        description:     l.description || undefined,
        quantity:        l.quantity,
        unit_price:      l.unit_price,
        discount_percent: l.discount_percent,
        discount_amount: c.discount_amount,
        tax_rate:        l.tax_rate,
        tax_amount:      c.tax_amount,
        line_subtotal:   c.line_subtotal,
        line_total:      c.line_total,
        sort_order:      i,
        cost_at_sale:    l.cost_at_sale ?? undefined,
        tax_category:    'standard',
        invoice_item_id: l.invoice_item_id,
        condition:       l.condition,
        restock_warehouse_id: l.restock_warehouse_id,
        ...packColumn(l),
      } as CreditNoteItemInsert;
    });
  }

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      const header = {
        company_id:        company_id!,
        credit_note_number: isNew ? await getAdapter().creditNotes.getNextNumber(company_id!) : existing!.credit_note_number,
        contact_id:        contactId,
        linked_invoice_id: linkedInvId || undefined,
        // Inherit the salesperson from the linked invoice so returns reduce
        // the right person's commission base (Sales by Salesperson report).
        salesperson_id:    (linkedInvId ? invoices.find(i => i.id === linkedInvId)?.salesperson_id : existing?.salesperson_id) ?? undefined,
        date,
        reason:            reason as 'return' | 'rebate' | 'price_correction' | 'damage' | 'bad_debt',
        restock,
        currency:          companyCurrency,
        exchange_rate:     1,
        subtotal:          totals.subtotal,
        discount_amount:   totals.discount,
        tax_amount:        totals.tax,
        ...(roundOff !== 0 ? { round_off_amount: +roundOff.toFixed(moneyDp()) } : {}),
        total_amount:      +roundedTotal.toFixed(moneyDp()),
        notes:             notes || undefined,
        restocking_fee:    restockingFee || 0,
        status:            'draft' as const,
      };
      // Save = persist the draft then immediately post it (single-step).
      let noteId: string;
      if (isNew) {
        const created = await getAdapter().creditNotes.create(header, buildItems());
        noteId = created.id;
      } else {
        await getAdapter().creditNotes.update(id!, { ...header, updated_at: existing?.updated_at } as typeof header, buildItems());
        noteId = id!;
      }
      setDirty(false);   // the draft is saved, even if confirming is refused
      await recordPackAcceptance('credit_note', noteId, packLines);
      // phase146 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(roundedTotal)) return { noteId, submit: true };
      try {
        await getAdapter().creditNotes.confirm(noteId);
      } catch (e) {
        if (isNew) navigate(`/sales/credit-notes/${noteId}`);
        throw e;
      }
      return { noteId, submit: false };
    },
    onSuccess: async ({ noteId, submit }) => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['credit_notes'] });
      if (submit) {
        qc.invalidateQueries({ queryKey: ['credit_note', noteId] });
        const toRecord = () => { if (isNew) navigate(`/sales/credit-notes/${noteId}`); };
        gate.open({ docId: noteId, onSent: toRecord, onClosed: toRecord });
        return;
      }
      navigate('/sales/credit-notes');
    },
  });

  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: () => getAdapter().creditNotes.void(id!, voidReason || undefined),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['credit_notes'] });
      qc.invalidateQueries({ queryKey: ['credit_note', id] });
      setShowVoidDlg(false);
    },
    onError: () => setShowVoidDlg(false),
  });

  // Phase 34 — Edit a CONFIRMED note: reverse the posting + reopen as a draft.
  const reopenMutation = useMutation({
    meta: { success: 'toastOk.reopened' },
    mutationFn: () => getAdapter().creditNotes.reopen(id!),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['credit_notes'] });
      qc.invalidateQueries({ queryKey: ['credit_note', id] });
      setViewMode(false);
    },
  });

  const isDraft     = !existing || existing.status === 'draft';
  const isConfirmed = existing?.status === 'confirmed';
  // phase146 — approvals: Save submits instead of confirming when a rule applies.
  const gate = useApprovalGate('credit_note');
  const appr = useDocApproval('credit_note', isNew ? null : id);
  // phase173 — a sent e-credit note locks the note (the database refuses edits too).
  const einvoiceSent = useEInvoiceSent('credit_note', isNew ? null : id);
  const approvalLocked = (appr.approved && !appr.isAdmin) || einvoiceSent;
  const refreshNote = () => { void invalidateBooks(); qc.invalidateQueries({ queryKey: ['credit_notes'] }); qc.invalidateQueries({ queryKey: ['credit_note', id] }); };

  // Phase 14.04 — view-mode renderer (Signature template).
  // Drafts open in the editable form (single Save posts them); only posted
  // credit notes show the read-only template view.
  // Verified payments / refunds / bank-cash lines for the Payment details section.
  const docPayments = useDocumentPayments('credit_note', existing?.id, !!existing && existing.status !== 'draft');
  const zatcaRecord = useZatcaRecord('credit_note', existing?.id, companyRow?.country_code === 'SA' && !!existing && existing.status !== 'draft');
  if (viewMode && !isNew && existing && existing.status !== 'draft') {
    const linkedInv = existing.linked_invoice_id
      ? invoices.find(i => i.id === existing.linked_invoice_id)
      : null;
    const docBase = creditNoteToDocumentData({
      creditNote: existing,
      items: existingItems,
      contact: contacts.find(c => c.id === existing.contact_id) ?? null,
      company: companyRow ?? null,
      products,
      linkedInvoiceNumber: linkedInv?.invoice_number ?? null,
      zatca: zatcaRecord,
    });
    const doc = withPaymentDetails(docBase, 'credit_note', docPayments);
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed note.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="credit-note-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
          <BackButton to="/sales/credit-notes" label={t('returns.credit_notes_title') || 'Credit Notes'} confirm={confirmLeave} />
          <bdi dir="ltr" className="sb-doc-bar-no">{existing.credit_note_number}</bdi>
          <StatusBadge status={existing.status} />
          {/* Z5b — confirmed AND refunded are two different facts. The green
              bar below gives the amount and the payment number; this is the
              at-a-glance version, next to the status it qualifies. */}
          <RefundedPill docType="credit_note" docId={existing.id} />
          </div>
          <div className="sb-doc-bar-actions">
            {isConfirmed && !approvalLocked && (
              <Button variant="primary" loading={reopenMutation.isPending} onClick={() => { if (window.confirm(t('common.reopen_warn') || 'Edit this confirmed document? It reverses its posted entries and reopens it as a draft so you can change it and confirm again.')) reopenMutation.mutate(); }}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {existing?.id && (
              <Button variant="ghost" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
          </div>
        </div>
        {/* phase205–211 — a refused void/reopen says why, here in the view. */}
        {(voidMutation.error ?? reopenMutation.error)?.message && <p data-print-hide className="sb-alert sb-alert-danger" role="alert">{(voidMutation.error ?? reopenMutation.error)?.message}</p>}
        {/* The document that actually puts the credit on 1200. A note raised
            with no return behind it is the commonest way a customer ends up
            in credit, so the refund belongs here too. The banner reads the ledger, so it shows only when the
            party's NET position is in their favour, and never prints. */}
        <div data-print-hide>
          <RefundDueBanner
            side="customer"
            sourceDoc={{ type: 'credit_note', id: existing.id }}
            contactId={existing.contact_id}
            currency={existing.currency ?? undefined}
          />
        </div>
        {/* Z5 — the answer to "was this refunded?", read from the refund
            itself rather than guessed from the contact and the date. */}
        <RefundedBadge docType="credit_note" docId={existing.id}
          currency={existing.currency ?? companyCurrency} />
        <ApprovalPanel docType="credit_note" docId={existing.id} isDraft={isDraft} onChanged={refreshNote} />
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        {/* phase173 — e-credit note (screen only, never printed). */}
        {isConfirmed && (
          <div data-print-hide>
            <CreditNoteEInvoicePanel
              creditNote={existing}
              customer={contacts.find(c => c.id === existing.contact_id) ?? null}
              products={products}
            />
          </div>
        )}
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="credit_note" id={existing.id} />
      </div>
    );
  }

  // Z1 added condition + restock-to, taking the line table to ten columns.
  // max-w-5xl clipped the last one against a card with overflow-hidden on
  // the return editor, which is how the remove button went missing there.
  // Wider page, and remove moved to the first column below.
  return (
    // Ocean Teal (UI v1.1): look only — same fields, returnable caps, fee
    // split, rounding, single-step save+confirm, void and print as before.
    <div className="sb-ocean sb-docx sb-docx-edit max-w-6xl" data-testid="credit-note-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/sales/credit-notes" label={t('returns.credit_notes_title') || 'Credit Notes'} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('returns.new_credit_note')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.credit_note_number ?? '…'}</bdi>}
          {!isNew && existing && <StatusBadge status={existing.status} />}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && existing && existing.status !== 'draft' && (
            <Button variant="ghost" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {!isNew && existing?.id && (
            <Button variant="ghost" onClick={() => window.open(`/print/credit-note/${existing.id}`, '_blank')}>
              <Printer size={15} aria-hidden="true" /> {t('print.print')}
            </Button>
          )}
          {!isNew && isConfirmed && !approvalLocked && (
            <Button variant="secondary" onClick={() => setShowVoidDlg(true)}>{t('common.void')}</Button>
          )}
          {isDraft && (
            <Button variant="primary" onClick={askSave} disabled={packGate.loading || saveMutation.isPending || appr.pending} disabledReason={appr.pending ? t('uiState.locked_approval') : undefined}>
              {saveMutation.isPending ? t('common.saving') : gate.needs(roundedTotal) ? t('apprOcean.save_submit') : t('common.save')}
            </Button>
          )}
        </div>
      </div>
      {!isNew && id && <ApprovalPanel docType="credit_note" docId={id} isDraft={isDraft} onChanged={refreshNote} packLines={packLines} />}
      {gate.modal}
      {packGate.modal}

      {/* Header fields */}
      <div className="sb-card sb-form sb-doc-card grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">{t('common.customer')} <span className="text-danger-500">*</span></label>
          <SearchableSelect
            options={contacts.map((c) => ({ value: c.id, label: c.name }))}
            value={contactId}
            disabled={!isDraft}
            onChange={(v) => edited(setContactId)(v)}
            placeholder={`— ${t('common.select')} —`}
            panelWidth={320}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">{t('returns.linked_invoice')}</label>
          <div className="flex flex-wrap gap-2">
            <select
              value={linkedInvId}
              onChange={e => edited(setLinkedInvId)(e.target.value)}
              disabled={!isDraft}
              className="min-w-0 flex-1 border border-border-strong rounded px-3 py-2 text-sm"
            >
              <option value="">— {t('returns.no_linked_invoice')} —</option>
              {invoices.filter(inv => !contactId || inv.contact_id === contactId).map(inv => (
                <option key={inv.id} value={inv.id}>{`${inv.invoice_number} (${inv.date})`}</option>
              ))}
            </select>
            {isDraft && linkedInvId && invItems.length > 0 && (
              <Button variant="secondary" onClick={importFromInvoice}>{t('returns.import_lines')}</Button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">{t('common.date')} <span className="text-danger-500">*</span></label>
          <input type="date" value={date} onChange={e => edited(setDate)(e.target.value)} disabled={!isDraft}
            className="w-full border border-border-strong rounded px-3 py-2 text-sm" />
        </div>

        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">{t('returns.reason')}</label>
          <select value={reason} onChange={e => edited(setReason)(e.target.value)} disabled={!isDraft}
            className="w-full border border-border-strong rounded px-3 py-2 text-sm">
            <option value="return">{t('returns.reason_return')}</option>
            <option value="rebate">{t('returns.reason_rebate')}</option>
            <option value="price_correction">{t('returns.reason_price_correction')}</option>
            <option value="damage">{t('returns.reason_damage')}</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <input type="checkbox" id="restock" checked={restock} onChange={e => edited(setRestock)(e.target.checked)} disabled={!isDraft}
            className="h-4 w-4 rounded border-border-strong text-brand-600" />
          <label htmlFor="restock" className="text-sm font-medium text-ink-secondary">
            {t('returns.restock_inventory')}
          </label>
        </div>

        <div>
          <label htmlFor="cn-notes" className="block text-sm font-medium text-ink-secondary mb-1">{t('common.notes')}</label>
          <input id="cn-notes" type="text" value={notes} onChange={e => edited(setNotes)(e.target.value)} disabled={!isDraft}
            className="w-full border border-border-strong rounded px-3 py-2 text-sm" />
        </div>

        {/* R4b — a charge kept OUT of the credit. The note still reverses the
            sale in full; this is clawed back separately, so the customer's
            net position is the credit MINUS this. */}
        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">
            {t('returns.restocking_fee')}
          </label>
          <input type="number" min="0" step={moneyStep()} value={restockingFee || ''}
            placeholder="0.00"
            onChange={e => edited(setRestockingFee)(Number(e.target.value) || 0)}
            disabled={!isDraft}
            dir="ltr" className="w-full border border-border-strong rounded px-3 py-2 text-sm text-end" />
          {restockingFee > 0 && (
            <p className="mt-1 text-xs text-ink-tertiary">
              {feeTaxRate > 0
                ? t('returns.fee_split', { net: fmt(feeNet), vat: fmt(feeVat), rate: feeTaxRate })
                : t('returns.fee_no_tax', { net: fmt(feeNet) })}
            </p>
          )}
          <p className="mt-1 text-xs text-ink-tertiary">{t('returns.restocking_fee_hint')}</p>
        </div>
      </div>

      {/* Z1 — the returnable view counts CONFIRMED notes only, so two drafts
          against one invoice each believe the full quantity is available.
          Nothing catches that until the second is confirmed. */}
      {isDraft && linkedInvId && siblingNotes.length > 0 && (
        <p className="sb-alert sb-alert-warn" style={{ fontWeight: 400 }} role="status">
          {t('returns.already_credited', {
            list: siblingNotes.map(n => `${n.credit_note_number} (${t(`docStatus.${n.status}`, { defaultValue: n.status })})`).join(', '),
          })}
        </p>
      )}

      {/* Line items */}
      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('returns.line_items')}</h2>
          {isDraft && <Button variant="secondary" onClick={addLine}>{t('returns.add_line')}</Button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {isDraft && <th className="w-8 px-2 py-2" />}
                <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('common.description')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.qty')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.unit_price')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.discount')} %</th>
                {showTax && <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.tax')} %</th>}
                {restock && <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('returns.cost_at_sale')}</th>}
                {restock && <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('returns.condition')}</th>}
                {restock && <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('returns.restock_to')}</th>}
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.total')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {lines.map((l, i) => {
                const c = calcLine(l);
                return (
                  <tr key={i}>
                    {isDraft && (
                      <td className="w-8 px-2 py-2 align-middle">
                        <button type="button" onClick={() => removeLine(i)}
                          className="sb-doc-line-del" aria-label={t('invOcean.remove_line')} title={t('invOcean.remove_line')}>
                          <X size={15} aria-hidden="true" />
                        </button>
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <input value={l.description} onChange={e => updateLine(i, 'description', e.target.value)}
                        disabled={!isDraft} className="w-full border border-border-strong rounded px-2 py-1 text-sm" />
                    </td>
                    <td className="px-3 py-2">
                      {/* Capped only when the line names an invoice line. A
                          standalone credit has nothing to cap against. The
                          server enforces the same ceiling, so a stale figure
                          here cannot over-credit. */}
                      <input type="number" min="0" step="0.001" value={l.quantity}
                        max={l.invoice_item_id ? l.qty_returnable / lineFactor(l) : undefined}
                        onChange={e => {
                          const v = Number(e.target.value);
                          updateLine(i, 'quantity', l.invoice_item_id
                            ? Math.min(Math.max(v, 0), l.qty_returnable / lineFactor(l)) : v);
                        }}
                        disabled={!isDraft} className="w-24 border border-border-strong rounded px-2 py-1 text-sm text-end" dir="ltr" />
                      {l.invoice_item_id && (
                        <span className="mt-0.5 block text-[10px] text-ink-tertiary">
                          {t('returns.of_returnable', { qty: packs.on && l.sold_pack.product_unit_id ? `${fmtQty(l.qty_returnable)} ${unitOf(l.product_id)}` : l.qty_returnable })}
                        </span>
                      )}
                      {packs.on && l.sold_pack.product_unit_id && (
                        <PackSelect value={l.product_unit_id} packs={[{
                          id: l.sold_pack.product_unit_id, name: l.sold_pack.unit_label ?? '', name_ar: null, factor: lineFactor(l.sold_pack),
                        }]} baseUnit={unitOf(l.product_id)} quantity={l.quantity} disabled={!isDraft}
                          onChange={(p) => switchPack(i, !!p)} />
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" min="0" step={moneyStep()} value={l.unit_price}
                        onChange={e => updateLine(i, 'unit_price', Number(e.target.value))}
                        disabled={!isDraft} className="w-28 border border-border-strong rounded px-2 py-1 text-sm text-end" dir="ltr" />
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" min="0" max="100" step="0.1" value={l.discount_percent}
                        onChange={e => updateLine(i, 'discount_percent', Number(e.target.value))}
                        disabled={!isDraft} className="w-20 border border-border-strong rounded px-2 py-1 text-sm text-end" dir="ltr" />
                    </td>
                    {showTax && (
                    <td className="px-3 py-2">
                      <input type="number" min="0" max="100" step="0.1" value={l.tax_rate}
                        onChange={e => updateLine(i, 'tax_rate', Number(e.target.value))}
                        disabled={!isDraft} className="w-20 border border-border-strong rounded px-2 py-1 text-sm text-end" dir="ltr" />
                    </td>
                    )}
                    {restock && (
                      <td className="px-3 py-2">
                        <input type="number" min="0" step={moneyStep()} value={l.cost_at_sale ?? ''}
                          placeholder={t('returns.cost_at_sale_hint')}
                          onChange={e => updateLine(i, 'cost_at_sale', e.target.value ? Number(e.target.value) : null)}
                          disabled={!isDraft} className="w-28 border border-border-strong rounded px-2 py-1 text-sm text-end" dir="ltr" />
                      </td>
                    )}
                    {restock && (
                      <td className="px-3 py-2">
                        <select value={l.condition}
                          onChange={e => updateLine(i, 'condition', e.target.value as 'resellable' | 'damaged')}
                          disabled={!isDraft}
                          className="w-32 border border-border-strong rounded px-2 py-1 text-sm">
                          <option value="resellable">{t('returns.resellable')}</option>
                          <option value="damaged">{t('returns.damaged')}</option>
                        </select>
                      </td>
                    )}
                    {restock && (
                      <td className="px-3 py-2">
                        <select value={l.restock_warehouse_id ?? ''}
                          onChange={e => updateLine(i, 'restock_warehouse_id', e.target.value || null)}
                          disabled={!isDraft}
                          className="w-40 border border-border-strong rounded px-2 py-1 text-sm">
                          <option value="">{t('returns.warehouse_default')}</option>
                          {warehouses.map(w => (
                            <option key={w.id} value={w.id}>{w.name}</option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td className="px-3 py-2 text-end font-semibold text-ink-secondary" dir="ltr">{fmt(c.line_total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="sb-doc-quote-total flex-wrap items-center justify-end gap-x-6 gap-y-2 text-sm">
          <span className="text-ink-tertiary">{t('common.subtotal')}: <strong>{fmt(totals.subtotal - totals.discount)}</strong></span>
          <span className="text-ink-tertiary">{t('common.tax')}: <strong>{fmt(totals.tax)}</strong></span>
          <span className="flex items-center gap-2 text-ink-secondary">
            {t('sales.round_off')}:
            <input
              type="number" step={moneyStep()} min="-1" max="1"
              value={roundOffOverride !== null ? roundOffOverride : String(roundOff)}
              onChange={e => edited(setRoundOffOverride)(e.target.value)}
              title={t('invOcean.round_manual_title')}
              className="h-7 w-24 rounded border border-border-subtle px-2 text-end font-mono text-sm"
            />
            {roundOffOverride !== null && (
              <button type="button" onClick={() => edited(setRoundOffOverride)(null)}
                title={t('invOcean.round_auto_title')}
                className="rounded-full border border-border-subtle px-2 py-0.5 text-[10px] font-semibold text-brand-600 hover:bg-brand-50">
                {t('sales.round_off_auto')}
              </button>
            )}
          </span>
          <span className="sb-doc-grand" style={{ marginTop: 0, padding: '8px 12px', fontSize: 15 }}>{t('common.total')}: <span dir="ltr">{fmt(roundedTotal)}</span></span>
        </div>
      </div>

      {saveMutation.isError && (
        <p className="sb-alert sb-alert-danger" role="alert">{packError(t, saveMutation.error)}</p>
      )}

      {/* Void dialog */}
      <Modal size="dialog" open={showVoidDlg} onClose={() => setShowVoidDlg(false)} title={t('common.void_confirm')} width="sm">
          <div className="sb-ocean sb-form sb-modal-form">
            <input
              value={voidReason}
              onChange={e => setVoidReason(e.target.value)}
              placeholder={t('common.void_reason')}
              className="w-full border border-border-strong rounded px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowVoidDlg(false)}>{t('common.cancel')}</Button>
              <Button variant="primary" onClick={() => voidMutation.mutate()} disabled={voidMutation.isPending}>
                {t('common.void')}
              </Button>
            </div>
          </div>
      </Modal>
    </div>
  );
}
