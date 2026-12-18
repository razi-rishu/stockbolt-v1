/**
 * Ocean Teal (UI Design System v1.1) building blocks for list-style settings
 * and catalog pages: a page header and a drop-in replacement for <Table>.
 *
 * Presentation only. Pages keep their own queries, forms, mutations and
 * column definitions; OceanTable takes the same props as the shared <Table>
 * (same Column type), so a page swaps the component without touching data.
 *
 * OceanTable shows a table when its container is wide enough and one card per
 * row when it is narrow (phones, or desktop next to the app sidebar and the
 * settings rail). It uses a container query, so the switch follows the space
 * the list actually has rather than the window width.
 */
import { ModuleGear } from '@/components/module-gear';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { isAppShell } from '@/lib/platform';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/ui/states';
import { HowItWorksButton, HowItWorksPanel, useHowTo } from '@/components/how-it-works';
import type { Column } from '@/ui/table';
import { ariaSort, useListSort, type ListSort } from '@/hooks/use-list-sort';
import { SortHeader, SortSelect } from '@/ui/sort-select';
import '@/styles/stockbolt-ocean-teal.css';

export interface OceanPageProps {
  title: string;
  /** Count or one-line description under the title. */
  subtitle?: ReactNode;
  /** Buttons on the end side of the header. */
  actions?: ReactNode;
  /** Extra header content under the title row (search, chips). */
  below?: ReactNode;
  children: ReactNode;
  testid?: string;
  /** Centre the page at a reading width (forms). */
  narrow?: boolean;
  /** Back control shown above the title (pages that already had one). */
  back?: ReactNode;
}

export function OceanPage({ title, subtitle, actions, below, children, testid, narrow, back }: OceanPageProps) {
  const howTo = useHowTo();
  return (
    <div className={`sb-ocean sb-page sb-olist ${narrow ? 'sb-olist-narrow' : ''}`} data-testid={testid} style={{ paddingBottom: 48 }}>
      <div className="sb-hero">
        {back && <div style={{ marginBottom: 10 }}>{back}</div>}
        <div className="sb-clist-head">
          <div style={{ minWidth: 0 }}>
            <h1 className="sb-title" style={{ marginTop: 0 }}>{title}</h1>
            {subtitle && <div className="sb-clist-count">{subtitle}</div>}
          </div>
          <div className="sb-actions sb-olist-actions" style={{ marginTop: 0 }}>
            {howTo.topic && <HowItWorksButton open={howTo.open} onToggle={howTo.toggle} />}
            {actions}<ModuleGear />
          </div>
        </div>
        {howTo.open && howTo.topic && <HowItWorksPanel topic={howTo.topic} />}
        {below}
      </div>
      <div className="sb-body">{children}</div>
    </div>
  );
}

export interface OceanTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  keyFn: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
  /** Dim a row (e.g. inactive records). */
  rowMuted?: (row: T) => boolean;
  /** Mark a row as selected. */
  rowActive?: (row: T) => boolean;
  /** Column key to use as the card title (default: the first titled column). */
  cardTitleKey?: string;
  /** Many or input-heavy columns: keep cards until there is more room. */
  wide?: boolean;
  /**
   * Turns on sorting for columns with `sortValue`, remembered under this list
   * id. Use it when OceanTable gets the whole list. A page that pages its
   * rows itself sorts first with `useListSort` and passes `sort` instead.
   */
  sortId?: string;
  /** A `useListSort` result owned by the page (rows already sorted + paged). */
  sort?: ListSort<T>;
  /**
   * The list's own search box (on by default; it searches the whole list, also
   * when the page pages it through `sort`). `false` for pages with their own
   * search, or whose rows come from the server one page at a time.
   */
  search?: boolean;
  /** Still loading: shows the skeleton in place of the rows. */
  loading?: boolean;
  /** Loading failed: says what went wrong and offers Try again (onRetry). */
  error?: unknown;
  onRetry?: () => void;
  /** Empty list: what to do next ("Create your first quote to…"). */
  emptyHint?: ReactNode;
  /** Empty list: the button that does it (usually the page's New button). */
  emptyAction?: ReactNode;
}

/** Shown once a list is longer than this (or while a search is typed). */
const SEARCH_FROM_ROWS = 5;

function ListSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <label className="sb-search sb-osearch">
      <Search size={18} className="sb-icon" aria-hidden="true" />
      <span className="sr-only">{t('oceanList.search')}</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('oceanList.search')} />
    </label>
  );
}

/**
 * Card layout is derived from the columns: header-less columns before the
 * first titled column are the card's leading media (e.g. a logo); the title
 * column (cardTitleKey, else the first titled column) is the card title;
 * other titled columns become label/value lines; remaining header-less
 * columns (badges, actions) form the foot.
 */
export function OceanTable<T>({ columns, rows: allRows, keyFn, onRowClick, emptyMessage, rowMuted, rowActive, cardTitleKey, wide, sortId, sort: outer, search, loading, error, onRetry, emptyHint, emptyAction }: OceanTableProps<T>) {
  const { t } = useTranslation();
  // Always called (hook rules); inert when the page owns the sort or no id.
  const own = useListSort(outer ? undefined : sortId, columns, allRows);
  const ls = outer ?? own;
  const rows = outer ? allRows : own.rows;
  const sortableKeys = new Set(ls.options.map((o) => o.key));
  const q = ls.query;
  const showSearch = search !== false && (ls.total > SEARCH_FROM_ROWS || q !== '');
  if (loading) return <LoadingSkeleton />;
  if (error && ls.total === 0) return <ErrorState error={error} onRetry={onRetry} />;
  if (ls.total === 0 && rows.length === 0) {
    return emptyHint || emptyAction
      ? <EmptyState title={emptyMessage} hint={emptyHint} action={emptyAction} />
      : <div className="sb-card sb-empty">{emptyMessage}</div>;
  }
  const tools = (showSearch || ls.options.length > 0) && (
    <div className="sb-otools">
      {showSearch && <ListSearch value={q} onChange={ls.setQuery} />}
      {ls.options.length > 0 && <div className="sb-osort"><SortSelect options={ls.options} sort={ls.sort} setSort={ls.setSort} /></div>}
    </div>
  );
  if (rows.length === 0) {
    return <div className="sb-otable-host">{tools}<div className="sb-card sb-empty">{t('oceanList.no_match', { q: q.trim() })}</div></div>;
  }
  const firstTitled = Math.max(0, columns.findIndex((c) => c.header));
  const lead = columns.slice(0, firstTitled);
  const title = columns.find((c) => c.key === cardTitleKey) ?? columns[firstTitled];
  const rest = columns.slice(firstTitled).filter((c) => c !== title);
  const kv = rest.filter((c) => c.header);
  const foot = rest.filter((c) => !c.header);
  const cls = (r: T) => `${rowMuted?.(r) ? 'is-muted' : ''} ${rowActive?.(r) ? 'is-active' : ''} ${onRowClick ? 'is-link' : ''}`;
  const keyOpen = (r: T) => (e: React.KeyboardEvent) => {
    if (onRowClick && (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onRowClick(r); }
  };
  const align = (c: Column<T>) => (c.align === 'end' ? 'end' : c.align === 'center' ? 'center' : 'start');

  return (
    <div className={`sb-otable-host ${wide ? 'is-wide' : ''}`}>
      {tools}
      {/* Phone app: two lines per record, like a mail inbox. Lists with
          input fields (wide) keep their cards. */}
      {isAppShell() && !wide ? (
        <PhoneRows rows={rows} keyFn={keyFn} title={title} lead={lead} kv={kv} foot={foot} cls={cls} onRowClick={onRowClick} keyOpen={keyOpen} />
      ) : (<>
      {/* Narrow: one card per row. */}
      <ul className="sb-ocards">
        {rows.map((r) => (
          <li key={keyFn(r)} className={`sb-card sb-ocard ${cls(r)}`}>
            <div
              className="sb-ocard-main"
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={keyOpen(r)}
            >
              {lead.map((c) => <span key={c.key} className="sb-ocard-lead">{c.render(r)}</span>)}
              <span className="sb-ocard-body">
                <span className="sb-ocard-title">{title.render(r)}</span>
                {kv.length > 0 && (
                  <span className="sb-ocard-kv">
                    {kv.map((c) => (
                      <span key={c.key}><span className="sb-ocard-k">{c.header}</span><span className="sb-ocard-v">{c.render(r)}</span></span>
                    ))}
                  </span>
                )}
              </span>
            </div>
            {foot.length > 0 && (
              <div className="sb-ocard-foot" onClick={(e) => e.stopPropagation()}>
                {foot.map((c) => <span key={c.key} className="sb-ocard-slot">{c.render(r)}</span>)}
              </div>
            )}
          </li>
        ))}
      </ul>

      {/* Wide: the same columns as a table. */}
      <div className="sb-card sb-otable-wrap">
        <table className="sb-ctable sb-otable">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} style={{ width: c.width, textAlign: align(c) }} aria-sort={ariaSort(c.key, ls.sort)}>
                  {sortableKeys.has(c.key) && c.header
                    ? <SortHeader colKey={c.key} label={c.header} sort={ls.sort} toggle={ls.toggle} />
                    : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={keyFn(r)}
                className={cls(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={keyOpen(r)}
              >
                {columns.map((c) => <td key={c.key} style={{ textAlign: align(c) }}>{c.render(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>)}
    </div>
  );
}

/**
 * The phone app's list row. Line 1: the title and the amount (the first
 * end-aligned column). Line 2: the next two values, then status chips and
 * buttons. Labels are left out: the values speak for themselves.
 */
function PhoneRows<T>({ rows, keyFn, title, lead, kv, foot, cls, onRowClick, keyOpen }: {
  rows: T[]; keyFn: (r: T) => string; title: Column<T>; lead: Column<T>[]; kv: Column<T>[]; foot: Column<T>[];
  cls: (r: T) => string; onRowClick?: (r: T) => void; keyOpen: (r: T) => (e: React.KeyboardEvent) => void;
}) {
  const amount = kv.find((c) => c.align === 'end');
  const meta = kv.filter((c) => c !== amount).slice(0, 2);
  return (
    <ul className="sb-orows sb-card">
      {rows.map((r) => (
        <li key={keyFn(r)} className={`sb-orow ${cls(r)}`}>
          <div
            className="sb-orow-main"
            role={onRowClick ? 'button' : undefined}
            tabIndex={onRowClick ? 0 : undefined}
            onClick={onRowClick ? () => onRowClick(r) : undefined}
            onKeyDown={keyOpen(r)}
          >
            {lead.map((c) => <span key={c.key} className="sb-orow-lead">{c.render(r)}</span>)}
            <span className="sb-orow-body">
              <span className="sb-orow-line1">
                <span className="sb-orow-title">{title.render(r)}</span>
                {amount && <span className="sb-orow-amount">{amount.render(r)}</span>}
              </span>
              <span className="sb-orow-line2">
                <span className="sb-orow-meta">
                  {meta.map((c) => <span key={c.key} className="sb-orow-v">{c.render(r)}</span>)}
                </span>
                {foot.length > 0 && (
                  <span className="sb-orow-foot" onClick={(e) => e.stopPropagation()}>
                    {foot.map((c) => <span key={c.key} className="sb-ocard-slot">{c.render(r)}</span>)}
                  </span>
                )}
              </span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
