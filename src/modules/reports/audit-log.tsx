import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data';
import { useAuthStore } from '@/store/auth';
import { DocLink } from '@/ui/doc-link';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { PeriodPicker } from '@/ui/period-picker';
import { ReportActions } from '@/ui/report-actions';
import { OceanPage } from '@/components/ocean-list';
import { ariaSort, useListSort, type SortableColumn } from '@/hooks/use-list-sort';
import { SortHeader } from '@/ui/sort-select';
import { LoadingSkeleton } from '@/ui/states';

export default function AuditLogPage() {
  const { t } = useTranslation();
  const company_id = useAuthStore(s => s.company_id);
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.report.audit-log.period', 'this_month');
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data: rows = [], isFetching } = useQuery({
    queryKey: ['audit_log', company_id, from, to],
    queryFn: () => getAdapter().reports.getAuditLog(company_id!, { from, to, limit: 500 }),
    enabled: !!company_id,
  });

  const actionColor = (action: string) => {
    if (action.includes('create') || action.includes('insert')) return 'sb-pill-good';
    if (action.includes('update')) return '';
    if (action.includes('delete') || action.includes('void')) return 'sb-pill-bad';
    return 'sb-pill-muted';
  };

  // Excel columns follow the screen language.
  const H = {
    time: t('reports.timestamp'), user: t('reports.user'), action: t('reports.action'),
    entity: t('reports.entity'), id: t('reports.entity_id'),
  };
  const exportRows: Record<string, unknown>[] = rows.map(r => ({
    [H.time]: new Date(r.created_at).toLocaleString(),
    [H.user]: r.user_email,
    [H.action]: r.action,
    [H.entity]: r.entity_type,
    [H.id]: r.entity_id,
  }));
  const exportHeaders = [H.time, H.user, H.action, H.entity, H.id];

  // Sorting (2026-12): click a column header.
  const sortCols: SortableColumn<(typeof rows)[number]>[] = [
    { key: 'time', sortValue: (r) => r.created_at },
    { key: 'user', sortValue: (r) => r.user_email },
    { key: 'action', sortValue: (r) => r.action },
    { key: 'entity', sortValue: (r) => r.entity_type },
  ];
  const ls = useListSort('audit-log', sortCols, rows);

  return (
    // Ocean Teal (UI v1.1): look only — same period filter, export / print,
    // rows, drill-down links and change diff.
    <OceanPage
      testid="audit-log-ocean"
      title={t('reports.audit_log')}
      subtitle={t('settingsNav.items.audit_log.desc')}
      actions={
        <div data-print-hide className="sb-audit-tools">
          <PeriodPicker mode="range" preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
          <ReportActions rows={exportRows} headers={exportHeaders} filename={`audit-log-${from}_${to}`} disabled={rows.length === 0} />
        </div>
      }
    >
      {isFetching && rows.length === 0 && <LoadingSkeleton />}
      {!isFetching && rows.length === 0 && <div className="sb-card sb-empty">{t('reports.no_data')}</div>}

      {rows.length > 0 && (
        <div className="sb-card sb-dtable-wrap">
          <table className="sb-dtable">
            <thead>
              <tr>
                <th aria-sort={ariaSort('time', ls.sort)}><SortHeader colKey="time" label={t('reports.timestamp')} sort={ls.sort} toggle={ls.toggle} /></th>
                <th aria-sort={ariaSort('user', ls.sort)}><SortHeader colKey="user" label={t('reports.user')} sort={ls.sort} toggle={ls.toggle} /></th>
                <th aria-sort={ariaSort('action', ls.sort)}><SortHeader colKey="action" label={t('reports.action')} sort={ls.sort} toggle={ls.toggle} /></th>
                <th aria-sort={ariaSort('entity', ls.sort)}><SortHeader colKey="entity" label={t('reports.entity')} sort={ls.sort} toggle={ls.toggle} /></th>
                <th>{t('reports.entity_id')}</th>
                <th>{t('reports.changes')}</th>
              </tr>
            </thead>
            <tbody>
              {ls.rows.map(r => (
                <Fragment key={r.id}>
                  <tr>
                    <td style={{ whiteSpace: 'nowrap' }}><bdi dir="ltr">{new Date(r.created_at).toLocaleString()}</bdi></td>
                    <td className="truncate max-w-[180px]"><bdi dir="ltr">{r.user_email}</bdi></td>
                    <td>
                      <span className={`sb-pill ${actionColor(r.action)}`} style={{ marginTop: 0 }}><bdi dir="ltr">{r.action}</bdi></span>
                    </td>
                    <td><bdi dir="ltr">{r.entity_type}</bdi></td>
                    <td className="sb-mono truncate max-w-[140px]"><DocLink type={r.entity_type} id={r.entity_id} label={r.entity_id} className="text-brand-600 hover:underline" /></td>
                    <td>
                      {(r.old_values || r.new_values) && (
                        <button type="button" onClick={() => setExpanded(expanded === r.id ? null : r.id)} className="sb-row-link text-brand-600">
                          {expanded === r.id ? t('common.hide') : t('common.show')}
                        </button>
                      )}
                    </td>
                  </tr>
                  {expanded === r.id && (
                    <tr>
                      <td colSpan={6} className="sb-audit-diff">
                        <div className="grid grid-cols-2 gap-4 text-xs">
                          {r.old_values && (
                            <div>
                              <p className="font-medium text-ink-secondary mb-1">{t('reports.old_values')}</p>
                              <pre className="rounded bg-red-50 p-2 text-red-800 overflow-auto max-h-40">{JSON.stringify(r.old_values, null, 2)}</pre>
                            </div>
                          )}
                          {r.new_values && (
                            <div>
                              <p className="font-medium text-ink-secondary mb-1">{t('reports.new_values')}</p>
                              <pre className="rounded bg-emerald-50 p-2 text-emerald-800 overflow-auto max-h-40">{JSON.stringify(r.new_values, null, 2)}</pre>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <p className="sb-form-hint" style={{ padding: '10px 16px', margin: 0 }}>{t('reports.showing_n_rows', { n: rows.length })}</p>
        </div>
      )}
    </OceanPage>
  );
}
