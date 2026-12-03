/**
 * Theme switch (dark mode part 1, 2026-12-03).
 *
 * - <ThemeOptions>: three buttons, System / Light / Dark (a radio group).
 *   Used in the Android app's Menu sheet.
 * - <ThemeMenuButton>: the top-bar icon on the website; opens the same three
 *   choices in a small pop-over.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useThemeStore } from '@/store/theme';
import type { ThemePref } from '@/lib/theme';

const OPTIONS: { pref: ThemePref; Icon: typeof Sun }[] = [
  { pref: 'system', Icon: Monitor },
  { pref: 'light', Icon: Sun },
  { pref: 'dark', Icon: Moon },
];

export function ThemeOptions({ onPicked }: { onPicked?: () => void }) {
  const { t } = useTranslation();
  const pref = useThemeStore((s) => s.pref);
  const setPref = useThemeStore((s) => s.setPref);
  return (
    <div role="radiogroup" aria-label={t('theme.title')} className="sb-theme-options">
      {OPTIONS.map(({ pref: p, Icon }) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={pref === p}
          className={`sb-theme-option ${pref === p ? 'is-on' : ''}`}
          onClick={() => { setPref(p); onPicked?.(); }}
        >
          <Icon size={16} aria-hidden="true" />
          <span>{t(`theme.${p}`)}</span>
        </button>
      ))}
    </div>
  );
}

export function ThemeMenuButton() {
  const { t } = useTranslation();
  const pref = useThemeStore((s) => s.pref);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const Icon = pref === 'dark' ? Moon : pref === 'light' ? Sun : Monitor;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="sb-top-iconbtn"
        aria-label={t('theme.title')}
        aria-haspopup="true"
        aria-expanded={open}
        title={t('theme.title')}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {open && (
        <div className="sb-top-pop absolute end-0 z-50 mt-2 p-2">
          <p className="px-2 pb-2 pt-1 text-xs text-ink-tertiary">{t('theme.title')}</p>
          <ThemeOptions onPicked={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
