/**
 * Leave request form (HRMS H2). One form for:
 *  - an employee asking for their own leave (submit_leave),
 *  - HR asking on someone's behalf (submit_leave) or recording leave already
 *    agreed on paper (record_leave, approved at once),
 *  - changing a returned request and sending it again (resubmit_leave).
 * Days and balance come from the database as the dates change; the server
 * repeats every check on save.
 */
import { rawMessage } from '@/lib/plain-error';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Paperclip } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Modal } from '@/ui/modal';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { EMPLOYEE_FILE_MAX_BYTES, EMPLOYEE_FILE_TYPES, type EmployeeRow, type LeaveBalance, type LeaveHalf, type LeaveType } from '@/data/adapter';
import { fmtDays } from './leave-helpers';

export interface RequestModalProps {
  mode: 'self' | 'hr';
  employeeId?: string | null;              // self: own id
  types: LeaveType[];
  employees?: EmployeeRow[];               // hr
  edit?: { id: string; leave_type_id: string; date_from: string; date_to: string; half_day: LeaveHalf; reason: string | null };
  onClose: () => void;
}

export function RequestModal({ mode, employeeId, types, employees = [], edit, onClose }: RequestModalProps) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const [emp, setEmp] = useState(employeeId ?? '');
  const [type, setType] = useState(edit?.leave_type_id ?? types[0]?.id ?? '');
  const [from, setFrom] = useState(edit?.date_from ?? '');
  const [to, setTo] = useState(edit?.date_to ?? '');
  const [half, setHalf] = useState<LeaveHalf>(edit?.half_day ?? 'none');
  const [reason, setReason] = useState(edit?.reason ?? '');
  const [record, setRecord] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const lt = types.find((x) => x.id === type);
  const single = !!from && from === to;
  useEffect(() => { if (!single || !lt?.allow_half_day) setHalf('none'); }, [single, lt?.allow_half_day]);

  const ready = !!emp && !!type && !!from && !!to && to >= from;
  const daysQ = useQuery({
    queryKey: ['leave-days', emp, type, from, to, half],
    queryFn: () => getAdapter().leave.countDays(emp, type, from, to, half),
    enabled: ready, retry: false,
  });
  const balQ = useQuery<LeaveBalance>({
    queryKey: ['leave-balance', emp, type],
    queryFn: () => getAdapter().leave.balance(emp, type),
    enabled: !!emp && !!type && !!lt?.needs_balance, retry: false,
  });

  const save = useMutation({
    mutationFn: async () => {
      const input = { employee_id: emp, leave_type_id: type, date_from: from, date_to: to, half_day: half, reason: reason || null };
      let id = edit?.id ?? '';
      if (edit) await getAdapter().leave.resubmit(edit.id, from, to, half, reason || null);
      else id = record ? await getAdapter().leave.record(input) : await getAdapter().leave.submit(input);
      if (file) await getAdapter().employees.uploadDocument(company_id!, emp, 'medical', file, id);
    },
    onSuccess: () => {
      for (const k of ['my-leave', 'leave-inbox', 'leave-requests', 'leave-calendar', 'hr-context', 'leave-balance']) qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: (e: Error) => setErr(rawMessage(e) === 'employee_file_type' ? t('emp360.file_type') : rawMessage(e) === 'employee_file_size' ? t('emp360.file_size') : e.message),
  });

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (!(EMPLOYEE_FILE_TYPES as readonly string[]).includes(f.type)) { setErr(t('emp360.file_type')); return; }
    if (f.size > EMPLOYEE_FILE_MAX_BYTES) { setErr(t('emp360.file_size')); return; }
    setErr(null); setFile(f);
  }

  const days = daysQ.data;
  const avail = balQ.data?.available;
  const short = lt?.needs_balance && days !== undefined && avail !== undefined && days > avail;

  return (
    <Modal open onClose={onClose} title={edit ? t('leave.resubmit_title') : mode === 'hr' ? t('leave.hr_new_title') : t('leave.new_title')} width="lg">
      <div className="sb-ocean sb-modal-form flex flex-col gap-4" data-testid="leave-request-modal">
        {err && <p className="sb-alert sb-alert-danger" role="alert">{err}</p>}
        {mode === 'hr' && !edit && (
          <Select label={t('leave.f_employee')} value={emp} onChange={(e) => setEmp(e.target.value)} data-testid="leave-f-employee"
            options={[{ value: '', label: t('leave.pick_employee') },
              ...employees.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.code ? `${x.code} · ${x.name}` : x.name }))]} />
        )}
        <Select label={t('leave.f_type')} value={type} onChange={(e) => setType(e.target.value)} disabled={!!edit} data-testid="leave-f-type"
          options={types.map((x) => ({ value: x.id, label: x.name }))} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('leave.f_from')} type="date" value={from} data-testid="leave-f-from"
            onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} />
          <Input label={t('leave.f_to')} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} data-testid="leave-f-to" />
        </div>
        {single && lt?.allow_half_day && (
          <Select label={t('leave.f_half')} value={half} onChange={(e) => setHalf(e.target.value as LeaveHalf)}
            options={[{ value: 'none', label: t('leave.half_none') }, { value: 'first', label: t('leave.half_first') }, { value: 'second', label: t('leave.half_second') }]} />
        )}
        <div className="sb-leave-preview" data-testid="leave-preview">
          <span>{t('leave.working_days')}: <strong><bdi dir="ltr">{ready ? (daysQ.isError ? '—' : days === undefined ? '…' : fmtDays(days)) : '—'}</bdi></strong></span>
          {lt?.needs_balance && (
            <span>{t('leave.available')}: <strong className={short ? 'is-short' : undefined}><bdi dir="ltr">{avail === undefined ? (balQ.isError ? '—' : '…') : fmtDays(avail)}</bdi></strong></span>
          )}
          {lt && !lt.needs_balance && <span className="sb-e360-muted">{t('leave.no_balance_type')}</span>}
        </div>
        {daysQ.isError && <p className="sb-e360-err">{(daysQ.error as Error).message}</p>}
        {balQ.isError && <p className="sb-e360-err">{(balQ.error as Error).message}</p>}
        {short && <p className="sb-e360-err">{t('leave.short')}</p>}
        <label className="sb-gc-field">
          <span className="sb-gc-label">{t('leave.f_reason')}</span>
          <textarea className="sb-e360-notes" rows={2} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => input.current?.click()}>
            <Paperclip size={15} aria-hidden="true" /> {file ? file.name : t('leave.attach')}
          </Button>
          <input ref={input} type="file" hidden accept={EMPLOYEE_FILE_TYPES.join(',')} onChange={pick} />
          {lt?.requires_document && <span className="sb-e360-muted">{t('leave.doc_needed')}</span>}
        </div>
        {mode === 'hr' && !edit && (
          <label className="sb-e360-check" style={{ fontSize: 14 }}>
            <input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} data-testid="leave-f-record" />
            <span>{t('leave.record_approved')}</span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!ready || save.isPending || !!daysQ.isError || !days} onClick={() => save.mutate()} data-testid="leave-submit">
            {save.isPending ? t('common.saving') : edit ? t('leave.resend') : record ? t('leave.record') : t('leave.send')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
