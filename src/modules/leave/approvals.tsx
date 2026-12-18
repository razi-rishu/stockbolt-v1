/**
 * Leave approvals (HRMS H2): requests waiting for the signed-in user (their
 * step of the chain, or every pending one for HR). Approve, return for
 * correction, reject (both need a reason) or delegate to a colleague.
 * The database decides who may act; this screen only offers the actions.
 */
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Check, CornerUpLeft, Forward, Paperclip, X, AlertTriangle } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Modal } from '@/ui/modal';
import { Button } from '@/ui/button';
import { EMPLOYEE_FILE_TYPES, type LeaveInboxRow, type TeamMember } from '@/data/adapter';
import { fmtDays } from './leave-helpers';
import { LoadingSkeleton } from '@/ui/states';

type Act = 'approve' | 'reject' | 'return' | 'delegate';

export function ApprovalsTab({ isHr }: { isHr: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const q = useQuery<LeaveInboxRow[]>({ queryKey: ['leave-inbox'], queryFn: () => getAdapter().leave.inbox() });
  const team = useQuery<TeamMember[]>({ queryKey: ['team', company_id], queryFn: () => getAdapter().team.list(false) });
  const [acting, setActing] = useState<{ row: LeaveInboxRow; act: Act } | null>(null);
  const [note, setNote] = useState('');
  const [to, setTo] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [attachFor, setAttachFor] = useState<LeaveInboxRow | null>(null);
  const refresh = () => { for (const k of ['leave-inbox', 'hr-context', 'leave-calendar', 'leave-requests', 'my-leave']) qc.invalidateQueries({ queryKey: [k] }); };

  const act = useMutation({
    mutationFn: ({ row, a }: { row: LeaveInboxRow; a: Act }) => getAdapter().leave.act(row.id, a, note || null, a === 'delegate' ? to : null),
    onSuccess: () => { setActing(null); setNote(''); setTo(''); setErr(null); refresh(); },
    onError: (e: Error) => setErr(e.message),
  });
  const attach = useMutation({
    mutationFn: ({ row, f }: { row: LeaveInboxRow; f: File }) => getAdapter().employees.uploadDocument(company_id!, row.employee_id, 'medical', f, row.id),
    onSuccess: () => { setAttachFor(null); refresh(); },
    onError: (e: Error) => setErr(e.message),
  });

  const rows = q.data ?? [];
  if (q.isLoading) return <LoadingSkeleton />;

  return (
    <div className="flex flex-col gap-3" data-testid="leave-approvals">
      {err && !acting && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
      {rows.length === 0 ? <div className="sb-card sb-empty">{t('leave.inbox_empty')}</div> : rows.map((r) => (
        <div key={r.id} className={`sb-card sb-leave-inbox${r.escalated ? ' is-late' : ''}`} data-testid="leave-inbox-row">
          <div className="sb-leave-inbox-main">
            <p style={{ margin: 0, fontWeight: 600 }}>{r.employee} {r.code && <bdi dir="ltr" className="sb-acct-code">{r.code}</bdi>}</p>
            <p className="sb-e360-muted" style={{ margin: 0 }}>{[r.branch, r.department].filter(Boolean).join(' · ')}</p>
            <p style={{ margin: '6px 0 0' }}>
              <strong>{r.leave_type}</strong> · <bdi dir="ltr">{r.date_from}</bdi>{r.date_to !== r.date_from && <> → <bdi dir="ltr">{r.date_to}</bdi></>}
              {' '}· <bdi dir="ltr">{fmtDays(r.days)}</bdi> {t('leave.days')}{r.half_day !== 'none' && <> ({t(`leave.half_${r.half_day}`)})</>}
            </p>
            {r.reason && <p className="sb-leave-note" style={{ margin: '4px 0 0' }}>{r.reason}</p>}
            <p className="sb-e360-muted" style={{ margin: '4px 0 0' }}>
              {t('leave.step_of', { step: r.step, steps: r.steps, who: t(`leave.kind_${r.step_kind}`) })}
              {r.escalated && <span className="sb-pill sb-pill-warn" style={{ marginInlineStart: 6 }}><AlertTriangle size={11} aria-hidden="true" /> {t('leave.overdue')}</span>}
              {r.has_document && <span className="sb-pill sb-pill-good" style={{ marginInlineStart: 6 }}><Paperclip size={11} aria-hidden="true" /> {t('leave.has_doc')}</span>}
            </p>
          </div>
          <div className="sb-leave-inbox-actions">
            <Button size="sm" variant="primary" disabled={act.isPending} onClick={() => { setErr(null); act.mutate({ row: r, a: 'approve' }); }} data-testid="leave-approve">
              <Check size={15} aria-hidden="true" /> {t('leave.approve')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setErr(null); setActing({ row: r, act: 'return' }); }}><CornerUpLeft size={15} aria-hidden="true" /> {t('leave.return')}</Button>
            <Button size="sm" variant="ghost" style={{ color: 'var(--sb-danger)' }} onClick={() => { setErr(null); setActing({ row: r, act: 'reject' }); }}><X size={15} aria-hidden="true" /> {t('leave.reject')}</Button>
            {r.step_kind !== 'hr' && <Button size="sm" variant="ghost" onClick={() => { setErr(null); setActing({ row: r, act: 'delegate' }); }}><Forward size={15} aria-hidden="true" /> {t('leave.delegate')}</Button>}
            {isHr && !r.has_document && (
              <Button size="sm" variant="ghost" disabled={attach.isPending} onClick={() => { setAttachFor(r); fileRef.current?.click(); }}><Paperclip size={15} aria-hidden="true" /> {t('leave.attach')}</Button>
            )}
          </div>
        </div>
      ))}
      <input ref={fileRef} type="file" hidden accept={EMPLOYEE_FILE_TYPES.join(',')}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && attachFor) attach.mutate({ row: attachFor, f }); }} />

      {acting && (
        <Modal size="dialog" open onClose={() => setActing(null)} title={t(`leave.${acting.act}_title`, { name: acting.row.employee })}>
          <div className="sb-ocean sb-modal-form flex flex-col gap-3">
            {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
            {acting.act === 'delegate' && (
              <label className="sb-gc-field">
                <span className="sb-gc-label">{t('leave.delegate_to')}</span>
                <select className="sb-team-select" value={to} onChange={(e) => setTo(e.target.value)} data-testid="leave-delegate-to">
                  <option value="">{t('leave.pick_employee')}</option>
                  {(team.data ?? []).filter((m) => m.is_active && m.employee_id !== acting.row.employee_id)
                    .map((m) => <option key={m.employee_id} value={m.employee_id}>{m.code ? `${m.code} · ${m.name}` : m.name}</option>)}
                </select>
                <span className="sb-team-muted">{t('leave.delegate_hint')}</span>
              </label>
            )}
            <label className="sb-gc-field">
              <span className="sb-gc-label">{acting.act === 'delegate' ? t('leave.note_optional') : t('leave.reason_required')}</span>
              <textarea className="sb-e360-notes" rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} data-testid="leave-act-note" />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setActing(null)}>{t('common.cancel')}</Button>
              <Button variant="primary" disabled={act.isPending || (acting.act !== 'delegate' && !note.trim()) || (acting.act === 'delegate' && !to)}
                onClick={() => act.mutate({ row: acting.row, a: acting.act })} data-testid="leave-act-confirm">
                {t(`leave.${acting.act}`)}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
