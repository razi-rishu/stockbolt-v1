import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SortDir, SortKind, SortState } from '@/hooks/use-list-sort';
import { firstDir } from '@/hooks/use-list-sort';
import '@/styles/stockbolt-ocean-teal.css';

interface SortSelectProps {
  options: { key: string; label: string; kind: SortKind }[];
  sort: SortState | null;
  setSort: (s: SortState | null) => void;
  className?: string;
}

/**
 * "Sort by" menu for lists shown as cards (phones, narrow panes) and for
 * custom lists without clickable headers. A native <select>, so it opens the
 * phone's own picker on Android and needs no RTL handling.
 */
export function SortSelect({ options, sort, setSort, className }: SortSelectProps) {
  const { t } = useTranslation();
  if (options.length === 0) return null;

  const dirLabel = (kind: SortKind, dir: SortDir) => {
    if (kind === 'date') return t(dir === 'desc' ? 'common.sort_newest' : 'common.sort_oldest');
    if (kind === 'rank') return t(dir === 'asc' ? 'common.sort_asc' : 'common.sort_desc');
    if (kind === 'number') return t(dir === 'desc' ? 'common.sort_high_low' : 'common.sort_low_high');
    return t(dir === 'asc' ? 'common.sort_az' : 'common.sort_za');
  };
  const value = sort ? `${sort.key}:${sort.dir}` : '';

  return (
    <label className={`sb-sort-select ${className ?? ''}`}>
      <ArrowUpDown size={14} aria-hidden />
      <span className="sr-only">{t('common.sort_by')}</span>
      <select
        value={value}
        aria-label={t('common.sort_by')}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) { setSort(null); return; }
          const i = v.lastIndexOf(':');
          setSort({ key: v.slice(0, i), dir: v.slice(i + 1) as SortDir });
        }}
      >
        <option value="">{t('common.sort_by')}: {t('common.sort_default')}</option>
        {options.map((o) => {
          const first = firstDir(o.kind);
          const second: SortDir = first === 'asc' ? 'desc' : 'asc';
          return [first, second].map((d) => (
            <option key={`${o.key}:${d}`} value={`${o.key}:${d}`}>
              {o.label} · {dirLabel(o.kind, d)}
            </option>
          ));
        })}
      </select>
    </label>
  );
}

interface SortHeaderProps {
  colKey: string;
  label: ReactNode;
  sort: SortState | null;
  toggle: (key: string) => void;
}

/**
 * The inside of a sortable <th>: a button that cycles the column's sort, with
 * an arrow. Pair it with `ariaSort()` (use-list-sort) on the <th>.
 */
export function SortHeader({ colKey, label, sort, toggle }: SortHeaderProps) {
  const { t } = useTranslation();
  const on = sort?.key === colKey;
  const Icon = !on ? ArrowUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      className={`sb-sort-th ${on ? 'is-sorted' : ''}`}
      onClick={() => toggle(colKey)}
      title={typeof label === 'string' ? t('common.sort_by_column', { column: label }) : undefined}
    >
      {label}
      <Icon size={13} className="sb-sort-ico" aria-hidden />
    </button>
  );
}
