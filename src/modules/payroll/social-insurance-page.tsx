/**
 * Social insurance (/payroll/social-insurance, phase182, Doc 3 P7): what each
 * fund is owed — employee and employer shares of confirmed payroll runs less
 * payments — and paying a fund (Dr 2370 / Cr bank) or voiding a payment.
 * Nothing here is stored as a balance; it is derived from the runs and payments.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Landmark } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { OceanPage } from '@/components/ocean-list';
import { ReportFigures, Num } from '@/components/ocean-report';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { Select } from '@/ui/select';
import type { BankAccountRow, SocialOwed, SocialPayment } from '@/data/adapter';
import { fmtMoney } from './loan-helpers';
import './employee-360/employee-360.css';

import { moneyDp, moneyEpsilon, moneyStep } from '@/lib/money';
function useRefresh() {
  const qc = useQueryClient();
  const books = useInvalidateBooks();
  return async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['social-owed'] }),
      qc.invalidateQueries({ queryKey: ['social-payments'] }),
    ]);
    books();
  };
}

export default function SocialInsurancePage() {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('payroll.write');
  const owedQ = useQuery<SocialOwed[]>({ queryKey: ['social-owed'], queryFn: () => getAdapter().payroll.socialOwed() });
  const payQ = useQuery<SocialPayment[]>({ queryKey: ['social-payments'], queryFn: () => getAdapter().payroll.listSocialPayments() });
  const banks = useQuery<BankAccountRow[]>({ queryKey: ['bank_accounts', company_id], queryFn: () => getAdapter().bankAccounts.list(company_id!), enabled: !!company_id });
  const [paying, setPaying] = useState<SocialOwed | null>(null);
  const [voiding, setVoiding] = useState<SocialPayment | null>(null);
  const owed = useMemo(() => owedQ.data ?? [], [owedQ.data]);
  const names = useMemo(() => Object.fromEntries(owed.map((o) => [o.scheme_code, o.scheme_name])), [owed]);
  const bankName = (id: string) => (banks.data ?? []).find((b) => b.id === id)?.name ?? '—';
  const total = owed.reduce((s, o) => s + o.owed, 0);

  return (
    <OceanPage testid="social-insurance" title={t('socialIns.title')} subtitle={t('socialIns.subtitle')}>
      <div className="flex flex-col gap-4">
        <div className="sb-card sb-rpt-card">
          <ReportFigures figures={[
            { label: t('socialIns.total_owed'), value: <Num>{fmtMoney(total)}</Num>, tone: total > 0 ? 'warn' : undefined },
            { label: t('socialIns.funds'), value: <Num>{String(owed.length)}</Num> },
          ]} />
        </div>

        <section className="sb-card sb-e360-card">
          <p className="sb-e360-sec">{t('socialIns.owed_title')}</p>
          {owed.length === 0 ? (
            <p className="sb-e360-muted">{owedQ.isLoading ? t('common.loading') : <>{t('socialIns.nothing_owed')} <Link className="sb-e360-link" to="/payroll/settings">{t('payH3.nav_settings')}</Link></>}</p>
          ) : (
            <div className="sb-e360-table-wrap">
              <table className="sb-e360-table" data-testid="social-owed-table">
                <thead><tr>
                  <th>{t('socialIns.scheme')}</th><th className="is-num">{t('socialIns.employee_share')}</th><th className="is-num">{t('socialIns.employer_share')}</th>
                  <th className="is-num">{t('socialIns.paid')}</th><th className="is-num">{t('socialIns.owed')}</th><th />
                </tr></thead>
                <tbody>
                  {owed.map((o) => (
                    <tr key={o.scheme_code}>
                      <td><strong>{o.scheme_name}</strong> <code className="sb-e360-muted">{o.scheme_code}</code></td>
                      <td className="is-num"><bdi dir="ltr">{fmtMoney(o.employee_share)}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmtMoney(o.employer_share)}</bdi></td>
                      <td className="is-num"><bdi dir="ltr">{fmtMoney(o.paid)}</bdi></td>
                      <td className="is-num"><strong><bdi dir="ltr">{fmtMoney(o.owed)}</bdi></strong></td>
                      <td style={{ textAlign: 'end' }}>
                        {canWrite && o.owed > moneyEpsilon() && (
                          <button type="button" className="sb-e360-link" onClick={() => setPaying(o)} data-testid={`social-pay-${o.scheme_code}`}>{t('socialIns.pay')}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="sb-e360-muted">{t('socialIns.owed_hint')}</p>
        </section>

        <section className="sb-card sb-e360-card">
          <p className="sb-e360-sec">{t('socialIns.payments_title')}</p>
          {(payQ.data ?? []).length === 0 ? <p className="sb-e360-muted">{payQ.isLoading ? t('common.loading') : t('socialIns.no_payments')}</p> : (
            <div className="sb-e360-table-wrap">
              <table className="sb-e360-table" data-testid="social-payments-table">
                <thead><tr>
                  <th>{t('socialIns.number')}</th><th>{t('socialIns.date')}</th><th>{t('socialIns.scheme')}</th><th>{t('payH3.paid_from')}</th>
                  <th>{t('socialIns.reference')}</th><th className="is-num">{t('payH3.amount')}</th><th>{t('emp360.col_status')}</th><th />
                </tr></thead>
                <tbody>
                  {(payQ.data ?? []).map((p) => (
                    <tr key={p.id} style={{ opacity: p.status === 'void' ? 0.55 : 1 }}>
                      <td><bdi dir="ltr">{p.number}</bdi></td>
                      <td><bdi dir="ltr">{p.date}</bdi></td>
                      <td>{names[p.scheme_code] ?? p.scheme_code}</td>
                      <td>{bankName(p.bank_account_id)}</td>
                      <td>{p.reference ?? '—'}</td>
                      <td className="is-num"><bdi dir="ltr">{fmtMoney(Number(p.amount))}</bdi></td>
                      <td><span className={`sb-pill ${p.status === 'void' ? 'sb-pill-muted' : 'sb-pill-good'}`}>{t(`socialIns.st_${p.status}`)}</span></td>
                      <td style={{ textAlign: 'end' }}>
                        {canWrite && p.status === 'posted' && <button type="button" className="sb-e360-link" onClick={() => setVoiding(p)} data-testid="social-void">{t('socialIns.void')}</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      {paying && <PayModal owed={paying} banks={banks.data ?? []} onClose={() => setPaying(null)} />}
      {voiding && <VoidModal payment={voiding} onClose={() => setVoiding(null)} />}
    </OceanPage>
  );
}

function PayModal({ owed, banks, onClose }: { owed: SocialOwed; banks: BankAccountRow[]; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [f, setF] = useState({ amount: owed.owed.toFixed(moneyDp()), date: new Date().toISOString().slice(0, 10), bank_account_id: '', reference: '' });
  const [err, setErr] = useState<string | null>(null);
  const bank = f.bank_account_id || banks[0]?.id || '';
  const amount = Number(f.amount) || 0;
  const pay = useMutation({
    mutationFn: () => getAdapter().payroll.paySocialInsurance({ scheme_code: owed.scheme_code, amount, bank_account_id: bank, date: f.date, reference: f.reference.trim() || null }),
    onSuccess: async () => { await refresh(); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  const ok = amount > 0 && amount <= owed.owed + moneyEpsilon() && !!bank && !!f.date;
  return (
    <Modal open onClose={onClose} title={t('socialIns.pay_title', { name: owed.scheme_name })}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3" data-testid="social-pay-modal">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <p className="sb-e360-muted" style={{ margin: 0 }}>{t('socialIns.owed_now')} <strong><bdi dir="ltr">{fmtMoney(owed.owed)}</bdi></strong></p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('payH3.amount')} type="number" min="0" step={moneyStep()} dir="ltr" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} data-testid="social-pay-amount" />
          <Input label={t('socialIns.date')} type="date" dir="ltr" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <Select label={t('payH3.paid_from')} value={bank} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })}
            options={banks.map((b) => ({ value: b.id, label: b.name }))} />
          <Input label={t('socialIns.reference')} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        </div>
        {amount > owed.owed + moneyEpsilon() && <p className="sb-alert sb-alert-danger" role="alert">{t('socialIns.too_much')}</p>}
        <p className="sb-info-note" style={{ fontSize: 13 }}>{t('socialIns.pay_posts')} <bdi dir="ltr"><strong>Dr 2370 / Cr {t('payOcean.bank')}</strong></bdi></p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pay.isPending}>{t('common.cancel')}</Button>
          <Button disabled={!ok || pay.isPending} onClick={() => { setErr(null); pay.mutate(); }} data-testid="social-pay-save">
            <Landmark size={15} aria-hidden="true" /> {pay.isPending ? t('payOcean.posting') : t('socialIns.pay')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function VoidModal({ payment, onClose }: { payment: SocialPayment; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const v = useMutation({
    mutationFn: () => getAdapter().payroll.voidSocialPayment(payment.id, reason.trim()),
    onSuccess: async () => { await refresh(); onClose(); },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Modal size="dialog" open onClose={onClose} title={t('socialIns.void_title', { number: payment.number })}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-3">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        <p className="sb-e360-muted" style={{ margin: 0 }}>{t('socialIns.void_hint')}</p>
        <Input label={t('socialIns.void_reason')} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="social-void-reason" />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" disabled={!reason.trim() || v.isPending} onClick={() => { setErr(null); v.mutate(); }} data-testid="social-void-save">{t('socialIns.void')}</Button>
        </div>
      </div>
    </Modal>
  );
}
