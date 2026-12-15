import { useTranslation } from 'react-i18next';
import { ltr } from '@/components/ocean-report';
import { fmtMoney, moneyEpsilon } from '@/lib/money';

/**
 * ACC-03 — sales and purchases with no tax charged that nothing marks as
 * zero-rated or exempt. They are in no box of the return, so the amount is
 * said out loud instead of being left out quietly.
 */
export function UntaxedNote({ sales = 0, purchases = 0 }: { sales?: number; purchases?: number }) {
  const { t } = useTranslation();
  const has = (n: number) => Math.abs(n) > moneyEpsilon();
  if (!has(sales) && !has(purchases)) return null;
  return (
    <div className="sb-alert sb-alert-warn" role="note" data-testid="untaxed-note">
      <div>
        {has(sales) && <p style={{ margin: 0 }}>{t('rptOcean.untaxed_sales', { amount: ltr(fmtMoney(sales)) })}</p>}
        {has(purchases) && <p style={{ margin: 0 }}>{t('rptOcean.untaxed_purchases', { amount: ltr(fmtMoney(purchases)) })}</p>}
      </div>
    </div>
  );
}
