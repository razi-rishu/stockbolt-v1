import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { CalendarRange, FilePlus2, FileText, Pencil, Receipt, ReceiptText } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { hasPerm } from '@/lib/permissions';
import { formatDate } from '@/lib/locale';
import { useProjectsEnabled } from '@/hooks/use-company-currency';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import { ReportFigures } from '@/components/ocean-report';
import { BackButton } from '@/ui/back-button';
import { DocLink } from '@/ui/doc-link';
import { StatusBadge } from '@/ui/status-badge';
import { statusRank } from '@/hooks/use-list-sort';
import type { Column } from '@/ui/table';
import type { ProjectDocKind, ProjectDocumentRow, ProjectProfitabilityRow } from '@/data/adapter';
import { ProjectFormModal } from './project-form-modal';
import { projectTimeline, budgetUsedPct } from './project-figures';

import { moneyFractionDigits } from '@/lib/money';
const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

// Spelled out so the translation-key test can find every key.
const KIND_LABEL: Record<ProjectDocKind, string> = {
  quote: 'projPage.kind_quote', invoice: 'projPage.kind_invoice',
  vendor_bill: 'projPage.kind_bill', expense: 'projPage.kind_expense',
};
const KIND_TABS: ('all' | ProjectDocKind)[] = ['all', 'quote', 'invoice', 'vendor_bill', 'expense'];
const TAB_LABEL: Record<'all' | ProjectDocKind, string> = {
  all: 'common.all', quote: 'projPage.tab_quotes', invoice: 'projPage.tab_invoices',
  vendor_bill: 'projPage.tab_bills', expense: 'projPage.tab_expenses',
};

/**
 * Project page (2026-12) — one place for a job: budget against actuals, the
 * timeline, and every document tagged to it, with buttons that start a new
 * quote / invoice / bill / expense already tagged.
 *
 * Revenue, cost and margin come from the ledger through the phase108 RPC
 * (get_project_profitability), never from summing the document totals listed
 * below — a trading company's bill posts to Inventory, not cost, and a credit
 * note reduces revenue without being a project document. The list is "what
 * was tagged"; the figures are "what the books say".
 */
export default function ProjectDetailPage() {
  const { t, i18n } = useTranslation();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { company_id, role, permissions } = useAuthStore();
  const projectsEnabled = useProjectsEnabled();
  const [editOpen, setEditOpen] = useState(false);
  const [tab, setTab] = useState<'all' | ProjectDocKind>('all');
  const on = !!company_id && projectsEnabled && !!id;

  const { data: project, isLoading } = useQuery({
    queryKey: ['project', id],
    queryFn: () => getAdapter().projects.getById(id),
    enabled: on,
  });
  const { data: figures = [] } = useQuery<ProjectProfitabilityRow[]>({
    queryKey: ['report_project_profitability', company_id, null, null],
    queryFn: () => getAdapter().reports.projectProfitability(company_id!, null, null),
    enabled: on,
  });
  const { data: docs = [], isLoading: docsLoading } = useQuery<ProjectDocumentRow[]>({
    queryKey: ['project_documents', company_id, id],
    queryFn: () => getAdapter().projects.listDocuments(company_id!, id),
    enabled: on,
  });
  // 'both' would miss nothing, but customers and suppliers are already cached
  // under these keys by the rest of the app.
  const { data: customers = [] } = useQuery({
    queryKey: ['contacts', company_id, 'customer'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'customer'),
    enabled: on,
  });
  const { data: suppliers = [] } = useQuery({
    queryKey: ['contacts', company_id, 'supplier'],
    queryFn: () => getAdapter().contacts.list(company_id!, 'supplier'),
    enabled: on,
  });

  const contactName = useMemo(() => {
    const m = new Map([...suppliers, ...customers].map(c => [c.id, c.name]));
    return (cid: string | null) => (cid ? m.get(cid) ?? '—' : '—');
  }, [customers, suppliers]);

  const fig = figures.find(f => f.project_id === id);
  const shown = useMemo(() => (tab === 'all' ? docs : docs.filter(d => d.kind === tab)), [docs, tab]);
  const countOf = (k: 'all' | ProjectDocKind) => (k === 'all' ? docs.length : docs.filter(d => d.kind === k).length);

  const columns: Column<ProjectDocumentRow>[] = [
    { key: 'kind', header: t('projPage.col_type'), sortValue: (d) => t(KIND_LABEL[d.kind]), render: (d) => t(KIND_LABEL[d.kind]) },
    { key: 'number', header: t('projPage.col_number'), sortValue: (d) => d.number,
      render: (d) => <span onClick={(e) => e.stopPropagation()}><DocLink type={d.kind} id={d.id} label={d.number} className="sb-inv-no" /></span> },
    { key: 'date', header: t('common.date'), sortValue: (d) => d.date, render: (d) => <bdi dir="ltr">{formatDate(d.date)}</bdi> },
    { key: 'party', header: t('projPage.col_party'), sortValue: (d) => contactName(d.contact_id), render: (d) => contactName(d.contact_id) },
    { key: 'amt', header: t('projPage.col_total'), align: 'end', sortValue: (d) => d.total_amount,
      render: (d) => <bdi dir="ltr" className="sb-dash-num">{d.currency ? `${d.currency} ` : ''}{fmt(d.total_amount)}</bdi> },
    { key: 'status', header: '', sortLabel: t('common.status'), sortKind: 'rank', sortValue: (d) => statusRank(d.status), render: (d) => <StatusBadge status={d.status} /> },
  ];

  const back = <BackButton to="/projects" label={t('projects.title')} />;

  if (!projectsEnabled) {
    return <OceanPage testid="project-page" title={t('projects.title')} back={back}><div className="sb-card sb-empty">{t('projects.disabled')}</div></OceanPage>;
  }
  if (isLoading) {
    return <OceanPage testid="project-page" title={t('projects.singular')} back={back}><div className="sb-card sb-empty">{t('common.loading')}</div></OceanPage>;
  }
  if (!project) {
    return <OceanPage testid="project-page" title={t('projects.singular')} back={back}><div className="sb-card sb-empty">{t('projPage.not_found')}</div></OceanPage>;
  }

  const revenue = Number(fig?.revenue ?? 0);
  const cost = Number(fig?.cost ?? 0);
  const margin = revenue - cost;
  const estRev = Number(project.estimated_revenue ?? 0);
  const estCost = Number(project.estimated_cost ?? 0);
  const used = budgetUsedPct(cost, estCost);
  const today = new Date().toISOString().slice(0, 10);
  const tl = projectTimeline(project.start_date, project.end_date, project.status, today);
  const isOpen = project.status === 'planned' || project.status === 'active';
  const canSell = hasPerm(role, permissions, 'sales.write');
  const canBuy = hasPerm(role, permissions, 'purchasing.write');
  const contactQ = project.contact_id ? `&contact=${project.contact_id}` : '';
  const showAr = i18n.language === 'ar' && project.name_ar;

  return (
    <OceanPage
      testid="project-page"
      back={back}
      title={showAr ? project.name_ar! : project.name}
      subtitle={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <StatusBadge status={project.status} />
          {tl.overdue && <span className="sb-pill sb-pill-bad" style={{ marginTop: 0 }}>{t('projPage.overdue')}</span>}
          <span>{project.contact_id ? contactName(project.contact_id) : t('projects.no_customer')}</span>
          {!showAr && project.name_ar && <span dir="rtl">· {project.name_ar}</span>}
        </span>
      }
      actions={
        <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => setEditOpen(true)}>
          <Pencil size={16} aria-hidden="true" />{t('common.edit')}
        </button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Budget against the books. Every actual is read from the ledger. */}
        <div className="sb-card sb-rpt-card">
          <ReportFigures figures={[
            { label: t('projects.revenue'), value: <bdi dir="ltr">{fmt(revenue)}</bdi>,
              note: <>{t('projPage.of_est')} <bdi dir="ltr">{fmt(estRev)}</bdi></> },
            { label: t('projects.cost'), value: <bdi dir="ltr">{fmt(cost)}</bdi>,
              note: <>{t('projPage.of_est')} <bdi dir="ltr">{fmt(estCost)}</bdi></> },
            { label: t('projects.margin'), value: <bdi dir="ltr">{fmt(margin)}</bdi>, tone: margin < 0 ? 'bad' : 'brand',
              note: <>{t('projPage.est_margin')} <bdi dir="ltr">{fmt(estRev - estCost)}</bdi></> },
            { label: t('projPage.budget_used'), value: used === null ? '—' : <bdi dir="ltr">{used}%</bdi>,
              tone: used !== null && used > 100 ? 'bad' : used !== null && used >= 80 ? 'warn' : undefined,
              note: used === null ? t('projPage.no_budget') : t('projPage.budget_used_note') },
          ]} />
        </div>
        <p className="sb-form-hint" style={{ margin: '-6px 4px 0' }}>
          {(fig?.gl_rows ?? 0) === 0 ? t('projPage.nothing_posted') : t('projPage.figures_note')}
        </p>

        {/* Timeline */}
        <div className="sb-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <CalendarRange size={18} aria-hidden="true" style={{ color: 'var(--sb-primary)' }} />
              <bdi dir="ltr">{project.start_date ? formatDate(project.start_date) : '—'} → {project.end_date ? formatDate(project.end_date) : '—'}</bdi>
            </span>
            <span className="sb-fx-name">
              {tl.kind === 'no_dates' && t('projPage.tl_no_dates')}
              {tl.kind === 'not_started' && t('projPage.tl_starts_in', { count: tl.days })}
              {tl.kind === 'running' && (tl.days === null ? t('projPage.tl_running') : t('projPage.tl_days_left', { count: tl.days }))}
              {tl.kind === 'overdue' && t('projPage.tl_overdue_by', { count: tl.days })}
              {tl.kind === 'closed' && t(project.status === 'completed' ? 'projects.status_completed' : 'projects.status_cancelled')}
            </span>
          </div>
          {tl.pct !== null && (
            <div className="sb-acct-progress" role="progressbar" aria-valuenow={tl.pct} aria-valuemin={0} aria-valuemax={100}
              aria-label={t('projPage.time_used')} style={{ height: 8 }}>
              <span style={{ width: `${tl.pct}%`, background: tl.overdue ? 'var(--sb-danger)' : undefined }} />
            </div>
          )}
        </div>

        {/* Start a document already tagged to this job. Only open jobs can be
            picked on a document, so the buttons follow the same rule. */}
        {isOpen && (canSell || canBuy) && (
          <div className="sb-actions" style={{ marginTop: 0, flexWrap: 'wrap', justifyContent: 'flex-start' }}>
            {canSell && <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => navigate(`/sales/quotes/new?project=${project.id}${contactQ}`)}><FileText size={16} aria-hidden="true" />{t('projPage.add_quote')}</button>}
            {canSell && <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => navigate(`/sales/invoices/new?project=${project.id}${contactQ}`)}><FilePlus2 size={16} aria-hidden="true" />{t('projPage.add_invoice')}</button>}
            {canBuy && <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => navigate(`/purchasing/bills/new?project=${project.id}`)}><ReceiptText size={16} aria-hidden="true" />{t('projPage.add_bill')}</button>}
            {canBuy && <button type="button" className="sb-secondary-btn sb-btn-inline" onClick={() => navigate(`/purchasing/expenses/new?project=${project.id}`)}><Receipt size={16} aria-hidden="true" />{t('projPage.add_expense')}</button>}
          </div>
        )}

        {/* Documents tagged to the project */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 className="sb-form-title" style={{ margin: 0 }}>{t('projPage.documents')}</h2>
          <div className="sb-chips" role="group" aria-label={t('projPage.documents')} style={{ marginTop: 0 }}>
            {KIND_TABS.map(k => (
              <button key={k} type="button" aria-pressed={tab === k} className={`sb-chip ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>
                {t(TAB_LABEL[k])} <bdi dir="ltr">({countOf(k)})</bdi>
              </button>
            ))}
          </div>
          {docsLoading
            ? <div className="sb-card sb-empty">{t('common.loading')}</div>
            : <OceanTable columns={columns} rows={shown} keyFn={(d) => `${d.kind}:${d.id}`} sortId="project-documents"
                cardTitleKey="party" rowMuted={(d) => d.status === 'void'} emptyMessage={t('projPage.no_documents')} />}
        </div>

        {project.notes && (
          <div className="sb-card" style={{ padding: 16 }}>
            <h2 className="sb-form-title" style={{ marginTop: 0 }}>{t('projects.notes')}</h2>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--sb-text)' }}>{project.notes}</p>
          </div>
        )}

        <p className="sb-fx-name" style={{ margin: 0, fontSize: 12 }}>
          {t('projPage.created_on')} <bdi dir="ltr">{formatDate(project.created_at.slice(0, 10))}</bdi>
          {' · '}{t('projPage.updated_on')} <bdi dir="ltr">{formatDate(project.updated_at.slice(0, 10))}</bdi>
        </p>
      </div>

      <ProjectFormModal open={editOpen} onClose={() => setEditOpen(false)} editing={project} customers={customers} />
    </OceanPage>
  );
}
