import { useState, useEffect } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { useDocumentPayments } from '@/hooks/use-document-payments';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useCompanyCurrency, useCompanyCountry, useVatApplies } from '@/hooks/use-company-currency';
import { defaultTaxRate } from '@/lib/locale';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { SearchableSelect } from '@/ui/searchable-select';
import { StatusBadge } from '@/ui/status-badge';
import { Modal } from '@/ui/modal';
import { Pencil, Printer, Eye, X } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
// Phase 14.04 — Signature template view mode for saved debit notes.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { debitNoteToDocumentData, withPaymentDetails } from '@/modules/print/_signature/adapters';
import { RefundDueBanner } from '@/components/refund-due-banner';
import { RefundedBadge, RefundedPill } from '@/components/refunded-badge';
import '@/modules/print/_signature/print.css';
import { usePacks } from '@/hooks/use-packs';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import { fmtQty, lineFactor, linePackOf, NO_PACK, packColumn, packInput, type LinePack } from '@/lib/packs';
import type { DebitNoteRow, DebitNoteItemInsert, DebitNoteItemRow, ContactRow, VendorBillRow, VendorBillItemRow, Company, ProductRow, ReturnableBillLine, WarehouseRow } from '@/data/adapter';

import { moneyDp, moneyEpsilon, moneyFractionDigits, moneyStep, roundMoneyPlain } from '@/lib/money';
const today = () => new Date().toISOString().slice(0, 10);
const fmt   = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

interface LineItem extends LinePack {
  /** phase155 — the pack the bill line was bought in. */
  bought_pack: LinePack;
  /** R2c — the bill line this returns, when there is one. Null is legitimate:
   *  a debit note may carry a charge that was never on the bill, or have no
   *  linked bill at all. Only linked lines are capped at what remains. */
  vendor_bill_item_id: string | null;
  /** Remaining returnable on that bill line, in BASE units; null when unlinked. */
  qty_returnable:   number | null;
  /** Z6 (P3 mirror) — which warehouse these goods physically leave from.
   *  Null means the note's own warehouse, which is what every debit note
   *  did before. The purchase return had this picker; retiring that screen
   *  without bringing it across would quietly delete the capability. */
  restock_warehouse_id: string | null;
  product_id:       string | null;
  description:      string;
  quantity:         number;
  unit_cost:        number;
  discount_percent: number;
  tax_rate:         number;
}

function calcLine(l: LineItem) {
  const sub  = l.quantity * l.unit_cost;
  const disc = roundMoneyPlain(sub * (l.discount_percent / 100));
  const net  = sub - disc;
  const tax  = roundMoneyPlain(net * (l.tax_rate / 100));
  return { line_subtotal: net, discount_amount: disc, tax_amount: tax, line_total: net + tax };
}

export default function DebitNoteEditorPage() {
  const { id }      = useParams<{ id: string }>();
  const isNew       = !id || id === 'new';
  const { t }       = useTranslation();
  const navigate    = useNavigate();
  const printTemplate = useResolvedPrintTemplate('debit_note');
  const qc          = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k
  const companyCurrency = useCompanyCurrency();    // Phase 14.14m
  const companyCountry  = useCompanyCountry();      // Phase 21 — new lines default to country tax rate
  const { company_id } = useAuthStore();

  const [supplierId,   setSupplierId]   = useState('');

  // Arriving from a contact's page already names the party; making you pick
  // them again is the kind of small friction that adds up. Only on a NEW
  // document, and only as a starting value — changing it afterwards works
  // exactly as before.
  const [preselectParams] = useSearchParams();
  useEffect(() => {
    const pre = preselectParams.get('contact');
    if (!isNew || !pre) return;
      setSupplierId(prev => prev || pre);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [linkedBillId, setLinkedBillId] = useState('');
  const [date,         setDate]         = useState(today());
  const [reason,       setReason]       = useState('return');
  const [notes,        setNotes]        = useState('');
  // Phase 46 — manual round-off so the note matches the supplier's paper figure.
  const [roundOffInput, setRoundOffInput] = useState('0');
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

  const { data: suppliers = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn:  () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled:  !!company_id,
  });
  const { data: bills = [] } = useQuery<VendorBillRow[]>({
    queryKey: ['vendor_bills_confirmed', company_id],
    queryFn:  () => getAdapter().vendorBills.list(company_id!, 'confirmed'),
    enabled:  !!company_id,
  });
  // phase137 — a fixed-asset purchase's bill can't carry a debit note (it would
  // credit 1300 Inventory and leave the asset register untouched); returning an
  // asset = reopen the purchase or dispose of the asset. The database refuses
  // it too.
  const { data: assetPurchases = [] } = useQuery({
    queryKey: ['fixed_asset_purchases', company_id],
    queryFn:  () => getAdapter().fixedAssets.listPurchases(company_id!),
    enabled:  !!company_id,
  });
  const assetBillIds = new Set(assetPurchases.filter(p => p.doc_type === 'vendor_bill').map(p => p.doc_id));
  const { data: existing } = useQuery<DebitNoteRow | null>({
    queryKey: ['debit_note', id],
    queryFn:  () => getAdapter().debitNotes.getById(id!),
    enabled:  !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery<DebitNoteItemRow[]>({
    queryKey: ['debit_note_items', id],
    queryFn:  () => getAdapter().debitNotes.getItems(id!),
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

  // Phase 14.04 — view-first mode for saved debit notes.
  const [viewMode, setViewMode] = useState(!isNew);

  useEffect(() => {
    if (existing) {
      setSupplierId(existing.supplier_id);
      setLinkedBillId(existing.linked_bill_id ?? '');
      setDate(existing.date);
      setReason(existing.reason ?? 'return');
      setNotes(existing.notes ?? '');
      setRoundOffInput(String((existing as { round_off_amount?: number }).round_off_amount ?? 0));
    }
  }, [existing]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(it => ({
        // R2c — a row saved before phase72 carries no link; it stays null and
        // simply gets no returnable cap, which is correct for an unlinked line.
        vendor_bill_item_id: (it as { vendor_bill_item_id?: string | null }).vendor_bill_item_id ?? null,
        // Already-saved lines consumed their own quantity, so add it back to
        // show what this note may still claim.
        qty_returnable:   Number(it.base_quantity ?? it.quantity),
        ...linePackOf(it),
        bought_pack:      linePackOf(it),
        product_id:       it.product_id ?? null,
        description:      it.description ?? '',
        quantity:         Number(it.quantity),
        unit_cost:        Number(it.unit_cost),
        discount_percent: Number(it.discount_percent),
        tax_rate:         Number(it.tax_rate ?? 0),
        restock_warehouse_id: (it as { restock_warehouse_id?: string | null }).restock_warehouse_id ?? null,
      })));
    }
  }, [existingItems]);

  // Bill items for import
  // Z6 — the purchase return had a per-line warehouse picker (P3); it
  // comes across rather than being lost with that screen.
  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
    enabled: !!company_id,
  });
  const { data: billItems = [] } = useQuery<VendorBillItemRow[]>({
    queryKey: ['bill_items_for_dn', linkedBillId],
    queryFn:  () => getAdapter().vendorBills.getItems(linkedBillId),
    enabled:  !!linkedBillId,
  });

  // R2c — how much of each bill line is still returnable, from the same view
  // confirm_debit_note checks at post time.
  const { data: billReturnable = [] } = useQuery<ReturnableBillLine[]>({
    queryKey: ['returnable_bill_lines', linkedBillId],
    queryFn:  () => getAdapter().debitNotes.getReturnableBillLines(linkedBillId),
    enabled:  !!linkedBillId,
  });
  const billReturnableById = new Map(billReturnable.map(r => [r.vendor_bill_item_id, r]));

  // Imports each bill LINE, defaulting to what is still returnable rather than
  // the full billed quantity, and skipping lines already fully returned.
  function importFromBill() {
    if (billItems.length === 0) return;
    editLines(billItems.map(it => {
      const left = Number(billReturnableById.get(it.id)?.qty_returnable ?? it.base_quantity ?? it.quantity);
      // phase155 — bought in a pack: returned in it while what is left fills
      // whole packs, else in single units at the cost of one.
      const bought = linePackOf(it);
      const whole = bought.product_unit_id && Number.isInteger(+(left / lineFactor(bought)).toFixed(6));
      const pack = whole && packs.on ? bought : NO_PACK;
      return {
        vendor_bill_item_id: it.id,
        restock_warehouse_id: null,
        ...pack,
        bought_pack:      bought,
        qty_returnable:   left,
        product_id:       it.product_id ?? null,
        description:      it.description ?? '',
        quantity:         +(left / lineFactor(pack)).toFixed(3),
        unit_cost:        pack === bought || !bought.product_unit_id ? Number(it.unit_cost) : +(Number(it.unit_cost) / lineFactor(bought)).toFixed(moneyDp()),
        discount_percent: Number(it.discount_percent),
        tax_rate:         Number(it.tax_rate ?? 0),
      };
    }).filter(l => (l.qty_returnable ?? 0) > 0));
  }

  // Unlike the sales side, a hand-added line is still valid here — it just
  // carries no bill link, so no returnable cap applies to it.
  function addLine() {
    editLines(prev => [...prev, { ...NO_PACK, bought_pack: NO_PACK, vendor_bill_item_id: null, qty_returnable: null, product_id: null, description: '', quantity: 1, unit_cost: 0, discount_percent: 0, tax_rate: defaultTaxRate(companyCountry), restock_warehouse_id: null }]);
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
  const { data: stockMap = {} } = useQuery({
    queryKey: ['current_stock_map', company_id],
    queryFn: () => getAdapter().stockLedger.getCurrentStockMap(company_id!),
    enabled: !!company_id && packs.on,
  });
  const unitOf = (pid: string | null) => packs.unitCode(products.find(p => p.id === pid)?.unit_id) || t('packs.piece');
  /** Same goods, other unit: quantity and cost are converted together. */
  function switchPack(i: number, toPack: boolean) {
    editLines(prev => prev.map((l, idx) => {
      if (idx !== i) return l;
      const next = toPack ? l.bought_pack : NO_PACK;
      const k = lineFactor(l) / lineFactor(next);
      const bought = Number(billItems.find(it => it.id === l.vendor_bill_item_id)?.unit_cost);
      const untouched = toPack && Math.abs(l.unit_cost - +(bought / lineFactor(next)).toFixed(moneyDp())) < moneyEpsilon();
      return { ...l, ...next, quantity: +(l.quantity * k).toFixed(3), unit_cost: untouched ? bought : +(l.unit_cost / k).toFixed(moneyDp()) };
    }));
  }
  // Goods leave here, so stock is checked; the cost is the bill's own.
  const packLines = !packs.on ? [] : lines.flatMap(l => {
    const product = products.find(p => p.id === l.product_id);
    return packInput({ ...l, net_price: null }, product, packs, product ? stockMap[product.id] : null, 0) ?? [];
  });
  const askSave = () => packGate.ask(packLines, () => saveMutation.mutate());

  const totals = lines.reduce((acc, l) => {
    const c = calcLine(l);
    return { subtotal: acc.subtotal + c.line_subtotal + c.discount_amount, discount: acc.discount + c.discount_amount, tax: acc.tax + c.tax_amount, total: acc.total + c.line_total };
  }, { subtotal: 0, discount: 0, tax: 0, total: 0 });
  // Phase 46 — clamped ±1.00; posts to 5900 Round Off.
  const roundOff = Math.max(-1, Math.min(1, parseFloat(roundOffInput) || 0));
  const roundedTotal = +(totals.total + roundOff).toFixed(moneyDp());

  function buildItems(): DebitNoteItemInsert[] {
    return lines.map((l, i) => {
      const c = calcLine(l);
      return {
        vendor_bill_item_id: l.vendor_bill_item_id,   // R2c
        restock_warehouse_id: l.restock_warehouse_id, // Z6
        product_id:       l.product_id ?? undefined,
        description:      l.description || undefined,
        quantity:         l.quantity,
        unit_cost:        l.unit_cost,
        discount_percent: l.discount_percent,
        discount_amount:  c.discount_amount,
        tax_rate:         l.tax_rate,
        tax_amount:       c.tax_amount,
        line_subtotal:    c.line_subtotal,
        line_total:       c.line_total,
        sort_order:       i,
        tax_category:     'standard',
        ...packColumn(l),
      } as DebitNoteItemInsert;
    });
  }

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      const header = {
        company_id:       company_id!,
        debit_note_number: isNew ? await getAdapter().debitNotes.getNextNumber(company_id!) : existing!.debit_note_number,
        supplier_id:      supplierId,
        linked_bill_id:   linkedBillId || undefined,
        date,
        reason:           reason as 'return' | 'rebate' | 'price_correction' | 'damage',
        currency:         companyCurrency,
        exchange_rate:    1,
        subtotal:         totals.subtotal,
        discount_amount:  totals.discount,
        tax_amount:       totals.tax,
        ...(roundOff !== 0 ? { round_off_amount: +roundOff.toFixed(moneyDp()) } : {}),
        total_amount:     roundedTotal,
        notes:            notes || undefined,
        status:           'draft' as const,
      };
      // Save = persist the draft then immediately post it (single-step).
      let noteId: string;
      if (isNew) {
        const created = await getAdapter().debitNotes.create(header, buildItems());
        noteId = created.id;
      } else {
        await getAdapter().debitNotes.update(id!, { ...header, updated_at: existing?.updated_at } as typeof header, buildItems());
        noteId = id!;
      }
      setDirty(false);   // the draft is saved, even if confirming is refused
      await recordPackAcceptance('debit_note', noteId, packLines);
      // phase145 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(roundedTotal)) return { noteId, submit: true };
      try {
        await getAdapter().debitNotes.confirm(noteId);
      } catch (e) {
        if (isNew) navigate(`/purchasing/debit-notes/${noteId}`);
        throw e;
      }
      return { noteId, submit: false };
    },
    onSuccess: async ({ noteId, submit }) => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['debit_notes'] });
      if (submit) {
        qc.invalidateQueries({ queryKey: ['debit_note', noteId] });
        const toRecord = () => { if (isNew) navigate(`/purchasing/debit-notes/${noteId}`); };
        gate.open({ docId: noteId, onSent: toRecord, onClosed: toRecord });
        return;
      }
      navigate('/purchasing/debit-notes');
    },
  });

  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: () => getAdapter().debitNotes.void(id!, voidReason || undefined),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['debit_notes'] });
      qc.invalidateQueries({ queryKey: ['debit_note', id] });
      setShowVoidDlg(false);
    },
    onError: () => setShowVoidDlg(false),
  });

  // Phase 34 — Edit a CONFIRMED note: reverse the posting + reopen as a draft.
  const reopenMutation = useMutation({
    meta: { success: 'toastOk.reopened' },
    mutationFn: () => getAdapter().debitNotes.reopen(id!),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['debit_notes'] });
      qc.invalidateQueries({ queryKey: ['debit_note', id] });
      setViewMode(false);
    },
  });

  const isDraft     = !existing || existing.status === 'draft';
  const isConfirmed = existing?.status === 'confirmed';
  // phase145 — approvals: Save submits instead of confirming when a rule applies.
  const gate = useApprovalGate('debit_note');
  const appr = useDocApproval('debit_note', isNew ? null : id);
  const approvalLocked = appr.approved && !appr.isAdmin;
  const refreshNote = () => { void invalidateBooks(); qc.invalidateQueries({ queryKey: ['debit_notes'] }); qc.invalidateQueries({ queryKey: ['debit_note', id] }); };

  // Phase 14.04 — view-mode renderer (Signature template).
  // Drafts open in the editable form (single Save posts them); only posted
  // debit notes show the read-only template view.
  // Verified payments / refunds / bank-cash lines for the Payment details section.
  const docPayments = useDocumentPayments('debit_note', existing?.id, !!existing && existing.status !== 'draft');
  if (viewMode && !isNew && existing && existing.status !== 'draft') {
    const linkedBill = existing.linked_bill_id
      ? bills.find(b => b.id === existing.linked_bill_id)
      : null;
    const docBase = debitNoteToDocumentData({
      debitNote: existing,
      items: existingItems,
      supplier: suppliers.find(s => s.id === existing.supplier_id) ?? null,
      company: companyRow ?? null,
      products,
      linkedBillNumber: linkedBill?.bill_number ?? null,
    });
    const doc = withPaymentDetails(docBase, 'debit_note', docPayments);
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed note.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="debit-note-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/debit-notes" label={t('returns.debit_notes_title') || 'Debit Notes'} confirm={confirmLeave} />
          <bdi dir="ltr" className="sb-doc-bar-no">{existing.debit_note_number}</bdi>
          <StatusBadge status={existing.status} />
          {/* Z5b — confirmed AND refunded are two different facts. The green
              bar below gives the amount and the payment number; this is the
              at-a-glance version, next to the status it qualifies. */}
          <RefundedPill docType="debit_note" docId={existing.id} />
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
        {/* The purchase-side mirror: a debit note against a bill we had already
            paid leaves the supplier holding our money as a DEBIT on 2100. The banner reads the ledger, so it shows only when the
            party's NET position is in their favour, and never prints. */}
        <div data-print-hide>
          <RefundDueBanner
            side="vendor"
            sourceDoc={{ type: 'debit_note', id: existing.id }}
            contactId={existing.supplier_id}
            currency={existing.currency ?? undefined}
          />
        </div>
        <RefundedBadge docType="debit_note" docId={existing.id}
          currency={existing.currency ?? companyCurrency} />
        <ApprovalPanel docType="debit_note" docId={existing.id} isDraft={isDraft} onChanged={refreshNote} />
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="debit_note" id={existing.id} />
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, returnable caps,
    // rounding, single-step save+confirm, void and print as before.
    <div className="sb-ocean sb-docx sb-docx-edit max-w-6xl" data-testid="debit-note-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/debit-notes" label={t('returns.debit_notes_title') || 'Debit Notes'} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('returns.new_debit_note')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.debit_note_number ?? '…'}</bdi>}
          {!isNew && existing && <StatusBadge status={existing.status} />}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && existing && existing.status !== 'draft' && (
            <Button variant="ghost" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          {!isNew && existing?.id && (
            <Button variant="ghost" onClick={() => window.open(`/print/debit-note/${existing.id}`, '_blank')}>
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
      {!isNew && id && <ApprovalPanel docType="debit_note" docId={id} isDraft={isDraft} onChanged={refreshNote} packLines={packLines} />}
      {gate.modal}
      {packGate.modal}

      <div className="sb-card sb-form sb-doc-card grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">{t('common.supplier')} <span className="text-danger-500">*</span></label>
          <SearchableSelect
            options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
            value={supplierId}
            disabled={!isDraft}
            onChange={(v) => edited(setSupplierId)(v)}
            placeholder={`— ${t('common.select')} —`}
            panelWidth={320}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1">{t('returns.linked_bill')}</label>
          <div className="flex flex-wrap gap-2">
            <select
              value={linkedBillId}
              onChange={e => edited(setLinkedBillId)(e.target.value)}
              disabled={!isDraft}
              className="min-w-0 flex-1 border border-border-strong rounded px-3 py-2 text-sm"
            >
              <option value="">— {t('returns.no_linked_bill')} —</option>
              {bills.filter(b => (!supplierId || b.supplier_id === supplierId) && (!assetBillIds.has(b.id) || b.id === linkedBillId)).map(b => (
                <option key={b.id} value={b.id}>{`${b.bill_number} (${b.date})`}</option>
              ))}
            </select>
            {isDraft && linkedBillId && billItems.length > 0 && !assetBillIds.has(linkedBillId) && (
              <Button variant="secondary" onClick={importFromBill}>{t('returns.import_lines')}</Button>
            )}
          </div>
          {isDraft && bills.some(b => assetBillIds.has(b.id) && (!supplierId || b.supplier_id === supplierId)) && (
            <p className="mt-1 text-xs text-ink-tertiary" data-testid="dn-asset-bills-hidden">{t('billOcean.dn_asset_bills_hidden')}</p>
          )}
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

        <div className="sm:col-span-2">
          <label htmlFor="dn-notes" className="block text-sm font-medium text-ink-secondary mb-1">{t('common.notes')}</label>
          <input id="dn-notes" type="text" value={notes} onChange={e => edited(setNotes)(e.target.value)} disabled={!isDraft}
            className="w-full border border-border-strong rounded px-3 py-2 text-sm" />
        </div>
      </div>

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
                <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('common.description')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.qty')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.unit_cost')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.discount')} %</th>
                {showTax && <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.tax')} %</th>}
                <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('returns.ship_from')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.total')}</th>
                {isDraft && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {lines.map((l, i) => {
                const c = calcLine(l);
                return (
                  <tr key={i}>
                    <td className="px-3 py-2">
                      <input value={l.description} onChange={e => updateLine(i, 'description', e.target.value)}
                        disabled={!isDraft} className="w-full border border-border-strong rounded px-2 py-1 text-sm" />
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" min="0" step="any"
                        max={l.qty_returnable !== null ? l.qty_returnable / lineFactor(l) : undefined}
                        value={l.quantity}
                        onChange={e => updateLine(i, 'quantity', Number(e.target.value))}
                        disabled={!isDraft}
                        title={l.qty_returnable !== null
                          ? t('dnOcean.returnable_title', { qty: packs.on && l.bought_pack.product_unit_id ? `${fmtQty(l.qty_returnable)} ${unitOf(l.product_id)}` : l.qty_returnable })
                          : undefined}
                        dir="ltr"
                        className={`w-24 border rounded px-2 py-1 text-sm text-end ${
                          l.qty_returnable !== null && l.quantity * lineFactor(l) > l.qty_returnable + 1e-9
                            ? 'border-danger-500 text-danger-600'
                            : 'border-border-strong'}`} />
                      {packs.on && l.bought_pack.product_unit_id && (
                        <PackSelect value={l.product_unit_id} packs={[{
                          id: l.bought_pack.product_unit_id, name: l.bought_pack.unit_label ?? '', name_ar: null, factor: lineFactor(l.bought_pack),
                        }]} baseUnit={unitOf(l.product_id)} quantity={l.quantity} disabled={!isDraft}
                          onChange={(p) => switchPack(i, !!p)} />
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" min="0" step={moneyStep()} value={l.unit_cost}
                        onChange={e => updateLine(i, 'unit_cost', Number(e.target.value))}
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
                    <td className="px-3 py-2 text-end font-semibold text-ink-secondary" dir="ltr">{fmt(c.line_total)}</td>
                    {isDraft && (
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => removeLine(i)} className="sb-doc-line-del" aria-label={t('invOcean.remove_line')} title={t('invOcean.remove_line')}><X size={15} aria-hidden="true" /></button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {lines.length === 0 && (
            <p className="text-center text-ink-tertiary py-6 text-sm">{t('returns.no_lines_yet')}</p>
          )}
        </div>
        <div className="sb-doc-quote-total flex-wrap items-center justify-end gap-x-6 gap-y-2 text-sm">
          <span className="text-ink-tertiary">{t('common.subtotal')}: <strong>{fmt(totals.subtotal - totals.discount)}</strong></span>
          <span className="text-ink-tertiary">{t('common.tax')}: <strong>{fmt(totals.tax)}</strong></span>
          <span className="flex items-center gap-2 text-ink-secondary">
            {t('sales.round_off')}:
            <input
              type="number" step={moneyStep()} min="-1" max="1"
              value={roundOffInput}
              disabled={!isDraft}
              onChange={e => edited(setRoundOffInput)(e.target.value)}
              dir="ltr" className="h-7 w-24 rounded border border-border-subtle px-2 text-end font-mono text-sm"
            />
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
