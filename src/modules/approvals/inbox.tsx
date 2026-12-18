/**
 * Approvals inbox (phase145) — Waiting for me, My requests, History. Opening a
 * row goes to the document, where Approve / Reject / Forward happen with the
 * document in front of you. Admins can also see everything that is waiting.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import type { ApprovalRequestRow } from '@/data/adapter';
import { OceanPage, OceanTable } from '@/components/ocean-list';
import type { Column } from '@/ui/table';
import { useListSort, type SortableColumn } from '@/hooks/use-list-sort';
import { useHasPermission } from '@/hooks/use-permissions';
import { formatDate } from '@/lib/locale';
import { moneyLabel } from '@/lib/currency-display';
import { useCompanyCurrency } from '@/hooks/use-company-currency';
import { approvalError, approvalKeys, docRoute, docTypeLabel } from '@/components/approvals/approval-lists';
import { LoadingSkeleton } from '@/ui/states';

type Scope = 'waiting' | 'mine' | 'history';

export default function ApprovalsInboxPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isAdmin = useHasPermission('users.manage');
  const base = useCompanyCurrency();
  const [scope, setScope] = useState<Scope>('waiting');
  const [all, setAll] = useState(false);
  const q = useQuery<ApprovalRequestRow[]>({
    queryKey: [...approvalKeys.inbox, scope, all],
    queryFn: () => getAdapter().approvals.list(scope, all),
    refetchInterval: 60_000,
  });
  const loaded = q.data ?? [];
  // Sorting (2026-12): table headers on desktop, the Sort menu on phones.
  const sortCols: SortableColumn<ApprovalRequestRow>[] = [
    { key: 'date', header: t('common.date'), sortValue: (r) => r.created_at },
    { key: 'amount', header: t('common.amount'), sortValue: (r) => Number(r.amount_base ?? 0) },
    { key: 'type', header: t('common.sort_doc_type'), sortValue: (r) => docTypeLabel(t, r.doc_type) },
  ];
  const ls = useListSort('approvals-inbox', sortCols, loaded);
  const rows = ls.rows;
  const statusLabel = (s: ApprovalRequestRow['status']) =>
    s === 'pending' ? t('apprOcean.st_pending') : s === 'approved' ? t('apprOcean.st_approved')
      : s === 'rejected' ? t('apprOcean.st_rejected') : t('apprOcean.st_cancelled');
  // 2026-12: a table on desktop (History grows long and every row has the
  // same fields), cards on phones. Opening a row still goes to the document.
  const columns: Column<ApprovalRequestRow>[] = [
    { key: 'type', header: t('apprOcean.col_doc'), render: (r) => (
      <span className="sb-appr-doc">
        <span className="sb-team-row-name">{docTypeLabel(t, r.doc_type)} <bdi dir="ltr">{r.doc_number ?? ''}</bdi></span>
        {r.note && <span className="sb-team-muted">“{r.note}”</span>}
      </span>
    ) },
    { key: 'from', header: t('apprOcean.col_from'), render: (r) => r.submitted_by ?? '—' },
    { key: 'to', header: t('apprOcean.col_to'), render: (r) => r.assignee ?? '—' },
    { key: 'date', header: t('common.date'), render: (r) => <bdi dir="ltr">{formatDate(r.created_at)}</bdi> },
    { key: 'amount', header: t('common.amount'), align: 'end', render: (r) => <bdi dir="ltr" className="sb-appr-amount">{moneyLabel(r.amount_base, base)}</bdi> },
    { key: 'status', header: '', render: (r) => (
      <span className={`sb-team-tag is-${r.status}`}>{r.can_act && r.status === 'pending' ? t('apprOcean.your_turn') : statusLabel(r.status)}</span>
    ) },
  ];
  const tab = (s: Scope, label: string) => (
    <button type="button" role="tab" aria-selected={scope === s} className={`sb-adm-chip ${scope === s ? 'is-on' : ''}`}
      onClick={() => setScope(s)} data-testid={`inbox-tab-${s}`}>{label}</button>
  );

  return (
    <OceanPage testid="approvals-inbox" title={t('apprOcean.inbox_title')} subtitle={t('apprOcean.inbox_sub')}
      below={
        <div className="sb-team-tools" style={{ marginTop: 12 }}>
          <div className="sb-adm-chips" role="tablist">
            {tab('waiting', t('apprOcean.tab_waiting'))}
            {tab('mine', t('apprOcean.tab_mine'))}
            {tab('history', t('apprOcean.tab_history'))}
          </div>
          {isAdmin && scope === 'waiting' && (
            <label className="sb-team-check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} data-testid="inbox-all" />
              {t('apprOcean.show_all')}
            </label>
          )}
        </div>
      }>
      {q.isLoading ? <LoadingSkeleton />
        : q.isError ? <p className="sb-alert sb-alert-danger" role="alert">{approvalError(q.error)}</p>
        : (
          <div data-testid="inbox-list">
            <OceanTable columns={columns} rows={rows} sort={ls} keyFn={(r) => r.id} cardTitleKey="type"
              onRowClick={(r) => navigate(docRoute(r.doc_type, r.doc_id))}
              emptyMessage={scope === 'waiting' ? t('apprOcean.empty_waiting') : t('apprOcean.empty')} />
          </div>
        )}
    </OceanPage>
  );
}
