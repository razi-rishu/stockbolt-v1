/**
 * Theme switch (dark mode part 1, 2026-12-03).
 *
 * <ThemeOptions>: three buttons, System / Light / Dark (a radio group). In the
 * website's profile menu and the Android app's Menu sheet.
 */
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
