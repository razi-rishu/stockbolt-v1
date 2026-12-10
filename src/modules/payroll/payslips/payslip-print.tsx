/**
 * Payslips (HRMS H3.4) — /print/payslips/:runId[?employee=<id>].
 * One page per employee, English and Arabic side by side, no app layout.
 * Payroll users (payroll.read) only; employees reading their own payslip is
 * self-service (H4). A draft run prints marked DRAFT so it is not handed out.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n from 'i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { isNative } from '@/lib/platform';
import { shareCurrentPageAsPdf } from '@/native/document';
import type { BranchRow, Company, EmployeeRow, PayrollLineComponent, PayrollRunItemRow, PayrollRunRow, SalaryComponent } from '@/data/adapter';
import { buildSlip, type SlipLine } from './payslip-lines';
import './payslip.css';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const mask = (v: string | null) => (v && v.length > 4 ? `•••• ${v.slice(-4)}` : v ?? '');

export default function PayslipPrintPage() {
  const { runId } = useParams<{ runId: string }>();
  const [sp] = useSearchParams();
  const only = sp.get('employee');
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const en = i18n.getFixedT('en', undefined, 'payslip');
  const ar = i18n.getFixedT('ar', undefined, 'payslip');

  const run = useQuery<PayrollRunRow | null>({ queryKey: ['payroll_run', runId], queryFn: () => getAdapter().payroll.getRun(runId!), enabled: !!runId });
  const items = useQuery<PayrollRunItemRow[]>({ queryKey: ['payroll_run_items', runId], queryFn: () => getAdapter().payroll.getItems(runId!), enabled: !!runId });
  const comps = useQuery<PayrollLineComponent[]>({ queryKey: ['payroll_line_components', runId], queryFn: () => getAdapter().payroll.lineComponents(runId!), enabled: !!runId });
  const salComps = useQuery<SalaryComponent[]>({ queryKey: ['salary-components'], queryFn: () => getAdapter().payroll.listComponents() });
  const emps = useQuery<EmployeeRow[]>({ queryKey: ['employees', company_id, true], queryFn: () => getAdapter().employees.list(company_id!, { includeInactive: true }), enabled: !!company_id });
  const branches = useQuery<BranchRow[]>({ queryKey: ['e360-branches', company_id], queryFn: () => getAdapter().branches.list(company_id!), enabled: !!company_id });
  const company = useQuery<Company | null>({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!) as Promise<Company | null>, enabled: !!company_id });

  const empMap = useMemo(() => Object.fromEntries((emps.data ?? []).map((e) => [e.id, e])), [emps.data]);
  const loading = [run, items, comps, emps, company].some((q) => q.isLoading);
  if (loading) return <div className="sb-slip-msg">{t('common.loading')}</div>;
  const r = run.data;
  if (!r || !company.data) return <div className="sb-slip-msg">{t('payslip.not_found', { lng: i18n.language })}</div>;

  const lines = (items.data ?? []).filter((i) => !only || i.employee_id === only)
    .sort((a, b) => (empMap[a.employee_id]?.code ?? '').localeCompare(empMap[b.employee_id]?.code ?? ''));
  const period = (lng: 'en' | 'ar') => new Date(r.period_year, r.period_month - 1, 1).toLocaleString(lng === 'ar' ? 'ar' : 'en-US', { month: 'long', year: 'numeric', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions);
  const nameAr = (id: string | null) => (salComps.data ?? []).find((c) => c.id === id)?.name_ar ?? null;
  const co = company.data;
  const fileName = `payslips-${r.run_number}${only ? `-${empMap[only]?.code ?? only.slice(0, 6)}` : ''}.pdf`;

  const Row = ({ l }: { l: SlipLine }) => (
    <tr>
      <td>{l.label_key ? en(l.label_key) : l.name}</td>
      <td className="num"><bdi dir="ltr">{fmt(l.amount)}</bdi></td>
      <td className="ar" dir="rtl">{l.label_key ? ar(l.label_key) : (l.name_ar || l.name)}</td>
    </tr>
  );
  const Both = ({ k, v }: { k: string; v?: React.ReactNode }) => (
    <div className="sb-slip-kv"><span>{en(k)}</span><strong>{v || '—'}</strong><span dir="rtl">{ar(k)}</span></div>
  );

  return (
    <div className="sb-slip-root">
      <div data-print-hide className="sb-slip-bar">
        <button type="button" onClick={() => navigate(-1)}>{t('common.close')}</button>
        <button type="button" className="primary" onClick={() => window.print()} data-testid="slip-print">{t('payslip.print_btn', { lng: i18n.language })}</button>
        {isNative() && <button type="button" className="share" onClick={() => void shareCurrentPageAsPdf(fileName)}>{t('payslip.share_btn', { lng: i18n.language })}</button>}
      </div>
      {lines.length === 0 && <div className="sb-slip-msg">{t('payslip.no_lines', { lng: i18n.language })}</div>}
      {lines.map((item) => {
        const e = empMap[item.employee_id];
        const slip = buildSlip(item, (comps.data ?? []).filter((c) => c.run_item_id === item.id), nameAr);
        const branch = (branches.data ?? []).find((b) => b.id === (item.branch_id ?? e?.branch_id))?.name;
        const calc = item.calc;
        return (
          <section key={item.id} className="sb-slip" data-testid="payslip">
            {r.status === 'draft' && <div className="sb-slip-draft" aria-hidden="true">{en('draft')} · {ar('draft')}</div>}
            {r.status === 'void' && <div className="sb-slip-draft" aria-hidden="true">{en('void')} · {ar('void')}</div>}
            <header className="sb-slip-head">
              <div>
                <h1>{co.name}</h1>
                {co.address && <p>{co.address}</p>}
              </div>
              {co.logo_url && <img src={co.logo_url} alt="" className="sb-slip-logo" />}
              <div dir="rtl" className="ar-head">
                <h1>{co.name_ar || co.name}</h1>
                {(co.address_ar || co.address) && <p>{co.address_ar || co.address}</p>}
              </div>
            </header>
            <div className="sb-slip-title">
              <span>{en('title')} — {period('en')}</span>
              <bdi dir="ltr" className="no">{r.run_number}</bdi>
              <span dir="rtl">{ar('title')} — {period('ar')}</span>
            </div>
            <div className="sb-slip-grid">
              <Both k="employee" v={<>{e?.name}{e?.name_ar ? <span dir="rtl"> · {e.name_ar}</span> : null}</>} />
              <Both k="code" v={e?.code ? <bdi dir="ltr">{e.code}</bdi> : undefined} />
              <Both k="designation" v={e?.designation ?? undefined} />
              <Both k="department" v={e?.department ?? undefined} />
              <Both k="branch" v={branch} />
              <Both k="joined" v={e?.joining_date ? <bdi dir="ltr">{e.joining_date}</bdi> : undefined} />
              <Both k="paid_days" v={calc ? (calc.full_month ? en('full_month') : <bdi dir="ltr">{calc.paid_from} → {calc.paid_to}</bdi>) : undefined} />
              <Both k="bank" v={e?.iban ? <bdi dir="ltr">{[e.bank_name, mask(e.iban)].filter(Boolean).join(' · ')}</bdi> : e?.bank_name ?? undefined} />
            </div>
            <div className="sb-slip-tables">
              <table>
                <thead><tr><th>{en('earnings')}</th><th className="num">{en('amount')}</th><th className="ar" dir="rtl">{ar('earnings')}</th></tr></thead>
                <tbody>{slip.earnings.map((l) => <Row key={l.key} l={l} />)}</tbody>
                <tfoot><tr><td>{en('gross')}</td><td className="num"><bdi dir="ltr">{fmt(slip.gross)}</bdi></td><td className="ar" dir="rtl">{ar('gross')}</td></tr></tfoot>
              </table>
              <table>
                <thead><tr><th>{en('deductions')}</th><th className="num">{en('amount')}</th><th className="ar" dir="rtl">{ar('deductions')}</th></tr></thead>
                <tbody>{slip.deductions.length ? slip.deductions.map((l) => <Row key={l.key} l={l} />)
                  : <tr><td colSpan={3} className="none">{en('none')} · <span dir="rtl">{ar('none')}</span></td></tr>}</tbody>
                <tfoot><tr><td>{en('total_deductions')}</td><td className="num"><bdi dir="ltr">{fmt(slip.total_deductions)}</bdi></td><td className="ar" dir="rtl">{ar('total_deductions')}</td></tr></tfoot>
              </table>
            </div>
            {calc && (calc.unpaid_days > 0 || calc.partly_paid_days > 0) && (
              <p className="sb-slip-note">
                {en('leave_note', { unpaid: calc.unpaid_days, partly: calc.partly_paid_days })}
                <span dir="rtl"> · {ar('leave_note', { unpaid: calc.unpaid_days, partly: calc.partly_paid_days })}</span>
              </p>
            )}
            <div className="sb-slip-net" data-testid="payslip-net">
              <span>{en('net')}</span>
              <strong><bdi dir="ltr">{co.base_currency ?? ''} {fmt(slip.net)}</bdi></strong>
              <span dir="rtl">{ar('net')}</span>
            </div>
            <footer className="sb-slip-foot">
              <div><span>{en('employee_sign')}</span><span dir="rtl">{ar('employee_sign')}</span></div>
              <div><span>{en('employer_sign')}</span><span dir="rtl">{ar('employer_sign')}</span></div>
              <p>{en('generated')} · <span dir="rtl">{ar('generated')}</span></p>
            </footer>
          </section>
        );
      })}
    </div>
  );
}
