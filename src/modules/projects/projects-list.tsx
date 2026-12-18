import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useProjectsEnabled } from '@/hooks/use-company-currency';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { StatusBadge } from '@/ui/status-badge';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { ReportFigures } from '@/components/ocean-report';
import type { Column } from '@/ui/table';
import { statusRank } from '@/hooks/use-list-sort';
import type { ProjectProfitabilityRow, ProjectRow } from '@/data/adapter';
import { ProjectFormModal, PROJECT_STATUSES as STATUSES, PROJECT_STATUS_LABEL as STATUS_LABEL } from './project-form-modal';

import { moneyFractionDigits } from '@/lib/money';
import { LoadingSkeleton } from '@/ui/states';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

/**
 * Projects / Jobs — list and CRUD (phase104 Stage 3).
 *
 * A project is a label that ledger rows point at: it stores no money. The two
 * estimate fields are a budget the operator types, and every ACTUAL figure
 * (revenue, cost, margin) is derived from gl_active at read time, because the
 * general ledger is the only source of financial truth — AGENTS.md Rule 1.
 *
 * Gated on companies.projects_enabled so a tenant who has not asked for job
 * costing never sees the module. The nav entry is gated on the same flag; this
 * second check matters because a bookmarked or hand-typed URL would otherwise
 * reach the page with the module switched off.
 *
 * 2026-12: a row opens the project page (/projects/:id); the pencil still
 * edits in place. Actual revenue / cost / margin columns come from the same
 * ledger RPC as the Project profitability report — read, never stored.
 */
export default function ProjectsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { company_id } = useAuthStore();
  const projectsEnabled = useProjectsEnabled();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectRow | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');

  const { data: projects = [], isLoading } = useQuery({
    queryKey: ['projects', company_id],
    queryFn: () => getAdapter().projects.list(company_id!),
    enabled: !!company_id && projectsEnabled,
  });

  // Customers only: a job is something billed TO someone. Suppliers reach a
  // project through the bills and expenses tagged to it, not through this field.
  const { data: customers = [] } = useQuery({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: !!company_id && projectsEnabled,
  });

  // Lifetime actuals per project, from the ledger (phase108 RPC). Same query
  // key as the report on all-time, so the two share one cache entry.
  const { data: actualRows = [] } = useQuery<ProjectProfitabilityRow[]>({
    queryKey: ['report_project_profitability', company_id, null, null],
    queryFn: () => getAdapter().reports.projectProfitability(company_id!, null, null),
    enabled: !!company_id && projectsEnabled,
  });
  const actual = useMemo(() => new Map(actualRows.map(r => [r.project_id, r])), [actualRows]);

  const visible = useMemo(
    () => (statusFilter ? projects.filter(p => p.status === statusFilter) : projects),
    [projects, statusFilter],
  );

  const contactName = useMemo(() => {
    const m = new Map(customers.map(c => [c.id, c.name]));
    return (id: string | null) => (id ? m.get(id) ?? '—' : '—');
  }, [customers]);

  function openAdd() { setEditing(null); setOpen(true); }
  function openEdit(row: ProjectRow) { setEditing(row); setOpen(true); }

  const deleteMutation = useMutation({
    meta: { success: 'toastOk.deleted' },
    mutationFn: (id: string) => getAdapter().projects.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects', company_id] }),
  });

  if (!projectsEnabled) {
    return (
      <OceanPage testid="projects-ocean" title={t('projects.title')}>
        <div className="sb-card sb-empty">{t('projects.disabled')}</div>
      </OceanPage>
    );
  }

  // Budget only — actual revenue and cost live in the Project profitability
  // report, read from the ledger.
  const open_ = projects.filter(p => p.status === 'planned' || p.status === 'active');
  const estRevenue = open_.reduce((s, p) => s + Number(p.estimated_revenue ?? 0), 0);
  const estCost = open_.reduce((s, p) => s + Number(p.estimated_cost ?? 0), 0);
  const estMargin = estRevenue - estCost;
  const countOf = (st: string) => projects.filter(p => p.status === st).length;

  const columns: Column<ProjectRow>[] = [
    { key: 'name', sortValue: (p) => p.name, header: t('projects.name'), render: p => (
      <span className="sb-pay-namecode">
        <span style={{ fontWeight: 600 }}>{p.name}</span>
        {p.name_ar && <span dir="rtl" style={{ fontSize: 13, color: 'var(--sb-text-secondary)' }}>{p.name_ar}</span>}
      </span>
    ) },
    { key: 'customer', sortValue: (p) => contactName(p.contact_id), header: t('projects.customer'), render: p => contactName(p.contact_id) },
    // Dates and numbers stay LTR inside RTL text — AGENTS.md section 15.
    { key: 'dates', sortValue: (p) => p.start_date, header: t('projects.dates'), render: p => (
      <bdi dir="ltr">{p.start_date || '—'}{p.end_date ? ' → ' + p.end_date : ''}</bdi>
    ) },
    { key: 'rev', sortValue: (p) => Number(actual.get(p.id)?.revenue ?? 0), header: t('projects.revenue'), align: 'end', render: p => (
      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end' }}>
        <bdi dir="ltr" className="sb-dash-num">{fmt(Number(actual.get(p.id)?.revenue ?? 0))}</bdi>
        <span className="sb-fx-name" style={{ fontSize: 12 }}>{t('projPage.of_est')} <bdi dir="ltr">{fmt(Number(p.estimated_revenue ?? 0))}</bdi></span>
      </span>
    ) },
    { key: 'cost', sortValue: (p) => Number(actual.get(p.id)?.cost ?? 0), header: t('projects.cost'), align: 'end', render: p => (
      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end' }}>
        <bdi dir="ltr" className="sb-dash-num">{fmt(Number(actual.get(p.id)?.cost ?? 0))}</bdi>
        <span className="sb-fx-name" style={{ fontSize: 12 }}>{t('projPage.of_est')} <bdi dir="ltr">{fmt(Number(p.estimated_cost ?? 0))}</bdi></span>
      </span>
    ) },
    { key: 'margin', sortValue: (p) => Number(actual.get(p.id)?.margin ?? 0), header: t('projects.margin'), align: 'end', render: p => {
      const m = Number(actual.get(p.id)?.margin ?? 0);
      return <bdi dir="ltr" className="sb-dash-num" style={{ color: m < 0 ? 'var(--sb-danger)' : undefined }}>{fmt(m)}</bdi>;
    } },
    { key: 'status', sortLabel: t('common.status'), sortKind: 'rank', sortValue: (r) => statusRank(r.status), header: '', render: p => <StatusBadge status={p.status} /> },
    { key: 'actions', header: '', width: '96px', align: 'end', render: p => (
      <div className="sb-row-actions">
        <button type="button" className="sb-icon-btn" onClick={(e) => { e.stopPropagation(); openEdit(p); }}
          title={t('common.edit')} aria-label={t('common.edit')}>
          <Pencil size={15} aria-hidden="true" />
        </button>
        <button type="button" className="sb-icon-btn" style={{ color: 'var(--sb-danger)' }}
          onClick={(e) => { e.stopPropagation(); if (confirm(t('common.confirm_delete'))) deleteMutation.mutate(p.id); }}
          disabled={deleteMutation.isPending} title={t('common.delete')} aria-label={t('common.delete')}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
    ) },
  ];

  return (
    // Ocean Teal (UI v1.1): look only — same project record, status filter,
    // add / edit / delete as before.
    <OceanPage
      testid="projects-ocean"
      title={t('projects.title')}
      subtitle={t('projOcean.count', { count: projects.length })}
      actions={
        <button type="button" className="sb-primary-btn sb-btn-inline" onClick={openAdd}>
          <Plus size={18} aria-hidden="true" /> {t('projects.add')}
        </button>
      }
      below={
        <div className="sb-chips" role="group" aria-label={t('projects.status')}>
          <button type="button" aria-pressed={statusFilter === ''} className={`sb-chip ${statusFilter === '' ? 'active' : ''}`} onClick={() => setStatusFilter('')}>
            {t('projects.all_statuses')} <bdi dir="ltr">({projects.length})</bdi>
          </button>
          {STATUSES.map(s => (
            <button key={s} type="button" aria-pressed={statusFilter === s} className={`sb-chip ${statusFilter === s ? 'active' : ''}`} onClick={() => setStatusFilter(s)}>
              {t(STATUS_LABEL[s])} <bdi dir="ltr">({countOf(s)})</bdi>
            </button>
          ))}
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {projects.length > 0 && (
          <div className="sb-card sb-rpt-card">
            <ReportFigures figures={[
              { label: t('projOcean.fig_open'), value: <bdi dir="ltr">{open_.length}</bdi>, note: t('projOcean.fig_open_note') },
              { label: t('projOcean.fig_est_revenue'), value: <bdi dir="ltr">{fmt(estRevenue)}</bdi> },
              { label: t('projOcean.fig_est_margin'), value: <bdi dir="ltr">{fmt(estMargin)}</bdi>, tone: estMargin < 0 ? 'bad' : 'brand', note: t('projOcean.fig_budget_note') },
            ]} />
          </div>
        )}

        {/* A used project cannot be deleted — every project_id foreign key is ON
            DELETE RESTRICT, so the database refuses rather than orphaning a
            tagged ledger row. Say so instead of failing silently. */}
        {deleteMutation.error && <p className="sb-alert sb-alert-danger" role="alert">{t('projects.delete_blocked')}</p>}

        {isLoading
          ? <LoadingSkeleton />
          : <OceanTable
              columns={columns} rows={visible} keyFn={p => p.id} sortId="projects" onRowClick={(p) => navigate(`/projects/${p.id}`)}
              rowMuted={p => p.status === 'cancelled'} emptyMessage={t('projects.empty')} emptyHint={t('emptyHint.projects')} cardTitleKey="name"
            />}
      </div>

      <ProjectFormModal open={open} onClose={() => setOpen(false)} editing={editing} customers={customers} />
    </OceanPage>
  );
}
