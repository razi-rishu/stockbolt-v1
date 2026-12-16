/**
 * phase183 (H6) — starting an exit (type, notice date, last working day), and
 * the exit's own card on the EOS & clearance tab: dates, change, cancel.
 *
 * The last working day is what payroll pays up to; nothing here posts until
 * the settlement.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { LEAVING_REASONS, type EmployeeExit, type ExitFields, type LeavingReason } from '@/data/adapter';
import { LogOut } from 'lucide-react';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { Select } from '@/ui/select';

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

export function StartExitModal({ employeeId, name, country, onClose, onStarted }: {
  employeeId: string; name: string; country: string; onClose: () => void; onStarted?: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [f, setF] = useState<ExitFields>({ exit_type: 'resignation', notice_date: today(), last_working_day: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => getAdapter().payroll.startExit(employeeId, f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee-exit', employeeId] }); qc.invalidateQueries({ queryKey: ['employee'] }); for (const k of EXIT_LISTS) qc.invalidateQueries({ queryKey: [k] }); onClose(); onStarted?.(); },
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

/** The exit itself: reason, notice, last working day; change or cancel while it is open. */
export function ExitDetailsCard({ exit, name, country, joined, service, payBy, canWrite, onChanged }: {
  exit: EmployeeExit; name: string; country: string; joined: string | null; service: string; payBy: string | null; canWrite: boolean; onChanged: () => void;
}) {
  const { t } = useTranslation();
  const open = exit.status === 'open';
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<ExitFields>({ exit_type: exit.exit_type, notice_date: exit.notice_date, last_working_day: exit.last_working_day, notes: exit.notes });
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const save = useMutation({ mutationFn: () => getAdapter().payroll.updateExit(exit.id, f), onSuccess: () => { setEditing(false); onChanged(); } });
  const cancel = useMutation({ mutationFn: () => getAdapter().payroll.cancelExit(exit.id, reason.trim()), onSuccess: () => { setCancelling(false); onChanged(); } });
  const day = (v: string) => <bdi dir="ltr">{v}</bdi>;
  return (
    <section className="sb-card sb-e360-card sb-modal-form flex flex-col gap-3" data-testid="exit-details">
      <p className="sb-e360-sec" style={{ margin: 0 }}><LogOut size={16} aria-hidden="true" /> {t('eosW.summary')}
        <span className={`sb-pill ${open ? 'sb-pill-warn' : 'sb-pill-good'}`} data-testid="exit-status">{t(`exitH6.st_${exit.status}`)}</span>
      </p>
      {save.error && <p className="sb-alert sb-alert-danger" role="alert">{(save.error as Error).message}</p>}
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
          <div><dt>{t('exitH6.col_joined')}</dt><dd>{joined ? <>{day(joined)}{open && <small> · {service}</small>}</> : '—'}</dd></div>
          <div><dt>{t('exitH6.notice_date')}</dt><dd>{day(exit.notice_date)}</dd></div>
          <div><dt>{t('exitH6.last_day')}</dt><dd><strong>{day(exit.last_working_day)}</strong>
            <small> · {t('exitH6.notice_days', { count: daysBetween(exit.notice_date, exit.last_working_day) })}</small></dd></div>
          {open && payBy && <div><dt>{t('eosW.pay_by')}</dt><dd>{day(payBy)}</dd></div>}
          {exit.notes && <div><dt>{t('exitH6.notes')}</dt><dd>{exit.notes}</dd></div>}
        </dl>
      )}
      {open && canWrite && !editing && (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setEditing(true)} data-testid="exit-edit">{t('exitH6.change')}</Button>
          <Button variant="ghost" onClick={() => setCancelling(true)} data-testid="exit-cancel">{t('exitH6.cancel_exit')}</Button>
        </div>
      )}
      {cancelling && (
        <Modal open size="dialog" onClose={() => setCancelling(false)} title={t('exitH6.cancel_title')}>
          <div className="sb-ocean flex flex-col gap-3">
            <p style={{ fontSize: 14 }}>{name} · {t('exitH6.cancel_hint')}</p>
            {cancel.error && <p className="sb-alert sb-alert-danger" role="alert">{(cancel.error as Error).message}</p>}
            <Input label={t('exitH6.reason')} required value={reason} onChange={(e) => setReason(e.target.value)} data-testid="exit-cancel-reason" />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCancelling(false)}>{t('common.back')}</Button>
              <Button variant="danger" onClick={() => cancel.mutate()} disabled={!reason.trim() || cancel.isPending} data-testid="exit-cancel-save">{t('exitH6.cancel_exit')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
