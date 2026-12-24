/**
 * phase227 — the pieces of the Apply credit page: the three totals, the list
 * of credit to use, and the table of open invoices / bills with the
 * Full amount / Custom choice on each row.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Info, Wallet } from 'lucide-react';
import type { CreditSource } from '@/data/adapter';
import type { ApplyPlan, ApplyRowState } from '@/lib/apply-credit';
import { emptyRow } from '@/lib/apply-credit';
import { moneyStep } from '@/lib/money';

export interface OpenDoc {
  id: string;
  number: string;
  date: string;
  due_date: string | null;
  total: number;
  owed: number;
}

type Fmt = (n: number) => string;

function Amount({ ccy, value, tone }: { ccy: string; value: string; tone?: string }) {
  return <div className={`sb-stat-value ${tone ?? ''}`}><span className="sb-ccy">{ccy}</span><bdi dir="ltr">{value}</bdi></div>;
}

export function CreditTotals({ ccy, fmt, credit, plan, ledgerShort }: {
  ccy: string; fmt: Fmt; credit: number; plan: ApplyPlan; ledgerShort: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="sb-stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' }}>
      <div className="sb-card sb-stat">
        <Wallet size={24} className="sb-icon" aria-hidden="true" />
        <div style={{ minWidth: 0 }}>
          <div className="sb-stat-label">{t('applyCredit.credit_available')}</div>
          <Amount ccy={ccy} value={fmt(credit)} tone="sb-tone-good" />
          {ledgerShort && <div className="sb-stat-sub">{t('applyCredit.ledger_short')}</div>}
        </div>
      </div>
      <div className="sb-card sb-stat">
        <CheckCircle2 size={24} className="sb-icon" aria-hidden="true" />
        <div style={{ minWidth: 0 }}>
          <div className="sb-stat-label">{t('applyCredit.applying_now')}</div>
          <Amount ccy={ccy} value={fmt(plan.total)} tone={plan.overCredit ? 'sb-tone-danger' : undefined} />
        </div>
      </div>
      <div className="sb-card sb-stat">
        <Info size={24} className="sb-icon" aria-hidden="true" />
        <div style={{ minWidth: 0 }}>
          <div className="sb-stat-label">{t('applyCredit.left_after')}</div>
          <Amount ccy={ccy} value={fmt(Math.max(plan.creditLeft, 0))} />
          {plan.overCredit && <div className="sb-stat-sub sb-tone-danger">{t('applyCredit.over_credit')}</div>}
        </div>
      </div>
    </div>
  );
}

export function CreditSourcesCard({ sources, picked, onToggle, fmt, base }: {
  sources: CreditSource[]; picked: Set<string>; onToggle: (id: string) => void; fmt: Fmt; base: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="sb-card sb-doc-card">
      <h2 className="sb-doc-card-title">{t('applyCredit.sources_title')}</h2>
      <p className="sb-form-hint" style={{ margin: '0 0 8px' }}>{t('applyCredit.sources_hint')}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="w-10 px-3 py-2" aria-label={t('applyCredit.use')} />
              <th className="px-3 py-2 text-start font-medium">{t('applyCredit.c_payment')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('applyCredit.c_left')}</th>
            </tr>
          </thead>
          <tbody>
            {sources.map(s => (
              <tr key={s.id} className="border-b border-border-subtle last:border-0">
                <td className="px-3 py-2">
                  <input type="checkbox" checked={picked.has(s.id)} onChange={() => onToggle(s.id)}
                    aria-label={t('applyCredit.use_payment', { number: s.payment_number })} />
                </td>
                <td className="px-3 py-2 font-mono text-xs text-ink-primary">
                  <Link to={`${base}/${s.id}`} className="hover:underline"><bdi dir="ltr">{s.payment_number}</bdi></Link>
                  <div className="font-sans text-xs text-ink-tertiary"><bdi dir="ltr">{s.date}</bdi> · {t('applyCredit.of_total', { amount: fmt(s.amount) })}</div>
                </td>
                <td className="px-3 py-2 text-end font-mono text-ink-primary"><bdi dir="ltr">{fmt(s.money_left)}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RowNote({ result, fmt, owed }: { result: ApplyPlan['rows'][string] | undefined; fmt: Fmt; owed: number }) {
  const { t } = useTranslation();
  if (!result) return null;
  if (result.problem === 'over_owed') return <span className="sb-tone-danger">{t('applyCredit.row_over_owed', { amount: fmt(owed) })}</span>;
  if (result.problem === 'not_positive') return <span className="sb-tone-danger">{t('applyCredit.row_enter_amount')}</span>;
  if (result.problem === 'no_credit_left') return <span className="sb-tone-warn">{t('applyCredit.row_no_credit')}</span>;
  if (result.partial) return <span>{t('applyCredit.row_part', { left: fmt(owed - result.amount) })}</span>;
  return <span className="sb-tone-good">{t('applyCredit.row_paid')}</span>;
}

export function DocsTable({ side, docs, state, plan, fmt, today, onChange }: {
  side: 'customer' | 'vendor'; docs: OpenDoc[]; state: Record<string, ApplyRowState>; plan: ApplyPlan;
  fmt: Fmt; today: string; onChange: (id: string, next: ApplyRowState) => void;
}) {
  const { t } = useTranslation();
  const docWord = side === 'vendor' ? t('applyCredit.c_bill') : t('applyCredit.c_invoice');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="w-10 px-3 py-2" aria-label={t('applyCredit.use')} />
            <th className="px-3 py-2 text-start font-medium">{docWord}</th>
            <th className="px-3 py-2 text-start font-medium">{t('applyCredit.c_due')}</th>
            <th className="px-3 py-2 text-end font-medium">{t('applyCredit.c_owed')}</th>
            <th className="px-3 py-2 text-start font-medium">{t('applyCredit.c_how')}</th>
            <th className="px-3 py-2 text-end font-medium">{t('applyCredit.c_apply')}</th>
          </tr>
        </thead>
        <tbody>
          {docs.map(d => {
            const s = state[d.id] ?? emptyRow();
            const r = plan.rows[d.id];
            const overdue = !!d.due_date && d.due_date < today;
            const set = (patch: Partial<ApplyRowState>) => onChange(d.id, { ...s, ...patch });
            return (
              <tr key={d.id} className={`border-b border-border-subtle last:border-0 ${s.selected ? 'bg-surface-subtle' : ''}`}>
                <td className="px-3 py-2 align-top">
                  <input type="checkbox" checked={s.selected} onChange={e => set({ selected: e.target.checked })}
                    aria-label={t('applyCredit.choose_doc', { number: d.number })} />
                </td>
                <td className="px-3 py-2 align-top">
                  <div className="font-mono text-xs text-ink-primary"><bdi dir="ltr">{d.number}</bdi></div>
                  <div className="text-xs text-ink-tertiary"><bdi dir="ltr">{d.date}</bdi> · {t('applyCredit.of_total', { amount: fmt(d.total) })}</div>
                </td>
                <td className="px-3 py-2 align-top text-ink-secondary">
                  <bdi dir="ltr">{d.due_date ?? '—'}</bdi>
                  {overdue && <div className="text-xs sb-tone-danger">{t('applyCredit.overdue')}</div>}
                </td>
                <td className="px-3 py-2 align-top text-end font-mono text-ink-primary"><bdi dir="ltr">{fmt(d.owed)}</bdi></td>
                {/* colSpan: on phones (app) this cell takes the card's full width */}
                <td className="px-3 py-2 align-top" colSpan={1}>
                  <div className="sb-seg" role="radiogroup" aria-label={t('applyCredit.c_how')}>
                    {(['full', 'custom'] as const).map(m => (
                      <button key={m} type="button" role="radio" aria-checked={s.selected && s.mode === m}
                        className={s.selected && s.mode === m ? 'active' : undefined} style={{ whiteSpace: 'nowrap', fontSize: 14, fontWeight: 500 }}
                        onClick={() => set({ selected: true, mode: m })}>
                        {m === 'full' ? t('applyCredit.mode_full') : t('applyCredit.mode_custom')}
                      </button>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-2 align-top text-end" style={{ minWidth: 150 }}>
                  {s.selected && s.mode === 'custom' ? (
                    <input type="number" min="0" step={moneyStep()} dir="ltr" inputMode="decimal" autoFocus
                      value={s.custom} onChange={e => set({ custom: e.target.value })}
                      aria-label={t('applyCredit.custom_amount', { number: d.number })}
                      className="w-full rounded-pill border border-border-strong bg-surface-card px-3 py-1 text-end font-mono text-sm text-ink-primary" />
                  ) : (
                    <div className="font-mono text-ink-primary"><bdi dir="ltr">{s.selected ? fmt(r?.amount ?? 0) : '—'}</bdi></div>
                  )}
                  {s.selected && <div className="mt-1 text-xs text-ink-secondary"><RowNote result={r} fmt={fmt} owed={d.owed} /></div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
