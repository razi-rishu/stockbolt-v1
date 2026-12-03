/**
 * CommandPalette — header search (Ctrl+K or Ctrl+/).
 *
 * Pages, customers and suppliers, products, documents (invoices, quotes,
 * receipts, credit notes, bills, payments, purchase orders, goods receipts,
 * expenses, debit notes) and employees, in groups. Records are searched in the
 * database by useGlobalSearch; only groups the user's role may read appear.
 * ARIA combobox/listbox; ↑/↓ move, Enter opens, Esc closes. RTL-safe.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Loader2, Search } from 'lucide-react';
import { useBackHandler } from '@/navigation/use-back-handler';
import { useGlobalSearch, type PaletteGroup, type PaletteItem } from './use-global-search';

const GROUP_ORDER: PaletteGroup[] = ['documents', 'contacts', 'products', 'employees', 'pages'];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const { items, loading, error, tooShort } = useGlobalSearch(query, open);

  // Records first, page shortcuts last; with an empty box only pages show.
  const ordered = GROUP_ORDER.flatMap(g => items.filter(i => i.group === g));

  useEffect(() => { if (open) { setQuery(''); setActive(0); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => { if (active >= ordered.length) setActive(Math.max(ordered.length - 1, 0)); }, [ordered.length, active]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  useBackHandler(open, onClose);

  if (!open) return null;

  function choose(r: PaletteItem | undefined) {
    if (!r) return;
    navigate(r.route);
    onClose();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, ordered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(ordered[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  }

  let idx = -1;
  const groups = GROUP_ORDER.map(g => ({ g, rows: ordered.filter(i => i.group === g) })).filter(x => x.rows.length > 0);
  const activeId = ordered[active] ? `palette-opt-${ordered[active].key}` : undefined;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-3 pt-[10vh] sm:p-4 sm:pt-[12vh]">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div role="dialog" aria-label={t('globalSearch.label')} className="relative w-full max-w-xl overflow-hidden rounded-card bg-surface-card shadow-elevated">
        <div className="flex items-center gap-3 border-b border-border-subtle px-4">
          {loading
            ? <Loader2 size={18} className="shrink-0 animate-spin text-ink-tertiary" aria-hidden="true" />
            : <Search size={18} className="shrink-0 text-ink-tertiary" aria-hidden="true" />}
          <input
            ref={inputRef}
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list"
            aria-activedescendant={activeId} aria-label={t('globalSearch.label')}
            className="h-12 w-full bg-transparent text-base text-ink-primary outline-none placeholder:text-ink-tertiary sm:text-sm"
            placeholder={t('globalSearch.placeholder')}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        <ul ref={listRef} id="palette-list" role="listbox" className="max-h-[60vh] overflow-y-auto py-1">
          {groups.map(({ g, rows }) => (
            <li key={g} role="presentation">
              <div className="px-4 pb-1 pt-3 text-xs font-medium text-ink-tertiary">{t(`globalSearch.group_${g}`)}</div>
              <ul role="group">
                {rows.map(r => {
                  idx += 1;
                  const i = idx;
                  return (
                    <li
                      key={r.key} id={`palette-opt-${r.key}`} data-idx={i} role="option" aria-selected={i === active}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(r)}
                      className={`flex cursor-pointer items-center gap-3 px-4 py-2 text-sm ${i === active ? 'bg-brand-50 text-brand-700' : 'text-ink-primary'}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-start"><bdi>{r.label}</bdi></span>
                        {r.sub && <span className="block truncate text-start text-xs text-ink-secondary"><bdi>{r.sub}</bdi></span>}
                      </span>
                      {r.meta && <bdi dir="ltr" className="shrink-0 text-xs tabular-nums text-ink-tertiary">{r.meta}</bdi>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {!loading && (error || tooShort || (query.trim() && ordered.length === 0)) && (
            <li className="px-4 py-6 text-center text-sm text-ink-tertiary">
              {error ? t('globalSearch.error') : tooShort ? t('globalSearch.type_more') : t('globalSearch.no_matches')}
            </li>
          )}
        </ul>
        <div className="hidden border-t border-border-subtle px-4 py-2 text-xs text-ink-tertiary sm:block">{t('globalSearch.hint')}</div>
      </div>
    </div>,
    document.body,
  );
}
