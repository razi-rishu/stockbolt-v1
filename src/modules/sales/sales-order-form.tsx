/** Writing a sales order: customer, warehouse, dates and lines. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import type { SalesOrderItemRow, SalesOrderRow, SalesQuoteItemRow, SalesQuoteRow } from '@/data/adapter';
import { ContactPicker } from '@/components/contact-picker';
import { CreditLimitBanner, useCreditCheck } from '@/components/credit-limit-banner';
import { recordPackAcceptance, usePackGate } from '@/components/packs/use-pack-gate';
import { ProjectPicker } from '@/components/project-picker';
import { StaffPicker } from '@/components/quick-create/staff-quick-create';
import { applyRoundOff } from '@/core/sales/invoice-calc';
import { useCompanyCountry, useCompanyCurrency, useCompanyRoundingStep, useTaxName, useVatApplies } from '@/hooks/use-company-currency';
import { usePacks } from '@/hooks/use-packs';
import { useReservedStock } from '@/hooks/use-reserved-stock';
import { staffLabel, useStaffCodes } from '@/hooks/use-staff-codes';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { defaultTaxRate } from '@/lib/locale';
import { moneyFractionDigits, roundMoney } from '@/lib/money';
import { packError } from '@/lib/pack-errors';
import { linePackOf, packColumn, packInput } from '@/lib/packs';
import { useAuthStore } from '@/store/auth';
import { BackButton } from '@/ui/back-button';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { StatusBadge } from '@/ui/status-badge';
import { orderLine, SalesOrderLines, type OrderLineRow } from './sales-order-lines';

export interface OrderSeed { quote: SalesQuoteRow; lines: SalesQuoteItemRow[] }

interface Props {
  order: SalesOrderRow | null;
  items: SalesOrderItemRow[];
  seed: OrderSeed | null;
  presetContact: string | null;
  presetProject: string | null;
  /** Back to the view, with the reason when confirming was refused. */
  onDone: (refused?: string) => void;
}

const todayIso = () => new Date().toISOString().slice(0, 10);
const toLines = (rows: (SalesOrderItemRow | SalesQuoteItemRow)[]) => rows.map((r) => orderLine({
  ...linePackOf(r), product_id: r.product_id, description: r.description ?? '', quantity: String(r.quantity), unit_price: String(r.unit_price),
  discount_percent: String(r.discount_percent ?? 0), tax_rate: String(r.tax_rate ?? 0),
}));

function startHeader({ order, seed, presetContact, presetProject }: Props, currency: string) {
  const from = order ?? seed?.quote;
  return {
    contact_id: from?.contact_id ?? presetContact ?? '', salesperson_id: from?.salesperson_id ?? '', project_id: from?.project_id ?? presetProject ?? '',
    warehouse_id: order?.warehouse_id ?? '', date: order?.date ?? todayIso(), expected_delivery_date: order?.expected_delivery_date ?? '',
    reference: from?.reference ?? '', notes: from?.notes ?? '', currency: from?.currency ?? currency,
  };
}

export function SalesOrderForm(props: Props) {
  const { order, items, seed, onDone } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const companyCurrency = useCompanyCurrency();
  const country = useCompanyCountry();
  const taxName = useTaxName();
  const packs = usePacks();
  const packGate = usePackGate({ loading: packs.loading });

  const query = <T,>(key: string, fn: () => Promise<T[]>) => ({ queryKey: [key, company_id], queryFn: fn, enabled: !!company_id });
  const { data: customers = [] } = useQuery({ queryKey: ['contacts', company_id, 'customer'], queryFn: () => getAdapter().contacts.list(company_id!, 'customer'), enabled: !!company_id });
  const { data: salespeople = [] } = useQuery(query('salespeople', () => getAdapter().salespeople.list(company_id!)));
  const { data: products = [] } = useQuery(query('products', () => getAdapter().products.list(company_id!)));
  const { data: warehouses = [] } = useQuery(query('warehouses', () => getAdapter().warehouses.list(company_id!)));
  const { data: taxRates = [] } = useQuery(query('taxRates', () => getAdapter().taxRates.list(company_id!)));
  const { data: stock = {} } = useQuery({ queryKey: ['current_stock_map', company_id], queryFn: () => getAdapter().stockLedger.getCurrentStockMap(company_id!), enabled: !!company_id });
  const { reserved } = useReservedStock(order?.id);
  const codes = useStaffCodes('sales', !!company_id);

  const [header, setHeader] = useState(() => startHeader(props, companyCurrency ?? 'AED'));
  const [lines, setLines] = useState<OrderLineRow[]>(() => {
    const start = toLines(order ? items : seed?.lines ?? []);
    return start.length ? start : [orderLine()];
  });
  // Work filled in from a quote is unsaved work too.
  const [dirty, setDirty] = useState(!!seed);
  const [error, setError] = useState<string | null>(null);
  const confirmLeave = useUnsavedChangesGuard(dirty);
  const set = (patch: Partial<typeof header>) => { setHeader((h) => ({ ...h, ...patch })); setDirty(true); };
  const warehouse_id = header.warehouse_id || warehouses[0]?.id || '';

  const stdTaxRate = (() => {
    const hit = taxRates.find((r) => r.is_active && Number(r.rate) === defaultTaxRate(country));
    return hit ? String(hit.rate) : '0';
  })();
  const vatApplies = useVatApplies();
  const showTax = vatApplies || lines.some((l) => Number(l.tax_rate) > 0);

  const sum = (k: 'line_subtotal' | 'discount_amount' | 'tax_amount' | 'line_total') => lines.reduce((s, l) => s + l[k], 0);
  const roundingStep = useCompanyRoundingStep();
  const { round_off, rounded_total } = applyRoundOff(sum('line_total'), roundingStep);
  const customer = customers.find((c) => c.id === header.contact_id);
  const { data: openInvoices = [] } = useQuery({
    queryKey: ['open_invoices_for_credit_check', company_id, header.contact_id],
    queryFn: () => getAdapter().invoices.listOpenForContact(company_id!, header.contact_id),
    enabled: !!company_id && !!header.contact_id,
  });
  const credit = useCreditCheck({ customer, adding: rounded_total, fallback_owed: openInvoices.reduce((s, i) => s + Number(i.outstanding ?? 0), 0) });

  const packLines = !packs.on ? [] : lines.flatMap((l) => {
    const product = products.find((p) => p.id === l.product_id);
    const net = (parseFloat(l.unit_price) || 0) * (1 - (parseFloat(l.discount_percent) || 0) / 100);
    return packInput({ ...l, quantity: parseFloat(l.quantity) || 0, net_price: net }, product, packs, product ? stock[product.id] : null, null) ?? [];
  });

  const save = useMutation({
    mutationFn: async (confirm: boolean) => {
      const id = await getAdapter().salesOrders.save(order?.id ?? null, {
        ...header, warehouse_id: warehouse_id || null, project_id: header.project_id || null, expected_delivery_date: header.expected_delivery_date || null,
        reference: header.reference || null, notes: header.notes || null, source_quote_id: order?.source_quote_id ?? seed?.quote.id ?? null,
        prices_inclusive: order?.prices_inclusive ?? false, terms: order?.terms ?? null, updated_at: order?.updated_at,
        subtotal: roundMoney(sum('line_subtotal')), discount_amount: roundMoney(sum('discount_amount')), tax_amount: roundMoney(sum('tax_amount')),
        round_off_amount: roundMoney(round_off), total_amount: roundMoney(rounded_total),
      }, lines.map((l) => ({
        product_id: l.product_id, description: l.description || null, quantity: parseFloat(l.quantity) || 0, unit_price: parseFloat(l.unit_price) || 0,
        discount_percent: parseFloat(l.discount_percent) || 0, discount_amount: l.discount_amount, tax_rate: parseFloat(l.tax_rate) || null,
        tax_amount: l.tax_amount, line_subtotal: l.line_subtotal, line_total: l.line_total, ...packColumn(l),
      })));
      await recordPackAcceptance('sales_order', id, packLines);
      if (!confirm) return { id, error: null };
      // The order is saved; a refused confirm leaves it as a draft and says why.
      try { await getAdapter().salesOrders.setStatus(id, 'confirmed'); return { id, error: null }; }
      catch (e) { return { id, error: e as Error }; }
    },
    onSuccess: async ({ id, error: refused }) => {
      setDirty(false);
      await Promise.all([['sales_orders'], ['sales_orders_state'], ['sales_order', id], ['sales_order_items', id], ['sales_order_progress'], ['reserved_stock'],
        ['sales_quotes'], ['sales_quote'], ['document_activity']].map((queryKey) => qc.invalidateQueries({ queryKey })));
      if (order) onDone(refused?.message); else navigate(`/sales/orders/${id}`, { replace: true, state: refused ? { refused: refused.message } : undefined });
    },
    onError: (e: Error) => setError(packError(t, e)),
  });
  const ask = (confirm: boolean) => {
    if (!header.contact_id) return setError(t('sales.error_contact_required'));
    if (!header.salesperson_id) return setError(t('quoteOcean.salesperson_required'));
    if (!lines.some((l) => l.product_id && (parseFloat(l.quantity) || 0) > 0)) return setError(t('orders.need_line'));
    setError(null);
    packGate.ask(packLines, () => save.mutate(confirm));
  };
  const leave = () => { if (confirmLeave()) { if (order) onDone(); else navigate('/sales/orders'); } };
  const money = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

  return (
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="order-edit">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/sales/orders" label={t('orders.title')} confirm={confirmLeave} />
          {order ? <><bdi dir="ltr" className="sb-doc-bar-no">{order.order_number}</bdi><StatusBadge status={order.status} /></> : <h1 className="sb-doc-bar-no">{t('orders.new')}</h1>}
        </div>
        <div className="sb-doc-bar-actions">
          <Button variant="ghost" size="sm" onClick={leave}>{t('common.cancel')}</Button>
          <Button variant={order?.status === 'confirmed' ? 'primary' : 'secondary'} size="sm" disabled={packGate.loading || save.isPending} onClick={() => ask(false)} data-testid="order-save">
            {order?.status === 'confirmed' ? t('common.save') : t('orders.save_draft')}
          </Button>
          {order?.status !== 'confirmed' && <Button size="sm" disabled={packGate.loading || save.isPending} onClick={() => ask(true)} data-testid="order-save-confirm">{t('orders.save_confirm')}</Button>}
        </div>
      </div>
      {packGate.modal}
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
      {customer && <CreditLimitBanner check={credit} name={customer.name} currency={header.currency} adding={rounded_total} document="quote" />}

      <div className="sb-card sb-form sb-doc-card">
        <h2 className="sb-doc-card-title">{t('orders.details')}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-primary">{t('sales.customer')} <span className="text-danger-500">*</span></label>
            <ContactPicker type="customer" value={header.contact_id} onChange={(v) => set({ contact_id: v ?? '' })} placeholder={t('sales.select_contact')} panelWidth={380} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-primary">{t('invOcean.salesperson')} <span className="text-danger-500">*</span></label>
            <StaffPicker role="sales" options={salespeople.map((p) => ({ value: p.id, label: staffLabel(p.employee_id ? codes.get(p.employee_id) : null, p.name) }))}
              value={header.salesperson_id} onChange={(v) => set({ salesperson_id: v })}
              placeholder={salespeople.length === 0 ? t('invOcean.no_salespeople') : t('invOcean.select_salesperson')} panelWidth={280} />
          </div>
          <Select label={t('sales.warehouse')} value={warehouse_id} onChange={(e) => set({ warehouse_id: e.target.value })}
            options={warehouses.length ? warehouses.map((w) => ({ value: w.id, label: w.name })) : [{ value: '', label: t('sales.select_warehouse') }]} />
          <ProjectPicker value={header.project_id} onChange={(v) => set({ project_id: v })} />
          <Input label={t('sales.date')} type="date" required value={header.date} onChange={(e) => set({ date: e.target.value })} />
          <Input label={t('orders.expected')} type="date" value={header.expected_delivery_date} onChange={(e) => set({ expected_delivery_date: e.target.value })} />
          <Input label={t('orders.customer_ref')} value={header.reference} onChange={(e) => set({ reference: e.target.value })} />
          <Input label={t('sales.currency')} value={header.currency} disabled />
        </div>
        <div className="mt-3"><Input label={t('sales.notes')} value={header.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
      </div>

      <SalesOrderLines lines={lines} onChange={(l) => { setLines(l); setDirty(true); }} products={products} taxRates={taxRates} stdTaxRate={stdTaxRate} showTax={showTax} packs={packs}
        available={(id) => (stock[id]?.qty ?? 0) - reserved(id)} />

      <div className="sb-card sb-doc-card">
        <div className="sb-doc-summary-rows" style={{ marginInlineStart: 'auto', width: 'min(100%, 300px)' }}>
          <div className="flex justify-between text-ink-secondary"><span>{t('sales.subtotal')}</span><span className="font-mono">{money(sum('line_subtotal'))}</span></div>
          {sum('discount_amount') > 0 && <div className="flex justify-between text-ink-secondary"><span>{t('sales.discount')}</span><span className="font-mono">−{money(sum('discount_amount'))}</span></div>}
          {sum('tax_amount') > 0 && <div className="flex justify-between text-ink-secondary"><span>{taxName}</span><span className="font-mono">{money(sum('tax_amount'))}</span></div>}
          {round_off !== 0 && <div className="flex justify-between text-ink-secondary"><span>{t('sales.round_off')}</span><span className="font-mono">{round_off > 0 ? '+' : '−'}{money(Math.abs(round_off))}</span></div>}
          <div className="sb-doc-grand"><span>{t('sales.total_amount')}</span><bdi dir="ltr">{ccyLabel(header.currency)} {money(rounded_total)}</bdi></div>
        </div>
      </div>
    </div>
  );
}
