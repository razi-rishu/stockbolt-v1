/**
 * Table of loans and salary advances, used on the Loans page and the
 * employee profile. The amount owed is per employee (all their loans less
 * all recoveries in confirmed payroll), read from employee_loan_balance.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { EmployeeLoanRow } from '@/data/adapter';
import { InstalmentModal, VoidLoanModal } from './loan-modals';
import { fmtMoney } from './loan-helpers';

export function LoansTable({ loans, names, owed, canWrite, showEmployee }: {
  loans: EmployeeLoanRow[]; names?: Record<string, string>; owed: Record<string, number | undefined>;
  canWrite: boolean; showEmployee: boolean;
}) {
  const { t } = useTranslation();
  const [voiding, setVoiding] = useState<EmployeeLoanRow | null>(null);
  const [inst, setInst] = useState<EmployeeLoanRow | null>(null);
  const statusOf = (l: EmployeeLoanRow) => (l.status === 'active' && owed[l.employee_id] === 0 ? 'recovered' : l.status);
  return (
    <>
      <div className="sb-e360-table-wrap">
        <table className="sb-e360-table" data-testid="loans-table">
          <thead><tr>
            {showEmployee && <th>{t('payOcean.col_employee')}</th>}
            <th>{t('payH3.date_given')}</th><th>{t('payH3.loan_kind')}</th>
            <th className="is-num">{t('payH3.amount')}</th><th className="is-num">{t('payH3.monthly_instalment')}</th>
            <th>{t('emp360.col_status')}</th><th />
          </tr></thead>
          <tbody>
            {loans.map((l) => {
              const st = statusOf(l);
              return (
                <tr key={l.id} style={{ opacity: l.status === 'void' ? 0.55 : 1 }}>
                  {showEmployee && <td><Link className="sb-e360-link" to={`/payroll/employees/${l.employee_id}`}>{names?.[l.employee_id] ?? '—'}</Link></td>}
                  <td><bdi dir="ltr">{l.date}</bdi></td>
                  <td>{t(`payH3.lk_${l.kind}`)}</td>
                  <td className="is-num"><bdi dir="ltr">{fmtMoney(Number(l.amount))}</bdi></td>
                  <td className="is-num"><bdi dir="ltr">{fmtMoney(Number(l.monthly_installment))}</bdi></td>
                  <td><span className={`sb-pill ${st === 'active' ? 'sb-pill-warn' : st === 'void' ? 'sb-pill-muted' : 'sb-pill-good'}`}>{t(`payH3.ls_${st}`, { defaultValue: st })}</span></td>
                  <td style={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
                    {canWrite && st === 'active' && (
                      <>
                        <button type="button" className="sb-e360-link" onClick={() => setInst(l)}>{t('payH3.change_instalment')}</button>
                        <button type="button" className="sb-e360-link" style={{ marginInlineStart: 10 }} onClick={() => setVoiding(l)} data-testid="loan-void">{t('payH3.void_loan')}</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {voiding && <VoidLoanModal loan={voiding} onClose={() => setVoiding(null)} />}
      {inst && <InstalmentModal loan={inst} onClose={() => setInst(null)} />}
    </>
  );
}
