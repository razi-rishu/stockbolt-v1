import { useTranslation } from 'react-i18next';
import type { SalesOrderState } from '@/data/adapter';

const TONE = { none: 'neutral', part: 'warn', full: 'success' } as const;
// Literal keys so the i18n key test can see every one.
const KEY = {
  delivered: { none: 'orders.delivered_none', part: 'orders.delivered_part', full: 'orders.delivered_full' },
  invoiced: { none: 'orders.invoiced_none', part: 'orders.invoiced_part', full: 'orders.invoiced_full' },
} as const;

/** "Partly delivered", "Fully invoiced": how far an order is. Worked out, never stored. */
export function OrderStateBadge({ kind, state }: { kind: 'delivered' | 'invoiced'; state: SalesOrderState | undefined }) {
  const { t } = useTranslation();
  const value = state?.[kind];
  if (!value || value === 'na') return <span className="text-ink-tertiary">—</span>;
  const tone = TONE[value];
  return (
    <span data-testid={`order-${kind}`} className="inline-flex whitespace-nowrap rounded-pill px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ background: `var(--st-${tone}-bg)`, color: `var(--st-${tone}-text)`, border: `1px solid var(--st-${tone}-border)` }}>
      {t(KEY[kind][value])}
    </span>
  );
}
