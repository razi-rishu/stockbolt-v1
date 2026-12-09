/**
 * Leave settings page (HRMS H2, /leave/settings): templates, rules, branch
 * approvers, leave types, policies and holidays. Read with payroll.read,
 * change with payroll.write.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { OceanPage } from '@/components/ocean-list';
import { BackButton } from '@/ui/back-button';
import { Button } from '@/ui/button';
import { leaveTemplateFor, type BranchRow, type LeavePolicy, type LeaveTemplatePack, type LeaveType } from '@/data/adapter';
import { useHrContext } from './use-hr-context';
import { BranchApproversCard, RulesCard } from './settings-rules';
import { PoliciesCard, TypesCard } from './settings-types';
import { HolidaysCard } from './settings-holidays';
import { EmergencyLeaveCard } from './settings-emergency';
import './leave.css';

export default function LeaveSettingsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('hr.write');
  // Branch approvers are stored on the branch, which needs settings rights.
  const canBranches = useHasPermission('settings.write');
  const ctx = useHrContext();
  const types = useQuery<LeaveType[]>({ queryKey: ['leave-types'], queryFn: () => getAdapter().leave.listTypes() });
  const policies = useQuery<LeavePolicy[]>({ queryKey: ['leave-policies'], queryFn: () => getAdapter().leave.listPolicies() });
  const branches = useQuery<BranchRow[]>({ queryKey: ['e360-branches', company_id], queryFn: () => getAdapter().branches.list(company_id!), enabled: !!company_id });
  // phase181: only the company's own country template is offered.
  const company = useQuery({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), enabled: !!company_id });
  const countryPack = leaveTemplateFor((company.data as { country_code?: string } | null | undefined)?.country_code);
  const [msg, setMsg] = useState<string | null>(null);
  const install = useMutation({
    mutationFn: (p: LeaveTemplatePack) => getAdapter().leave.installTemplate(p),
    onSuccess: (r) => { setMsg(t('leave.template_done', { types: r.types_added, policies: r.policies_added })); qc.invalidateQueries({ queryKey: ['leave-types'] }); qc.invalidateQueries({ queryKey: ['leave-policies'] }); },
    onError: (e: Error) => setMsg(e.message),
  });

  return (
    <OceanPage testid="leave-settings" title={t('leave.settings_title')} subtitle={t('leave.settings_sub')}
      back={<BackButton to="/leave" label={t('leave.title')} />}>
      <div className="flex flex-col gap-4">
        {canWrite && (
          <section className="sb-card sb-e360-card" data-testid="leave-templates">
            <p className="sb-e360-sec">{t('leave.templates')}</p>
            <p className="sb-e360-muted" style={{ marginTop: 0 }}>{t('leave.templates_hint')}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" disabled={install.isPending} onClick={() => install.mutate('basic')}>{t('leave.tpl_basic')}</Button>
              {countryPack && (
                <Button size="sm" variant="ghost" disabled={install.isPending} onClick={() => install.mutate(countryPack)} data-testid={`leave-tpl-${countryPack}`}>
                  {t(`leave.tpl_${countryPack === 'ae_mainland' ? 'ae' : countryPack}`)}
                </Button>
              )}
            </div>
            {msg && <p className="sb-e360-muted">{msg}</p>}
          </section>
        )}
        <EmergencyLeaveCard policies={policies.data ?? []} canWrite={canWrite} />
        <RulesCard canWrite={canWrite} weekendDefault={ctx.data?.weekend_days ?? [0, 6]} />
        <BranchApproversCard canWrite={canWrite && canBranches} />
        <TypesCard types={types.data ?? []} canWrite={canWrite} />
        <PoliciesCard types={types.data ?? []} policies={policies.data ?? []} branches={branches.data ?? []} canWrite={canWrite} />
        <HolidaysCard branches={branches.data ?? []} canWrite={canWrite} />
      </div>
    </OceanPage>
  );
}
