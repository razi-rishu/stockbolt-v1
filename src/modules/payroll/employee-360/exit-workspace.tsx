/**
 * EOS & clearance (phase223): everything about an employee leaving, on the
 * employee page. Warnings first, then the exit, the sign-offs and property,
 * loans and leave, and the settlement with the leaving documents.
 * Money parts are for payroll users only; HR users do the rest.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CalendarDays } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { EmployeeExit, EmployeeRow, ExitWorkspace as Workspace } from '@/data/adapter';
import { AssetsCard } from '../assets-card';
import { LoansCard } from './loans-card';
import { ExitDetailsCard } from './exit-window';
import { ExitItemsCard } from './exit-items';
import { ExitSettlement } from './exit-settlement';
import { ExitWarnings } from './exit-warnings';

export function ExitWorkspace({ exit, emp, country, service, canWrite, canPay, canPayWrite, onLeave }: {
  exit: EmployeeExit; emp: EmployeeRow; country: string; service: string; canWrite: boolean; canPay: boolean; canPayWrite: boolean; onLeave?: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  // Dates and the reason change the figures, so they are part of the key.
  const q = useQuery<Workspace>({ queryKey: ['exit-workspace', exit.id, exit.status, exit.last_working_day, exit.exit_type],
    queryFn: () => getAdapter().payroll.exitWorkspace(exit.id) });
  const refresh = () => { for (const k of ['exit-workspace', 'employee-exit', 'employee-exits', 'exit-sheet', 'employee', 'employees']) qc.invalidateQueries({ queryKey: [k] }); };
  const w = q.data;
  return (
    <div className="sb-e360-main" data-testid="exit-workspace">
      {q.error && <p className="sb-alert sb-alert-danger" role="alert">{(q.error as Error).message}</p>}
      {w && <ExitWarnings warnings={w.warnings} />}
      <ExitDetailsCard exit={exit} name={emp.name} country={country} joined={emp.joining_date} service={service} payBy={w?.pay_by ?? null}
        canWrite={canWrite} onChanged={refresh} />
      {w && <ExitItemsCard exitId={exit.id} group="clearance" items={w.items} canWrite={canWrite} onChanged={refresh} />}
      <AssetsCard employeeId={emp.id} active={emp.is_active} canWrite={canWrite} />
      <section className="sb-card sb-e360-card" data-testid="exit-leave">
        <p className="sb-e360-sec"><CalendarDays size={16} aria-hidden="true" /> {t('eosW.leave')}
          {onLeave && <button type="button" className="sb-e360-link" style={{ marginInlineStart: 'auto' }} onClick={onLeave}>{t('eosW.leave_open')}</button>}
        </p>
        {w && (
          <dl className="sb-settle-due">
            <div><dt>{exit.status === 'settled' ? t('exitH6.leave_paid') : t('exitH6.unused_leave')}</dt>
              <dd>{t('exitH6.days', { count: exit.status === 'settled' ? exit.settlement?.leave_days ?? 0 : w.leave_days })}</dd></div>
            <div><dt>{t('eosW.unpaid_days')}</dt><dd>{t('exitH6.days', { count: w.unpaid_days })}</dd></div>
          </dl>
        )}
        <p className="sb-e360-muted">{t('eosW.unpaid_hint')}</p>
      </section>
      {canPay && <LoansCard employeeId={emp.id} active={false} canWrite={false} />}
      {w && <ExitItemsCard exitId={exit.id} group="documents" items={w.items} canWrite={canWrite} onChanged={refresh} />}
      <section className="sb-card sb-e360-card sb-modal-form">
        {canPay ? <ExitSettlement exit={exit} warnings={w?.warnings ?? null} canSettle={canPayWrite} onSettled={refresh} />
                : <p className="sb-info-note" style={{ fontSize: 13 }}>{t('exitH6.payroll_only')}</p>}
      </section>
    </div>
  );
}
