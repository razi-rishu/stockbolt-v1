/**
 * Employee page (2026-12) — Overview, the section that opens first: a few
 * figures, leave balance, what needs attention, what is coming up and a short
 * payroll summary. Every figure is read from where it already lives (pay
 * fields, payroll lines, the leave engine); nothing is stored here.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, Banknote, CalendarCheck, CalendarClock, CalendarDays, ChevronRight, FileWarning, Palmtree, Wallet,
} from 'lucide-react';
import { fmtDays } from '../../leave/leave-helpers';
import { packageOf, type Draft } from './draft';
import { completion, isAlert, missingDetails, upcoming, type MissingKey, type Upcoming } from './insights';
import { LeaveBars, useEmployeeLeave } from './leave-section';
import { lineTotals, usePayLines } from './profile-view';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const COUNTED = ['confirmed', 'paid', 'posted'];

export type SectionKey = 'overview' | 'details' | 'leave' | 'payroll' | 'documents' | 'exit' | 'activity';

function Stat({ icon, tone, label, value, note }: { icon: React.ReactNode; tone: string; label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="sb-card sb-e360-kpi" data-tone={tone}>
      <span className="sb-e360-kpi-icon" aria-hidden="true">{icon}</span>
      <span className="sb-e360-kpi-num">{value}</span>
      <span className="sb-e360-kpi-label">{label}</span>
      {note && <span className="sb-e360-kpi-note">{note}</span>}
    </div>
  );
}

function CardHead({ icon, title, go, onGo }: { icon: React.ReactNode; title: string; go?: SectionKey; onGo: (s: SectionKey) => void }) {
  const { t } = useTranslation();
  return (
    <p className="sb-e360-sec">{icon} {title}
      {go && <button type="button" className="sb-e360-link sb-e360-more" onClick={() => onGo(go)}>
        {t('emp360.view')} <ChevronRight size={14} className="sb-e360-flip" aria-hidden="true" /></button>}
    </p>
  );
}

export function OverviewSection({ draft, employeeId, service, gcc, hasBranches, idLabel, canPay, canLeave, onGo, onEdit }: {
  draft: Draft; employeeId: string; service: string; gcc: boolean; hasBranches: boolean; idLabel: string;
  canPay: boolean; canLeave: boolean; onGo: (s: SectionKey) => void; onEdit?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  const leave = useEmployeeLeave(employeeId, draft, canLeave);
  const payQ = usePayLines(employeeId, canPay);
  const lines = (payQ.data ?? []).filter((l) => COUNTED.includes(l.run_status));
  const last = lines[0];
  const year = new Date().getFullYear();
  const paidYear = lines.filter((l) => l.period_year === year).reduce((s, l) => s + lineTotals(l).net, 0);
  const runsYear = lines.filter((l) => l.period_year === year).length;

  const opts = { gcc, hasBranches };
  const missing = missingDetails(draft, opts);
  const done = completion(draft, opts);
  const coming = upcoming(draft, { gcc });
  const alerts = coming.filter(isAlert);
  const later = coming.filter((u) => !isAlert(u));
  const firstLeave = leave.balances.find((b) => b.bal);

  const missLabel = (k: MissingKey) => ({
    phone: t('payOcean.f_phone'), nationality: t('emp360.f_nationality'), date_of_birth: t('emp360.f_dob'),
    gender: t('emp360.f_gender'), emergency_contact: t('emp360.f_emergency_name'), department: t('staff.f_department'),
    branch: t('emp360.f_branch'), employment_type: t('emp360.f_employment_type'), id_document: idLabel,
    passport: t('emp360.doc_passport'), visa: t('emp360.doc_visa'),
  })[k];
  const docLabel = (d?: string) => (d === 'emirates_id' ? idLabel : d ? t(`emp360.doc_${d}`) : '');
  const upText = (u: Upcoming) => {
    switch (u.kind) {
      case 'doc_expired': return t('emp360.up_doc_expired', { doc: docLabel(u.doc), count: -u.days });
      case 'doc_soon': return t('emp360.up_doc_soon', { doc: docLabel(u.doc), count: u.days });
      case 'doc_later': return t('emp360.up_doc_later', { doc: docLabel(u.doc) });
      case 'probation': return t('emp360.up_probation');
      case 'contract_ended': return t('emp360.up_contract_ended');
      case 'contract_end': return t('emp360.up_contract_end');
      default: return t('emp360.up_anniversary', { count: u.years ?? 1 });
    }
  };
  const upTone = (u: Upcoming) => (u.kind === 'doc_expired' || u.kind === 'contract_ended' ? 'bad' : u.kind === 'doc_soon' ? 'warn' : 'info');

  return (
    <div className="sb-e360-main" data-testid="e360-section-overview">
      <div className="sb-e360-kpis">
        {canPay && <Stat icon={<Banknote size={18} />} tone="brand" label={t('payOcean.package_month')} value={<bdi dir="ltr">{fmt(packageOf(draft))}</bdi>} />}
        <Stat icon={<CalendarCheck size={18} />} tone="good" label={t('payOcean.col_service')}
          value={service && service !== '—' ? service : '—'}
          note={draft.joining_date ? <>{t('emp360.since')} <bdi dir="ltr">{draft.joining_date}</bdi></> : undefined} />
        {canLeave && firstLeave && (
          <Stat icon={<Palmtree size={18} />} tone="warn" label={t('emp360.days_left', { type: ar && firstLeave.type.name_ar ? firstLeave.type.name_ar : firstLeave.type.name })}
            value={<bdi dir="ltr">{fmtDays(Number(firstLeave.bal!.available))}</bdi>}
            note={Number(firstLeave.bal!.pending) > 0 ? t('emp360.pending_days', { days: fmtDays(Number(firstLeave.bal!.pending)) }) : undefined} />
        )}
        <Stat icon={<FileWarning size={18} />} tone={missing.length ? 'bad' : 'good'} label={t('emp360.missing_details')}
          value={missing.length} note={t('emp360.profile_pct', { pct: done.pct })} />
      </div>

      <div className="sb-e360-two">
        <section className="sb-card sb-e360-card" data-testid="e360-attention">
          <CardHead icon={<AlertTriangle size={16} aria-hidden="true" />} title={t('emp360.needs_attention')} onGo={onGo} />
          {alerts.length === 0 && missing.length === 0 ? <p className="sb-e360-muted">{t('emp360.all_good')}</p> : (
            <ul className="sb-e360-events">
              {alerts.map((u) => (
                <li key={`${u.kind}-${u.doc ?? ''}`} data-tone={upTone(u)}>
                  <span className="sb-e360-ev-dot" aria-hidden="true" />
                  <span className="sb-e360-ev-text">{upText(u)}<small><bdi dir="ltr">{u.date}</bdi></small></span>
                  <button type="button" className="sb-e360-link" onClick={() => onGo('documents')}>{t('emp360.open')}</button>
                </li>
              ))}
              {missing.length > 0 && (
                <li data-tone="warn">
                  <span className="sb-e360-ev-dot" aria-hidden="true" />
                  <span className="sb-e360-ev-text">{t('emp360.details_missing', { count: missing.length })}
                    <small>{missing.slice(0, 4).map(missLabel).join(', ')}{missing.length > 4 ? '…' : ''}</small></span>
                  {onEdit && <button type="button" className="sb-e360-link" onClick={onEdit}>{t('emp360.complete')}</button>}
                </li>
              )}
            </ul>
          )}
        </section>

        <section className="sb-card sb-e360-card" data-testid="e360-coming-up">
          <CardHead icon={<CalendarClock size={16} aria-hidden="true" />} title={t('emp360.coming_up')} onGo={onGo} />
          {later.length === 0 ? <p className="sb-e360-muted">{t('emp360.nothing_coming')}</p> : (
            <ul className="sb-e360-events">
              {later.slice(0, 4).map((u) => (
                <li key={`${u.kind}-${u.doc ?? ''}`} data-tone="info">
                  <span className="sb-e360-ev-dot" aria-hidden="true" />
                  <span className="sb-e360-ev-text">{upText(u)}</span>
                  <bdi dir="ltr" className="sb-e360-ev-date">{u.date}</bdi>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {(canLeave || canPay) && (
        <div className="sb-e360-two">
          {canLeave && (
            <section className="sb-card sb-e360-card">
              <CardHead icon={<CalendarDays size={16} aria-hidden="true" />} title={t('emp360.leave_balance')} go="leave" onGo={onGo} />
              {leave.loading ? <p className="sb-e360-muted">{t('common.loading')}</p> : <LeaveBars balances={leave.balances} />}
            </section>
          )}
          {canPay && (
            <section className="sb-card sb-e360-card" data-testid="e360-pay-summary">
              <CardHead icon={<Wallet size={16} aria-hidden="true" />} title={t('emp360.payroll_summary')} go="payroll" onGo={onGo} />
              {lines.length === 0 ? <p className="sb-e360-muted">{payQ.isLoading ? t('common.loading') : t('emp360.payroll_none')}</p> : (
                <>
                  <div className="sb-e360-paysum">
                    <div><span>{t('emp360.last_net')}</span><strong><bdi dir="ltr">{fmt(lineTotals(last!).net)}</bdi></strong>
                      <small><bdi dir="ltr">{`${last!.period_year}-${String(last!.period_month).padStart(2, '0')}`}</bdi></small></div>
                    <div><span>{t('emp360.paid_year', { year })}</span><strong><bdi dir="ltr">{fmt(paidYear)}</bdi></strong>
                      <small>{t('emp360.runs_count', { count: runsYear })}</small></div>
                  </div>
                  <ul className="sb-e360-slips">
                    {lines.slice(0, 3).map((l) => (
                      <li key={l.id}>
                        <bdi dir="ltr">{`${l.period_year}-${String(l.period_month).padStart(2, '0')}`}</bdi>
                        <span className="sb-e360-muted-inline"><bdi dir="ltr">{l.run_number}</bdi></span>
                        <bdi dir="ltr" className="sb-e360-slip-amt">{fmt(lineTotals(l).net)}</bdi>
                        <Link to={`/print/payslips/${l.run_id}?employee=${employeeId}`} className="sb-e360-link">{t('payH3.payslip')}</Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
