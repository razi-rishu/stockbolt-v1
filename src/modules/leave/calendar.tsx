/**
 * Leave calendar (HRMS H2): a month grid, one line per person on leave,
 * approved (solid) and pending (striped), weekends shaded, and how many
 * people are away each day so managers see thin staffing at a glance.
 * HR sees everyone (branch filter); a manager sees their own team.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import type { BranchRow, LeaveCalendarRow } from '@/data/adapter';
import { awayPerDay, calendarLines, monthDays, monthEnd, monthStart } from './leave-helpers';

export function CalendarTab({ isHr, weekend }: { isHr: boolean; weekend: number[] }) {
  const { t, i18n } = useTranslation();
  const { company_id } = useAuthStore();
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [branch, setBranch] = useState('');
  const branches = useQuery<BranchRow[]>({
    queryKey: ['e360-branches', company_id], queryFn: () => getAdapter().branches.list(company_id!), enabled: isHr && !!company_id,
  });
  const from = monthStart(ym.y, ym.m), to = monthEnd(ym.y, ym.m);
  const q = useQuery<LeaveCalendarRow[]>({
    queryKey: ['leave-calendar', from, to, branch], queryFn: () => getAdapter().leave.calendar(from, to, branch || null),
  });
  const days = useMemo(() => monthDays(ym.y, ym.m), [ym]);
  const lines = useMemo(() => calendarLines(q.data ?? [], days), [q.data, days]);
  const away = useMemo(() => awayPerDay(lines, days), [lines, days]);
  const peak = Math.max(0, ...Object.values(away));
  const label = new Date(ym.y, ym.m, 1).toLocaleDateString(i18n.language === 'ar' ? 'ar' : 'en-GB', { month: 'long', year: 'numeric' });
  const step = (d: number) => setYm(({ y, m }) => { const x = new Date(y, m + d, 1); return { y: x.getFullYear(), m: x.getMonth() }; });

  return (
    <section className="sb-card sb-e360-card" data-testid="leave-calendar">
      <div className="sb-leave-cal-bar">
        <button type="button" className="sb-gc-btn" onClick={() => step(-1)} aria-label={t('leave.prev_month')}><ChevronLeft size={16} className="sb-flip-rtl" aria-hidden="true" /></button>
        <strong className="sb-leave-cal-month">{label}</strong>
        <button type="button" className="sb-gc-btn" onClick={() => step(1)} aria-label={t('leave.next_month')}><ChevronRight size={16} className="sb-flip-rtl" aria-hidden="true" /></button>
        {isHr && (branches.data ?? []).length > 0 && (
          <select className="sb-team-select" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label={t('emp360.f_branch')} data-testid="leave-cal-branch">
            <option value="">{t('empDir.all_branches')}</option>
            {(branches.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <span className="sb-e360-muted" style={{ marginInlineStart: 'auto' }}>
          <span className="sb-leave-key is-approved" /> {t('leave.st_approved')} <span className="sb-leave-key is-pending" /> {t('leave.st_pending')}
          {peak > 0 && <> · {t('leave.peak', { count: peak })}</>}
        </span>
      </div>
      {q.isLoading ? <p className="sb-e360-muted">{t('common.loading')}</p> : lines.length === 0 ? <p className="sb-e360-muted">{t('leave.cal_empty')}</p> : (
        <div className="sb-leave-cal-wrap">
          <table className="sb-leave-cal">
            <thead>
              <tr>
                <th className="sb-leave-cal-name">{t('leave.f_employee')}</th>
                {days.map((d) => <th key={d.date} className={weekend.includes(d.dow) ? 'is-weekend' : undefined}><bdi dir="ltr">{d.day}</bdi></th>)}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.employee_id}>
                  <th className="sb-leave-cal-name" scope="row">
                    <span>{l.employee}</span>
                    <span className="sb-e360-muted">{[l.branch, l.department].filter(Boolean).join(' · ')}</span>
                  </th>
                  {days.map((d) => {
                    const c = l.cells[d.date];
                    return (
                      <td key={d.date} className={`${weekend.includes(d.dow) ? 'is-weekend' : ''} ${c ? `is-${c.status}${c.half ? ' is-half' : ''}` : ''}`}
                        title={c ? `${l.employee} · ${c.leave_type} · ${t(`leave.st_${c.status}`)}` : undefined} />
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th className="sb-leave-cal-name">{t('leave.away')}</th>
                {days.map((d) => (
                  <td key={d.date} className={`sb-leave-cal-count${away[d.date] > 0 && away[d.date] === peak ? ' is-peak' : ''}`}>
                    <bdi dir="ltr">{away[d.date] || ''}</bdi>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
