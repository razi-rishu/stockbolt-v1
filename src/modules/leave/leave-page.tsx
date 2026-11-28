/**
 * Leave (HRMS H2, /leave) — one page for everyone, showing only what the
 * signed-in user may see (the database enforces it; tabs only follow it):
 *  - My leave: anyone whose login is linked to an employee record;
 *  - Approvals: managers, branch approvers and HR;
 *  - Calendar: HR everyone, a manager their team, an employee their own;
 *  - All requests and Settings: payroll users (HR).
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useHasPermission } from '@/hooks/use-permissions';
import { OceanPage } from '@/components/ocean-list';
import type { LeaveType } from '@/data/adapter';
import { useHrContext } from './use-hr-context';
import { MyLeaveTab } from './my-leave';
import { ApprovalsTab } from './approvals';
import { CalendarTab } from './calendar';
import { HrRequestsTab } from './hr-requests';
import './leave.css';

type Tab = 'mine' | 'approvals' | 'calendar' | 'all';

export default function LeavePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const isHrReader = useHasPermission('payroll.read');
  const ctx = useHrContext();
  const c = ctx.data;
  const types = useQuery<LeaveType[]>({ queryKey: ['leave-types'], queryFn: () => getAdapter().leave.listTypes(), enabled: isHrReader });

  const tabs: { key: Tab; label: string; badge?: number }[] = [
    ...(c?.employee_id ? [{ key: 'mine' as const, label: t('leave.tab_mine') }] : []),
    ...(c && (c.is_hr || c.is_manager || c.pending_approvals > 0) ? [{ key: 'approvals' as const, label: t('leave.tab_approvals'), badge: c.pending_approvals }] : []),
    ...(c && (isHrReader || c.employee_id) ? [{ key: 'calendar' as const, label: t('leave.tab_calendar') }] : []),
    ...(isHrReader ? [{ key: 'all' as const, label: t('leave.tab_all') }] : []),
  ];
  const wanted = search.get('tab') as Tab | null;
  const tab: Tab | undefined = tabs.find((x) => x.key === wanted)?.key ?? (c?.pending_approvals ? 'approvals' : tabs[0]?.key);
  const setTab = (k: Tab) => setSearch({ tab: k }, { replace: true });
  useEffect(() => { if (wanted && tabs.length && !tabs.some((x) => x.key === wanted)) setTab(tabs[0].key); });   // a tab the user cannot use

  return (
    <OceanPage testid="leave-page" title={t('leave.title')} subtitle={c?.name ?? undefined}
      actions={isHrReader ? (
        <button type="button" className="sb-gc-btn" onClick={() => navigate('/leave/settings')} data-testid="leave-settings-open">
          <Settings size={16} aria-hidden="true" /> {t('leave.settings_title')}
        </button>
      ) : undefined}>
      {ctx.isLoading ? <div className="sb-card sb-empty">{t('common.loading')}</div>
        : !c ? <div className="sb-card sb-empty">{t('leave.unavailable')}</div>
        : tabs.length === 0 ? <div className="sb-card sb-empty">{t('leave.not_linked')}</div>
        : (
          <div className="flex flex-col gap-3">
            <div className="sb-leave-tabs" role="tablist">
              {tabs.map((x) => (
                <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'is-active' : ''}
                  onClick={() => setTab(x.key)} data-testid={`leave-tab-${x.key}`}>
                  {x.label}{!!x.badge && <span className="sb-leave-badge"><bdi dir="ltr">{x.badge}</bdi></span>}
                </button>
              ))}
            </div>
            {tab === 'mine' && <MyLeaveTab />}
            {tab === 'approvals' && <ApprovalsTab isHr={c.is_hr} />}
            {tab === 'calendar' && <CalendarTab isHr={isHrReader} weekend={c.weekend_days ?? [0, 6]} />}
            {tab === 'all' && <HrRequestsTab types={types.data ?? []} />}
          </div>
        )}
    </OceanPage>
  );
}
