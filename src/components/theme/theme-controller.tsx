/**
 * Keeps <html> in the right theme: follows the user's choice, the system
 * setting when the choice is System, and keeps public pages light. In the
 * Android app it also sets the status bar icons. Renders nothing. Mounted once inside the router (App.tsx).
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useThemeStore } from '@/store/theme';
import { applyTheme, resolveTheme, systemPrefersDark } from '@/lib/theme';
import { syncStatusBar } from '@/lib/native-status-bar';
import { isAppShell } from '@/lib/platform';

export function ThemeController(): null {
  const pref = useThemeStore((s) => s.pref);
  const { pathname } = useLocation();
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const inApp = isAppShell();
    const theme = resolveTheme(pref, pathname, inApp);
    applyTheme(theme, pathname, inApp);
    void syncStatusBar(theme); // Android app: clock and battery icons follow the theme
  }, [pref, pathname, systemDark]);

  return null;
}
