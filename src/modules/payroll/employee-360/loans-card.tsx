/**
 * Employee 360 — loans and salary advances of one employee: amount owed
 * (derived), each loan, give / void / change instalment (payroll.write).
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { HandCoins, Plus } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { EmployeeLoanRow } from '@/data/adapter';
import { GiveLoanModal } from '../loan-modals';
import { fmtMoney } from '../loan-helpers';
import { LoansTable } from '../loans-table';

export function LoansCard({ employeeId, active, canWrite }: { employeeId: string; active: boolean; canWrite: boolean }) {
  const { t } = useTranslation();
  const loans = useQuery<EmployeeLoanRow[]>({ queryKey: ['employee-loans', employeeId], queryFn: () => getAdapter().payroll.listLoans(employeeId) });
  const owed = useQuery<number>({ queryKey: ['loan-balance', employeeId], queryFn: () => getAdapter().payroll.loanBalance(employeeId) });
  const [give, setGive] = useState(false);
  const rows = loans.data ?? [];
  return (
    <section className="sb-card sb-e360-card" data-testid="e360-loans">
      <p className="sb-e360-sec"><HandCoins size={16} aria-hidden="true" /> {t('payH3.loans')}
        {canWrite && active && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={() => setGive(true)} data-testid="e360-loan-give">
          <Plus size={14} aria-hidden="true" /> {t('payH3.give_loan')}</button>}
      </p>
      {rows.length === 0 ? <p className="sb-e360-muted">{loans.isLoading ? t('common.loading') : t('payH3.no_loans')}</p> : (
        <>
          <p className="sb-e360-owed">{t('payH3.owed')}: <strong><bdi dir="ltr" data-testid="e360-loan-owed">{owed.data === undefined ? '…' : fmtMoney(owed.data)}</bdi></strong></p>
          <LoansTable loans={rows} owed={{ [employeeId]: owed.data }} canWrite={canWrite} showEmployee={false} />
        </>
      )}
      <p className="sb-e360-muted">{t('payH3.loans_hint')}</p>
      {give && <GiveLoanModal employeeId={employeeId} onClose={() => setGive(false)} />}
    </section>
  );
}
