/**
 * How a payroll line was worked out (phase167 builder): paid days, day-rate
 * rule, unpaid and partly-paid leave, salary components. Read-only; the
 * figures come from payroll_run_items.calc and payroll_line_components.
 * A line HR typed by hand (or from before the builder) has no calc.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Num } from '@/components/ocean-report';
import type { PayrollLineCalc, PayrollLineComponent } from '@/data/adapter';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const days = (n: number) => (Math.round(n * 100) / 100).toString();

export function LineBreakdown({ calc, components, payslipTo }: { calc: PayrollLineCalc | null | undefined; components: PayrollLineComponent[]; payslipTo: string }) {
  const { t } = useTranslation();
  const slip = <Link to={payslipTo} className="sb-pay-why-btn" data-testid="pay-line-payslip">{t('payH3.payslip')}</Link>;
  if (!calc) return <p className="sb-pay-why-empty">{t('payH3.no_calc')} {slip}</p>;
  const rows: Array<[string, React.ReactNode]> = [
    [t('payH3.paid_days'), calc.full_month
      ? t('payH3.full_month')
      : <bdi dir="ltr">{calc.paid_from} → {calc.paid_to}</bdi>],
    [t('payH3.day_rule'), t(`payH3.basis_${calc.basis}`)],
    [t('payH3.daily_rate'), <Num key="d">{fmt(calc.daily_rate)}</Num>],
  ];
  if (calc.unpaid_days > 0) rows.push([t('payH3.unpaid_leave'), <span key="u">{t('payH3.n_days', { n: days(calc.unpaid_days) })} · <Num>{fmt(calc.unpaid_amount)}</Num></span>]);
  if (calc.partly_paid_amount > 0) rows.push([t('payH3.partly_paid'), <span key="p">{t('payH3.n_days', { n: days(calc.partly_paid_days) })} · <Num>{fmt(calc.partly_paid_amount)}</Num></span>]);
  // phase179 (QC-1): leave salary already paid in advance for leave in these days.
  if (Number(calc.leave_salary_amount ?? 0) > 0) rows.push([t('payQc.ls_advance'), <span key="ls">{t('payH3.n_days', { n: days(Number(calc.leave_salary_days ?? 0)) })} · <Num>{fmt(Number(calc.leave_salary_amount))}</Num></span>]);
  return (
    <div className="sb-pay-why" data-testid="pay-line-why">
      <dl>
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {calc.leave.length > 0 && (
        <p className="sb-pay-why-note">{t('payH3.leave_used')}: {calc.leave.map((l) => l.type).filter((x, i, a) => a.indexOf(x) === i).join(', ')}</p>
      )}
      {components.length > 0 && (
        <ul className="sb-pay-why-comps">
          {components.map((c) => (
            <li key={c.id}><span>{c.name}</span><span className={c.kind === 'deduction' ? 'is-down' : undefined}>{c.kind === 'deduction' ? '−' : '+'}<Num>{fmt(Number(c.amount))}</Num></span></li>
          ))}
        </ul>
      )}
      <p className="sb-pay-why-note">{t('payH3.where_shown')} {slip}</p>
    </div>
  );
}
