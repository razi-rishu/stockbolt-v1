/**
 * Theme choice (UI state only): System, Light or Dark. Saved per device by
 * src/lib/theme.ts; applied by <ThemeController>.
 */
import { create } from 'zustand';
import { readThemePref, saveThemePref, type ThemePref } from '@/lib/theme';

interface ThemeState {
  pref: ThemePref;
  setPref: (pref: ThemePref) => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  pref: readThemePref(),
  setPref: (pref) => { saveThemePref(pref); set({ pref }); },
}));
