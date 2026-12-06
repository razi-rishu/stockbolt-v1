/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // dark: variants follow html.dark (src/lib/theme.ts), not the OS directly,
  // so the user's System / Light / Dark choice wins.
  darkMode: 'class',
  theme: {
    extend: {
      // Every colour reads a CSS variable from src/styles/theme-tokens.css, so
      // the same class works in light and dark (dark mode, 2026-12-03). Light
      // values: Ocean Teal (UI v1.1, contrast pass 2026-12) — brand-500 #007A73,
      // surface-page #F6FAFC, card #FFFFFF, ink #111827 / #4B5563 / #646B78.
      colors: {
        brand: { 50: 'rgb(var(--c-brand-50) / <alpha-value>)', 100: 'rgb(var(--c-brand-100) / <alpha-value>)', 200: 'rgb(var(--c-brand-200) / <alpha-value>)', 300: 'rgb(var(--c-brand-300) / <alpha-value>)', 400: 'rgb(var(--c-brand-400) / <alpha-value>)', 500: 'rgb(var(--c-brand-500) / <alpha-value>)', 600: 'rgb(var(--c-brand-600) / <alpha-value>)', 700: 'rgb(var(--c-brand-700) / <alpha-value>)', 800: 'rgb(var(--c-brand-800) / <alpha-value>)', 900: 'rgb(var(--c-brand-900) / <alpha-value>)' },
        surface: { page: 'rgb(var(--c-surface-page) / <alpha-value>)', card: 'rgb(var(--c-surface-card) / <alpha-value>)', muted: 'rgb(var(--c-surface-muted) / <alpha-value>)', subtle: 'rgb(var(--c-surface-subtle) / <alpha-value>)' },
        ink: { primary: 'rgb(var(--c-ink-primary) / <alpha-value>)', secondary: 'rgb(var(--c-ink-secondary) / <alpha-value>)', tertiary: 'rgb(var(--c-ink-tertiary) / <alpha-value>)', inverse: 'rgb(var(--c-ink-inverse) / <alpha-value>)' },
        success: { 50: 'rgb(var(--c-success-50) / <alpha-value>)', 500: 'rgb(var(--c-success-500) / <alpha-value>)', 600: 'rgb(var(--c-success-600) / <alpha-value>)' },
        danger: { 50: 'rgb(var(--c-danger-50) / <alpha-value>)', 500: 'rgb(var(--c-danger-500) / <alpha-value>)', 600: 'rgb(var(--c-danger-600) / <alpha-value>)' },
        warning: { 50: 'rgb(var(--c-warning-50) / <alpha-value>)', 500: 'rgb(var(--c-warning-500) / <alpha-value>)', 600: 'rgb(var(--c-warning-600) / <alpha-value>)' },
        kpi: { mint: 'rgb(var(--c-kpi-mint) / <alpha-value>)', lavender: 'rgb(var(--c-kpi-lavender) / <alpha-value>)', peach: 'rgb(var(--c-kpi-peach) / <alpha-value>)', rose: 'rgb(var(--c-kpi-rose) / <alpha-value>)', slate: 'rgb(var(--c-kpi-slate) / <alpha-value>)', sky: 'rgb(var(--c-kpi-sky) / <alpha-value>)' },
        border: { subtle: 'rgb(var(--c-border-subtle) / <alpha-value>)', strong: 'rgb(var(--c-border-strong) / <alpha-value>)' },
      },
      fontFamily: {
        sans: ['"SB Currency"', '"Inter"', 'system-ui', 'sans-serif'],
        arabic: ['"SB Currency"', 'Tajawal', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        pill: '9999px',
        card: '16px',
        input: '9999px',
      },
      boxShadow: {
        // Slightly more visible than the previous near-flat shadow so cards
        // have a hint of depth against the off-white page background.
        card: '0 1px 3px 0 rgb(15 23 42 / 0.06), 0 1px 2px 0 rgb(15 23 42 / 0.04)',
        elevated: '0 10px 15px -3px rgb(15 23 42 / 0.08), 0 4px 6px -4px rgb(15 23 42 / 0.06)',
      },
    },
  },
  plugins: [],
};
