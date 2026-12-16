/** What still needs attention before (or after) a settlement (phase223, from _exit_warnings). */
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import type { ExitWarning } from '@/data/adapter';
import { fmtMoney } from '../loan-helpers';

export function warningText(t: TFunction, w: ExitWarning): string {
  return t(`eosW.w_${w.code}`, { count: w.count ?? 0, amount: fmtMoney(Number(w.amount ?? 0)), deducted: fmtMoney(Number(w.deducted ?? 0)), names: w.names ?? '', date: w.date ?? '' });
}

export function ExitWarnings({ warnings, title }: { warnings: ExitWarning[]; title?: string }) {
  const { t } = useTranslation();
  if (!warnings.length) return <p className="sb-alert sb-alert-good flex items-center gap-2" data-testid="exit-no-warnings"><CircleCheck size={16} aria-hidden="true" /> {t('eosW.all_clear')}</p>;
  return (
    <section className="sb-eosw-warn" data-testid="exit-warnings">
      <p>{title ?? t('eosW.attention')}</p>
      <ul>
        {warnings.map((w) => (
          <li key={w.code} data-code={w.code} className={w.block ? 'is-block' : undefined}>
            {w.block ? <CircleAlert size={15} aria-hidden="true" /> : <TriangleAlert size={15} aria-hidden="true" />}
            <span>{warningText(t, w)}{w.block && <strong> {t('eosW.must_fix')}</strong>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
