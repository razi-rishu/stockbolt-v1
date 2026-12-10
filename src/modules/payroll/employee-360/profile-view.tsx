/**
 * Employee 360 — the read-only sections behind the top buttons of the
 * employee page (Details and Payroll). Nothing here can change the record;
 * editing needs the Edit button. Empty fields are listed once under each card
 * instead of a column of dashes (2026-12).
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Banknote, Building2, IdCard as IdIcon, Phone, ShieldCheck, StickyNote, Wallet } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { EmployeePayLine, EmployeeRow } from '@/data/adapter';
import { personLabel } from '../../settings/team/team-lists';
import { packageOf, type Draft } from './draft';
import { roleNameOf, type EmployeeRefs } from './refs';
import { SalaryCard } from './salary-card';
import { LoansCard } from './loans-card';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const mask = (v: string) => (v.length > 4 ? `•••• ${v.slice(-4)}` : v);

/** One payroll line's gross, deductions (incl. loan repayment) and net. */
export function lineTotals(l: EmployeePayLine) {
  const gross = l.basic_salary + l.housing_allowance + l.transport_allowance + l.other_allowance + l.overtime + l.bonus;
  const ded = l.deductions + l.loan_repayment + (l.social_employee ?? 0);  // phase182
  return { gross, ded, net: gross - ded };
}

export function usePayLines(employeeId: string, enabled: boolean) {
  return useQuery<EmployeePayLine[]>({
    queryKey: ['employee-pay', employeeId],
    queryFn: () => getAdapter().employees.payrollHistory(employeeId),
    enabled,
  });
}

interface F { label: string; value: React.ReactNode; ltr?: boolean }
const filled = (v: React.ReactNode) => !(v === '' || v === null || v === undefined);

/** A details card: filled fields in a grid, the empty ones named once below. */
function DetailsCard({ icon, title, fields, testid }: { icon: React.ReactNode; title: string; fields: F[]; testid?: string }) {
  const { t } = useTranslation();
  const have = fields.filter((f) => filled(f.value));
  const missing = fields.filter((f) => !filled(f.value));
  return (
    <section className="sb-card sb-e360-card" data-testid={testid}>
      <p className="sb-e360-sec">{icon} {title}
        {missing.length > 0 && <span className="sb-pill sb-pill-muted">{t('emp360.filled_of', { filled: have.length, total: fields.length })}</span>}
      </p>
      {have.length > 0 && (
        <dl className="sb-e360-dl">
          {have.map((f) => (
            <div key={f.label} className="sb-e360-field">
              <dt>{f.label}</dt>
              <dd>{f.ltr ? <bdi dir="ltr">{f.value}</bdi> : f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {missing.length > 0 && (
        <p className="sb-e360-muted">{t('emp360.missing_list', { list: missing.map((f) => f.label).join(', ') })}</p>
      )}
    </section>
  );
}

export function DetailsSection({ draft, emp, refs, service, canManage }: {
  draft: Draft; emp: EmployeeRow; refs: EmployeeRefs; service: string; canManage: boolean;
}) {
  const { t } = useTranslation();
  const branch = refs.branches.find((b) => b.id === draft.branch_id)?.name;
  const wh = refs.warehouses.find((w) => w.id === draft.warehouse_id)?.name;
  const mgr = refs.team.find((m) => m.employee_id === draft.reports_to_id);
  const isTop = refs.team.find((m) => m.employee_id === emp.id)?.reports_to_id === null;
  const login = draft.user_id ? (refs.users.find((u) => u.id === draft.user_id)?.email ?? t('emp360.login_linked')) : t('teamOcean.no_login');

  return (
    <div className="sb-e360-main" data-testid="e360-profile">
      <DetailsCard icon={<IdIcon size={16} aria-hidden="true" />} title={t('emp360.sec_personal')} fields={[
        { label: t('payOcean.f_name'), value: draft.name },
        ...(draft.name_ar ? [{ label: t('payOcean.f_name_ar'), value: <span dir="rtl">{draft.name_ar}</span> }] : []),
        { label: t('payOcean.f_code'), value: draft.code, ltr: true },
        { label: t('emp360.f_nationality'), value: draft.nationality },
        { label: t('emp360.f_dob'), value: draft.date_of_birth, ltr: true },
        { label: t('emp360.f_gender'), value: draft.gender ? t(`emp360.g_${draft.gender}`) : '' },
        { label: t('emp360.f_marital'), value: draft.marital_status ? t(`emp360.ms_${draft.marital_status}`) : '' },
      ]} />

      <DetailsCard icon={<Phone size={16} aria-hidden="true" />} title={t('emp360.sec_contact')} fields={[
        { label: t('payOcean.f_phone'), value: draft.phone, ltr: true },
        { label: t('payOcean.f_email'), value: draft.email, ltr: true },
        { label: t('emp360.f_emergency_name'), value: draft.emergency_contact_name },
        { label: t('emp360.f_emergency_phone'), value: draft.emergency_contact_phone, ltr: true },
        { label: t('emp360.f_address'), value: draft.address },
      ]} />

      <DetailsCard icon={<Building2 size={16} aria-hidden="true" />} title={t('emp360.sec_employment')} fields={[
        ...(refs.branches.length > 0 ? [{ label: t('emp360.f_branch'), value: branch }] : []),
        { label: t('emp360.f_warehouse'), value: wh },
        { label: t('staff.f_department'), value: draft.department },
        { label: t('payOcean.col_designation'), value: draft.designation },
        { label: t('teamOcean.reports_to'), value: isTop ? t('teamOcean.top') : mgr ? personLabel(mgr) : '' },
        { label: t('emp360.f_employment_type'), value: draft.employment_type ? t(`emp360.et_${draft.employment_type}`) : '' },
        { label: t('payOcean.f_joining'), value: draft.joining_date, ltr: true },
        { label: t('payOcean.col_service'), value: service === '—' ? '' : service },
        { label: t('emp360.f_status'), value: draft.is_active ? t('common.active') : t('payOcean.inactive') },
        { label: t('emp360.f_probation_end'), value: draft.probation_end, ltr: true },
        { label: t('emp360.f_confirmation'), value: draft.confirmation_date, ltr: true },
        { label: t('emp360.f_contract_start'), value: draft.contract_start, ltr: true },
        { label: t('emp360.f_contract_end'), value: draft.contract_end, ltr: true },
      ]} />

      <DetailsCard icon={<ShieldCheck size={16} aria-hidden="true" />} title={t('emp360.sec_access')} fields={[
        { label: t('teamOcean.login'), value: canManage || !draft.user_id ? login : t('emp360.login_linked') },
        { label: t('emp360.f_app_role'), value: roleNameOf(t, draft.user_id, refs) ?? '' },
        { label: t('staff.role_sales'), value: draft.is_sales ? t('emp360.commission', { pct: draft.commission_pct || '0' }) : t('emp360.off') },
        { label: t('staff.role_purchasing'), value: draft.is_purchaser ? t('emp360.on') : t('emp360.off') },
        { label: t('teamOcean.in_payroll'), value: draft.include_in_payroll ? t('emp360.on') : t('emp360.off') },
      ]} />

      {draft.notes.trim() && (
        <section className="sb-card sb-e360-card">
          <p className="sb-e360-sec"><StickyNote size={16} aria-hidden="true" /> {t('emp360.f_notes')}</p>
          <p className="sb-e360-notes-view">{draft.notes}</p>
        </section>
      )}
    </div>
  );
}

/** phase169 — pay, salary history, loans and payroll history: payroll users only. */
export function PayrollSection({ draft, emp, gcc, canWrite }: { draft: Draft; emp: EmployeeRow; gcc: boolean; canWrite: boolean }) {
  const { t } = useTranslation();
  const payQ = usePayLines(emp.id, true);
  return (
    <div className="sb-e360-main" data-testid="e360-section-payroll">
      <DetailsCard icon={<Banknote size={16} aria-hidden="true" />} title={t('emp360.sec_pay')} testid="e360-profile-pay" fields={[
        { label: t('payOcean.col_basic'), value: fmt(Number(draft.basic_salary) || 0), ltr: true },
        { label: t('payOcean.f_housing'), value: fmt(Number(draft.housing_allowance) || 0), ltr: true },
        { label: t('payOcean.f_transport'), value: fmt(Number(draft.transport_allowance) || 0), ltr: true },
        { label: t('payOcean.f_other'), value: fmt(Number(draft.other_allowance) || 0), ltr: true },
        { label: t('payOcean.package_month'), value: <strong>{fmt(packageOf(draft))}</strong>, ltr: true },
        { label: t('emp360.f_pay_method'), value: draft.pay_method ? t(`emp360.pm_${draft.pay_method}`) : '' },
        { label: t('payOcean.f_bank_name'), value: draft.bank_name },
        { label: t('payOcean.f_iban'), value: draft.iban ? mask(draft.iban) : '', ltr: true },
        ...(gcc ? [{ label: t('payOcean.f_mol_id'), value: draft.mol_id, ltr: true }] : []),
        ...(draft.social_schemes.length ? [{ label: t('socialIns.employee_schemes'), value: draft.social_schemes.join(', '), ltr: true }] : []),
      ]} />

      <section className="sb-card sb-e360-card" data-testid="e360-profile-payroll">
        <p className="sb-e360-sec"><Wallet size={16} aria-hidden="true" /> {t('emp360.sec_payroll_history')}</p>
        {(payQ.data ?? []).length === 0
          ? <p className="sb-e360-muted">{payQ.isLoading ? t('common.loading') : t('emp360.payroll_none')}</p>
          : (
            <div className="sb-e360-table-wrap">
              <table className="sb-e360-table">
                <thead><tr>
                  <th>{t('emp360.col_period')}</th><th>{t('emp360.col_run')}</th>
                  <th className="is-num">{t('payOcean.col_gross')}</th><th className="is-num">{t('payOcean.col_deductions')}</th>
                  <th className="is-num">{t('payOcean.col_net')}</th><th>{t('emp360.col_status')}</th>
                </tr></thead>
                <tbody>
                  {(payQ.data ?? []).map((l) => {
                    const { gross, ded, net } = lineTotals(l);
                    return (
                      <tr key={l.id}>
                        <td><bdi dir="ltr">{`${l.period_year}-${String(l.period_month).padStart(2, '0')}`}</bdi></td>
                        <td><Link to={`/payroll/runs/${l.run_id}`} className="sb-e360-link"><bdi dir="ltr">{l.run_number}</bdi></Link>{' · '}
                          <Link to={`/print/payslips/${l.run_id}?employee=${emp.id}`} className="sb-e360-link" data-testid="e360-payslip">{t('payH3.payslip')}</Link></td>
                        <td className="is-num"><bdi dir="ltr">{fmt(gross)}</bdi></td>
                        <td className="is-num"><bdi dir="ltr">{fmt(ded)}</bdi></td>
                        <td className="is-num"><bdi dir="ltr">{fmt(net)}</bdi></td>
                        <td><span className="sb-pill sb-pill-muted">{t(`emp360.run_${l.run_status}`, { defaultValue: l.run_status })}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      </section>

      <SalaryCard employeeId={emp.id} canWrite={canWrite} record={emp} />
      <LoansCard employeeId={emp.id} active={emp.is_active} canWrite={canWrite} />
    </div>
  );
}
