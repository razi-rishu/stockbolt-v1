/**
 * Light / dark theme (dark mode part 1, 2026-12-03).
 *
 * The user picks System, Light or Dark; System follows the phone or computer.
 * The choice is kept per device in localStorage (a convenience, like the
 * language). The theme is applied as `html.dark` + `data-theme`; the colours
 * live in src/styles/theme-tokens.css.
 *
 * The public website, sign-in and legal pages always stay light: they are
 * designed and photographed in light, and a visitor has no settings yet.
 *
 * index.html runs a tiny copy of applyTheme() before React loads, so a dark
 * user never sees a white flash. Keep LIGHT_ONLY_EXACT / LIGHT_ONLY_PREFIXES in
 * step with that script; tests/unit/theme.test.ts checks they match.
 */

export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'sb-theme';

/** Pages that are always light, matched exactly. */
export const LIGHT_ONLY_EXACT = ['/', '/contact'];
/** Pages that are always light, matched as a path prefix. */
export const LIGHT_ONLY_PREFIXES = [
  '/landing', '/login', '/register', '/forgot-password', '/reset-password', '/verify-email',
  '/auth/', '/invite/', '/accept-invite', '/setup', '/legal/', '/terms', '/privacy',
  '/delete-account', '/refund-policy', '/dev/',
  // Print pages show the paper exactly as it prints.
  '/print/', '/print-templates',
];

/**
 * Sign-in pages that, inside the Android app, wear the app's own black look and
 * follow light/dark (2026-12-23). On the website they stay teal and light.
 */
export const APP_AUTH_PREFIXES = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/auth/'];

export function isLightOnlyPath(path: string, inApp = false): boolean {
  if (inApp && APP_AUTH_PREFIXES.some(p => path.startsWith(p))) return false;
  return LIGHT_ONLY_EXACT.includes(path) || LIGHT_ONLY_PREFIXES.some(p => path.startsWith(p));
}

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePref(pref: ThemePref): void {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Private mode or blocked storage: the choice lasts for this visit only.
  }
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(pref: ThemePref, path: string, inApp = false): Theme {
  if (isLightOnlyPath(path, inApp)) return 'light';
  if (pref === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return pref;
}

/**
 * Paints the page in the given theme (class, data attribute, browser bar colour).
 * App pages also get `.sb-mono`, the black palette; public and print pages keep teal.
 */
export function applyTheme(theme: Theme, path: string, inApp = false): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
  const isApp = !isLightOnlyPath(path, inApp);
  root.classList.toggle('sb-mono', isApp);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#111110' : isApp ? '#FFFFFF' : '#008F87');
}
