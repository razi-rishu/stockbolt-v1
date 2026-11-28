/**
 * Leave settings — rules (weekend days, leave year, approval chain, overdue
 * after N days) and the approver of each branch. HR (payroll.write).
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import type { BranchRow, HrSettings, TeamMember } from '@/data/adapter';

const CHAIN = ['manager', 'branch_manager', 'hr'] as const;

export function RulesCard({ canWrite, weekendDefault }: { canWrite: boolean; weekendDefault: number[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const q = useQuery<HrSettings | null>({ queryKey: ['hr-settings', company_id], queryFn: () => getAdapter().leave.getSettings() });
  const [s, setS] = useState<HrSettings | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (q.isFetched) setS(q.data ?? { company_id: company_id!, weekend_days: weekendDefault, leave_year_start_month: 1, approval_chain: ['manager', 'hr'], escalate_after_days: 3 });
  }, [q.isFetched, q.data, company_id, weekendDefault]);
  const save = useMutation({
    mutationFn: () => getAdapter().leave.saveSettings(s!),
    onSuccess: () => { setMsg(t('leave.saved')); qc.invalidateQueries({ queryKey: ['hr-settings'] }); qc.invalidateQueries({ queryKey: ['hr-context'] }); },
    onError: (e: Error) => setMsg(e.message),
  });
  if (!s) return null;
  const dayName = (d: number) => new Date(2024, 0, 7 + d).toLocaleDateString(undefined, { weekday: 'short' });   // 7 Jan 2024 = Sunday
  const toggleDay = (d: number) => setS({ ...s, weekend_days: s.weekend_days.includes(d) ? s.weekend_days.filter((x) => x !== d) : [...s.weekend_days, d].sort() });
  const toggleStep = (k: typeof CHAIN[number]) => {
    const on = s.approval_chain.includes(k);
    const next = CHAIN.filter((x) => (x === k ? !on : s.approval_chain.includes(x)));
    if (next.length) setS({ ...s, approval_chain: next });
  };
  return (
    <section className="sb-card sb-e360-card" data-testid="leave-rules">
      <p className="sb-e360-sec">{t('leave.rules')}</p>
      <div className="flex flex-col gap-3">
        <div>
          <p className="sb-gc-label">{t('leave.weekend')}</p>
          <div className="flex flex-wrap gap-3">
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <label key={d} className="sb-e360-check"><input type="checkbox" disabled={!canWrite || (!s.weekend_days.includes(d) && s.weekend_days.length >= 3)}
                checked={s.weekend_days.includes(d)} onChange={() => toggleDay(d)} /><span>{dayName(d)}</span></label>
            ))}
          </div>
        </div>
        <div>
          <p className="sb-gc-label">{t('leave.chain')}</p>
          <div className="flex flex-wrap gap-3">
            {CHAIN.map((k, i) => (
              <label key={k} className="sb-e360-check"><input type="checkbox" disabled={!canWrite} checked={s.approval_chain.includes(k)} onChange={() => toggleStep(k)} data-testid={`leave-chain-${k}`} />
                <span>{i + 1}. {t(`leave.kind_${k}`)}</span></label>
            ))}
          </div>
          <p className="sb-e360-muted">{t('leave.chain_hint')}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="sb-gc-field"><span className="sb-gc-label">{t('leave.year_start')}</span>
            <select className="sb-team-select" disabled={!canWrite} value={s.leave_year_start_month} onChange={(e) => setS({ ...s, leave_year_start_month: Number(e.target.value) })}>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2024, i, 1).toLocaleDateString(undefined, { month: 'long' })}</option>)}
            </select></label>
          <label className="sb-gc-field"><span className="sb-gc-label">{t('leave.escalate')}</span>
            <input className="sb-team-select" type="number" min={0} max={60} dir="ltr" disabled={!canWrite} value={s.escalate_after_days}
              onChange={(e) => setS({ ...s, escalate_after_days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} /></label>
        </div>
        {canWrite && (
          <div className="flex items-center justify-end gap-3">
            {msg && <span className="sb-e360-muted">{msg}</span>}
            <Button variant="primary" size="sm" disabled={save.isPending || s.weekend_days.length === 0} onClick={() => { setMsg(null); save.mutate(); }}>{t('common.save')}</Button>
          </div>
        )}
      </div>
    </section>
  );
}

export function BranchApproversCard({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const branches = useQuery<BranchRow[]>({ queryKey: ['e360-branches', company_id], queryFn: () => getAdapter().branches.list(company_id!) });
  const team = useQuery<TeamMember[]>({ queryKey: ['team', company_id], queryFn: () => getAdapter().team.list(false) });
  const [err, setErr] = useState<string | null>(null);
  const set = useMutation({
    mutationFn: ({ b, e }: { b: string; e: string | null }) => getAdapter().leave.setBranchManager(b, e),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['e360-branches'] }),
    onError: (e: Error) => setErr(e.message),
  });
  if ((branches.data ?? []).length === 0) return null;
  return (
    <section className="sb-card sb-e360-card" data-testid="leave-branch-approvers">
      <p className="sb-e360-sec">{t('leave.branch_approvers')}</p>
      {err && <p className="sb-e360-err">{err}</p>}
      <div className="sb-e360-grid">
        {(branches.data ?? []).map((b) => (
          <label key={b.id} className="sb-gc-field"><span className="sb-gc-label">{b.name}</span>
            <select className="sb-team-select" disabled={!canWrite || set.isPending} value={(b as BranchRow & { manager_employee_id?: string | null }).manager_employee_id ?? ''}
              onChange={(e) => set.mutate({ b: b.id, e: e.target.value || null })}>
              <option value="">{t('emp360.not_set')}</option>
              {(team.data ?? []).filter((m) => m.is_active).map((m) => <option key={m.employee_id} value={m.employee_id}>{m.code ? `${m.code} · ${m.name}` : m.name}</option>)}
            </select></label>
        ))}
      </div>
      <p className="sb-e360-muted">{t('leave.branch_approvers_hint')}</p>
    </section>
  );
}
