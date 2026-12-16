/**
 * phase183 (H6) — the settlement sheet of an exit. Every figure comes from the
 * existing calculations (exit_settlement_sheet): the final payroll run, the
 * leave engine's balance on the last working day × payroll's daily rate, the
 * gratuity rule for the reason for leaving, and the loan still owed.
 *
 * Settle posts, in one go: leave salary (Doc 3 P3), the gratuity with the loan
 * taken off first (P4, decision L1), then the employee is made inactive and
 * their login switched off. Amounts stay editable; a different gratuity needs
 * a reason, as in the single settlement it replaces.
 *
 * phase223: only the final payroll, the payment date and the leave days stop a
 * settlement; every other warning is accepted with one tick and kept.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import type { BankAccountRow, EmployeeExit, ExitSheet, ExitWarning, GratuityDue } from '@/data/adapter';
import { fmtDays } from '@/modules/leave/leave-helpers';
import { gratuitySteps } from '../gratuity-steps';
import { ExitWarnings, warningText } from './exit-warnings';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';

import { moneyEpsilon, moneyFractionDigits, moneyStep, roundMoneyPlain } from '@/lib/money';
const money = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const r2 = (n: number) => roundMoneyPlain(n);

function SettledSummary({ exit }: { exit: EmployeeExit }) {
  const { t } = useTranslation();
  const s = exit.settlement!;
  return (
    <section className="flex flex-col gap-2" data-testid="exit-settled">
      <h3 className="sb-e360-subsec" style={{ margin: 0 }}>{t('exitH6.settlement')}</h3>
      <dl className="sb-settle-due">
        <div><dt>{t('exitH6.settled_on')}</dt><dd><bdi dir="ltr">{s.date}</bdi></dd></div>
        <div><dt>{t('exitH6.leave_paid')}</dt><dd><bdi dir="ltr">{money(s.leave_amount)}</bdi> · {t('exitH6.days', { count: s.leave_days })}</dd></div>
        <div><dt>{t('exitH6.gratuity')}</dt><dd><bdi dir="ltr">{money(s.gratuity)}</bdi>{s.gratuity_je && <small> · <bdi dir="ltr">{s.gratuity_je}</bdi></small>}</dd></div>
        <div><dt>{t('exitH6.loan_from_gratuity')}</dt><dd><bdi dir="ltr">{money(s.loan_offset)}</bdi>
          {s.loan_left > 0 && <small> · {t('exitH6.loan_left', { amount: money(s.loan_left) })}</small>}</dd></div>
        <div><dt>{t('exitH6.login')}</dt><dd>{t(`exitH6.login_${s.login}`)}</dd></div>
      </dl>
      {!!s.warnings?.length && <ExitWarnings warnings={s.warnings} title={t('eosW.accepted')} />}
    </section>
  );
}

/** How the gratuity was worked out, line by line. */
function GratuityWorking({ g }: { g: GratuityDue }) {
  const { t } = useTranslation();
  const w = gratuitySteps(g);
  if (!w) return null;
  return (
    <dl className="sm:col-span-2 sb-settle-due" data-testid="exit-working">
      <div><dt>{t('eosW.wage')}</dt><dd><bdi dir="ltr">{money(g.wage)}</bdi><small> · {t('eosW.daily', { amount: money(w.daily) })}</small></dd></div>
      {g.unpaid_days > 0 && <div><dt>{t('eosW.unpaid_days')}</dt><dd>{t('exitH6.days', { count: g.unpaid_days })}</dd></div>}
      {w.steps.map((x) => (
        <div key={x.key}><dt>{t(`eosW.step_${x.key}`, { years: fmtDays(x.years ?? 0), days: fmtDays(x.days ?? 0), percent: fmtDays(x.percent ?? 0) })}</dt>
          <dd><bdi dir="ltr">{money(x.amount)}</bdi></dd></div>
      ))}
    </dl>
  );
}

function FinalRunLine({ sheet }: { sheet: ExitSheet }) {
  const { t } = useTranslation();
  const run = sheet.final_run;
  const month = sheet.exit.last_working_day.slice(0, 7);
  if (!sheet.include_in_payroll) return <p className="sb-info-note" style={{ fontSize: 13 }}>{t('exitH6.not_in_payroll')}</p>;
  if (!run) return <p className="sb-alert sb-alert-warn" role="alert" data-testid="exit-run-missing">{t('exitH6.run_missing', { month, date: sheet.exit.last_working_day })} <Link to="/payroll/runs">{t('exitH6.open_runs')}</Link></p>;
  if (run.status === 'draft') return <p className="sb-alert sb-alert-warn" role="alert" data-testid="exit-run-draft">{t('exitH6.run_draft', { run: run.run_number, date: sheet.exit.last_working_day })} <Link to={`/payroll/runs/${run.id}`}>{t('exitH6.open_run')}</Link></p>;
  return (
    <p className="sb-info-note" style={{ fontSize: 13 }} data-testid="exit-run-ok">
      <Link to={`/payroll/runs/${run.id}`}><bdi dir="ltr">{run.run_number}</bdi></Link>{' '}
      {run.included
        ? t('exitH6.run_ok', { date: run.paid_to ?? '—', net: money(run.net ?? 0), loan: money(run.loan_repayment ?? 0) })
        : t('exitH6.run_without')}
    </p>
  );
}

export function ExitSettlement({ exit, warnings, canSettle, onSettled }: {
  exit: EmployeeExit; warnings: ExitWarning[] | null; canSettle: boolean; onSettled: () => void;
}) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const qc = useQueryClient();
  const sheetQ = useQuery<ExitSheet>({ queryKey: ['exit-sheet', exit.id], queryFn: () => getAdapter().payroll.exitSheet(exit.id), enabled: exit.status === 'open' });
  const { data: banks = [] } = useQuery<BankAccountRow[]>({
    queryKey: ['bank_accounts', company_id], queryFn: () => getAdapter().bankAccounts.list(company_id!), enabled: !!company_id && exit.status === 'open',
  });
  const sheet = sheetQ.data;
  const [days, setDays] = useState('');
  const [leaveAmt, setLeaveAmt] = useState('');
  const [leaveTyped, setLeaveTyped] = useState(false);
  const [grat, setGrat] = useState('');
  const [reason, setReason] = useState('');
  const [release, setRelease] = useState(true);
  const [accept, setAccept] = useState(false);
  const [loanTyped, setLoanTyped] = useState<string | null>(null);   // null = as much as possible
  const [bankId, setBankId] = useState('');
  const [date, setDate] = useState(() => { const d = new Date().toISOString().slice(0, 10); return d < exit.last_working_day ? exit.last_working_day : d; });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sheet) return;
    setDays(String(sheet.leave_days)); setLeaveAmt(String(sheet.leave_amount)); setGrat(String(sheet.gratuity?.amount ?? 0));
  }, [sheet]);
  const nDays = parseFloat(days) || 0;
  useEffect(() => { if (sheet && !leaveTyped) setLeaveAmt(String(r2(nDays * sheet.daily_rate))); }, [nDays, sheet, leaveTyped]);

  const settle = useMutation({
    mutationFn: () => getAdapter().payroll.settleExit({
      exit_id: exit.id, bank_account_id: bankId || banks[0]?.id || '', date, leave_days: nDays, leave_amount: parseFloat(leaveAmt) || 0,
      gratuity: parseFloat(grat) || 0, reason: reason.trim() || null, release: leftover !== 0 && release, loan_deduct: offset }),
    onSuccess: () => {
      for (const k of ['employees', 'employee-loans', 'loan-balance', 'leave-salary', 'leave-balance', 'gratuity-estimates']) qc.invalidateQueries({ queryKey: [k] });
      onSettled();
    },
    onError: (e: Error) => setError(e.message),
  });

  if (exit.status === 'settled' && exit.settlement) return <SettledSummary exit={exit} />;
  if (exit.status !== 'open') return null;
  if (!sheet) return <p className="text-ink-tertiary" style={{ fontSize: 13 }}>{sheetQ.isError ? (sheetQ.error as Error).message : t('common.loading')}</p>;

  const g = sheet.gratuity;
  const nGrat = parseFloat(grat) || 0;
  const differs = !!g && Math.abs(nGrat - g.amount) > moneyEpsilon();
  const needsReason = differs || (!!g && g.settled > 0);
  const leftover = g && nGrat > 0 ? r2(g.provision - nGrat) : 0;
  const maxOffset = r2(Math.min(sheet.loan_owed, nGrat));
  const offset = loanTyped === null ? maxOffset : r2(parseFloat(loanTyped) || 0);
  const loanLeft = r2(sheet.loan_owed - offset);
  const nLeave = parseFloat(leaveAmt) || 0;
  const bankPays = r2(nLeave + nGrat - offset);
  const runReady = !sheet.include_in_payroll || (!!sheet.final_run && sheet.final_run.status !== 'draft');
  const bank = bankId || banks[0]?.id || '';
  // The database's warnings, with the loan as this settlement leaves it, and
  // leave days not being paid. Blocks are shown by the final salary line.
  const shown: ExitWarning[] = [
    ...(warnings ?? []).filter((w) => !w.block && w.code !== 'loan_owed'),
    ...(loanLeft > moneyEpsilon() ? [{ code: 'loan_owed' as const, amount: loanLeft }] : []),
    ...(r2(sheet.leave_days - nDays) > 0 ? [{ code: 'leave_unpaid' as const, count: r2(sheet.leave_days - nDays) }] : []),
  ];
  const ready = runReady && !!bank && warnings !== null && date >= exit.last_working_day && (!needsReason || !!reason.trim()) && (!shown.length || accept)
    && offset >= 0 && offset <= maxOffset + moneyEpsilon()
    && nDays >= 0 && nDays <= sheet.leave_days + 0.0005 && (nDays > 0) === (nLeave > 0);

  return (
    <section className="flex flex-col gap-4" data-testid="exit-settlement">
      <h3 className="sb-e360-subsec" style={{ margin: 0 }}>{t('exitH6.settlement')}</h3>
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}

      <div className="flex flex-col gap-1">
        <p className="sb-e360-subsec" style={{ margin: 0 }}>1 · {t('exitH6.final_salary')}</p>
        <FinalRunLine sheet={sheet} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <p className="sm:col-span-2 sb-e360-subsec" style={{ margin: 0 }}>2 · {t('exitH6.unused_leave')}</p>
        <Input label={t('exitH6.leave_days')} dir="ltr" type="number" min="0" step="0.5" value={days} data-testid="exit-leave-days"
          onChange={(e) => setDays(e.target.value)} hint={t('exitH6.leave_left', { count: sheet.leave_days, rate: money(sheet.daily_rate) })} />
        <Input label={t('exitH6.leave_amount')} dir="ltr" type="number" min="0" step={moneyStep()} value={leaveAmt} data-testid="exit-leave-amount"
          onChange={(e) => { setLeaveTyped(true); setLeaveAmt(e.target.value); }} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <p className="sm:col-span-2 sb-e360-subsec" style={{ margin: 0 }}>3 · {t('exitH6.gratuity')}</p>
        {g && (
          <dl className="sm:col-span-2 sb-settle-due">
            <div><dt>{t('payQc.service')}</dt><dd><bdi dir="ltr">{t('payQc.years', { n: (Math.floor(g.years * 10) / 10).toFixed(1) })}</bdi></dd></div>
            <div><dt>{t('payQc.rule')}</dt><dd>{t(`payQc.rule_${g.rule}`)}</dd></div>
            <div><dt>{t('payQc.due')}</dt><dd><strong><bdi dir="ltr">{money(g.amount)}</bdi></strong>
              {g.share < 1 && <small> · <bdi dir="ltr">{Math.round(g.share * 1000) / 10}%</bdi> · {t(`payEos.lr_${exit.exit_type}`)}</small>}</dd></div>
            <div><dt>{t('payEos.provision')}</dt><dd><bdi dir="ltr">{money(g.provision)}</bdi></dd></div>
          </dl>
        )}
        {g && <GratuityWorking g={g} />}
        {g && g.settled > 0 && <p className="sm:col-span-2 sb-alert sb-alert-warn" role="alert">{t('payQc.already_settled', { amount: money(g.settled) })}</p>}
        <Input label={t('payOcean.f_gratuity_amount')} dir="ltr" type="number" min="0" step={moneyStep()} value={grat} data-testid="exit-gratuity"
          onChange={(e) => setGrat(e.target.value)} />
        {needsReason && (
          <Input label={t('payQc.reason')} required value={reason} onChange={(e) => setReason(e.target.value)} data-testid="exit-reason"
            hint={differs && g ? t('payQc.reason_hint', { amount: money(g.amount) }) : undefined} />
        )}
        {leftover !== 0 && (
          <fieldset className="sm:col-span-2 sb-settle-release" data-testid="exit-release">
            <legend>{leftover > 0 ? t('payEos.left_over', { amount: money(leftover) }) : t('payEos.above', { amount: money(-leftover) })}</legend>
            <label><input type="radio" name="exit-release" checked={release} onChange={() => setRelease(true)} />
              <span>{leftover > 0 ? t('payEos.release_yes_less') : t('payEos.release_yes_more')} <bdi dir="ltr">{leftover > 0 ? 'Dr 2360 / Cr 6100' : 'Dr 6100 / Cr 2360'}</bdi></span></label>
            <label><input type="radio" name="exit-release" checked={!release} onChange={() => setRelease(false)} />
              <span>{t('payEos.release_no')}</span></label>
          </fieldset>
        )}
      </div>

      {sheet.loan_owed > 0 && (
        <div className="flex flex-col gap-2" data-testid="exit-loan">
          <p className="sb-e360-subsec" style={{ margin: 0 }}>4 · {t('exitH6.loan')}</p>
          <p style={{ fontSize: 14, margin: 0 }}>{t('exitH6.loan_owed', { amount: money(sheet.loan_owed) })}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label={t('eosW.loan_deduct')} dir="ltr" type="number" min="0" max={maxOffset} step={moneyStep()} value={loanTyped ?? String(maxOffset)}
              data-testid="exit-loan-deduct" onChange={(e) => setLoanTyped(e.target.value)} hint={t('eosW.loan_deduct_hint', { amount: money(maxOffset) })} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select label={t('payOcean.f_pay_from')} value={bank} onChange={(e) => setBankId(e.target.value)}
          options={[{ value: '', label: t('payOcean.select_bank') }, ...banks.map((b) => ({ value: b.id, label: b.name }))]} />
        <Input label={t('exitH6.settle_date')} type="date" value={date} min={exit.last_working_day} onChange={(e) => setDate(e.target.value)} />
      </div>
      <dl className="sb-settle-due" data-testid="exit-total">
        <div><dt>{t('exitH6.leave_amount')}</dt><dd><bdi dir="ltr">{money(nLeave)}</bdi></dd></div>
        <div><dt>{t('exitH6.gratuity')}</dt><dd><bdi dir="ltr">{money(nGrat)}</bdi></dd></div>
        {offset > 0 && <div><dt>{t('exitH6.loan_from_gratuity')}</dt><dd><bdi dir="ltr">−{money(offset)}</bdi></dd></div>}
        <div><dt>{t('exitH6.bank_pays')}</dt><dd><strong><bdi dir="ltr">{money(bankPays)}</bdi></strong></dd></div>
      </dl>
      {sheet.user_id && <p className="sb-info-note" style={{ fontSize: 13 }}>{t('exitH6.login_note')}</p>}
      {canSettle && shown.length > 0 && (
        <label className="sb-eosw-warn sb-eosw-check" data-testid="exit-accept-box">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} data-testid="exit-accept" />
          <span><strong>{t('eosW.accept')}</strong> {shown.map((w) => warningText(t, w)).join(' ')}</span>
        </label>
      )}
      {canSettle && (
        <div className="flex justify-end">
          <Button onClick={() => settle.mutate()} disabled={!ready || settle.isPending} data-testid="exit-settle">
            {settle.isPending ? t('payOcean.posting') : t('exitH6.settle')}
          </Button>
        </div>
      )}
    </section>
  );
}
