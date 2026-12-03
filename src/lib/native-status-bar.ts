/**
 * Android status bar follows the theme (dark mode, 2026-12-03).
 *
 * On Android 15+ the app is drawn edge to edge, so the bar's background is
 * whatever the app header paints under it; only the icon colour needs
 * setting, or the clock and battery stay dark on a dark header. On Android 14
 * and older the bar has its own background, which is matched to the header
 * (--sb-surface: #FFFFFF light, #152024 dark). The background is only touched
 * once dark has been shown, so light mode on older phones looks as before.
 *
 * Website: does nothing.
 */
import { StatusBar, Style } from '@capacitor/status-bar';
import { isNative } from '@/lib/platform';
import type { Theme } from '@/lib/theme';

const HEADER = { light: '#FFFFFF', dark: '#152024' } as const;
let paintedBackground = false;

export async function syncStatusBar(theme: Theme): Promise<void> {
  if (!isNative()) return;
  try {
    // Style.Dark means light icons, for a dark background.
    await StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light });
  } catch (e) {
    console.warn('status bar style', e);
  }
  if (theme === 'light' && !paintedBackground) return;
  try {
    // Ignored by Android 15+ (edge to edge); applies on Android 14 and older.
    await StatusBar.setBackgroundColor({ color: HEADER[theme] });
    paintedBackground = true;
  } catch (e) {
    console.warn('status bar background', e);
  }
}
