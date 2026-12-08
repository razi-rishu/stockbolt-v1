/**
 * Final settlement (gratuity payout) — moved unchanged from the employee list
 * (Payroll P3a). Posts Dr 2360 / Cr bank through payroll.settleGratuity and
 * makes the employee inactive.
 *
 * phase171 (LOAN-01): when the employee still owes on loans or advances the
 * amount is shown and must be acknowledged before settling. Nothing is
 * recovered here — that needs a Document 3 rule (decision L1).
 *
 * phase179 (QC-3/QC-4): the amount is the gratuity owed on the settlement
 * date by the company rule (database gratuity_entitlement: minimum service,
 * unpaid leave not counted, cap). Paying a different amount, or settling a
 * second time, needs a reason, which is kept in the audit log.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import { Modal } from '@/ui/modal';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import type { BankAccountRow, EmployeeRow, GratuityDue } from '@/data/adapter';

export function FinalSettlementModal({ employee, onClose, onDone }: {
  employee: EmployeeRow; onClose: () => void; onDone: () => void;
}) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const qc = useQueryClient();
  const { data: banks = [] } = useQuery<BankAccountRow[]>({
    queryKey: ['bank_accounts', company_id],
    queryFn: () => getAdapter().bankAccounts.list(company_id!),
    enabled: !!company_id,
  });
  const [amount, setAmount] = useState('');
  const [bankId, setBankId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const dueQ = useQuery<GratuityDue>({
    queryKey: ['gratuity-due', employee.id, date],
    queryFn: () => getAdapter().payroll.gratuityDue(employee.id, date),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
  });
  const due = dueQ.data;
  // The amount follows the due for the chosen date until HR types over it.
  const [typed, setTyped] = useState(false);
  useEffect(() => { if (due && !typed) setAmount(String(due.amount)); }, [due, typed]);
  const differs = !!due && Math.abs((parseFloat(amount) || 0) - due.amount) > 0.005;
  const needsReason = differs || (!!due && due.settled > 0);
  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [error, setError] = useState<string | null>(null);
  const [loanAck, setLoanAck] = useState(false);
  const bank = bankId || banks[0]?.id || '';
  const { data: owed = 0 } = useQuery<number>({
    queryKey: ['loan-balance', employee.id],
    queryFn: () => getAdapter().payroll.loanBalance(employee.id),
  });
  const needsAck = owed > 0;

  const settle = useMutation({
    mutationFn: () => getAdapter().payroll.settleGratuity(employee.id, parseFloat(amount) || 0, bank, { date, deactivate: true, loan_ack: loanAck, reason: needsReason ? reason.trim() : null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] });
      qc.invalidateQueries({ queryKey: ['gratuity-estimates'] });
      qc.invalidateQueries({ queryKey: ['employee'] });
      onDone();
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <Modal open onClose={onClose} title={t('payOcean.settle_title_for', { name: employee.name })}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-4">
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <p className="sb-info-note" style={{ fontSize: 13 }}>
          {t('payOcean.settle_body')} <strong><bdi dir="ltr">Dr 2360 / Cr {t('payOcean.bank')}</bdi></strong>.
        </p>
        {due && (
          <dl className="sb-settle-due" data-testid="settle-due">
            <div><dt>{t('payQc.service')}</dt><dd><bdi dir="ltr">{t('payQc.years', { n: (Math.floor(due.years * 10) / 10).toFixed(1) })}</bdi>
              {due.unpaid_days > 0 && <small> · {t('payQc.unpaid_excluded', { count: due.unpaid_days })}</small>}</dd></div>
            <div><dt>{t('payQc.rule')}</dt><dd>{t(`payQc.rule_${due.rule}`)}{due.min_years != null && <small> · {t('payQc.min_years', { count: due.min_years })}</small>}</dd></div>
            <div><dt>{t('payQc.due')}</dt><dd><strong><bdi dir="ltr">{money(due.amount)}</bdi></strong>
              {!due.eligible && due.rule !== 'none' && <small> · {t('payQc.not_eligible')}</small>}</dd></div>
            <div><dt>{t('payQc.accrued')}</dt><dd><bdi dir="ltr">{money(due.accrued)}</bdi></dd></div>
          </dl>
        )}
        {due && due.settled > 0 && <p className="sb-alert sb-alert-warn" role="alert">{t('payQc.already_settled', { amount: money(due.settled) })}</p>}
        {needsAck && (
          <div className="sb-alert sb-alert-warn" role="alert">
            <p style={{ margin: 0 }}>
              {t('payH3.settle_loan_owed', { amount: owed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}
            </p>
            <label className="flex items-start gap-2" style={{ marginTop: 8, fontSize: 13 }}>
              <input type="checkbox" checked={loanAck} onChange={(e) => setLoanAck(e.target.checked)} />
              <span>{t('payH3.settle_loan_ack')}</span>
            </label>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('payOcean.f_gratuity_amount')} dir="ltr" type="number" min="0" step="0.01" value={amount} onChange={(e) => { setTyped(true); setAmount(e.target.value); }} />
          <Input label={t('payOcean.f_settle_date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {needsReason && (
            <div className="sm:col-span-2">
              <Input label={t('payQc.reason')} required value={reason} onChange={(e) => setReason(e.target.value)}
                hint={differs ? t('payQc.reason_hint', { amount: money(due!.amount) }) : undefined} data-testid="settle-reason" />
            </div>
          )}
          <div className="sm:col-span-2">
            <Select label={t('payOcean.f_pay_from')} value={bank} onChange={(e) => setBankId(e.target.value)}
              options={[{ value: '', label: t('payOcean.select_bank') }, ...banks.map((b) => ({ value: b.id, label: b.name }))]} />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={settle.isPending}>{t('common.cancel')}</Button>
          <Button onClick={() => settle.mutate()} disabled={settle.isPending || !due || !bank || !(parseFloat(amount) > 0) || (needsAck && !loanAck) || (needsReason && !reason.trim())}>
            {settle.isPending ? t('payOcean.posting') : t('payOcean.pay_and_leave')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
