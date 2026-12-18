import { useCallback, useMemo, useState } from 'react';
import i18n from 'i18next';
import { matchesQuery, rowSearchText } from '@/lib/list-search';

/**
 * Sorting for list screens (2026-12). Lists already hold every row on the
 * client and page them at 50, so sorting is in memory: sort the WHOLE
 * filtered list first, then page it — page 1 is the top of the sorted list.
 *
 * A column opts in with `sortValue(row)`. The kind of comparison is taken
 * from the values themselves (or `sortKind` when a column needs to say):
 * numbers compare as numbers, ISO dates as dates, text with the UI
 * language's collation (Arabic names sort as Arabic). Empty values always
 * go last, whichever way the list is sorted. Ties keep the order the list
 * came in (the sort is stable), so the existing "newest first" order still
 * breaks ties.
 *
 * The choice is remembered per list on this device (localStorage, the same
 * way the period and voided toggles are) — a UI preference, not data.
 */
export type SortValue = string | number | boolean | null | undefined;
export type SortDir = 'asc' | 'desc';
/** rank = a fixed order such as document status (draft → void). */
export type SortKind = 'text' | 'number' | 'date' | 'rank';
export interface SortState { key: string; dir: SortDir }

export interface SortableColumn<T> {
  key: string;
  header?: string;
  /** Label for the Sort-by menu when the column has no header (e.g. status). */
  sortLabel?: string;
  sortValue?: (row: T) => SortValue;
  sortKind?: SortKind;
}

export interface ListSort<T> {
  /** The rows in sorted order (the input rows when no sort is chosen). */
  rows: T[];
  sort: SortState | null;
  setSort: (s: SortState | null) => void;
  /** Header click: off → first direction → the other → off. */
  toggle: (key: string) => void;
  /** Columns that can be sorted, with their label and kind. */
  options: { key: string; label: string; kind: SortKind }[];  /** The list's search box (2026-12-18): rows are matched before sorting and paging. */
  query: string;
  setQuery: (q: string) => void;
  /** Rows before the search, so a list can tell "no data" from "no match". */
  total: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

function isEmpty(v: SortValue): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

function kindOf<T>(col: SortableColumn<T>, rows: T[]): SortKind {
  if (col.sortKind) return col.sortKind;
  for (const r of rows) {
    const v = col.sortValue!(r);
    if (isEmpty(v)) continue;
    if (typeof v === 'number' || typeof v === 'boolean') return 'number';
    return ISO_DATE.test(String(v)) ? 'date' : 'text';
  }
  return 'text';
}

/**
 * Stable sort by one value. Empty values go last in both directions; ties
 * keep their incoming order. Pure, so it is unit-tested on its own.
 *
 * @example sortRows(rows, (r) => r.total, 'number', 'desc', 'en')
 */
export function sortRows<T>(rows: T[], value: (row: T) => SortValue, kind: SortKind, dir: SortDir, lang: string): T[] {
  const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
  const sign = dir === 'asc' ? 1 : -1;
  const keyed = rows.map((r, i) => ({ r, i, v: value(r) }));
  keyed.sort((a, b) => {
    const ea = isEmpty(a.v), eb = isEmpty(b.v);
    if (ea || eb) return ea === eb ? a.i - b.i : ea ? 1 : -1;
    let c: number;
    if (kind === 'number' || kind === 'rank') c = Number(a.v) - Number(b.v);
    else if (kind === 'date') c = String(a.v) < String(b.v) ? -1 : String(a.v) > String(b.v) ? 1 : 0;
    else c = collator.compare(String(a.v), String(b.v));
    return c !== 0 ? c * sign : a.i - b.i;
  });
  return keyed.map((k) => k.r);
}

/** Dates read best newest-first; text and status order A→Z; numbers high→low. */
export function firstDir(kind: SortKind): SortDir {
  return kind === 'text' || kind === 'rank' ? 'asc' : 'desc';
}

/** Lifecycle order for document status columns (draft first, void last). */
const STATUS_ORDER = [
  'draft', 'pending', 'pending_approval', 'submitted', 'sent', 'open', 'accepted', 'approved',
  'issued', 'deposited', 'confirmed', 'received', 'partially_received', 'partially_paid',
  'unpaid', 'overdue', 'posted', 'cleared', 'paid', 'closed', 'completed', 'converted',
  'expired', 'rejected', 'declined', 'bounced', 'returned', 'cancelled', 'reversed', 'void',
];
export function statusRank(status: string | null | undefined): number | null {
  if (!status) return null;
  const i = STATUS_ORDER.indexOf(status);
  return i === -1 ? STATUS_ORDER.length : i;
}

/** aria-sort value for a <th> (undefined when the column isn't the sorted one). */
export function ariaSort(colKey: string, sort: SortState | null): 'ascending' | 'descending' | undefined {
  if (sort?.key !== colKey) return undefined;
  return sort.dir === 'asc' ? 'ascending' : 'descending';
}

function readStored(listId: string | undefined): SortState | null {
  if (!listId) return null;
  try {
    const raw = localStorage.getItem(`stockbolt.list.${listId}.sort`);
    if (!raw) return null;
    const v = JSON.parse(raw) as SortState;
    return v && typeof v.key === 'string' && (v.dir === 'asc' || v.dir === 'desc') ? v : null;
  } catch {
    return null; // a bad stored value just means "default order"
  }
}

export function useListSort<T>(
  listId: string | undefined,
  columns: SortableColumn<T>[],
  rows: T[],
  /** Called when the user picks a sort — paged lists go back to page 1. */
  onSortChange?: () => void,
): ListSort<T> {
  const [stored, setStored] = useState<SortState | null>(() => readStored(listId));

  const sortable = useMemo(
    () => (listId ? columns.filter((c) => typeof c.sortValue === 'function') : []),
    [listId, columns],
  );

  const options = useMemo(
    () => sortable.map((c) => ({ key: c.key, label: c.header || c.sortLabel || c.key, kind: kindOf(c, rows) })),
    [sortable, rows],
  );

  // A stored key whose column no longer exists is ignored, not an error.
  const sort = stored && sortable.some((c) => c.key === stored.key) ? stored : null;

  const setSort = useCallback((s: SortState | null) => {
    setStored(s);
    onSortChange?.();
    if (!listId) return;
    try {
      if (s) localStorage.setItem(`stockbolt.list.${listId}.sort`, JSON.stringify(s));
      else localStorage.removeItem(`stockbolt.list.${listId}.sort`);
    } catch { /* storage full or blocked: the sort still applies this visit */ }
  }, [listId, onSortChange]);

  const toggle = useCallback((key: string) => {
    const opt = options.find((o) => o.key === key);
    if (!opt) return;
    const first = firstDir(opt.kind);
    if (!sort || sort.key !== key) setSort({ key, dir: first });
    else if (sort.dir === first) setSort({ key, dir: first === 'asc' ? 'desc' : 'asc' });
    else setSort(null);
  }, [options, sort, setSort]);

  const [query, setQ] = useState('');
  const setQuery = useCallback((q: string) => { setQ(q); onSortChange?.(); }, [onSortChange]);
  // Each row's text with every column's value (names looked up from maps).
  const found = useMemo(() => {
    if (!query.trim()) return rows;
    return rows.filter((r) => matchesQuery(rowSearchText(r, columns.map((c) => {
      const v = c.sortValue?.(r);
      return typeof v === 'string' || typeof v === 'number' ? v : null;
    })), query));
  }, [rows, columns, query]);

  const sorted = useMemo(() => {
    if (!sort) return found;
    const col = sortable.find((c) => c.key === sort.key);
    if (!col?.sortValue) return found;
    const kind = options.find((o) => o.key === sort.key)?.kind ?? 'text';
    return sortRows(found, col.sortValue, kind, sort.dir, i18n.language || 'en');
  }, [found, sort, sortable, options]);

  return { rows: sorted, sort, setSort, toggle, options, query, setQuery, total: rows.length };
}
