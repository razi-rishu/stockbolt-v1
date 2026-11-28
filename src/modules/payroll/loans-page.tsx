/**
 * Loans and salary advances (/payroll/loans, HRMS H3.5): every loan in the
 * company, what each employee still owes, give / void / change instalment.
 */
import { useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { HandCoins } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { OceanPage } from '@/components/ocean-list';
import { ReportFigures, Num } from '@/components/ocean-report';
import { Button } from '@/ui/button';
import type { EmployeeLoanRow, EmployeeRow } from '@/data/adapter';
import { GiveLoanModal } from './loan-modals';
import { fmtMoney } from './loan-helpers';
import { LoansTable } from './loans-table';
import './employee-360/employee-360.css';

export default function LoansPage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('payroll.write');
  const [give, setGive] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const loans = useQuery<EmployeeLoanRow[]>({ queryKey: ['employee-loans', 'all'], queryFn: () => getAdapter().payroll.listLoans() });
  const emps = useQuery<EmployeeRow[]>({ queryKey: ['employees', company_id, true], queryFn: () => getAdapter().employees.list(company_id!, { includeInactive: true }), enabled: !!company_id });
  const names = useMemo(() => Object.fromEntries((emps.data ?? []).map((e) => [e.id, e.code ? `${e.name} · ${e.code}` : e.name])), [emps.data]);
  const people = useMemo(() => [...new Set((loans.data ?? []).filter((l) => l.status !== 'void').map((l) => l.employee_id))], [loans.data]);
  const bal = useQueries({ queries: people.map((id) => ({ queryKey: ['loan-balance', id], queryFn: () => getAdapter().payroll.loanBalance(id) })) });
  const owed: Record<string, number | undefined> = Object.fromEntries(people.map((id, i) => [id, bal[i]?.data]));
  const totalOwed = Object.values(owed).reduce<number>((s, v) => s + (v ?? 0), 0);
  const rows = (loans.data ?? []).filter((l) => showAll || (l.status === 'active' && owed[l.employee_id] !== 0));
  const owing = people.filter((id) => (owed[id] ?? 0) > 0).length;

  return (
    <OceanPage testid="loans-page" title={t('payH3.loans')} subtitle={t('payH3.loans_sub')}
      actions={canWrite ? <Button size="sm" onClick={() => setGive(true)} data-testid="loans-give"><HandCoins size={15} aria-hidden="true" /> {t('payH3.give_loan')}</Button> : undefined}>
      <div className="flex flex-col gap-4">
        <div className="sb-card sb-rpt-card">
          <ReportFigures figures={[
            { label: t('payH3.total_owed'), value: <Num>{fmtMoney(totalOwed)}</Num>, tone: totalOwed > 0 ? 'warn' : undefined },
            { label: t('payH3.people_owing'), value: <Num>{String(owing)}</Num> },
          ]} />
        </div>
        <section className="sb-card sb-e360-card">
          <label className="sb-e360-check" style={{ marginBottom: 8 }}>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /><span>{t('payH3.show_all_loans')}</span>
          </label>
          {rows.length === 0
            ? <p className="sb-e360-muted">{loans.isLoading ? t('common.loading') : t('payH3.no_open_loans')}</p>
            : <LoansTable loans={rows} names={names} owed={owed} canWrite={canWrite} showEmployee />}
          <p className="sb-e360-muted">{t('payH3.loans_hint')}</p>
        </section>
      </div>
      {give && <GiveLoanModal onClose={() => setGive(false)} />}
    </OceanPage>
  );
}
