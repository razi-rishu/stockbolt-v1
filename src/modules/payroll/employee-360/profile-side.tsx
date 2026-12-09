/**
 * Employee page (2026-12) — the profile card on the side of the read-only
 * view: photo, name, job, code and status, how to reach the person, where they
 * sit, the Edit button and a few quick actions. Read-only; every action opens
 * an existing flow (edit, leave form, payslip, documents, final settlement).
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Building2, CalendarDays, CalendarPlus, FileText, Mail, MessageCircle, Pencil, Phone, Upload, UserRoundCheck, UserRoundCog,
} from 'lucide-react';
import { personLabel } from '../../settings/team/team-lists';
import { initials, type Draft } from './draft';
import { usePhotoUrl } from './id-card';
import type { EmployeeRefs } from './refs';

/** Digits only, for tel: and wa.me links. */
export const phoneDigits = (p: string) => p.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');

export interface QuickActions {
  onEdit?: () => void;
  onRecordLeave?: () => void;
  payslipHref?: string | null;
  onDocuments?: () => void;
  /** phase183 — start the exit, or open it (label says which). */
  onExit?: () => void;
  exitLabel?: string;
}

export function ProfileSide({ draft, refs, service, photoPath, actions, leaving }: {
  draft: Draft; refs: EmployeeRefs; service: string; photoPath: string | null; actions: QuickActions;
  /** phase183 — last working day of an open exit. */
  leaving?: string | null;
}) {
  const { t } = useTranslation();
  const url = usePhotoUrl(photoPath);
  const mgr = refs.team.find((m) => m.employee_id === draft.reports_to_id);
  const branch = refs.branches.find((b) => b.id === draft.branch_id)?.name;
  const wh = refs.warehouses.find((w) => w.id === draft.warehouse_id)?.name;
  const place = [branch, wh].filter(Boolean).join(' · ');
  const tel = phoneDigits(draft.phone);
  const quick = [
    actions.onRecordLeave && { key: 'leave', icon: <CalendarPlus size={15} />, label: t('leave.record'), onClick: actions.onRecordLeave },
    actions.payslipHref && { key: 'payslip', icon: <FileText size={15} />, label: t('emp360.qa_last_payslip'), href: actions.payslipHref },
    actions.onDocuments && { key: 'docs', icon: <Upload size={15} />, label: t('emp360.qa_upload'), onClick: actions.onDocuments },
    actions.onExit && { key: 'exit', icon: <UserRoundCheck size={15} />, label: actions.exitLabel ?? '', onClick: actions.onExit },
  ].filter(Boolean) as { key: string; icon: React.ReactNode; label: string; onClick?: () => void; href?: string }[];

  return (
    <div className="sb-card sb-e360-pf" data-testid="e360-profile-card">
      <div className="sb-e360-pf-head">
        <div className="sb-e360-avatar sb-e360-pf-avatar">
          {url ? <img src={url} alt="" /> : <span aria-hidden="true">{initials(draft.name)}</span>}
          <span className={`sb-e360-pf-presence ${draft.is_active ? 'is-on' : ''}`} aria-hidden="true" />
        </div>
        <p className="sb-e360-name">{draft.name}</p>
        {draft.name_ar.trim() && <p className="sb-e360-sub" dir="rtl">{draft.name_ar}</p>}
        {draft.designation.trim() && <p className="sb-e360-sub">{draft.designation}</p>}
        <div className="sb-e360-pf-chips">
          {draft.code.trim() && <span className="sb-pill sb-pill-brand"><bdi dir="ltr">{draft.code}</bdi></span>}
          <span className={`sb-pill ${draft.is_active ? 'sb-pill-good' : 'sb-pill-muted'}`}>
            {draft.is_active ? t('common.active') : t('payOcean.inactive')}
          </span>
          {leaving && <span className="sb-pill sb-pill-warn" data-testid="e360-leaving">{t('exitH6.leaving_on')} <bdi dir="ltr">{leaving}</bdi></span>}
        </div>
      </div>

      <ul className="sb-e360-pf-list">
        <li className={tel ? undefined : 'is-empty'}><Phone size={15} aria-hidden="true" />
          {tel ? <a href={`tel:${tel}`}><bdi dir="ltr">{draft.phone}</bdi></a> : t('emp360.no_phone')}</li>
        <li className={draft.email.trim() ? undefined : 'is-empty'}><Mail size={15} aria-hidden="true" />
          {draft.email.trim() ? <a href={`mailto:${draft.email.trim()}`}><bdi dir="ltr">{draft.email}</bdi></a> : t('emp360.no_email')}</li>
        <li className={mgr ? undefined : 'is-empty'}><UserRoundCog size={15} aria-hidden="true" />
          {mgr ? <span>{t('emp360.reports_to_x')} <Link to={`/payroll/employees/${mgr.employee_id}`}>{personLabel(mgr)}</Link></span> : t('emp360.no_manager')}</li>
        <li className={draft.joining_date ? undefined : 'is-empty'}><CalendarDays size={15} aria-hidden="true" />
          {draft.joining_date ? <span>{t('emp360.joined_x')} <bdi dir="ltr">{draft.joining_date}</bdi>{service && service !== '—' ? ` · ${service}` : ''}</span> : t('emp360.no_joining')}</li>
        <li className={place ? undefined : 'is-warn'}><Building2 size={15} aria-hidden="true" />
          {place || t('emp360.no_place')}</li>
      </ul>

      {actions.onEdit && (
        <button type="button" className="sb-e360-pf-edit" onClick={actions.onEdit} data-testid="e360-edit">
          <Pencil size={15} aria-hidden="true" /> {t('emp360.edit_profile')}
        </button>
      )}
      {tel && (
        <div className="sb-e360-pf-reach">
          <a className="sb-e360-pf-btn" href={`tel:${tel}`}><Phone size={14} aria-hidden="true" /> {t('emp360.call')}</a>
          <a className="sb-e360-pf-btn is-wa" href={`https://wa.me/${tel.replace('+', '')}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={14} aria-hidden="true" /> {t('emp360.whatsapp')}</a>
        </div>
      )}

      {quick.length > 0 && (
        <div className="sb-e360-pf-quick">
          <p className="sb-e360-subsec">{t('emp360.quick_actions')}</p>
          <ul>
            {quick.map((q) => (
              <li key={q.key}>
                {q.href
                  ? <Link to={q.href} className="sb-e360-pf-qa" data-testid={`e360-qa-${q.key}`}>{q.icon}{q.label}</Link>
                  : <button type="button" className="sb-e360-pf-qa" onClick={q.onClick} data-testid={`e360-qa-${q.key}`}>{q.icon}{q.label}</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
