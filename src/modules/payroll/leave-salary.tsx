/**
 * Leave Salary — Payroll P3b (owner spec 2026-06-13).
 *
 * Accrual model: an employee earns 30 paid leave days per year of service,
 * pro-rated from the joining date (flat, from day one). Leave salary pays
 * out the earned-but-unpaid balance.
 *
 *   Earned days  = (days since joining ÷ 365.25) × 30
 *   Paid days    = Σ days on this employee's PAID leave-salary records
 *   Balance      = Earned − Paid
 *   Amount       = days × daily wage   (GCC: full wage ÷ 30 · India: basic ÷ 26)
 *
 * The page shows a live balance per active employee; "Pay" pre-fills the
 * payable days and amount. Each payment posts Dr 6100 / Cr bank and the
 * days settled reduce the balance.
 *
 * HRMS H3.8: when the employee is covered by an active ANNUAL leave policy
 * (leave engine, phase165), the balance is the leave ledger's available
 * balance instead of the flat formula, and paying records an encashment in
 * that ledger (phase168 trigger). Employees without a policy, and every
 * company that has not set up leave, keep the formula above unchanged.
 *
 * phase171: paying more days than the leave balance is refused by the
 * database (LS-01) — the draft created for that attempt is removed again so
 * no orphan row is left. A paid row can be voided (LS-02): the payment entry
 * is reversed at its own date and the days go back to the balance.
 *
 * phase179 (QC-1/QC-2): two kinds of leave salary.
 *   - For approved leave (paid in advance): linked to the leave request. The
 *     days are the leave's own days (the balance is charged once, by the
 *     leave), the amount is priced at the payroll daily rate, and the payroll
 *     of those days takes it off, so the days are never paid twice.
 *   - Cash for unused days: as before (encashment of the balance).
 */
import { useEffect, useState } from 'react';
import { formatDate } from '@/lib/locale';
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useTranslation } from 'react-i18next';
import { Wallet } from 'lucide-react';
import { Button } from '@/ui/button';
import { Modal } from '@/ui/modal';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { StatusBadge } from '@/ui/status-badge';
import { OceanPage } from '@/components/ocean-list';
import { ReportCard, ReportFigures, ReportMessage, ReportTable, Num, type ReportColumn } from '@/components/ocean-report';
import { useServiceLabel } from './use-service-label';
import type { EmployeeRow, BankAccountRow, LeaveSalaryRow, LeaveSalaryInsert, LeaveBalance, LeaveType, LeaveRequestRow } from '@/data/adapter';

import { moneyFractionDigits, moneyStep, roundMoneyPlain } from '@/lib/money';
const ANNUAL_LEAVE_DAYS = 30;
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const round2 = (n: number) => roundMoneyPlain(n);
const round1 = (n: number) => Math.round(n * 10) / 10;


/** Annual leave earned to date — flat 30/year pro-rated from joining. */
function earnedLeaveDays(joiningDate: string | null | undefined): number {
  if (!joiningDate) return 0;
  const start = new Date(joiningDate + (joiningDate.length === 10 ? 'T00:00:00' : ''));
  if (isNaN(start.getTime())) return 0;
  const years = (Date.now() - start.getTime()) / (365.25 * 24 * 3600 * 1000);
  return years > 0 ? round1(years * ANNUAL_LEAVE_DAYS) : 0;
}

/** Daily wage used to value leave days, per registered country. */
function dailyWage(e: EmployeeRow, isIndia: boolean): number {
  const basic = Number(e.basic_salary);
  if (isIndia) return basic / 26;
  return (basic + Number(e.housing_allowance) + Number(e.transport_allowance) + Number(e.other_allowance)) / 30;
}

export default function LeaveSalaryPage() {
  const { t } = useTranslation();
  const service = useServiceLabel();
  const { company_id } = useAuthStore();
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();
  const today = new Date().toISOString().slice(0, 10);

  const [open, setOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [days, setDays] = useState('');
  const [amount, setAmount] = useState('');
  const [bankId, setBankId] = useState('');
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'advance' | 'cash'>('advance');
  const [reqId, setReqId] = useState('');
  const [voidRow, setVoidRow] = useState<LeaveSalaryRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);

  const { data: rows = [], isLoading } = useQuery<LeaveSalaryRow[]>({
    queryKey: ['leave_salary', company_id],
    queryFn: () => getAdapter().payroll.listLeaveSalary(company_id!),
    enabled: !!company_id,
  });
  const { data: employees = [] } = useQuery<EmployeeRow[]>({
    queryKey: ['employees', company_id, true],
    queryFn: () => getAdapter().employees.list(company_id!, { includeInactive: true }),
    enabled: !!company_id,
  });
  const { data: banks = [] } = useQuery<BankAccountRow[]>({
    queryKey: ['bank_accounts', company_id],
    queryFn: () => getAdapter().bankAccounts.list(company_id!),
    enabled: !!company_id,
  });
  const { data: company } = useQuery({
    queryKey: ['company', company_id],
    queryFn: () => getAdapter().companies.getById(company_id!),
    enabled: !!company_id,
  });
  const isIndia = company?.country_code === 'IN';
  const empMap = Object.fromEntries(employees.map(e => [e.id, e]));
  const activeEmps = employees.filter(e => e.is_active);

  // H3.8 — the annual leave type, if the company has set up leave. Before
  // phase165 (or without payroll.read on leave) this is simply absent.
  const { data: annual } = useQuery<LeaveType | null>({
    queryKey: ['leave-types', 'annual'],
    queryFn: async () => { try { return (await getAdapter().leave.listTypes()).find(x => x.code === 'annual' && x.is_active && x.needs_balance) ?? null; } catch { return null; } },
  });
  const ledgerQ = useQueries({ queries: (annual ? activeEmps : []).map(e => ({
    queryKey: ['leave-balance', e.id, annual!.id],
    queryFn: async () => { try { return await getAdapter().leave.balance(e.id, annual!.id); } catch { return null; } },
  })) });
  const ledgerOf: Record<string, LeaveBalance | null | undefined> = Object.fromEntries(
    (annual ? activeEmps : []).map((e, i) => [e.id, ledgerQ[i]?.data]));
  /** Ledger balance when a policy covers the employee, else undefined (use the formula). */
  const ledger = (id: string) => { const b = ledgerOf[id]; return b && b.policy_id ? b : undefined; };

  // phase179 — the employee's approved annual leave that has no leave salary yet.
  const { data: empRequests = [] } = useQuery<LeaveRequestRow[]>({
    queryKey: ['leave-requests-employee', empId],
    queryFn: async () => { try { return await getAdapter().leave.listForEmployee(empId); } catch { return []; } },
    enabled: open && !!empId && !!annual,
  });
  const advanced = new Set(rows.filter(r => r.leave_request_id && r.status !== 'void').map(r => r.leave_request_id));
  const advanceable = empRequests.filter(q => q.status === 'approved' && q.leave_type_id === annual?.id && !advanced.has(q.id))
    .sort((a, b) => a.date_from.localeCompare(b.date_from));
  const req = advanceable.find(q => q.id === reqId);
  const rateQ = useQuery<number>({
    queryKey: ['payroll-daily-rate', empId, req?.date_from],
    queryFn: () => getAdapter().payroll.dailyRate(empId, req!.date_from),
    enabled: open && mode === 'advance' && !!req,
  });

  // Paid leave days per employee (only PAID records reduce the balance).
  const paidDaysByEmp: Record<string, number> = {};
  for (const r of rows) {
    if (r.status === 'paid') paidDaysByEmp[r.employee_id] = (paidDaysByEmp[r.employee_id] ?? 0) + Number(r.days);
  }

  function balanceOf(e: EmployeeRow) {
    const lb = ledger(e.id);
    if (lb) return { earned: round1(lb.opening + lb.accrued + lb.adjusted), paid: round1(lb.encashed), balance: round1(Math.max(0, lb.available)), ledger: true };
    const earned = earnedLeaveDays(e.joining_date as string | null);
    const paid = paidDaysByEmp[e.id] ?? 0;
    return { earned, paid, balance: round1(Math.max(0, earned - paid)), ledger: false };
  }

  // Auto-recompute the payout amount whenever employee or days change.
  // Cash for unused days keeps its own rate; leave paid in advance uses the
  // payroll daily rate, because that payroll takes it off again.
  useEffect(() => {
    if (mode === 'advance') {
      if (req) setDays(String(Number(req.days)));
      if (req && rateQ.data != null) setAmount(String(round2(rateQ.data * Number(req.days))));
      else setAmount('');
      return;
    }
    const e = empMap[empId];
    const d = parseFloat(days) || 0;
    if (e && d > 0) setAmount(String(round2(dailyWage(e, isIndia) * d)));
    else setAmount('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empId, days, isIndia, mode, req?.id, rateQ.data]);

  function openPay(e: EmployeeRow) {
    const { balance } = balanceOf(e);
    setEmpId(e.id);
    setMode(annual ? 'advance' : 'cash');
    setReqId('');
    setDays(String(balance));
    setBankId(banks[0]?.id ?? '');
    setDate(today);
    setError(null);
    setOpen(true);
  }

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!empId) throw new Error(t('payOcean.err_pick_employee'));
      if (!bankId) throw new Error(t('payOcean.err_pick_bank'));
      const d = parseFloat(days) || 0;
      const amt = parseFloat(amount) || 0;
      if (mode === 'advance' && !req) throw new Error(t('payQc.err_pick_leave'));
      if (d <= 0) throw new Error(t('payOcean.err_days'));
      if (amt <= 0) throw new Error(t('payOcean.err_amount'));
      const row: LeaveSalaryInsert = {
        company_id: company_id!, employee_id: empId,
        // The database copies the leave's dates and days onto an advance.
        leave_from: null, leave_to: null, leave_request_id: mode === 'advance' ? req!.id : null,
        days: d, amount: amt, bank_account_id: bankId, date, status: 'draft',
      };
      const created = await getAdapter().payroll.createLeaveSalary(row);
      try {
        await getAdapter().payroll.payLeaveSalary(created.id);
      } catch (e) {
        // The draft only existed for this payment; do not leave it behind.
        await getAdapter().payroll.removeLeaveSalary(created.id).catch(() => undefined);
        throw e;
      }
    },
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['leave_salary', company_id] });
      qc.invalidateQueries({ queryKey: ['leave-balance'] });
      qc.invalidateQueries({ queryKey: ['leave-requests-employee'] });
      setOpen(false); setError(null);
    },
    onError: (e: Error) => setError(e.message),
  });

  const voidMutation = useMutation({
    meta: { success: 'toastOk.voided' },
    mutationFn: async () => {
      if (!voidRow || !voidReason.trim()) return;   // the button stays disabled without a reason
      await getAdapter().payroll.voidLeaveSalary(voidRow.id, voidReason.trim());
    },
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['leave_salary', company_id] });
      qc.invalidateQueries({ queryKey: ['leave-balance'] });
      setVoidRow(null); setVoidReason(''); setVoidError(null);
    },
    onError: (e: Error) => setVoidError(e.message),
  });

  const selected = empMap[empId];
  const selBal = selected ? balanceOf(selected) : null;

  const payableOf = (e: EmployeeRow) => round2(dailyWage(e, isIndia) * balanceOf(e).balance);
  const totalBalance = round1(activeEmps.reduce((s, e) => s + balanceOf(e).balance, 0));
  const totalPayable = activeEmps.reduce((s, e) => s + payableOf(e), 0);
  const paidTotal = rows.filter(r => r.status === 'paid').reduce((s, r) => s + Number(r.amount), 0);

  const balanceCols: ReportColumn<EmployeeRow>[] = [
    { key: 'emp', header: t('payOcean.col_employee'), cell: e => (
      <span className="sb-pay-namecode"><span className="strong">{e.name}</span>{e.code && <bdi dir="ltr" className="code">{e.code}</bdi>}
        {balanceOf(e).ledger && <span className="sb-pill sb-pill-good" title={t('payH3.ls_ledger_hint')}>{t('payH3.ls_ledger')}</span>}</span>
    ) },
    { key: 'service', header: t('payOcean.col_service'), cls: 'muted', cell: e => service(e.joining_date as string | null) },
    { key: 'earned', header: t('payOcean.col_earned_days'), num: true, cls: 'muted', cell: e => balanceOf(e).earned },
    { key: 'paid', header: t('payOcean.col_paid_days'), num: true, cls: 'muted', cell: e => balanceOf(e).paid },
    { key: 'balance', header: t('payOcean.col_balance_days'), num: true, cls: 'strong', cell: e => balanceOf(e).balance, foot: totalBalance },
    { key: 'payable', header: t('payOcean.col_payable'), num: true, cls: 'strong', cell: e => fmt(payableOf(e)), foot: fmt(totalPayable) },
    { key: 'pay', header: '', cell: e => (
      <Button size="sm" variant="secondary" disabled={balanceOf(e).balance <= 0 && !annual} onClick={() => openPay(e)}>
        <Wallet size={14} aria-hidden="true" /> {t('payOcean.pay')}
      </Button>
    ) },
  ];

  const paymentCols: ReportColumn<LeaveSalaryRow>[] = [
    { key: 'emp', header: t('payOcean.col_employee'), cls: 'strong', cell: r => empMap[r.employee_id]?.name ?? '—' },
    { key: 'days', header: t('payOcean.col_days'), num: true, cls: 'muted', cell: r => Number(r.days) },
    { key: 'kind', header: t('payQc.col_for'), cls: 'muted', cell: r => r.leave_request_id && r.leave_from
      ? <span>{t('payQc.for_leave')} <Num>{formatDate(r.leave_from)} → {formatDate(r.leave_to ?? r.leave_from)}</Num></span>
      : t('payQc.for_unused') },
    { key: 'date', header: t('payOcean.col_date_paid'), cls: 'muted', cell: r => <Num>{formatDate(r.date)}</Num> },
    { key: 'amount', header: t('common.amount'), num: true, cls: 'strong', cell: r => fmt(Number(r.amount)) },
    { key: 'status', header: '', cell: r => <StatusBadge status={r.status} /> },
    { key: 'void', header: '', cell: r => r.status === 'paid' ? (
      <Button size="sm" variant="ghost" onClick={() => { setVoidRow(r); setVoidReason(''); setVoidError(null); }}>
        {t('payH3.ls_void_action')}
      </Button>
    ) : null },
  ];

  return (
    // Ocean Teal (UI v1.1): look only — same balance maths, pay-out and
    // posting as before.
    <OceanPage
      testid="leave-salary-ocean"
      title={t('payOcean.leave_title')}
      subtitle={t('payOcean.leave_subtitle')}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* ── Leave balances ── */}
        <ReportCard
          title={t('payOcean.balances_title')}
          figures={activeEmps.length > 0 ? [
            { label: t('payOcean.fig_active'), value: <Num>{activeEmps.length}</Num> },
            { label: t('payOcean.fig_balance_days'), value: <Num>{totalBalance}</Num> },
            { label: t('payOcean.fig_payable'), value: <Num>{fmt(totalPayable)}</Num>, tone: 'warn', note: t('payOcean.fig_payable_note') },
          ] : undefined}
        >
          {activeEmps.length === 0
            ? <ReportMessage>{t('payOcean.no_active')}</ReportMessage>
            : <ReportTable columns={balanceCols} rows={activeEmps} rowKey={e => e.id} footLabel={t('rptOcean.total')} minWidth={820} />}
        </ReportCard>

        {/* ── Payment history ── */}
        <ReportCard
          title={t('payOcean.payments_title')}
          aside={paidTotal > 0 ? <span className="sb-pill sb-pill-good"><Num>{fmt(paidTotal)}</Num></span> : undefined}
        >
          {isLoading
            ? <ReportMessage>{t('common.loading')}</ReportMessage>
            : rows.length === 0
              ? <ReportMessage>{t('payOcean.no_payments')}</ReportMessage>
              : <ReportTable columns={paymentCols} rows={rows} rowKey={r => r.id} minWidth={640} />}
        </ReportCard>
      </div>

      {/* ── Pay modal ── */}
      <Modal open={open} onClose={() => setOpen(false)}
        title={selected ? t('payOcean.pay_leave_for', { name: selected.name }) : t('payOcean.pay_leave')}>
        <div className="sb-ocean sb-modal-form flex flex-col gap-4">
          {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}

          {selBal && (
            <div className="sb-card sb-rpt-card" style={{ boxShadow: 'none' }}>
              <ReportFigures figures={[
                { label: t('payOcean.earned'), value: <Num>{selBal.earned}</Num>, note: t('payOcean.days') },
                { label: t('payOcean.paid'), value: <Num>{selBal.paid}</Num>, note: t('payOcean.days') },
                { label: t('payOcean.balance'), value: <Num>{selBal.balance}</Num>, note: t('payOcean.days'), tone: 'brand' },
              ]} />
              {selBal.ledger && <p className="sb-rpt-hint">{t('payH3.ls_ledger_pay')}</p>}
              <p className="sb-rpt-hint">
                {t(isIndia ? 'payOcean.wage_india' : 'payOcean.wage_gcc')}{' '}
                <bdi dir="ltr"><strong>{selected ? fmt(dailyWage(selected, isIndia)) : '—'}</strong></bdi> {t('payOcean.per_day')}
              </p>
            </div>
          )}

          {annual && (
            <div className="sb-adm-chips" role="radiogroup" aria-label={t('payQc.kind')} data-testid="ls-kind">
              <button type="button" role="radio" aria-checked={mode === 'advance'} className={`sb-adm-chip ${mode === 'advance' ? 'is-on' : ''}`}
                onClick={() => { setMode('advance'); setReqId(''); }}>{t('payQc.kind_advance')}</button>
              <button type="button" role="radio" aria-checked={mode === 'cash'} className={`sb-adm-chip ${mode === 'cash' ? 'is-on' : ''}`}
                onClick={() => { setMode('cash'); setReqId(''); setDays(String(selBal?.balance ?? '')); }}>{t('payQc.kind_cash')}</button>
            </div>
          )}
          {mode === 'advance' && (
            advanceable.length === 0
              ? <p className="sb-info-note" style={{ fontSize: 13 }}>{t('payQc.no_leave_to_advance')}</p>
              : <Select label={t('payQc.f_leave')} value={reqId} onChange={e => setReqId(e.target.value)} data-testid="ls-leave"
                  options={[{ value: '', label: t('payQc.pick_leave') }, ...advanceable.map(q => ({
                    value: q.id, label: `${formatDate(q.date_from)} → ${formatDate(q.date_to)} · ${t('payQc.n_days', { count: Number(q.days) })}` }))]} />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input label={t('payOcean.f_days_to_pay')} dir="ltr" type="number" min="0" step="0.5" value={days} onChange={e => setDays(e.target.value)}
              readOnly={mode === 'advance'} hint={mode === 'advance' ? t('payQc.days_from_leave') : undefined} />
            <Input label={t('payOcean.f_amount_auto')} dir="ltr" type="number" min="0" step={moneyStep()} value={amount} onChange={e => setAmount(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label={t('payOcean.col_date_paid')} type="date" value={date} onChange={e => setDate(e.target.value)} />
            <Select label={t('payOcean.f_pay_from')} value={bankId} onChange={e => setBankId(e.target.value)}
              options={[{ value: '', label: t('payOcean.select_bank') }, ...banks.map(b => ({ value: b.id, label: b.name }))]} />
          </div>
          <p className="sb-info-note" style={{ fontSize: 13 }}>
            {mode === 'advance' ? t('payQc.advance_explain') : t('payOcean.leave_explain', { count: Number(days) || 0 })}{' '}
            <bdi dir="ltr"><strong>Dr 6100 / Cr {t('payOcean.bank')}</strong></bdi>
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={payMutation.isPending}>{t('common.cancel')}</Button>
            <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending || !empId || !bankId || !(parseFloat(amount) > 0) || (mode === 'advance' && !req)}>
              {payMutation.isPending ? t('payOcean.posting') : t('payOcean.record_pay')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Void modal (phase171, LS-02) ── */}
      <Modal size="dialog" open={!!voidRow} onClose={() => setVoidRow(null)}
        title={t('payH3.ls_void_title', { name: voidRow ? (empMap[voidRow.employee_id]?.name ?? '') : '' })}>
        <div className="sb-ocean sb-modal-form flex flex-col gap-4">
          {voidError && <p className="sb-alert sb-alert-danger" role="alert">{voidError}</p>}
          {voidRow && (
            <p className="sb-info-note" style={{ fontSize: 13 }}>
              {t('payH3.ls_void_body', { date: formatDate(voidRow.date), days: Number(voidRow.days) })}
            </p>
          )}
          <Input label={t('payH3.ls_void_reason')} required value={voidReason} onChange={e => setVoidReason(e.target.value)} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setVoidRow(null)} disabled={voidMutation.isPending}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={() => voidMutation.mutate()} disabled={voidMutation.isPending || !voidReason.trim()}>
              {voidMutation.isPending ? t('payH3.ls_voiding') : t('payH3.ls_void_confirm')}
            </Button>
          </div>
        </div>
      </Modal>
    </OceanPage>
  );
}
