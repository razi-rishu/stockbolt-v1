/**
 * "How it works" (2026-12-18): a short guide on accounting-heavy sections for
 * people who are not accountants — what the section is for, the steps, and
 * what it does to the books. Closed until asked for.
 *
 * Only sections where the accounting is not obvious get one; plain lists
 * (contacts, products, settings) do not. Text lives in i18n `howTo.<topic>`:
 * title, what, step1…step5, books, tip (tip optional).
 */
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChevronUp, HelpCircle } from 'lucide-react';

/** Sections with a guide, by their list address. */
export const HOW_TO_BY_PATH: Record<string, string> = {
  '/sales/invoices': 'invoices',
  '/sales/payments': 'receipts',
  '/sales/credit-notes': 'credit_notes',
  '/purchasing/grns': 'grns',
  '/purchasing/bills': 'bills',
  '/purchasing/payments': 'supplier_payments',
  '/purchasing/debit-notes': 'debit_notes',
  '/purchasing/expenses': 'expenses',
  '/accounting/journal-entries': 'journals',
  '/accounting/chart-of-accounts': 'chart_of_accounts',
  '/accounting/fixed-assets': 'fixed_assets',
  '/accounting/amortization': 'amortization',
  '/accounting/tax-return': 'tax_return',
  '/accounting/year-end-close': 'year_end_close',
  '/accounting/period-lock': 'period_lock',
  '/banking/transfers': 'bank_transfers',
  '/banking/reconciliation': 'reconciliation',
  '/banking/pdc-received': 'pdc_received',
  '/banking/pdc-issued': 'pdc_issued',
  '/inventory/adjustments': 'adjustments',
  '/inventory/transfers': 'stock_transfers',
  '/settings/opening-balances': 'opening_balances',
};

const STEPS = ['step1', 'step2', 'step3', 'step4', 'step5'] as const;

export function useHowTo(): { topic: string | undefined; open: boolean; toggle: () => void } {
  const { pathname } = useLocation();
  const topic = HOW_TO_BY_PATH[pathname.replace(/\/+$/, '')];
  const [openFor, setOpenFor] = useState<string | null>(null);
  return { topic, open: !!topic && openFor === topic, toggle: () => setOpenFor((o) => (o === topic ? null : topic ?? null)) };
}

export function HowItWorksButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="sb-howto-btn" aria-expanded={open} onClick={onToggle}>
      {open ? <ChevronUp size={15} aria-hidden="true" /> : <HelpCircle size={15} aria-hidden="true" />}
      {t('howTo.button')}
    </button>
  );
}

export function HowItWorksPanel({ topic }: { topic: string }) {
  const { t, i18n } = useTranslation();
  const k = (s: string) => `howTo.${topic}.${s}`;
  const steps = STEPS.filter((s) => i18n.exists(k(s)));
  return (
    <section className="sb-howto" aria-label={t(k('title'))}>
      <h2 className="sb-howto-title"><BookOpen size={16} aria-hidden="true" /> {t(k('title'))}</h2>
      <p className="sb-howto-what">{t(k('what'))}</p>
      {steps.length > 0 && <ol className="sb-howto-steps">{steps.map((s) => <li key={s}>{t(k(s))}</li>)}</ol>}
      <div className="sb-howto-books">
        <strong>{t('howTo.in_your_books')}</strong> {t(k('books'))}
      </div>
      {i18n.exists(k('tip')) && <p className="sb-howto-tip"><strong>{t('howTo.tip')}</strong> {t(k('tip'))}</p>}
    </section>
  );
}
