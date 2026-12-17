/**
 * TopNav — the website's main menu, in the top bar (2026-12-17, replacing the
 * side rail). The everyday sections with their icons, the rest under "More",
 * and a black pill that slides to the section you are in. On a narrower screen
 * more sections fold under "More", so nothing is cut off, in Arabic either.
 *
 * The pill is a second, black copy of the row laid exactly over the first and
 * clipped to one item. Sliding the clip keeps the text readable the whole way:
 * it turns white only where the black is.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Ellipsis } from 'lucide-react';
import type { Permission } from '@/lib/permissions';

export interface NavItem {
  to: string;
  label: string;
  /** Hide this one link unless the user has this permission (HR menu). */
  perm?: Permission;
  /** Count shown on the link (leave requests waiting for the user). */
  badge?: number;
  /** Active only on this exact path (so /leave is not lit on /leave/settings). */
  end?: boolean;
}

export interface NavGroup {
  /** Small heading above the group's links (optional) */
  label?: string;
  items: NavItem[];
  /** Phase 22 — hide this group unless the role has this permission */
  perm?: Permission;
}

export interface NavSection {
  label: string;
  icon: ReactNode;
  /** If set, the section is a single direct link (no menu) */
  to?: string;
  groups?: NavGroup[];
  /** Phase 22 — hide this whole section unless the role has this permission */
  perm?: Permission;
  /** Count shown on the section (HR approvals, support replies). */
  badge?: number;
  /** Shown in the bar itself; the others live under "More". */
  primary?: boolean;
}

const under = (path: string, to: string) => path === to || path.startsWith(`${to}/`);
const sectionPaths = (s: NavSection) => (s.to ? [s.to] : (s.groups ?? []).flatMap((g) => g.items.map((i) => i.to)));

/** The menu link a page belongs to: the longest address the page sits under. */
export function currentLink(sections: NavSection[], path: string): string | null {
  return sections.flatMap(sectionPaths)
    .filter((to) => under(path, to))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * The section to mark, or -1. A page without its own menu link (an old sales
 * return, say) belongs to the section that shares its first address part.
 */
export function currentSection(sections: NavSection[], path: string): number {
  const link = currentLink(sections, path);
  if (link) return sections.findIndex((s) => sectionPaths(s).includes(link));
  const root = `/${path.split('/')[1] ?? ''}/`;
  return sections.findIndex((s) => sectionPaths(s).some((to) => `${to}/`.startsWith(root)));
}

/** How many of the items fit beside "More", which is always there. */
export function fitCount(widths: number[], more: number, room: number): number {
  let used = more;
  let n = 0;
  while (n < widths.length && used + widths[n] <= room) used += widths[n++];
  return n;
}

function Badge({ n }: { n?: number }) {
  return n ? <span className="sb-support-count" aria-label={String(n)}>{n}</span> : null;
}

function MenuLink({ item, current, onNavigate }: { item: NavItem; current: string | null; onNavigate: () => void }) {
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      aria-current={current === item.to ? 'page' : undefined}
      className={`sb-tn-link ${current === item.to ? 'active' : ''}`}
    >
      {item.label}<Badge n={item.badge} />
    </Link>
  );
}

/** "More": each folded section becomes one or more headed groups. */
function foldedGroups(sections: NavSection[]): NavGroup[] {
  const singles = sections.filter((s) => s.to).map((s) => ({ to: s.to!, label: s.label, badge: s.badge }));
  const groups = sections.filter((s) => !s.to).flatMap((s) => {
    const gs = s.groups ?? [];
    // Unlabelled groups only split permissions (Customers / Suppliers): one heading.
    if (gs.every((g) => !g.label)) return [{ label: s.label, items: gs.flatMap((g) => g.items) }];
    return gs.map((g) => ({ ...g, label: g.label ? `${s.label} · ${g.label}` : s.label }));
  });
  return singles.length ? [...groups, { items: singles }] : groups;
}

export function TopNav({ sections: all, create = [] }: {
  sections: NavSection[];
  /** Quick-create links, listed under "More". */
  create?: NavItem[];
}) {
  const primary = all.filter((s) => s.primary);
  const sections = [...primary, ...all.filter((s) => !s.primary)];
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const rootRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const overRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastPill = useRef<[number, number] | null>(null);
  const [fit, setFit] = useState(primary.length);
  const [open, setOpen] = useState<number | null>(null);
  const [panelLeft, setPanelLeft] = useState(0);

  const names = sections.map((s) => `${s.label}${s.badge ? '#' : ''}`).join('|');
  const shown = sections.slice(0, fit);
  const folded = sections.slice(fit);
  const active = currentSection(sections, pathname);
  const pillAt = active < 0 ? -1 : Math.min(active, fit);
  const link = currentLink(sections, pathname);
  const close = useCallback(() => setOpen(null), []);

  const entries: { label: string; icon: ReactNode; to?: string; groups: NavGroup[]; badge?: number }[] = [
    ...shown.map((s) => ({ label: s.label, icon: s.icon, to: s.to, groups: s.groups ?? [], badge: s.badge })),
    {
      label: t('navOcean.more'),
      icon: <Ellipsis size={18} aria-hidden="true" />,
      groups: [...foldedGroups(folded), ...(create.length ? [{ label: t('navOcean.quick_create'), items: create }] : [])],
      badge: folded.reduce((n, s) => n + (s.badge ?? 0), 0),
    },
  ];

  // Fit the row to the bar: on resize, language change and once fonts load.
  const measure = useCallback(() => {
    const root = rootRef.current;
    const row = measureRef.current;
    if (!root || !row || !root.clientWidth) return;
    const widths = [...row.children].map((c) => (c as HTMLElement).getBoundingClientRect().width);
    setFit(fitCount(widths.slice(0, -1), widths[widths.length - 1] ?? 0, root.clientWidth));
  }, []);
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (rootRef.current) ro.observe(rootRef.current);
    if (measureRef.current) ro.observe(measureRef.current);
    return () => ro.disconnect();
  }, [measure, names, i18n.language]);

  // Slide the pill. It first stretches to cover both items, then settles.
  const placePill = useCallback((animate: boolean) => {
    const over = overRef.current;
    const item = pillAt < 0 ? null : (rowRef.current?.children[pillAt] as HTMLElement | undefined);
    if (!over) return;
    if (!item) { over.style.clipPath = 'inset(0 100% 0 0)'; lastPill.current = null; return; }
    const l = item.offsetLeft;
    const r = over.offsetWidth - l - item.offsetWidth;
    const clip = (a: number, b: number) => `inset(4px ${b}px 4px ${a}px round 999px)`;
    const from = lastPill.current;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (animate && from && !still && (from[0] !== l || from[1] !== r)) {
      over.animate([
        { clipPath: clip(...from), easing: 'cubic-bezier(.4,0,.2,1)' },
        { clipPath: clip(Math.min(l, from[0]), Math.min(r, from[1])), offset: 0.42, easing: 'cubic-bezier(.2,1.25,.4,1)' },
        { clipPath: clip(l, r) },
      ], { duration: 620 });
    }
    over.style.clipPath = clip(l, r);
    lastPill.current = [l, r];
  }, [pillAt]);
  useLayoutEffect(() => { placePill(true); }, [placePill]);
  useLayoutEffect(() => {
    placePill(false);
    const ro = new ResizeObserver(() => placePill(false));
    if (rowRef.current) ro.observe(rowRef.current);
    return () => ro.disconnect();
  }, [placePill, fit, names]);

  useEffect(close, [pathname, fit, close]);

  // Centre the open menu under its item, kept inside the screen.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const item = open === null ? null : (rowRef.current?.children[open] as HTMLElement | undefined);
    if (!panel || !item) return;
    const box = item.getBoundingClientRect();
    const width = panel.offsetWidth;
    const want = box.left + box.width / 2 - width / 2;
    const left = Math.max(12, Math.min(want, document.documentElement.clientWidth - width - 12));
    setPanelLeft(left - (panel.offsetParent?.getBoundingClientRect().left ?? 0));
  }, [open]);

  useEffect(() => {
    if (open === null) return;
    const outside = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open, close]);

  const focusItem = (i: number) => rowRef.current?.children[i]?.querySelector<HTMLElement>('a,button')?.focus();

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && open !== null) { e.stopPropagation(); focusItem(open); close(); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowDown') return;
    const at = [...(rowRef.current?.children ?? [])].findIndex((c) => c.firstElementChild === document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowDown') {
      if (entries[at].to) return;
      setOpen(at);
      requestAnimationFrame(() => panelRef.current?.querySelector('a')?.focus());
      return;
    }
    const step = (e.key === 'ArrowRight') === (i18n.dir() === 'ltr') ? 1 : -1;
    const next = (at + step + entries.length) % entries.length;
    focusItem(next);
    if (open !== null) setOpen(entries[next].to ? null : next);
  }

  return (
    <nav ref={rootRef} className="sb-tn" aria-label={t('navOcean.main_menu')} onKeyDown={onKeyDown}>
      {/* Every item at its natural width, never seen: tells how many fit. */}
      <div className="sb-tn-measure" aria-hidden="true">
        <div ref={measureRef} className="sb-tn-row">
          {primary.map((s) => <Face key={s.label} label={s.label} icon={s.icon} badge={s.badge} />)}
          <Face label={t('navOcean.more')} icon={<Ellipsis size={18} />} badge={10} />
        </div>
      </div>

      <div className="sb-tn-track">
        <div ref={rowRef} className="sb-tn-row">
          {entries.map((e, i) => (
            <div
              key={e.label}
              className="sb-tn-cell"
              onMouseEnter={() => { if (open !== null && !e.to) setOpen(i); }}
            >
              {e.to ? (
                <Link to={e.to} onClick={close} className="sb-tn-item" aria-current={pillAt === i ? 'page' : undefined}>
                  {e.icon}<span>{e.label}</span><Badge n={e.badge} />
                </Link>
              ) : (
                <button
                  type="button"
                  className={`sb-tn-item ${open === i ? 'is-open' : ''}`}
                  aria-expanded={open === i}
                  onClick={() => setOpen((o) => (o === i ? null : i))}
                >
                  {e.icon}<span>{e.label}</span><Badge n={e.badge} />
                </button>
              )}
              {open === i && (
                <div
                  ref={panelRef}
                  className={`sb-tn-panel ${i === entries.length - 1 ? 'is-more' : ''}`}
                  style={{ left: panelLeft }}
                >
                  {/* Columns inside the scrolling panel: a short screen scrolls down, not sideways. */}
                  <div className="sb-tn-cols" style={{ columnCount: Math.min(e.groups.length, 4) }}>
                  {e.groups.map((g, gi) => (
                    <div key={gi} className="sb-tn-group">
                      {g.label && <p className="sb-tn-head">{g.label}</p>}
                      {g.items.map((it) => <MenuLink key={it.to} item={it} current={link} onNavigate={close} />)}
                    </div>
                  ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div ref={overRef} className="sb-tn-row sb-tn-over" aria-hidden="true">
          {entries.map((e) => <Face key={e.label} label={e.label} icon={e.icon} badge={e.badge} />)}
        </div>
      </div>
    </nav>
  );
}

/** An item as it looks, without behaviour (measuring row and black copy). */
function Face({ label, icon, badge }: { label: string; icon: ReactNode; badge?: number }) {
  return (
    <div className="sb-tn-cell">
      <span className="sb-tn-item">
        {icon}<span>{label}</span>
        {!!badge && <span className="sb-support-count">{badge}</span>}
      </span>
    </div>
  );
}
