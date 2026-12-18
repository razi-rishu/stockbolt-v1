import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { Button } from '@/ui/button';
import { BackButton } from '@/ui/back-button';
import { SearchableSelect } from '@/ui/searchable-select';
import { StatusBadge } from '@/ui/status-badge';
import { X } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { RefundDueBanner } from '@/components/refund-due-banner';
import type {
  PurchaseReturnRow, PurchaseReturnItemRow, PurchaseReturnItemInsert,
  VendorBillRow, VendorBillItemRow, ReturnableBillLine,
} from '@/data/adapter';

/**
 * R3b — Purchase Return editor. Mirror of the sales return editor.
 *
 * Carries the R2 discipline from birth: every line names the vendor-bill LINE
 * it returns, quantities default to what is still returnable rather than the
 * full billed amount, and there is no hand-typed line — a line with no source
 * cannot be priced or counted, and confirm_purchase_return refuses it.
 *
 * Confirming posts nothing here: it builds a debit note and hands it to
 * confirm_debit_note, which is the only thing that touches the ledger.
 */

import { computeReturnLine, sumReturnLines } from '@/lib/return-line-math';
import type { WarehouseRow } from '@/data/adapter';

import { moneyDp } from '@/lib/money';
const today = () => new Date().toISOString().slice(0, 10);

interface ReturnLine {
  vendor_bill_item_id: string;
  product_id:          string | null;
  description:         string;
  qty_returned:        number;
  qty_returnable:      number;
  unit_cost:           number | null;
  /** P3 — where the goods leave from. Null means the document's warehouse. */
  restock_warehouse_id: string | null;
}

// P2 — `condition` is gone from this editor on purpose. purchase_return_items
// still HAS the column (data is never dropped), but nothing reads it and
// nothing can: goods going back to a supplier are credited by that supplier,
// so no value is destroyed whatever state they are in — which is exactly why
// phase 80 concluded there is no write-off to make on this side. On the SALES
// side the same field drives the 6700 write-off, so it earns its place there.
// Offering a control that implies a posting it never makes is worse than not
// offering it. The `reason` field already records why the goods went back.

export default function PurchaseReturnEditorPage() {
  const { id }   = useParams<{ id: string }>();
  const isNew    = !id || id === 'new';
  const { t }    = useTranslation();
  const navigate = useNavigate();
  const qc       = useQueryClient();
  const invalidateBooks = useInvalidateBooks();
  const { company_id } = useAuthStore();

  const [billId,  setBillId]  = useState('');
  const [date,    setDate]    = useState(today());
  const [reason,  setReason]  = useState('wrong_part');
  const [notes,   setNotes]   = useState('');
  const [lines,   setLines]   = useState<ReturnLine[]>([]);
  const [error,   setError]   = useState<string | null>(null);

  const { data: bills = [] } = useQuery<VendorBillRow[]>({
    queryKey: ['vendor_bills_confirmed', company_id],
    queryFn:  () => getAdapter().vendorBills.list(company_id!, 'confirmed'),
    enabled:  !!company_id,
  });

  const { data: existing } = useQuery<PurchaseReturnRow | null>({
    queryKey: ['purchase_return', id],
    queryFn:  () => getAdapter().purchaseReturns.getById(id!),
    enabled:  !isNew && !!id,
  });

  const { data: existingItems = [] } = useQuery<PurchaseReturnItemRow[]>({
    queryKey: ['purchase_return_items', id],
    queryFn:  () => getAdapter().purchaseReturns.getItems(id!),
    enabled:  !isNew && !!id,
  });

  const { data: billItems = [] } = useQuery<VendorBillItemRow[]>({
    queryKey: ['bill_items_for_pr', billId],
    queryFn:  () => getAdapter().vendorBills.getItems(billId),
    enabled:  !!billId,
  });

  // Same view confirm_purchase_return checks, so the screen and the server can
  // never disagree about what is left to send back.
  const { data: returnable = [] } = useQuery<ReturnableBillLine[]>({
    queryKey: ['returnable_bill_lines', billId],
    queryFn:  () => getAdapter().debitNotes.getReturnableBillLines(billId),
    enabled:  !!billId,
  });
  const returnableById = new Map(returnable.map(r => [r.vendor_bill_item_id, r]));

  useEffect(() => {
    if (existing) {
      setBillId(existing.bill_id);
      setDate(existing.date);
      setReason(existing.reason ?? 'wrong_part');
      setNotes(existing.notes ?? '');
    }
  }, [existing]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(it => ({
        vendor_bill_item_id: it.vendor_bill_item_id ?? '',
        product_id:          it.product_id,
        description:         '',
        qty_returned:        Number(it.qty_returned),
        // A saved line already consumed its own quantity; add it back so the
        // document shows what it may still claim.
        qty_returnable:      Number(it.qty_returned),
        unit_cost:           it.unit_cost !== null ? Number(it.unit_cost) : null,
        restock_warehouse_id: (it as { restock_warehouse_id?: string | null }).restock_warehouse_id ?? null,
      })));
    }
  }, [existingItems]);

  const isDraft = isNew || existing?.status === 'draft';

  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
    enabled: !!company_id,
  });

  // P1 — value and tax come from the BILL line, never typed here. You debit
  // back the input tax you claimed, at the rate you claimed it.
  const billItemById = new Map(billItems.map(it => [it.id, it]));
  const lineInput = (l: ReturnLine) => {
    const src = billItemById.get(l.vendor_bill_item_id);
    return {
      src,
      unit_value:       Number(src?.unit_cost ?? l.unit_cost ?? 0),
      quantity:         l.qty_returned,
      discount_percent: Number(src?.discount_percent ?? 0),
      tax_rate:         Number(src?.tax_rate ?? 0),
    };
  };
  const docTotal = sumReturnLines(lines.map(l => {
    const { src, ...rest } = lineInput(l); void src; return rest;
  }));

  function importFromBill() {
    if (billItems.length === 0) return;
    setLines(billItems
      .filter(it => it.product_id)
      .map(it => ({
        vendor_bill_item_id: it.id,
        product_id:          it.product_id,
        description:         it.description ?? '',
        qty_returned:        Number(returnableById.get(it.id)?.qty_returnable ?? it.quantity),
        qty_returnable:      Number(returnableById.get(it.id)?.qty_returnable ?? it.quantity),
        unit_cost:           Number(it.unit_cost),
        restock_warehouse_id: null,
      }))
      .filter(l => l.qty_returnable > 0));
  }

  function updateLine<K extends keyof ReturnLine>(i: number, key: K, val: ReturnLine[K]) {
    setLines(prev => prev.map((l, idx) => idx === i ? { ...l, [key]: val } : l));
  }
  function removeLine(i: number) {
    setLines(prev => prev.filter((_, idx) => idx !== i));
  }

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      const number = await getAdapter().purchaseReturns.getNextNumber(company_id!);
      const items: PurchaseReturnItemInsert[] = lines.map(l => ({
        vendor_bill_item_id:  l.vendor_bill_item_id,
        product_id:           l.product_id,
        qty_returned:         l.qty_returned,
        restock_warehouse_id: l.restock_warehouse_id,   // P3
        unit_cost:            l.unit_cost,
      }));
      return getAdapter().purchaseReturns.create({
        company_id:    company_id!,
        return_number: number,
        bill_id:       billId,
        date,
        warehouse_id:  null,
        reason,
        status:        'draft',
        notes:         notes || null,
      }, items);
    },
    onSuccess: (pr) => {
      qc.invalidateQueries({ queryKey: ['purchase_returns'] });
      navigate(`/purchasing/returns/${pr.id}`);
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  const confirmMutation = useMutation({
    meta: { success: 'toastOk.confirmed' },
    mutationFn: () => getAdapter().purchaseReturns.confirm(id!),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['purchase_return', id] });
      qc.invalidateQueries({ queryKey: ['purchase_returns'] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  // Draft -> Delete, confirmed -> Void. Mirror of the sales side.
  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: () => getAdapter().purchaseReturns.deleteDraft(id!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase_returns'] });
      navigate('/purchasing/returns');
    },
    onError: (e: Error) => setError(e.message),
  });
  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: (r: string) => getAdapter().purchaseReturns.void(id!, r),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['purchase_return', id] });
      qc.invalidateQueries({ queryKey: ['purchase_returns'] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  const canSave = isNew && !!billId && lines.length > 0 && !saveMutation.isPending;
  const overReturned = lines.some(l => l.qty_returned > l.qty_returnable);

  return (
    // Ocean Teal (UI v1.1): look only — same legacy return, confirm, void
    // and delete as before.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="purchase-return-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/returns" label={t('returns.purchase_returns_title')} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('returns.new_purchase_return')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.return_number ?? ''}</bdi>}
          {existing && <StatusBadge status={existing.status} />}
        </div>
        <div className="sb-doc-bar-actions">
          {isNew && (
            <Button onClick={() => saveMutation.mutate()} disabled={!canSave || overReturned}
              disabledReason={overReturned ? t('uiState.locked_over_return') : undefined}
              loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          )}
          {!isNew && existing?.status === 'draft' && (
            <Button onClick={() => { if (confirm(t('returns.confirm_purchase_post_warn'))) confirmMutation.mutate(); }}
              loading={confirmMutation.isPending}>
              {t('returns.confirm')}
            </Button>
          )}
          {!isNew && existing?.status === 'confirmed' && (
            <Button variant="danger"
              onClick={() => {
                const r = prompt(t('common.void_reason'));
                if (r !== null) voidMutation.mutate(r);
              }}
              loading={voidMutation.isPending}>
              {t('common.void')}
            </Button>
          )}
          {!isNew && existing?.status === 'draft' && (
            <Button variant="danger" onClick={() => {
              if (window.confirm(t('returns.delete_confirm'))) deleteMutation.mutate();
            }} loading={deleteMutation.isPending}>
              {t('common.delete')}
            </Button>
          )}
        </div>
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}

      {/* Mirror of the sales return: confirming this posts a debit note, and
          if the bill was already paid the supplier is left holding our money
          as a DEBIT on 2100. The return has no supplier of its own — it
          belongs to the bill — so the party comes from there. The banner
          reads the ledger and shows only when we are genuinely owed. */}
      <RefundDueBanner
        side="vendor"
        contactId={bills.find(b => b.id === billId)?.supplier_id}
        currency={bills.find(b => b.id === billId)?.currency ?? undefined}
      />

      <div className="sb-card sb-form sb-doc-card grid gap-4 md:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-ink-secondary">{t('returns.linked_bill')} <span className="text-danger-500">*</span></label>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-0 flex-1">
              <SearchableSelect
                options={bills.map(b => ({ value: b.id, label: `${b.bill_number} (${b.date})` }))}
                value={billId}
                disabled={!isDraft || !isNew}
                onChange={setBillId}
                placeholder={`— ${t('common.select')} —`}
                panelWidth={360}
              />
            </div>
            {isNew && billId && billItems.length > 0 && (
              <Button variant="secondary" onClick={importFromBill}>{t('returns.import_lines')}</Button>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-ink-secondary">{t('common.date')} <span className="text-danger-500">*</span></label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} disabled={!isDraft}
            className="w-full rounded border border-border-strong px-3 py-2 text-sm" />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-ink-secondary">{t('returns.reason')}</label>
          <select value={reason} onChange={e => setReason(e.target.value)} disabled={!isDraft}
            className="w-full rounded border border-border-strong px-3 py-2 text-sm">
            <option value="wrong_part">{t('returns.wrong_part')}</option>
            <option value="defective">{t('returns.defective')}</option>
            <option value="damaged_in_transit">{t('returns.damaged_in_transit')}</option>
            <option value="over_shipment">{t('returns.over_shipment')}</option>
            {/* R6b — a part that failed in service, not one that arrived bad. */}
            <option value="warranty">{t('returns.warranty')}</option>
            <option value="other">{t('returns.other')}</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-ink-secondary">{t('common.notes')}</label>
          <input type="text" value={notes} onChange={e => setNotes(e.target.value)} disabled={!isDraft}
            className="w-full rounded border border-border-strong px-3 py-2 text-sm" />
        </div>
      </div>

      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('returns.returned_items')}</h2>
          {isNew && billId && lines.length === 0 && billItems.length > 0 && (
            <span className="text-xs text-ink-tertiary">{t('returns.use_import')}</span>
          )}
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              {/* First, not last — same reason as the sales side. */}
              {isNew && <th className="w-10 px-2 py-2" />}
              <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('common.description')}</th>
              <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('returns.returnable')}</th>
              <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('returns.qty_returned')}</th>
              {/* P3 — which warehouse the goods leave. Blank = the document's. */}
              <th className="px-3 py-2 text-start text-xs font-medium text-ink-tertiary">{t('returns.return_from')}</th>
              <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('common.unit_cost')}</th>
              {/* P1 — what the SUPPLIER will credit, read from the bill line. */}
              <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('returns.tax_pct')}</th>
              <th className="px-3 py-2 text-end text-xs font-medium text-ink-tertiary">{t('returns.debit_amount')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {lines.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-ink-tertiary">{t('returns.no_lines')}</td></tr>
            )}
            {lines.map((l, i) => (
              <tr key={i}>
                {isNew && (
                  <td className="px-2 py-2">
                    <button
                      type="button"
                      onClick={() => removeLine(i)}
                      title={t('returns.remove_line')}
                      aria-label={t('returns.remove_line')}
                      className="sb-doc-line-del"
                    ><X size={15} aria-hidden="true" /></button>
                  </td>
                )}
                <td className="px-3 py-2 text-ink-secondary">
                  {l.description || <span className="text-ink-tertiary">—</span>}
                </td>
                <td className="px-3 py-2 text-end text-xs text-ink-secondary">{l.qty_returnable}</td>
                <td className="px-3 py-2 text-end">
                  <input type="number" min="0" step="any" max={l.qty_returnable || undefined}
                    value={l.qty_returned}
                    onChange={e => updateLine(i, 'qty_returned', Number(e.target.value))}
                    disabled={!isDraft}
                    className={`w-24 rounded border px-2 py-1 text-end text-sm ${
                      l.qty_returned > l.qty_returnable
                        ? 'border-danger-500 text-danger-600'
                        : 'border-border-strong'}`} />
                </td>
                <td className="px-3 py-2">
                  <select value={l.restock_warehouse_id ?? ''}
                    onChange={e => updateLine(i, 'restock_warehouse_id', e.target.value || null)}
                    disabled={!isDraft}
                    className="rounded border border-border-strong px-2 py-1 text-sm">
                    <option value="">{t('returns.warehouse_default')}</option>
                    {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </td>
                {(() => { const v = lineInput(l); const c = computeReturnLine(v); return (<>
                  <td className="px-3 py-2 text-end text-ink-secondary tabular-nums">
                    {v.unit_value ? v.unit_value.toFixed(moneyDp()) : '—'}
                  </td>
                  <td className="px-3 py-2 text-end text-ink-secondary tabular-nums">
                    {v.tax_rate ? `${v.tax_rate}%` : '—'}
                  </td>
                  <td className="px-3 py-2 text-end text-sm font-medium text-ink-primary tabular-nums">
                    {c.line_total.toFixed(moneyDp())}
                  </td>
                </>); })()}
              </tr>
            ))}
          </tbody>
          {lines.length > 0 && (
            <tfoot>
              {/* P1 — the debit note this return will raise, computed exactly as
                  confirm_purchase_return computes it. */}
              <tr className="border-t-2 border-border-strong" style={{ background: 'var(--sb-primary-soft)' }}>
                {isNew && <td className="w-10" />}
                <td className="px-3 py-2 text-xs font-semibold text-ink-primary" colSpan={4}>
                  {t('returns.debit_total')}
                </td>
                <td className="px-3 py-2 text-end text-xs text-ink-secondary tabular-nums">
                  {t('returns.tax_pct')}
                </td>
                <td className="px-3 py-2 text-end text-xs text-ink-secondary tabular-nums">
                  {docTotal.tax_amount.toFixed(moneyDp())}
                </td>
                <td className="px-3 py-2 text-end text-sm font-semibold text-ink-primary tabular-nums">
                  {docTotal.line_total.toFixed(moneyDp())}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        </div>
      </div>

      <p className="sb-form-hint" style={{ margin: 0 }}>{t('returns.purchase_post_hint')}</p>
    </div>
  );
}
