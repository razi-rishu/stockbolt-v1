/**
 * HR overview (2026-12) — the cards on the company HR page. Presentational
 * only: every figure arrives already derived (overview-data.ts).
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { ChevronRight } from 'lucide-react';
import type { LeaveInboxRow } from '@/data/adapter';
import { fmtDays } from '../../leave/leave-helpers';
import type { DocKey } from '../employee-360/insights';
import type { HrEvent, PayMonth, Slice, TypeDays } from './overview-data';

const PALETTE = ['var(--ch-1)', 'var(--ch-2)', 'var(--ch-3)', 'var(--ch-4)', 'var(--ch-5)', 'var(--ch-6)', 'var(--ch-7)'];
const TOOLTIP = { borderRadius: 12, border: '1px solid var(--sb-border)', fontSize: 12 };

export function Kpi({ icon, tone, label, value, note, to }: {
  icon: React.ReactNode; tone: string; label: string; value: React.ReactNode; note?: React.ReactNode; to?: string;
}) {
  const body = (
    <>
      <span className="sb-e360-kpi-icon" aria-hidden="true">{icon}</span>
      <span className="sb-e360-kpi-num">{value}</span>
      <span className="sb-e360-kpi-label">{label}</span>
      {note && <span className="sb-e360-kpi-note">{note}</span>}
    </>
  );
  return to
    ? <Link to={to} className="sb-card sb-e360-kpi sb-hro-kpi-link" data-tone={tone}>{body}</Link>
    : <div className="sb-card sb-e360-kpi" data-tone={tone}>{body}</div>;
}

export function CardHead({ icon, title, to, linkLabel }: { icon: React.ReactNode; title: string; to?: string; linkLabel?: string }) {
  const { t } = useTranslation();
  return (
    <p className="sb-e360-sec">{icon} {title}
      {to && <Link to={to} className="sb-e360-link sb-e360-more">{linkLabel ?? t('emp360.view')} <ChevronRight size={14} className="sb-e360-flip" aria-hidden="true" /></Link>}
    </p>
  );
}

export function WorkforceDonut({ slices, total }: { slices: Slice[]; total: number }) {
  const { t } = useTranslation();
  if (slices.length === 0) return <p className="sb-e360-muted">{t('hrOv.no_staff')}</p>;
  return (
    <div className="sb-dash-donut-row">
      <div style={{ position: 'relative', width: 148, height: 148, flexShrink: 0 }} dir="ltr">
        <PieChart width={148} height={148}>
          <Pie data={slices} dataKey="count" nameKey="label" innerRadius={46} outerRadius={70} paddingAngle={2} stroke="none" cornerRadius={4} isAnimationActive={false}>
            {slices.map((s, i) => <Cell key={s.key} fill={PALETTE[i % PALETTE.length]} />)}
          </Pie>
          <Tooltip contentStyle={TOOLTIP} />
        </PieChart>
        <div className="sb-dash-donut-center">
          <span className="sb-dash-mini-label">{t('hrOv.people')}</span>
          <bdi dir="ltr" className="sb-dash-mini-val">{total}</bdi>
        </div>
      </div>
      <ul className="sb-dash-donut-legend">
        {slices.map((s, i) => (
          <li key={s.key}>
            <i style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="sb-dash-ellipsis" style={{ flex: 1 }}>{s.label}</span>
            <bdi dir="ltr" className="sb-fx-name">{total > 0 ? Math.round((s.count / total) * 100) : 0}%</bdi>
            <bdi dir="ltr" className="sb-dash-num">{s.count}</bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EventList({ events, idLabel, limit = 7 }: { events: HrEvent[]; idLabel: string; limit?: number }) {
  const { t } = useTranslation();
  if (events.length === 0) return <p className="sb-e360-muted">{t('hrOv.no_events')}</p>;
  const docLabel = (d?: DocKey) => (d === 'emirates_id' ? idLabel : d ? t(`emp360.doc_${d}`) : '');
  const text = (e: HrEvent) => {
    switch (e.kind) {
      case 'leave': return t('hrOv.ev_leave', { type: e.leave_type });
      case 'doc_expired': return t('emp360.up_doc_expired', { doc: docLabel(e.doc), count: -e.days });
      case 'doc_soon': return t('emp360.up_doc_soon', { doc: docLabel(e.doc), count: e.days });
      case 'probation': return t('emp360.up_probation');
      case 'contract_ended': return t('emp360.up_contract_ended');
      case 'contract_end': return t('emp360.up_contract_end');
      case 'anniversary': return t('emp360.up_anniversary', { count: e.years ?? 1 });
      default: return t('emp360.up_doc_later', { doc: docLabel(e.doc) });
    }
  };
  const tone = (e: HrEvent) => (e.kind === 'doc_expired' || e.kind === 'contract_ended' ? 'bad' : e.kind === 'doc_soon' ? 'warn' : 'info');
  return (
    <ul className="sb-e360-events" data-testid="hro-events">
      {events.slice(0, limit).map((e) => (
        <li key={`${e.kind}-${e.employee_id}-${e.doc ?? ''}-${e.date}`} data-tone={tone(e)}>
          <span className="sb-e360-ev-dot" aria-hidden="true" style={e.kind === 'leave' && e.color ? { background: e.color } : undefined} />
          <span className="sb-e360-ev-text">
            <Link to={`/payroll/employees/${e.employee_id}`} className="sb-hro-name">{e.name}</Link>
            <small>{text(e)}</small>
          </span>
          <span className="sb-e360-ev-date"><bdi dir="ltr">{e.date}{e.kind === 'leave' && e.date_to && e.date_to !== e.date ? ` → ${e.date_to}` : ''}</bdi></span>
        </li>
      ))}
    </ul>
  );
}

export function LeaveTypeBars({ rows, nameOf }: { rows: TypeDays[]; nameOf: (n: string) => string }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <p className="sb-e360-muted">{t('hrOv.no_leave_year')}</p>;
  const max = Math.max(1, ...rows.map((r) => r.days));
  return (
    <ul className="sb-e360-lbars">
      {rows.slice(0, 6).map((r) => (
        <li key={r.leave_type}>
          <span className="sb-e360-lbar-name">{nameOf(r.leave_type)}</span>
          <span className="sb-e360-lbar" aria-hidden="true"><span style={{ width: `${Math.round((r.days / max) * 100)}%`, background: r.color || undefined }} /></span>
          <span className="sb-e360-lbar-num">{t('hrOv.days_people', { days: fmtDays(r.days), count: r.people })}</span>
        </li>
      ))}
    </ul>
  );
}

export function PayBars({ months, money }: { months: PayMonth[]; money: (n: number) => string }) {
  const max = Math.max(1, ...months.map((m) => m.net));
  return (
    <div className="sb-hro-paybars" dir="ltr" aria-hidden="true">
      {months.map((m, i) => (
        <div key={m.key} className={i === months.length - 1 ? 'is-last' : undefined} title={`${m.key}: ${money(m.net)}`}>
          <span style={{ height: `${Math.max(6, Math.round((m.net / max) * 100))}%` }} />
          <small>{String(m.month).padStart(2, '0')}/{String(m.year).slice(2)}</small>
        </div>
      ))}
    </div>
  );
}

export function ApprovalList({ rows }: { rows: LeaveInboxRow[] }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <p className="sb-e360-muted">{t('hrOv.no_pending')}</p>;
  return (
    <ul className="sb-e360-events" data-testid="hro-pending">
      {rows.slice(0, 5).map((r) => (
        <li key={r.id} data-tone={r.escalated ? 'warn' : 'info'}>
          <span className="sb-e360-ev-dot" aria-hidden="true" />
          <span className="sb-e360-ev-text">
            <span className="sb-hro-name">{r.employee}</span>
            <small>{r.leave_type} · {t('hrOv.n_days', { days: fmtDays(Number(r.days)) })}</small>
          </span>
          <span className="sb-e360-ev-date"><bdi dir="ltr">{r.date_from}</bdi></span>
        </li>
      ))}
    </ul>
  );
}
