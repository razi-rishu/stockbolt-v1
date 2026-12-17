/**
 * Dashboard banner (2026-12-17): who the business is, three figures the cards
 * below do not show, and one suggested next step.
 *
 * - The line behind it is not decoration: it is the sales series of the chosen
 *   period, the same numbers as the Sales trend chart, with its best point marked.
 * - Net profit is income minus expense from get_dashboard_cards, the same
 *   figure as the "Net" on the Income vs expense card.
 * - Overdue comes from the ageing reports: past the due date, less the advances,
 *   credit notes and cheques already held, so it never exceeds what is owed.
 */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CalendarDays, Check, Coins, HandCoins, ReceiptText, TrendingDown } from 'lucide-react';
import { getAdapter } from '@/data';
import type { DashboardCards, OwnerDashboard } from '@/data/adapter';
import { ccy } from '@/lib/currency-display';
import { formatCurrency } from '@/lib/locale';
import { moneyEpsilon } from '@/lib/money';
import { useAuthStore } from '@/store/auth';

type Point = { date: string; sales: number };

/** From a million up the banner shows AED 9.8M; the full figure is the tooltip. */
function shortMoney(n: number, currency: string): string {
  return Math.abs(n) >= 1_000_000 ? `${ccy(currency)} ${(n / 1_000_000).toFixed(1)}M` : formatCurrency(n, currency);
}

/** The sales series as a smooth line in a 1000 × 100 box, and its highest point. */
export function salesWave(points: Point[]): { line: string; best: number; x: number; y: number } | null {
  const max = Math.max(0, ...points.map((p) => p.sales));
  if (points.length < 2 || max <= 0) return null;
  const at = points.map((p, i) => [(i / (points.length - 1)) * 1000, 94 - (Math.max(0, p.sales) / max) * 84] as const);
  const r = (n: number) => Math.round(n * 10) / 10;
  const line = at.map(([x, y], i) => {
    if (i === 0) return `M${r(x)},${r(y)}`;
    const [px, py] = at[i - 1]; const mid = r((px + x) / 2);
    return `C${mid},${r(py)} ${mid},${r(y)} ${r(x)},${r(y)}`;
  }).join(' ');
  const best = points.findIndex((p) => p.sales === max);
  return { line, best, x: at[best][0] / 10, y: at[best][1] };
}

/** What is late after credits, and how many customers or suppliers it concerns. */
export function overdueTotal(buckets: { overdue: number; net_due: number }[]): { amount: number; count: number } {
  const late = buckets.map((b) => Math.min(b.overdue, b.net_due)).filter((n) => n > moneyEpsilon());
  return { amount: late.reduce((s, n) => s + n, 0), count: late.length };
}

/** The one thing worth doing now: money in first, then money out, then stock. */
export function nextStep(overdueIn: number, overdueOut: number, lowStock: number): { key: string; to: string } {
  if (overdueIn > 0) return { key: 'next_collect', to: '/reports/ar-aging' };
  if (overdueOut > 0) return { key: 'next_pay', to: '/reports/ap-aging' };
  if (lowStock > 0) return { key: 'next_reorder', to: '/reports/reorder' };
  return { key: 'next_invoice', to: '/sales/invoices/new' };
}

function Fact({ to, icon, tone, label, amount, currency }: {
  to: string; icon: React.ReactNode; tone: number; label: string; amount: number | null; currency: string;
}) {
  return (
    <Link to={to} className="sb-band-fact" data-tone={tone}>
      {icon}
      <span>
        <bdi dir="ltr" className="sb-band-num" title={amount === null ? undefined : formatCurrency(amount, currency)}>
          {amount === null ? '—' : shortMoney(amount, currency)}
        </bdi>
        <span className="sb-band-label">{label}</span>
      </span>
    </Link>
  );
}

/** Share of income kept as profit, as a ring with the percentage inside. */
function ProfitRing({ share }: { share: number }) {
  return (
    <span className="sb-band-ring" aria-hidden="true">
      <svg viewBox="0 0 48 48">
        <circle cx="24" cy="24" r="21" pathLength={100} />
        <circle cx="24" cy="24" r="21" pathLength={100} strokeDasharray={`${Math.min(100, share)} 100`} />
      </svg>
      <bdi dir="ltr">{Math.round(share)}%</bdi>
    </span>
  );
}

export function BusinessBanner({ name, logoUrl, initials, currency, fyText, period, cards, trend, trendMode, lowStock }: {
  name: string; logoUrl?: string | null; initials: string; currency: string; fyText: string; period: string;
  cards?: DashboardCards; trend: Point[]; trendMode: OwnerDashboard['trend_selected_mode']; lowStock: number;
}) {
  const { t, i18n } = useTranslation();
  const company_id = useAuthStore((s) => s.company_id);
  // Same keys as the two reports, so opening them from here is instant.
  const asOf = new Date().toISOString().slice(0, 10);
  const { data: ar } = useQuery({
    queryKey: ['ar_aging', company_id, asOf],
    queryFn: () => getAdapter().reports.getARAgingReport(company_id!, asOf),
    enabled: !!company_id,
  });
  const { data: ap } = useQuery({
    queryKey: ['ap_aging', company_id, asOf],
    queryFn: () => getAdapter().reports.getAPAgingReport(company_id!, asOf),
    enabled: !!company_id,
  });
  const overdue = { invoices: ar && overdueTotal(ar.buckets), bills: ap && overdueTotal(ap.buckets) };

  const loc = i18n.language === 'ar' ? 'ar' : 'en-GB';
  const today = new Date().toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const income = cards?.monthly_pl.reduce((s, r) => s + r.income, 0) ?? 0;
  const net = cards ? income - cards.monthly_pl.reduce((s, r) => s + r.expense, 0) : null;
  const loss = net !== null && net < -moneyEpsilon();
  const profitPeriod = cards?.period_explicit ? period : t('dashboardOcean.last_12');

  const wave = salesWave(trend);
  const byMonth = trendMode === 'year' || trendMode === 'range';
  const best = wave ? trend[wave.best] : null;
  const bestDay = best && new Date(`${best.date.slice(0, 10)}T00:00:00`)
    .toLocaleDateString(loc, byMonth ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });

  const next = nextStep(overdue.invoices?.amount ?? 0, overdue.bills?.amount ?? 0, lowStock);
  const overdueFact = (side: 'invoices' | 'bills', icon: React.ReactNode, tone: number) => {
    const o = overdue[side];
    const clear = o?.count === 0;
    return (
      <Fact
        to={side === 'invoices' ? '/reports/ar-aging' : '/reports/ap-aging'}
        icon={<span className="sb-band-ico" aria-hidden="true">{clear ? <Check size={22} /> : icon}</span>}
        tone={clear ? 6 : tone}
        amount={o?.amount ?? null}
        currency={currency}
        label={t(`dashboardOcean.overdue_${side}`) + (o?.count ? ` (${o.count})` : '')}
      />
    );
  };

  return (
    <section className={`sb-dash-hero ${wave ? 'has-wave' : ''}`} aria-label={name || 'StockBolt'}>
      {wave && (
        <div className="sb-band-wave" dir="ltr" aria-hidden="true">
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
            <defs>
              <linearGradient id="sbBandWave" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--ch-1)" stopOpacity={0.34} />
                <stop offset="100%" stopColor="var(--ch-1)" stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <path d={`${wave.line} V100 H0 Z`} fill="url(#sbBandWave)" />
            <path d={wave.line} fill="none" stroke="var(--ch-1)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
          <i className="sb-band-dot" style={{ left: `clamp(10px, ${wave.x}%, 100% - 10px)`, top: `${wave.y}%` }} />
        </div>
      )}
      <div className="sb-band-row">
        <div className="sb-dash-hero-id">
          <span className="sb-dash-logo">
            {logoUrl ? <img src={logoUrl} alt={name || t('dashboardOcean.logo_alt')} /> : <span aria-hidden="true">{initials}</span>}
          </span>
          <span style={{ minWidth: 0 }}>
            <h1 className="sb-dash-company">{name || 'StockBolt'}</h1>
            <span className="sb-dash-meta">
              <CalendarDays size={14} aria-hidden="true" /> {today}
              <span className="sb-band-fy"><span aria-hidden="true">·</span> {t('dashboardOcean.fy')} <bdi>{fyText}</bdi></span>
            </span>
            {best && (
              <span className="sb-dash-meta">
                <i className="sb-band-dot" aria-hidden="true" />
                {t(byMonth ? 'dashboardOcean.best_month' : 'dashboardOcean.best_day')} <bdi>{bestDay}</bdi>
                <span aria-hidden="true">·</span> <bdi dir="ltr">{shortMoney(best.sales, currency)}</bdi>
              </span>
            )}
          </span>
        </div>
        <div className="sb-band-facts">
          <Fact
            to="/reports/profit-loss"
            icon={net !== null && !loss && income > 0
              ? <ProfitRing share={(net / income) * 100} />
              : <span className="sb-band-ico" aria-hidden="true">{loss ? <TrendingDown size={22} /> : <Coins size={22} />}</span>}
            tone={loss ? 8 : 6}
            amount={net}
            currency={currency}
            label={`${t(loss ? 'dashboardOcean.net_loss' : 'dashboardOcean.net_profit')} · ${profitPeriod}`}
          />
          {overdueFact('invoices', <HandCoins size={22} />, 4)}
          {overdueFact('bills', <ReceiptText size={22} />, 5)}
        </div>
        <Link to={next.to} className="sb-band-cta">
          {t(`dashboardOcean.${next.key}`)} <ArrowRight size={16} className="sb-flip" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
