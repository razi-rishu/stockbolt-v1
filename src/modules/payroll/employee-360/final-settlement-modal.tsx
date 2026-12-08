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
 *
 * phase180: the reason for leaving changes the amount due (e.g. a Saudi
 * resignation pays a share) and is kept on the employee. When the amount
 * paid differs from the provision set aside, the person settling chooses
 * whether the difference is released to 6100 (Doc 3 P4). Nothing is blocked:
 * the amount stays editable with a reason.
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
import { LEAVING_REASONS, type BankAccountRow, type EmployeeRow, type GratuityDue, type LeavingReason } from '@/data/adapter';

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
  const [leaving, setLeaving] = useState<LeavingReason | ''>('');
  const [release, setRelease] = useState(true);
  const dueQ = useQuery<GratuityDue>({
    queryKey: ['gratuity-due', employee.id, date, leaving],
    queryFn: () => getAdapter().payroll.gratuityDue(employee.id, date, leaving || null),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
  });
  const due = dueQ.data;
  // The amount follows the due for the chosen date until HR types over it.
  const [typed, setTyped] = useState(false);
  useEffect(() => { if (due && !typed) setAmount(String(due.amount)); }, [due, typed]);
  const differs = !!due && Math.abs((parseFloat(amount) || 0) - due.amount) > 0.005;
  const needsReason = differs || (!!due && due.settled > 0);
  // Provision left over (or missing) after this payment: the release choice.
  const leftover = due ? Math.round((due.provision - (parseFloat(amount) || 0)) * 100) / 100 : 0;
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
    mutationFn: () => getAdapter().payroll.settleGratuity(employee.id, parseFloat(amount) || 0, bank, { date, deactivate: true, loan_ack: loanAck, reason: needsReason ? reason.trim() : null, leaving_reason: leaving || null, release: leftover !== 0 && release }),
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
            {due.share < 1 && <div><dt>{t('payEos.share')}</dt><dd><bdi dir="ltr">{Math.round(due.share * 1000) / 10}%</bdi> · {t(`payEos.lr_${leaving || 'termination'}`)}</dd></div>}
            <div><dt>{t('payEos.provision')}</dt><dd><bdi dir="ltr">{money(due.provision)}</bdi></dd></div>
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
          <div className="sm:col-span-2">
            <Select label={t('payEos.leaving_reason')} value={leaving} data-testid="settle-leaving"
              onChange={(e) => { setLeaving(e.target.value as LeavingReason | ''); setTyped(false); }}
              options={[{ value: '', label: t('payEos.pick_reason') }, ...LEAVING_REASONS.map((k) => ({ value: k, label: t(`payEos.lr_${k}`) }))]} />
          </div>
          <Input label={t('payOcean.f_gratuity_amount')} dir="ltr" type="number" min="0" step="0.01" value={amount} onChange={(e) => { setTyped(true); setAmount(e.target.value); }} />
          <Input label={t('payOcean.f_settle_date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {needsReason && (
            <div className="sm:col-span-2">
              <Input label={t('payQc.reason')} required value={reason} onChange={(e) => setReason(e.target.value)}
                hint={differs ? t('payQc.reason_hint', { amount: money(due!.amount) }) : undefined} data-testid="settle-reason" />
            </div>
          )}
          {due && leftover !== 0 && (
            <fieldset className="sm:col-span-2 sb-settle-release" data-testid="settle-release">
              <legend>{leftover > 0 ? t('payEos.left_over', { amount: money(leftover) }) : t('payEos.above', { amount: money(-leftover) })}</legend>
              <label><input type="radio" name="release" checked={release} onChange={() => setRelease(true)} />
                <span>{leftover > 0 ? t('payEos.release_yes_less') : t('payEos.release_yes_more')} <bdi dir="ltr">{leftover > 0 ? 'Dr 2360 / Cr 6100' : 'Dr 6100 / Cr 2360'}</bdi></span></label>
              <label><input type="radio" name="release" checked={!release} onChange={() => setRelease(false)} />
                <span>{t('payEos.release_no')}</span></label>
            </fieldset>
          )}
          <div className="sm:col-span-2">
            <Select label={t('payOcean.f_pay_from')} value={bank} onChange={(e) => setBankId(e.target.value)}
              options={[{ value: '', label: t('payOcean.select_bank') }, ...banks.map((b) => ({ value: b.id, label: b.name }))]} />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={settle.isPending}>{t('common.cancel')}</Button>
          <Button onClick={() => settle.mutate()} disabled={settle.isPending || !due || !bank || !leaving || !(parseFloat(amount) > 0) || (needsAck && !loanAck) || (needsReason && !reason.trim())}>
            {settle.isPending ? t('payOcean.posting') : t('payOcean.pay_and_leave')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
