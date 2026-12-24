import { useState, useEffect } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { VoidDocument, VoidedNote } from '@/components/void-document';
import { useHasPermission } from '@/hooks/use-permissions';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { StatusBadge } from '@/ui/status-badge';
import { Pencil, Printer, Eye, Plus, X, PackageCheck } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { SearchableSelect } from '@/ui/searchable-select';
import { ProductQuickCreate } from '@/components/quick-create/product-quick-create';
// Phase 14.06 — Signature template view mode for saved GRNs.
import { ConfigurableDocTemplate } from '@/modules/print/engine/ConfigurableDocTemplate';
import { useResolvedPrintTemplate } from '@/hooks/use-resolved-print-template';
import { grnToDocumentData } from '@/modules/print/_signature/adapters';
import '@/modules/print/_signature/print.css';
import { usePacks } from '@/hooks/use-packs';
import { PackSelect } from '@/components/packs/pack-select';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { packError } from '@/lib/pack-errors';
import { lineFactor, linePackFrom, linePackOf, NO_PACK, packColumn, packCost, packInput, type LinePack, type ProductUnitRow } from '@/lib/packs';
import type { GoodsReceiptRow, GoodsReceiptItemRow, GoodsReceiptItemInsert, ContactRow, ProductRow, WarehouseRow, Company } from '@/data/adapter';

import { moneyDp, moneyFractionDigits, moneyStep } from '@/lib/money';
import { productOption } from '@/lib/product-option';
interface LineRow extends LinePack {
  _key: string;
  /** Came from the purchase order: changing the unit keeps the same goods. */
  ordered?: boolean;
  product_id: string;
  qty_received: string;
  unit_cost: string;
  total_cost: number;
}

let _k = 0;
const newKey = () => `k${++_k}`;
const emptyLine = (): LineRow => ({ ...NO_PACK, _key: newKey(), product_id: '', qty_received: '1', unit_cost: '0', total_cost: 0 });
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const todayIso = () => new Date().toISOString().slice(0, 10);

export default function GRNEditorPage() {
  const { t } = useTranslation();
  const canBuy = useHasPermission('purchasing.write');
  const canStock = useHasPermission('inventory.write');
  const canVoid = canBuy || canStock;
  const { company_id } = useAuthStore();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const printTemplate = useResolvedPrintTemplate('delivery_note');
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k
  const isNew = id === 'new';
  const linkedPoId = searchParams.get('po_id');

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
  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ['warehouses', company_id],
    queryFn: () => getAdapter().warehouses.list(company_id!),
    enabled: !!company_id,
  });
  const { data: existing } = useQuery<GoodsReceiptRow | null>({
    queryKey: ['goods_receipt', id],
    queryFn: () => getAdapter().goodsReceipts.getById(id!),
    enabled: !isNew && !!id,
  });
  const { data: existingItems = [] } = useQuery<GoodsReceiptItemRow[]>({
    queryKey: ['goods_receipt_items', id],
    queryFn: () => getAdapter().goodsReceipts.getItems(id!),
    enabled: !isNew && !!id,
  });
  // Phase 14.06 — company row for the Signature template header.
  const { data: companyRow } = useQuery<Company | null>({
    queryKey: ['company', company_id],
    queryFn:  () => getAdapter().companies.getById(company_id!),
    enabled:  !!company_id,
  });

  // Phase 14.06 — view-first mode for saved GRNs.
  const [viewMode, setViewMode] = useState(!isNew);

  // Pre-fill from PO if creating from a PO
  const { data: poItems = [] } = useQuery({
    queryKey: ['purchase_order_items_for_grn', linkedPoId],
    queryFn: () => getAdapter().purchaseOrders.getItems(linkedPoId!),
    enabled: isNew && !!linkedPoId,
  });
  const { data: poHeader } = useQuery({
    queryKey: ['purchase_order', linkedPoId],
    queryFn: () => getAdapter().purchaseOrders.getById(linkedPoId!),
    enabled: isNew && !!linkedPoId,
  });

  const [header, setHeader] = useState({
    supplier_id: '', warehouse_id: '', date: todayIso(), notes: '',
    purchase_order_id: linkedPoId ?? '',
  });
  const [lines, setLines] = useState<LineRow[]>([emptyLine()]);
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
        notes: existing.notes ?? '',
        purchase_order_id: existing.purchase_order_id ?? '',
      });
    }
  }, [existing]);

  useEffect(() => {
    if (existingItems.length > 0) {
      setLines(existingItems.map(item => ({
        ...linePackOf(item),
        _key: newKey(), product_id: item.product_id,
        qty_received: String(item.qty_received), unit_cost: String(item.unit_cost),
        // phase155 — the saved value: 120 PCS of a 1,000.00 order is not 120 × 8.33.
        total_cost: Number(item.total_cost ?? Number(item.qty_received) * Number(item.unit_cost)),
      })));
    }
  }, [existingItems]);

  // Pre-fill from PO
  useEffect(() => {
    if (isNew && poHeader) {
      setHeader(h => ({
        ...h,
        supplier_id: poHeader.supplier_id,
        warehouse_id: poHeader.warehouse_id ?? '',
        purchase_order_id: poHeader.id,
      }));
    }
  }, [isNew, poHeader]);

  useEffect(() => {
    if (isNew && poItems.length > 0) {
      setLines(poItems.map(item => ({
        ...linePackOf(item), ordered: true,
        _key: newKey(), product_id: item.product_id ?? '',
        qty_received: String(item.quantity), unit_cost: String(item.unit_cost),
        total_cost: Number(item.quantity) * Number(item.unit_cost),
      })));
    }
  }, [isNew, poItems]);

  const updateLine = (key: string, patch: Partial<LineRow>) => {
    setLines(prev => prev.map(l => {
      if (l._key !== key) return l;
      const u = { ...l, ...patch };
      const qty = parseFloat(u.qty_received) || 0;
      const cost = parseFloat(u.unit_cost) || 0;
      return { ...u, total_cost: qty * cost };
    }));
    setDirty(true);
  };

  // phase155 — packs. Nothing here runs while the company has them off.
  const packs = usePacks();
  const packGate = usePackGate({ loading: packs.loading });
  const { data: stockMap = {} } = useQuery({
    queryKey: ['current_stock_map', company_id],
    queryFn: () => getAdapter().stockLedger.getCurrentStockMap(company_id!),
    enabled: !!company_id && packs.on,
  });
  // Ordered in boxes, counted in pieces: the same goods for the same money, so
  // quantity and cost are converted and the line keeps its exact value.
  const changePack = (line: LineRow, pack: ProductUnitRow | null) => {
    const next = linePackFrom(pack);
    if (!line.ordered) {
      updateLine(line._key, { ...next, unit_cost: String(packCost(pack, parseFloat(line.unit_cost) || 0, line)) });
      return;
    }
    const k = lineFactor(line) / lineFactor(next);
    const qty = +((parseFloat(line.qty_received) || 0) * k).toFixed(3);
    setLines(prev => prev.map(l => (l._key === line._key
      ? { ...l, ...next, qty_received: String(qty), unit_cost: String(qty > 0 ? +(l.total_cost / qty).toFixed(moneyDp()) : l.unit_cost) } : l)));
    setDirty(true);
  };
  const packLines = !packs.on ? [] : lines.flatMap(l => {
    const product = products.find(p => p.id === l.product_id);
    return packInput({ ...l, quantity: parseFloat(l.qty_received) || 0, net_price: parseFloat(l.unit_cost) || 0, buying: true },
      product, packs, product ? stockMap[product.id] : null, null) ?? [];
  });
  const askSave = () => {
    setError(null);
    if (!header.supplier_id) { saveMutation.mutate(); return; }
    packGate.ask(packLines, () => saveMutation.mutate());
  };

  const grandTotal = lines.reduce((s, l) => s + l.total_cost, 0);

  function buildItems(): GoodsReceiptItemInsert[] {
    return lines.filter(l => l.product_id).map(l => ({
      grn_id: '',
      product_id: l.product_id,
      qty_received: parseFloat(l.qty_received) || 0,
      unit_cost: parseFloat(l.unit_cost) || 0,
      total_cost: l.total_cost,
      serial_numbers: null,
      notes: null,
      ...packColumn(l),
    }));
  }

  // Persist current header + lines as a draft. Shared by Save and Confirm
  // so confirming always posts what's on screen, never stale DB rows.
  async function persistDraft(): Promise<string> {
    if (!header.supplier_id) throw new Error(t('purchasing.error_supplier_required'));
    const grnNum = isNew ? await getAdapter().goodsReceipts.getNextNumber(company_id!) : existing!.grn_number;
    const row = {
      company_id: company_id!, grn_number: grnNum,
      purchase_order_id: header.purchase_order_id || null,
      supplier_id: header.supplier_id,
      warehouse_id: header.warehouse_id || null,
      date: header.date,
      status: 'draft' as const,
      notes: header.notes || null,
    };
    if (isNew) {
      const created = await getAdapter().goodsReceipts.create(row, buildItems());
      return created.id;
    }
    await getAdapter().goodsReceipts.update(id!, { ...row, updated_at: existing?.updated_at } as typeof row, buildItems());
    return id!;
  }

  // Save = persist the draft then immediately post it (single-step). A failed
  // post leaves the draft saved; a new doc routes to its record so a retry
  // updates+posts instead of duplicating.
  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async () => {
      const savedId = await persistDraft();
      await recordPackAcceptance('goods_receipt', savedId, packLines);
      // phase145 — needs approval: keep it a draft and send it to an approver.
      if (gate.needs(grnTotal)) return { savedId, submit: true };
      try {
        await getAdapter().goodsReceipts.confirm(savedId);
      } catch (e) {
        if (isNew) navigate(`/purchasing/grns/${savedId}`);
        throw e;
      }
      return { savedId, submit: false };
    },
    onSuccess: async ({ savedId, submit }) => {
      setDirty(false);
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['goods_receipts', company_id] });
      if (submit) {
        qc.invalidateQueries({ queryKey: ['goods_receipt', savedId] });
        qc.invalidateQueries({ queryKey: ['goods_receipt_items', savedId] });
        const toRecord = () => { if (isNew) navigate(`/purchasing/grns/${savedId}`); };
        gate.open({ docId: savedId, onSent: toRecord, onClosed: toRecord });
        return;
      }
      if (isNew) navigate('/purchasing/grns');
      else {
        qc.invalidateQueries({ queryKey: ['goods_receipt', savedId] });
        qc.invalidateQueries({ queryKey: ['goods_receipt_items', savedId] });
        setViewMode(true);
      }
    },
    onError: (e: Error) => setError(packError(t, e)),
  });

  // phase145 — approvals: Save submits instead of confirming when a rule applies.
  const grnTotal = lines.reduce((sum, l) => sum + (Number(l.qty_received) || 0) * (Number(l.unit_cost) || 0), 0);
  const gate = useApprovalGate('goods_receipt');
  const appr = useDocApproval('goods_receipt', isNew ? null : id);
  const refreshGrn = () => {
    void invalidateBooks();
    qc.invalidateQueries({ queryKey: ['goods_receipts', company_id] });
    qc.invalidateQueries({ queryKey: ['goods_receipt', id] });
  };
  const canEdit = (isNew || existing?.status === 'draft') && !appr.pending;
  const supplierOpts = suppliers.map(s => ({ value: s.id, label: s.name }));
  const warehouseOpts = [{ value: '', label: t('purchasing.select_warehouse') }, ...warehouses.map(w => ({ value: w.id, label: w.name }))];
  const productOpts = products.map(p => productOption(p));

  // Phase 14.06 — view-mode renderer (Signature template).
  // Drafts open in the editable form (single Save posts them); only posted
  // GRNs show the read-only template view.
  if (viewMode && !isNew && existing && existing.status !== 'draft') {
    const doc = grnToDocumentData({
      grn: existing,
      items: existingItems,
      supplier: suppliers.find(s => s.id === existing.supplier_id) ?? null,
      company: companyRow ?? null,
      products,
      linkedPoNumber: null,                   // linked PO lookup deferred
    });
    return (
      // Ocean Teal (UI v1.1): look only — same actions and printed document.
      <div className="signature-print-scope sb-ocean sb-docx" data-testid="grn-view-ocean">
        <div data-print-hide className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/purchasing/grns" label={t('purchasing.grn_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existing.grn_number}</bdi>
            <StatusBadge status={existing.status} />
          </div>
          <div className="sb-doc-bar-actions">
            {canEdit && (
              <Button size="sm" onClick={() => setViewMode(false)}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
              </Button>
            )}
            {existing.status === 'received' && (
              <Button size="sm" onClick={() => navigate(`/purchasing/bills/new?grn_id=${existing.id}`)}>
                <PackageCheck size={15} aria-hidden="true" /> {t('purchasing.create_bill')}
              </Button>
            )}
            {canVoid && existing.status === 'received' && (
              <VoidDocument number={existing.grn_number} hint={t('voidDoc.grn')} onVoid={(r) => getAdapter().goodsReceipts.void(existing.id, r)}
                refresh={[['goods_receipts'], ['goods_receipt', id], ['purchase_orders'], ['purchase_order']]} />
            )}
            {existing?.id && (
              <Button variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer size={15} aria-hidden="true" /> {t('print.print') || 'Print'}
              </Button>
            )}
          </div>
        </div>
        <VoidedNote doc={existing} />
        <div className="signature-canvas sb-doc-canvas">
          <ConfigurableDocTemplate links data={doc} template={printTemplate} />
        </div>
        <ApprovalPanel docType="goods_receipt" docId={existing.id} isDraft={false} onChanged={refreshGrn} />
        {/* phase138 — who did what, and what followed (screen only). */}
        <DocumentActivity kind="goods_receipt" id={existing.id} />
      </div>
    );
  }

  return (
    // Ocean Teal (UI v1.1): look only — same fields, lines, totals and actions.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="grn-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/purchasing/grns" label={t('purchasing.grn_title')} confirm={confirmLeave} />
          {isNew
            ? <h1 className="sb-doc-bar-no">{t('purchasing.new_grn')}</h1>
            : <bdi dir="ltr" className="sb-doc-bar-no">{existing?.grn_number ?? '…'}</bdi>}
          {!isNew && existing && <StatusBadge status={existing.status} />}
        </div>
        <div className="sb-doc-bar-actions">
          {!isNew && existing && existing.status !== 'draft' && (
            <Button variant="ghost" size="sm" onClick={() => setViewMode(true)}>
              <Eye size={15} aria-hidden="true" /> {t('common.view') || 'View'}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/purchasing/grns'); }}>{t('common.cancel')}</Button>
          {canEdit && (
            <>
              <Button size="sm" onClick={askSave} disabled={packGate.loading || saveMutation.isPending}>
                {saveMutation.isPending ? t('common.saving') : gate.needs(grnTotal) ? t('apprOcean.save_submit') : t('common.save')}
              </Button>
            </>
          )}
          {!isNew && existing?.status === 'received' && (
            <Button size="sm" variant="ghost" onClick={() => navigate(`/purchasing/bills/new?grn_id=${existing.id}`)}>
              <PackageCheck size={15} aria-hidden="true" /> {t('purchasing.create_bill')}
            </Button>
          )}
        </div>
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {!isNew && id && <ApprovalPanel docType="goods_receipt" docId={id} isDraft={existing?.status === 'draft'} onChanged={refreshGrn} packLines={packLines} />}
      {gate.modal}
      {packGate.modal}


      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('purchasing.grn_details')}</h2>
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
          <Select label={t('purchasing.warehouse')} options={warehouseOpts} value={header.warehouse_id}
            disabled={!canEdit} onChange={e => { setHeader(h => ({ ...h, warehouse_id: e.target.value })); setDirty(true); }} />
          <Input label={t('purchasing.date')} type="date" required value={header.date}
            disabled={!canEdit} onChange={e => { setHeader(h => ({ ...h, date: e.target.value })); setDirty(true); }} />
          <Input label={t('purchasing.notes')} value={header.notes}
            disabled={!canEdit} onChange={e => { setHeader(h => ({ ...h, notes: e.target.value })); setDirty(true); }} />
        </div>
      </div>

      <div className="sb-card sb-doc-card sb-doc-lines">
        <div className="sb-doc-lines-head">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('purchasing.items_received')}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="px-3 py-2 text-start font-medium w-56">{t('purchasing.product')}</th>
                <th className="px-3 py-2 text-end font-medium w-28">{t('purchasing.qty_received')}</th>
                <th className="px-3 py-2 text-end font-medium w-28">{t('purchasing.unit_cost')}</th>
                <th className="px-3 py-2 text-end font-medium w-28">{t('purchasing.total_cost')}</th>
                {canEdit && <th className="w-10" />}
              </tr>
            </thead>
            <tbody>
              {lines.map(line => (
                <tr key={line._key} className="border-b border-border-subtle last:border-0">
                  <td className="px-3 py-1.5">
                    <SearchableSelect
                      options={productOpts}
                      value={line.product_id}
                      disabled={!canEdit}
                      onChange={(v) => updateLine(line._key, { ...NO_PACK, ordered: false, product_id: v })}
                      placeholder={t('purchasing.select_product')}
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
                  </td>
                  <td className="px-3 py-1.5">
                    <input type="number" min="0" step="any"
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60"
                      value={line.qty_received} disabled={!canEdit}
                      onChange={e => updateLine(line._key, { qty_received: e.target.value })} />
                    {packs.on && (
                      <PackSelect packs={packs.forProduct(line.product_id, 'purchases')} value={line.product_unit_id}
                        savedLabel={line.unit_label} savedFactor={line.unit_factor}
                        baseUnit={packs.unitCode(products.find(p => p.id === line.product_id)?.unit_id)}
                        quantity={parseFloat(line.qty_received) || 0} disabled={!canEdit}
                        onChange={(pack) => changePack(line, pack)} />
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <input type="number" min="0" step={moneyStep()}
                      className="w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end disabled:opacity-60"
                      value={line.unit_cost} disabled={!canEdit}
                      onChange={e => updateLine(line._key, { unit_cost: e.target.value })} />
                  </td>
                  <td className="px-3 py-1.5 text-end font-mono text-ink-primary">{fmt(line.total_cost)}</td>
                  {canEdit && (
                    <td className="px-3 py-1.5">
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
              onClick={() => { setLines(prev => [...prev, emptyLine()]); setDirty(true); }}>
              <Plus size={16} aria-hidden="true" /> {t('purchasing.add_line')}
            </button>
          </div>
        )}
        <div className="sb-doc-quote-total">
          <div className="sb-doc-summary-rows" style={{ marginInlineStart: 'auto', width: 'min(100%, 300px)' }}>
            <div className="sb-doc-grand"><span>{t('purchasing.total_cost')}</span><bdi dir="ltr">{fmt(grandTotal)}</bdi></div>
          </div>
        </div>
      </div>

      {/* Phase 12.42 — quick-create product modal. */}
      <ProductQuickCreate
        open={productQcOpen}
        initialQuery={productQcSeed}
        onClose={() => setProductQcOpen(false)}
        onCreated={(productId) => {
          setProductQcOpen(false);
          if (productQcLineKey) updateLine(productQcLineKey, { ...NO_PACK, ordered: false, product_id: productId });
          setProductQcLineKey(null);
        }}
      />
    </div>
  );
}
