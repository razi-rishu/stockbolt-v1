/**
 * Loans and salary advances (Doc 3 P5, phase168): give, void, change the
 * monthly instalment. Giving posts Dr 1450 Employee Advances / Cr the bank or
 * cash account; payroll recovers the instalment (P1, Cr 1450). The amount
 * owed is derived from postings, never stored.
 */
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ban, HandCoins } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Modal } from '@/ui/modal';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { BankAccountRow, EmployeeLoanRow, EmployeeRow } from '@/data/adapter';
import { fmtMoney, useLoanRefresh } from './loan-helpers';


import { moneyStep } from '@/lib/money';
export function GiveLoanModal({ employeeId, onClose }: { employeeId?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const refresh = useLoanRefresh();
  const emps = useQuery<EmployeeRow[]>({ queryKey: ['employees', company_id, false], queryFn: () => getAdapter().employees.list(company_id!), enabled: !!company_id && !employeeId });
  const banks = useQuery<BankAccountRow[]>({ queryKey: ['bank_accounts', company_id], queryFn: () => getAdapter().bankAccounts.list(company_id!), enabled: !!company_id });
  const [f, setF] = useState({ employee_id: employeeId ?? '', kind: 'loan' as 'loan' | 'advance', amount: '', installment: '',
    date: new Date().toISOString().slice(0, 10), bank_account_id: '', note: '' });
  const [err, setErr] = useState<string | null>(null);
  const amount = Number(f.amount) || 0, inst = Number(f.installment) || 0;
  const months = inst > 0 ? Math.ceil(amount / inst) : 0;
  const bank = f.bank_account_id || banks.data?.[0]?.id || '';
  const give = useMutation({
    mutationFn: () => getAdapter().payroll.giveLoan({ employee_id: f.employee_id, kind: f.kind, amount, installment: inst, date: f.date,
      bank_account_id: bank, note: f.note.trim() || null }),
    onSuccess: async () => { await refresh(); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  const ok = !!f.employee_id && amount > 0 && inst >= 0 && inst <= amount && !!bank && !!f.date;
  return (
    <Modal open onClose={onClose} title={t('payH3.give_loan')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        {!employeeId && (
          <Select label={t('payOcean.col_employee')} value={f.employee_id} onChange={(e) => setF({ ...f, employee_id: e.target.value })} data-testid="loan-emp"
            options={[{ value: '', label: t('payH3.pick_employee') }, ...(emps.data ?? []).filter((e) => e.is_active).map((e) => ({ value: e.id, label: e.code ? `${e.name} · ${e.code}` : e.name }))]} />
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('payH3.loan_kind')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'loan' | 'advance' })}
            options={[{ value: 'loan', label: t('payH3.lk_loan') }, { value: 'advance', label: t('payH3.lk_advance') }]} />
          <Input label={t('payH3.date_given')} type="date" dir="ltr" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <Input label={t('payH3.amount')} type="number" min="0" step={moneyStep()} dir="ltr" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} data-testid="loan-amount" />
          <Input label={t('payH3.monthly_instalment')} type="number" min="0" step={moneyStep()} dir="ltr" value={f.installment} onChange={(e) => setF({ ...f, installment: e.target.value })} data-testid="loan-inst" />
          <Select label={t('payH3.paid_from')} value={bank} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })}
            options={(banks.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
          <Input label={t('payH3.note')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
        <p className="sb-info-note" style={{ fontSize: 13 }}>
          {months > 0 ? t('payH3.loan_plan', { months, inst: fmtMoney(inst) }) : t('payH3.loan_no_plan')}{' '}
          {t('payH3.loan_posts')} <bdi dir="ltr"><strong>Dr 1450 / Cr {t('payOcean.bank')}</strong></bdi>
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={give.isPending}>{t('common.cancel')}</Button>
          <Button disabled={!ok || give.isPending} onClick={() => { setErr(null); give.mutate(); }} data-testid="loan-give-save">
            <HandCoins size={15} aria-hidden="true" /> {give.isPending ? t('payOcean.posting') : t('payH3.give_loan')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function VoidLoanModal({ loan, onClose }: { loan: EmployeeLoanRow; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useLoanRefresh();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const v = useMutation({
    mutationFn: () => getAdapter().payroll.voidLoan(loan.id, reason.trim()),
    onSuccess: async () => { await refresh(); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Modal size="dialog" open onClose={onClose} title={t('payH3.void_loan')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <p className="sb-alert sb-alert-warn" style={{ fontWeight: 400 }}>{t('payH3.void_loan_body', { amount: fmtMoney(Number(loan.amount)), date: loan.date })}</p>
        <Input label={t('staff.void_reason')} required value={reason} onChange={(e) => setReason(e.target.value)} data-testid="loan-void-reason" />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={v.isPending}>{t('common.cancel')}</Button>
          <Button variant="danger" disabled={!reason.trim() || v.isPending} onClick={() => { setErr(null); v.mutate(); }} data-testid="loan-void-go">
            <Ban size={15} aria-hidden="true" /> {t('payH3.void_loan')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function InstalmentModal({ loan, onClose }: { loan: EmployeeLoanRow; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useLoanRefresh();
  const [inst, setInst] = useState(String(loan.monthly_installment));
  const [err, setErr] = useState<string | null>(null);
  const n = Number(inst);
  const s = useMutation({
    mutationFn: () => getAdapter().payroll.setLoanInstallment(loan.id, n),
    onSuccess: async () => { await refresh(); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Modal open onClose={onClose} title={t('payH3.change_instalment')}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <Input label={t('payH3.monthly_instalment')} type="number" min="0" step={moneyStep()} dir="ltr" value={inst} onChange={(e) => setInst(e.target.value)} />
        <p className="sb-e360-muted" style={{ margin: 0 }}>{t('payH3.instalment_hint')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button disabled={!(n >= 0 && n <= Number(loan.amount)) || s.isPending} onClick={() => { setErr(null); s.mutate(); }}>{t('common.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
