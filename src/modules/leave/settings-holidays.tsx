/**
 * Leave settings — public holidays for a year, company-wide or for one
 * branch. Holidays are not counted as leave days unless a policy says so.
 */
import { rawMessage } from '@/lib/plain-error';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import type { BranchRow, Holiday } from '@/data/adapter';

export function HolidaysCard({ branches, canWrite }: { branches: BranchRow[]; canWrite: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const [year, setYear] = useState(new Date().getFullYear());
  const [date, setDate] = useState(''); const [name, setName] = useState(''); const [branch, setBranch] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const q = useQuery<Holiday[]>({ queryKey: ['holidays', year], queryFn: () => getAdapter().leave.listHolidays(year) });
  const done = () => { qc.invalidateQueries({ queryKey: ['holidays'] }); for (const k of ['leave-days', 'leave-calendar']) qc.invalidateQueries({ queryKey: [k] }); };
  const add = useMutation({
    mutationFn: () => getAdapter().leave.addHoliday({ company_id: company_id!, date, name: name.trim(), branch_id: branch || null }),
    onSuccess: () => { setDate(''); setName(''); setErr(null); done(); },
    onError: (e: Error) => setErr(/duplicate|unique/i.test(rawMessage(e)) ? t('leave.holiday_dup') : e.message),
  });
  const del = useMutation({ mutationFn: (id: string) => getAdapter().leave.deleteHoliday(id), onSuccess: done, onError: (e: Error) => setErr(e.message) });
  const bName = (id: string | null) => (id ? branches.find((b) => b.id === id)?.name ?? '—' : t('leave.all_company'));
  return (
    <section className="sb-card sb-e360-card" data-testid="leave-holidays">
      <p className="sb-e360-sec">{t('leave.holidays')}
        <select className="sb-team-select" style={{ marginInlineStart: 'auto', width: 'auto' }} value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={t('leave.year')}>
          {[-1, 0, 1].map((d) => { const y = new Date().getFullYear() + d; return <option key={y} value={y}>{y}</option>; })}
        </select>
      </p>
      {err && <p className="sb-e360-err">{err}</p>}
      {(q.data ?? []).length === 0 ? <p className="sb-e360-muted">{t('leave.no_holidays')}</p> : (
        <ul className="sb-leave-hols">
          {(q.data ?? []).map((h) => (
            <li key={h.id}><bdi dir="ltr">{h.date}</bdi><span>{h.name}</span><span className="sb-e360-muted">{bName(h.branch_id)}</span>
              {canWrite && <button type="button" className="sb-e360-icon" aria-label={t('common.delete')} onClick={() => del.mutate(h.id)}><Trash2 size={14} aria-hidden="true" /></button>}</li>
          ))}
        </ul>
      )}
      {canWrite && (
        <div className="sb-empdir-filters" style={{ padding: '10px 0 0' }}>
          <input type="date" className="sb-team-select" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t('leave.holiday_date')} />
          <input className="sb-team-select" value={name} placeholder={t('leave.holiday_name')} onChange={(e) => setName(e.target.value)} aria-label={t('leave.holiday_name')} />
          {branches.length > 0 && (
            <select className="sb-team-select" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label={t('emp360.f_branch')}>
              <option value="">{t('leave.all_company')}</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          <Button size="sm" variant="primary" disabled={!date || !name.trim() || add.isPending} onClick={() => add.mutate()}>{t('leave.add_holiday')}</Button>
        </div>
      )}
    </section>
  );
}
