/**
 * phase183 (H6) — an employee leaving. Start exit (type, notice date, last
 * working day) → checklist → final payroll run → settlement. The window shows
 * the exit, lets HR change or cancel it while it is open, and hands the money
 * part to ExitSettlement (payroll users only).
 *
 * The last working day is what payroll pays up to; nothing here posts until
 * the settlement.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { EXIT_CHECKS, LEAVING_REASONS, type EmployeeExit, type ExitFields, type LeavingReason } from '@/data/adapter';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { Select } from '@/ui/select';
import { ExitSettlement } from './exit-settlement';

/** Lists that show who is leaving (End of service page, employee list). */
const EXIT_LISTS = ['employee-exits', 'employees', 'gratuity-estimates'];
const today = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Type, notice date, last working day, notes — used to start and to change an exit. */
function ExitFieldsForm({ value, onChange, country }: { value: ExitFields; onChange: (v: ExitFields) => void; country: string }) {
  const { t } = useTranslation();
  const days = value.notice_date && value.last_working_day ? daysBetween(value.notice_date, value.last_working_day) : null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Select label={t('exitH6.type')} value={value.exit_type} data-testid="exit-type"
          onChange={(e) => onChange({ ...value, exit_type: e.target.value as LeavingReason })}
          options={LEAVING_REASONS.map((k) => ({ value: k, label: t(`payEos.lr_${k}`) }))} />
      </div>
      <Input label={t('exitH6.notice_date')} type="date" value={value.notice_date} data-testid="exit-notice"
        onChange={(e) => onChange({ ...value, notice_date: e.target.value })} />
      <Input label={t('exitH6.last_day')} type="date" value={value.last_working_day} data-testid="exit-last-day"
        onChange={(e) => onChange({ ...value, last_working_day: e.target.value })}
        hint={days != null && days >= 0 ? t('exitH6.notice_days', { count: days }) : undefined} />
      <p className="sm:col-span-2 sb-info-note" style={{ fontSize: 13 }}>
        {t('exitH6.notice_rule')} {t(`exitH6.notice_${['AE', 'SA', 'BH', 'OM', 'KW', 'QA', 'IN'].includes(country) ? country : 'other'}`)}
      </p>
      <div className="sm:col-span-2">
        <Input label={t('exitH6.notes')} value={value.notes ?? ''} onChange={(e) => onChange({ ...value, notes: e.target.value })} />
      </div>
    </div>
  );
}

export function StartExitModal({ employeeId, name, country, onClose }: {
  employeeId: string; name: string; country: string; onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [f, setF] = useState<ExitFields>({ exit_type: 'resignation', notice_date: today(), last_working_day: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => getAdapter().payroll.startExit(employeeId, f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee-exit', employeeId] }); qc.invalidateQueries({ queryKey: ['employee'] }); for (const k of EXIT_LISTS) qc.invalidateQueries({ queryKey: [k] }); onClose(); },
    onError: (e: Error) => setError(e.message),
  });
  const ok = !!f.notice_date && !!f.last_working_day && f.last_working_day >= f.notice_date;
  return (
    <Modal open onClose={onClose} title={t('exitH6.start_title', { name })} width="md">
      <div className="sb-ocean sb-modal-form flex flex-col gap-4" data-testid="exit-start">
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <p className="sb-info-note" style={{ fontSize: 13 }}>{t('exitH6.start_hint')}</p>
        <ExitFieldsForm value={f} onChange={setF} country={country} />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={start.isPending}>{t('common.cancel')}</Button>
          <Button onClick={() => start.mutate()} disabled={!ok || start.isPending} data-testid="exit-start-save">
            {start.isPending ? t('common.saving') : t('exitH6.start')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ExitWindow({ exit, name, country, canWrite, canPay, canPayWrite, onClose }: {
  exit: EmployeeExit; name: string; country: string; canWrite: boolean; canPay: boolean; canPayWrite: boolean; onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const open = exit.status === 'open';
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<ExitFields>({ exit_type: exit.exit_type, notice_date: exit.notice_date, last_working_day: exit.last_working_day, notes: exit.notes });
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['employee-exit', exit.employee_id] });
    qc.invalidateQueries({ queryKey: ['exit-sheet', exit.id] });
    qc.invalidateQueries({ queryKey: ['employee'] });
    for (const k of EXIT_LISTS) qc.invalidateQueries({ queryKey: [k] });
  };
  const fail = (e: Error) => setError(e.message);
  const save = useMutation({ mutationFn: () => getAdapter().payroll.updateExit(exit.id, f), onSuccess: () => { setEditing(false); refresh(); }, onError: fail });
  const check = useMutation({ mutationFn: (a: { key: typeof EXIT_CHECKS[number]; done: boolean }) => getAdapter().payroll.setExitCheck(exit.id, a.key, a.done), onSuccess: refresh, onError: fail });
  const cancel = useMutation({ mutationFn: () => getAdapter().payroll.cancelExit(exit.id, reason.trim()), onSuccess: () => { refresh(); onClose(); }, onError: fail });

  return (
    <Modal open onClose={onClose} title={t('exitH6.window_title', { name })} width="lg">
      <div className="sb-ocean sb-modal-form flex flex-col gap-4" data-testid="exit-window">
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="sb-e360-subsec" style={{ margin: 0 }}>{t('exitH6.details')}</h3>
            <span className={`sb-pill ${open ? 'sb-pill-warn' : 'sb-pill-good'}`} data-testid="exit-status">{t(`exitH6.st_${exit.status}`)}</span>
          </div>
          {editing ? (
            <>
              <ExitFieldsForm value={f} onChange={setF} country={country} />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setEditing(false)}>{t('common.cancel')}</Button>
                <Button onClick={() => save.mutate()} disabled={save.isPending || !f.last_working_day || f.last_working_day < f.notice_date}>{t('common.save')}</Button>
              </div>
            </>
          ) : (
            <dl className="sb-settle-due">
              <div><dt>{t('exitH6.type')}</dt><dd>{t(`payEos.lr_${exit.exit_type}`)}</dd></div>
              <div><dt>{t('exitH6.notice_date')}</dt><dd><bdi dir="ltr">{exit.notice_date}</bdi></dd></div>
              <div><dt>{t('exitH6.last_day')}</dt><dd><strong><bdi dir="ltr">{exit.last_working_day}</bdi></strong>
                <small> · {t('exitH6.notice_days', { count: daysBetween(exit.notice_date, exit.last_working_day) })}</small></dd></div>
              {exit.notes && <div><dt>{t('exitH6.notes')}</dt><dd>{exit.notes}</dd></div>}
            </dl>
          )}
          {open && canWrite && !editing && (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => setEditing(true)} data-testid="exit-edit">{t('exitH6.change')}</Button>
              <Button variant="ghost" onClick={() => setCancelling(true)} data-testid="exit-cancel">{t('exitH6.cancel_exit')}</Button>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2" data-testid="exit-checklist">
          <h3 className="sb-e360-subsec" style={{ margin: 0 }}>{t('exitH6.checklist')}</h3>
          {EXIT_CHECKS.map((k) => (
            <label key={k} className="flex items-center gap-2" style={{ fontSize: 14 }}>
              <input type="checkbox" checked={!!exit.checklist?.[k]} disabled={!open || !canWrite || check.isPending}
                onChange={(e) => check.mutate({ key: k, done: e.target.checked })} data-testid={`exit-check-${k}`} />
              <span>{t(`exitH6.check_${k}`)}</span>
              {exit.checklist?.[k] && <small className="text-ink-tertiary"><bdi dir="ltr">{exit.checklist[k]!.at.slice(0, 10)}</bdi></small>}
            </label>
          ))}
        </section>

        {canPay ? <ExitSettlement exit={exit} canSettle={canPayWrite} onSettled={refresh} />
                : <p className="sb-info-note" style={{ fontSize: 13 }}>{t('exitH6.payroll_only')}</p>}
      </div>

      {cancelling && (
        <Modal open size="dialog" onClose={() => setCancelling(false)} title={t('exitH6.cancel_title')}>
          <div className="sb-ocean flex flex-col gap-3">
            <p style={{ fontSize: 14 }}>{t('exitH6.cancel_hint')}</p>
            <Input label={t('exitH6.reason')} required value={reason} onChange={(e) => setReason(e.target.value)} data-testid="exit-cancel-reason" />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCancelling(false)}>{t('common.back')}</Button>
              <Button variant="danger" onClick={() => cancel.mutate()} disabled={!reason.trim() || cancel.isPending} data-testid="exit-cancel-save">{t('exitH6.cancel_exit')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
