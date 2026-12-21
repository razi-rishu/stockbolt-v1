/**
 * Employee 360 (phase163) — one page per person, replacing the employee popup.
 *
 * Opening an employee shows the read-only PROFILE; changes need the Edit
 * button (or ?edit=1 from the list's Edit link). A new employee opens in edit.
 *
 * Left: a live ID card and "Connected to" (login, branch, manager, sales,
 * purchasing, payroll, approvals). Right: identity, placement, access and
 * work roles, pay, documents with expiry, status and notes.
 *
 * Saving reuses the existing paths: the employee row (payroll.write), work
 * roles through the staff functions (phase129), manager and login through the
 * Team functions (phase144, admins only). No ledger posting here; final
 * settlement keeps its own posting (Dr 2360 / Cr bank).
 */
import { rawMessage } from '@/lib/plain-error';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CalendarDays, FolderOpen, History, LayoutDashboard, LogOut, Power, Save, Trash2, UserRound, Wallet } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { useCompanyCountry } from '@/hooks/use-company-currency';
import { useArabicEnabled } from '@/hooks/use-arabic-enabled';
import { Button } from '@/ui/button';
import { BackButton } from '@/ui/back-button';
import type { EmployeeExit, EmployeeRow, LeaveType } from '@/data/adapter';
import { RequestModal } from '../../leave/request-modal';
import { useServiceLabel } from '../use-service-label';
import { emptyDraft, toDraft, type Draft } from './draft';
import { useEmployeeRefs, buildConnections, roleNameOf } from './refs';
import { saveEmployee } from './save';
import { IdCard, Connections } from './id-card';
import { DocumentsCard } from './documents-card';
import { AccessSection, IdentitySection, PaySection, PlacementSection, StatusSection } from './sections';
import { StartExitModal } from './exit-window';
import { ExitWorkspace } from './exit-workspace';
import { AssetsCard } from '../assets-card';
import { DetailsSection, PayrollSection, usePayLines } from './profile-view';
import { ProfileSide } from './profile-side';
import { OverviewSection, type SectionKey } from './overview';
import { LeaveSection } from './leave-section';
import { Timeline } from './timeline';
import '@/styles/stockbolt-ocean-teal.css';
import './employee-360.css';

const GCC = ['AE', 'SA', 'KW', 'BH', 'OM', 'QA'];

export default function Employee360Page() {
  const { t } = useTranslation();
  const { id: routeId } = useParams<{ id: string }>();
  const isNew = !routeId || routeId === 'new';
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const editing = isNew || search.get('edit') === '1';
  const setEditing = (on: boolean) => {
    const next = new URLSearchParams(search);
    if (on) next.set('edit', '1'); else next.delete('edit');
    setSearch(next, { replace: true });
  };
  const qc = useQueryClient();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('hr.write');
  const canManage = useHasPermission('users.manage');
  // phase169 — HR officers (hr.*) work on people without seeing pay; payroll
  // users keep everything. Admins pass both.
  const canPay = useHasPermission('payroll.read');
  const canPayWrite = useHasPermission('payroll.write');
  const canLeave = useHasPermission('hr.read');
  const country = useCompanyCountry() ?? 'AE';
  const gcc = GCC.includes(country);
  const arabicOn = useArabicEnabled();
  const service = useServiceLabel();

  const empQ = useQuery<EmployeeRow | null>({
    queryKey: ['employee', routeId, canPay],
    queryFn: () => (canPay ? getAdapter().employees.get(routeId!) : getAdapter().employees.getHr(routeId!)),
    enabled: !isNew,
  });
  const refs = useEmployeeRefs(company_id, canManage, canPay);
  const emp = empQ.data ?? null;

  const [draft, setDraft] = useState<Draft | null>(null);
  const [base, setBase] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);   // phase183: the Start exit window
  const exitQ = useQuery<EmployeeExit | null>({
    queryKey: ['employee-exit', routeId],
    queryFn: () => getAdapter().payroll.getExit(routeId!),
    enabled: !isNew && (canLeave || canPay),
  });
  const exit = exitQ.data ?? null;
  const [recording, setRecording] = useState(false);

  // 2026-12 — the read-only page opens on Overview; the top buttons switch the
  // main area and the choice is kept in the link (?section=) so Back returns to it.
  const sections: { key: SectionKey; label: string; icon: React.ReactNode }[] = [
    { key: 'overview', label: t('emp360.s_overview'), icon: <LayoutDashboard size={15} aria-hidden="true" /> },
    { key: 'details', label: t('emp360.s_details'), icon: <UserRound size={15} aria-hidden="true" /> },
    ...(canLeave ? [{ key: 'leave' as const, label: t('emp360.s_leave'), icon: <CalendarDays size={15} aria-hidden="true" /> }] : []),
    ...(canPay ? [{ key: 'payroll' as const, label: t('emp360.s_payroll'), icon: <Wallet size={15} aria-hidden="true" /> }] : []),
    { key: 'documents', label: t('emp360.s_documents'), icon: <FolderOpen size={15} aria-hidden="true" /> },
    ...(exit ? [{ key: 'exit' as const, label: t('eosW.tab'), icon: <LogOut size={15} aria-hidden="true" /> }] : []),
    { key: 'activity', label: t('emp360.s_activity'), icon: <History size={15} aria-hidden="true" /> },
  ];
  const wanted = search.get('section') as SectionKey | null;
  const section: SectionKey = sections.find((x) => x.key === wanted)?.key ?? 'overview';
  const goSection = (k: SectionKey) => {
    const next = new URLSearchParams(search);
    if (k === 'overview') next.delete('section'); else next.set('section', k);
    setSearch(next, { replace: true });
  };
  const leaveTypesQ = useQuery<LeaveType[]>({ queryKey: ['leave-types'], queryFn: () => getAdapter().leave.listTypes(), enabled: canLeave && canWrite, retry: false });
  const payLinesQ = usePayLines(routeId ?? '', canPay && !isNew);
  const lastSlip = (payLinesQ.data ?? []).find((l) => ['confirmed', 'paid', 'posted'].includes(l.run_status));

  // Load once per employee (and the next code for a new one).
  useEffect(() => {
    if (isNew) {
      let live = true;
      getAdapter().employees.getNextCode(company_id!).catch(() => '').then((code) => {
        if (!live) return;
        const d = emptyDraft(code);
        setDraft(d); setBase(JSON.stringify(d));
      });
      return () => { live = false; };
    }
    if (emp && refs.ready) {
      const d = toDraft(emp, refs.salesRoleOf(emp.id));
      setDraft(d); setBase(JSON.stringify(d));
    }
    return undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, emp?.id, emp?.updated_at, refs.ready]);

  const dirty = editing && !!draft && JSON.stringify(draft) !== base;
  const confirmLeave = useUnsavedChangesGuard(dirty);
  const readOnly = !canWrite;
  const set = (key: keyof Draft, value: string | boolean | string[]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  const save = useMutation({
    mutationFn: () => saveEmployee({ draft: draft!, before: emp, company_id: company_id!, canManage, refs, canPay }),
    onSuccess: (savedId) => {
      for (const k of ['employees', 'employee', 'employee-history', 'salespeople', 'staff', 'team']) qc.invalidateQueries({ queryKey: [k] });
      setError(null);
      setBase(JSON.stringify(draft));
      // Back to the profile after saving.
      navigate(`/payroll/employees/${savedId}`, { replace: true });
    },
    onError: (e: Error) => setError(e.message === 'err_name' ? t('payOcean.err_name') : e.message),
  });

  const remove = useMutation({
    mutationFn: () => getAdapter().staff.deleteEmployee(emp!.id),
    onSuccess: () => {
      for (const k of ['employees', 'salespeople', 'team']) qc.invalidateQueries({ queryKey: [k] });
      setBase(JSON.stringify(draft));
      navigate('/payroll/employees');
    },
    onError: (e: Error) => setError(e.message),
  });

  const activeToggle = useMutation({
    mutationFn: async (on: boolean) => { if (canPay) await getAdapter().employees.update(emp!.id, { is_active: on }); else await getAdapter().employees.hrSave(emp!.id, { is_active: on }); },
    onSuccess: () => { for (const k of ['employees', 'employee', 'employee-history', 'team', 'salespeople']) qc.invalidateQueries({ queryKey: [k] }); setError(null); },
    onError: (e: Error) => setError(e.message),
  });

  const photo = useMutation({
    mutationFn: async (file: File | null) => {
      if (file) await getAdapter().employees.uploadPhoto(company_id!, emp!.id, file);
      else if (emp?.photo_path) await getAdapter().employees.removePhoto(emp.id, emp.photo_path);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employee'] }),
    onError: (e: Error) => setError(rawMessage(e) === 'employee_file_type' ? t('emp360.photo_type')
      : rawMessage(e) === 'employee_file_size' ? t('emp360.file_size') : e.message),
  });

  const connections = useMemo(() => (draft ? buildConnections(t, draft, refs, emp?.id ?? null, canManage, gcc, canPay) : []),
    [t, draft, refs, emp?.id, canManage, gcc, canPay]);

  if (!isNew && empQ.isFetched && !emp) {
    return <div className="sb-ocean sb-card sb-empty">{t('emp360.not_found')}</div>;
  }
  if (!draft) return <div className="sb-ocean sb-card sb-empty">{t('common.loading')}</div>;

  const busy = save.isPending || remove.isPending || photo.isPending || activeToggle.isPending;
  const branchName = refs.branches.find((b) => b.id === draft.branch_id)?.name;
  const whName = refs.warehouses.find((w) => w.id === draft.warehouse_id)?.name;
  const idLabel = country === 'AE' ? t('payOcean.f_emirates_id') : t('emp360.doc_national_id');

  return (
    <div className="sb-ocean sb-docx sb-e360" data-testid="employee-360">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/payroll/employees" label={t('payOcean.emp_title')} confirm={confirmLeave} />
          <h1 className="sb-doc-bar-no">{isNew ? t('emp360.title_new') : draft.name || t('payOcean.edit_employee')}</h1>
          {editing && !isNew && <span className="sb-pill sb-pill-good" data-testid="e360-editing">{t('emp360.editing')}</span>}
          {dirty && <span className="sb-pill sb-pill-muted">{t('emp360.unsaved')}</span>}
        </div>
        {canWrite && !editing && emp && (
          <div className="sb-doc-bar-actions" data-testid="e360-view-actions">
            <Button size="sm" variant="ghost" disabled={busy} data-testid="e360-toggle-active"
              onClick={() => { if (window.confirm(draft.is_active ? t('emp360.confirm_deactivate', { name: draft.name }) : t('emp360.confirm_reactivate', { name: draft.name }))) activeToggle.mutate(!draft.is_active); }}>
              <Power size={15} aria-hidden="true" /> {draft.is_active ? t('emp360.deactivate') : t('emp360.reactivate')}
            </Button>
            {canPayWrite && (
            <Button size="sm" variant="ghost" style={{ color: 'var(--sb-danger)' }} disabled={busy} title={t('staff.delete_hint')}
              onClick={() => { if (window.confirm(t('staff.confirm_delete', { name: draft.name }))) { setError(null); remove.mutate(); } }}>
              <Trash2 size={15} aria-hidden="true" /> {t('common.delete')}
            </Button>
            )}
          </div>
        )}
        {canWrite && editing && (
          <div className="sb-doc-bar-actions" data-testid="e360-edit-actions">
            <Button size="sm" variant="ghost" disabled={busy}
              onClick={() => {
                if (dirty && !window.confirm(t('emp360.discard_confirm'))) return;
                if (isNew) { setBase(JSON.stringify(draft)); navigate('/payroll/employees'); return; }
                setDraft(JSON.parse(base) as Draft); setError(null); setEditing(false);
              }}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" variant="primary" disabled={busy || !draft.name.trim() || (!dirty && !isNew)}
              onClick={() => save.mutate()} data-testid="e360-save">
              <Save size={15} aria-hidden="true" /> {save.isPending ? t('common.saving') : t('emp360.save')}
            </Button>
          </div>
        )}
      </div>

      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}

      {!editing && emp ? (
        <div className="sb-e360-layout" data-testid="e360-view">
          <aside className="sb-e360-side">
            <ProfileSide draft={draft} refs={refs} service={service(draft.joining_date || null)} photoPath={emp.photo_path ?? null}
              actions={{
                onEdit: canWrite ? () => setEditing(true) : undefined,
                onRecordLeave: canWrite && canLeave && draft.is_active && (leaveTypesQ.data ?? []).some((x) => x.is_active) ? () => setRecording(true) : undefined,
                payslipHref: canPay && lastSlip ? `/print/payslips/${lastSlip.run_id}?employee=${emp.id}` : null,
                onDocuments: canWrite ? () => goSection('documents') : undefined,
                onExit: (canWrite || canPayWrite) && (draft.is_active || !!exit) ? () => (exit ? goSection('exit') : setSettling(true)) : undefined,
                exitLabel: exit ? (exit.status === 'open' ? t('exitH6.qa_open') : t('exitH6.qa_record')) : t('exitH6.qa_start'),
              }} leaving={exit?.status === 'open' ? exit.last_working_day : null} />
            <Connections items={connections} />
          </aside>
          <div className="sb-e360-main">
            <div className="sb-e360-tabs" role="tablist" aria-label={t('emp360.sections')}>
              {sections.map((x) => (
                <button key={x.key} type="button" role="tab" aria-selected={section === x.key}
                  className={section === x.key ? 'is-on' : undefined} onClick={() => goSection(x.key)} data-testid={`e360-tab-${x.key}`}>
                  {x.icon}{x.label}
                </button>
              ))}
            </div>
            {section === 'overview' && (
              <OverviewSection draft={draft} employeeId={emp.id} service={service(draft.joining_date || null)} gcc={gcc}
                hasBranches={refs.branches.length > 0} idLabel={idLabel} canPay={canPay} canLeave={canLeave}
                onGo={goSection} onEdit={canWrite ? () => setEditing(true) : undefined} />
            )}
            {section === 'details' && (
              <DetailsSection draft={draft} emp={emp} refs={refs} service={service(draft.joining_date || null)} canManage={canManage} />
            )}
            {section === 'details' && (canLeave || canPay) && <AssetsCard employeeId={emp.id} active={emp.is_active} canWrite={canWrite || canPayWrite} />}
            {section === 'exit' && exit && (
              <ExitWorkspace key={exit.id} exit={exit} emp={emp} country={country} service={service(emp.joining_date || null)} canWrite={canWrite || canPayWrite}
                canPay={canPay} canPayWrite={canPayWrite} onLeave={canLeave ? () => goSection('leave') : undefined} />
            )}
            {section === 'leave' && (
              <LeaveSection employeeId={emp.id} companyId={company_id!} draft={draft} canPay={canPay}
                onRecord={canWrite && draft.is_active && (leaveTypesQ.data ?? []).some((x) => x.is_active) ? () => setRecording(true) : undefined} />
            )}
            {section === 'payroll' && <PayrollSection draft={draft} emp={emp} gcc={gcc} canWrite={canPayWrite} />}
            {section === 'documents' && (
              <DocumentsCard draft={draft} set={set} idLabel={idLabel} gcc={gcc} employeeId={emp.id}
                companyId={company_id!} canWrite={canWrite} readOnly view />
            )}
            {section === 'activity' && <Timeline employeeId={emp.id} refs={refs} />}
          </div>
        </div>
      ) : (
        <div className="sb-e360-layout">
          <aside className="sb-e360-side">
            <IdCard draft={draft} place={[branchName, whName].filter(Boolean).join(' · ')}
              service={service(draft.joining_date || null)} photoPath={emp?.photo_path ?? null}
              canEditPhoto={canWrite && editing} savedYet={!!emp} busy={busy}
              onPhoto={(f) => photo.mutate(f)} onRemovePhoto={() => photo.mutate(null)} showPay={canPay} />
            <Connections items={connections} />
          </aside>
          <div className="sb-e360-main">
            <IdentitySection draft={draft} set={set} readOnly={readOnly} arabicOn={arabicOn} />
            <PlacementSection draft={draft} set={set} readOnly={readOnly} branches={refs.branches} warehouses={refs.warehouses}
              team={refs.team} selfId={emp?.id ?? null} canManage={canManage} />
            {(canPay || canManage) && (
              <AccessSection draft={draft} set={set} readOnly={readOnly} users={refs.users} team={refs.team}
                selfId={emp?.id ?? null} canManage={canManage} roleName={roleNameOf(t, draft.user_id, refs)} />
            )}
            {canPay && <PaySection draft={draft} set={set} readOnly={readOnly} gcc={gcc} banks={refs.bankNames} />}
            <DocumentsCard draft={draft} set={set} idLabel={idLabel} gcc={gcc} employeeId={emp?.id ?? null}
              companyId={company_id!} canWrite={canWrite} readOnly={readOnly} />
            <StatusSection draft={draft} set={set} readOnly={readOnly} />
          </div>
        </div>
      )}

      {recording && emp && (
        <RequestModal mode="hr" employeeId={emp.id} employees={[emp]}
          types={(leaveTypesQ.data ?? []).filter((x) => x.is_active)} onClose={() => setRecording(false)} />
      )}

      {settling && emp && !exit && (
        <StartExitModal employeeId={emp.id} name={emp.name} country={country} onClose={() => setSettling(false)} onStarted={() => goSection('exit')} />)}
    </div>
  );
}
