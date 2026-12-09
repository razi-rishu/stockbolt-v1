/**
 * phase181 — emergency leave setting (Leave settings). Emergency leave is not
 * in any of the seven countries' laws; a company that offers it gives a number
 * of paid days a year with their own balance. Off removes nothing: the policy
 * is switched off, so past requests keep their history.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import type { LeavePolicy } from '@/data/adapter';

/** The name set_emergency_leave gives its policy. */
const POLICY_NAME = 'Emergency leave (company rule)';

export function EmergencyLeaveCard({ policies, canWrite }: { policies: LeavePolicy[]; canWrite: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const current = policies.find((p) => p.name === POLICY_NAME);
  const on = !!current?.is_active;
  const savedDays = on ? Number(current?.entitlement_days ?? 0) : 0;
  const [enabled, setEnabled] = useState(on);
  const [days, setDays] = useState(String(savedDays || 3));
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setEnabled(on); if (on) setDays(String(savedDays)); }, [on, savedDays]);

  const n = Number(days);
  const valid = !enabled || (Number.isFinite(n) && n > 0 && n <= 30);
  const dirty = enabled !== on || (enabled && n !== savedDays);
  const save = useMutation({
    mutationFn: () => getAdapter().leave.setEmergencyLeave(enabled ? n : 0),
    onSuccess: (r) => {
      setMsg(r.enabled ? t('leave.emergency_saved_on', { days: r.days }) : t('leave.emergency_saved_off'));
      qc.invalidateQueries({ queryKey: ['leave-policies'] });
      qc.invalidateQueries({ queryKey: ['leave-types'] });
    },
    onError: (e: Error) => setMsg(e.message),
  });

  return (
    <section className="sb-card sb-e360-card" data-testid="leave-emergency">
      <p className="sb-e360-sec">{t('leave.emergency_title')}</p>
      <p className="sb-e360-muted" style={{ marginTop: 0 }}>{t('leave.emergency_hint')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2" style={{ fontSize: 14, paddingBottom: 8 }}>
          <input type="checkbox" checked={enabled} disabled={!canWrite} onChange={(e) => { setEnabled(e.target.checked); setMsg(null); }} data-testid="emergency-on" />
          <span>{t('leave.emergency_offer')}</span>
        </label>
        {enabled && (
          <div style={{ width: 160 }}>
            <Input label={t('leave.emergency_days')} type="number" min="1" max="30" step="0.5" dir="ltr" disabled={!canWrite}
              value={days} onChange={(e) => { setDays(e.target.value); setMsg(null); }} data-testid="emergency-days"
              error={valid ? undefined : t('leave.emergency_range')} />
          </div>
        )}
        {canWrite && (
          <Button size="sm" disabled={!dirty || !valid || save.isPending} loading={save.isPending} onClick={() => save.mutate()} data-testid="emergency-save">
            {t('common.save')}
          </Button>
        )}
      </div>
      {on && <p className="sb-e360-muted" style={{ marginBottom: 0 }}>{t('leave.emergency_change_note')}</p>}
      {msg && <p className="sb-e360-muted" role="status" style={{ marginBottom: 0 }}>{msg}</p>}
    </section>
  );
}
