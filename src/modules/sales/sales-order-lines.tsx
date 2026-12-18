/** The lines of a sales order being written: product, quantity, price, tax. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, X } from 'lucide-react';
import type { ProductRow, TaxRateRow } from '@/data/adapter';
import { PackSelect } from '@/components/packs/pack-select';
import { ProductQuickCreate } from '@/components/quick-create/product-quick-create';
import { calcLine } from '@/core/sales/invoice-calc';
import type { usePacks } from '@/hooks/use-packs';
import { moneyFractionDigits, moneyStep } from '@/lib/money';
import { fmtQty, lineFactor, linePackFrom, NO_PACK, packPrice, type LinePack, type ProductUnitRow } from '@/lib/packs';
import { SearchableSelect } from '@/ui/searchable-select';
import { productOption } from '@/lib/product-option';

export interface OrderLineRow extends LinePack {
  _key: string;
  product_id: string | null;
  description: string;
  quantity: string;
  unit_price: string;
  discount_percent: string;
  tax_rate: string;
  line_subtotal: number;
  discount_amount: number;
  tax_amount: number;
  line_total: number;
}

let _k = 0;
export function orderLine(seed: Partial<Omit<OrderLineRow, '_key'>> = {}): OrderLineRow {
  return recalc({
    ...NO_PACK, _key: `o${++_k}`, product_id: null, description: '', quantity: '1', unit_price: '0', discount_percent: '0', tax_rate: '0',
    line_subtotal: 0, discount_amount: 0, tax_amount: 0, line_total: 0, ...seed,
  });
}
function recalc(l: OrderLineRow): OrderLineRow {
  return { ...l, ...calcLine({
    quantity: parseFloat(l.quantity) || 0, unit_price: parseFloat(l.unit_price) || 0,
    discount_percent: parseFloat(l.discount_percent) || 0, tax_rate: parseFloat(l.tax_rate) || 0,
  }) };
}

interface Props {
  lines: OrderLineRow[];
  onChange: (lines: OrderLineRow[]) => void;
  products: ProductRow[];
  taxRates: TaxRateRow[];
  stdTaxRate: string;
  showTax: boolean;
  packs: ReturnType<typeof usePacks>;
  /** What can still be promised: in stock and not held for other orders. */
  available: (product_id: string) => number;
}

const CELL = 'w-full rounded border border-border-strong bg-surface-subtle px-2 py-1 text-xs text-end text-ink-primary';

export function SalesOrderLines({ lines, onChange, products, taxRates, stdTaxRate, showTax, packs, available }: Props) {
  const { t } = useTranslation();
  const [quickCreate, setQuickCreate] = useState<{ key: string; query: string } | null>(null);
  const update = (key: string, patch: Partial<OrderLineRow>) =>
    onChange(lines.map((l) => (l._key === key ? recalc({ ...l, ...patch }) : l)));
  const byId = (id: string | null) => products.find((p) => p.id === id);

  const pickProduct = (key: string, id: string, created?: ProductRow) => {
    const p = created ?? byId(id);
    const rate = taxRates.find((r) => r.is_active && r.tax_type === p?.tax_category);
    update(key, p
      ? { ...NO_PACK, product_id: id, description: p.name, unit_price: String(p.selling_price ?? 0), tax_rate: String(rate?.rate ?? 0) }
      : { ...NO_PACK, product_id: null, description: '' });
  };
  const changePack = (line: OrderLineRow, pack: ProductUnitRow | null) => {
    const price = Number(byId(line.product_id)?.selling_price ?? 0);
    update(line._key, { ...linePackFrom(pack), unit_price: String(pack ? packPrice(pack, price) : price) });
  };
  const options = products.map((p) => productOption(p));
  const money = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

  return (
    <div className="sb-card sb-doc-card sb-doc-lines">
      <div className="sb-doc-lines-head"><h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('sales.line_items')}</h2></div>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-xs" style={{ minWidth: packs.on ? '836px' : '760px' }}>
          <thead>
            <tr className="border-b border-border-subtle bg-surface-muted text-ink-tertiary">
              <th className="px-3 py-2 text-start font-medium" style={{ minWidth: '220px' }}>{t('sales.product')}</th>
              <th className="px-3 py-2 text-end font-medium" style={{ width: packs.on ? '148px' : '112px' }}>{t('sales.qty')}</th>
              <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.unit_price')}</th>
              <th className="px-3 py-2 text-end font-medium" style={{ width: '84px' }}>{t('sales.disc_pct')}</th>
              {showTax && <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.tax')}</th>}
              <th className="px-3 py-2 text-end font-medium" style={{ width: '112px' }}>{t('sales.line_total')}</th>
              <th style={{ width: '40px' }} />
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const product = byId(line.product_id);
              const goods = !!product && product.type !== 'service';
              const free = goods ? available(product.id) : 0;
              const short = goods && (parseFloat(line.quantity) || 0) * lineFactor(line) > free;
              return (
                <tr key={line._key} className="border-b border-border-subtle align-top last:border-0" data-testid="order-line">
                  <td className="px-3 py-1.5">
                    <SearchableSelect options={options} value={line.product_id ?? ''} onChange={(v) => pickProduct(line._key, v)}
                      placeholder={'— ' + t('sales.select_product') + ' —'} panelWidth={360}
                      addNew={{ noun: 'product', onClick: (q) => setQuickCreate({ key: line._key, query: q }) }} />
                    <input className="mt-1 w-full rounded border border-transparent bg-transparent px-2 py-0.5 text-[11px] text-ink-tertiary hover:border-border-subtle focus:border-border-strong focus:bg-surface-subtle"
                      value={line.description} aria-label={t('sales.description')}
                      placeholder={t('invOcean.description_optional', { label: t('sales.description') })} onChange={(e) => update(line._key, { description: e.target.value })} />
                  </td>
                  <td className="px-3 py-1.5">
                    <input type="number" min="0" step="any" className={CELL} aria-label={t('sales.qty')} data-testid="order-qty"
                      value={line.quantity} onChange={(e) => update(line._key, { quantity: e.target.value })} />
                    {packs.on && (
                      <PackSelect packs={packs.forProduct(line.product_id, 'sales')} value={line.product_unit_id} savedLabel={line.unit_label} savedFactor={line.unit_factor}
                        baseUnit={packs.unitCode(product?.unit_id)} quantity={parseFloat(line.quantity) || 0} disabled={false} onChange={(pack) => changePack(line, pack)} />
                    )}
                    {goods && (
                      <span className={`mt-1 block text-end text-[11px] ${short ? 'font-semibold text-amber-700' : 'text-ink-tertiary'}`} data-testid="order-free">
                        {t('orders.free', { qty: fmtQty(free) })}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5"><input type="number" min="0" step={moneyStep()} className={CELL} aria-label={t('sales.unit_price')} value={line.unit_price} onChange={(e) => update(line._key, { unit_price: e.target.value })} /></td>
                  <td className="px-3 py-1.5"><input type="number" min="0" max="100" step="0.01" className={CELL} aria-label={t('sales.disc_pct')} value={line.discount_percent} onChange={(e) => update(line._key, { discount_percent: e.target.value })} /></td>
                  {showTax && (
                    <td className="px-3 py-1.5">
                      <select className={CELL} aria-label={t('sales.tax')} value={line.tax_rate} onChange={(e) => update(line._key, { tax_rate: e.target.value })}>
                        <option value="0">{t('sales.no_tax')}</option>
                        {taxRates.filter((r) => Number(r.rate) !== 0).map((r) => <option key={r.id} value={String(r.rate)}>{r.name} ({r.rate}%)</option>)}
                      </select>
                    </td>
                  )}
                  <td className="px-3 py-1.5 text-end font-mono text-ink-primary">{money(line.line_total)}</td>
                  <td className="px-2 py-1.5">
                    <button type="button" className="sb-doc-line-del" aria-label={t('invOcean.remove_line')} disabled={lines.length === 1}
                      onClick={() => onChange(lines.filter((l) => l._key !== line._key))}><X size={16} aria-hidden="true" /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="sb-doc-add-line">
        <button type="button" className="sb-row-link text-brand-600" data-testid="order-add-line" onClick={() => onChange([...lines, orderLine({ tax_rate: stdTaxRate })])}>
          <Plus size={16} aria-hidden="true" /> {t('sales.add_line')}
        </button>
      </div>
      <ProductQuickCreate open={!!quickCreate} initialQuery={quickCreate?.query ?? ''} onClose={() => setQuickCreate(null)}
        onCreated={(id, created) => { if (quickCreate) pickProduct(quickCreate.key, id, created); setQuickCreate(null); }} />
    </div>
  );
}
