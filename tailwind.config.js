/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Primary — Ocean Teal (UI v1.1, unslop pass 2026-12). The violet
        // scale this replaced was left over from before Ocean Teal, so older
        // screens still showed purple links, rings and buttons.
        brand: {
          50: '#EFFAF8',
          100: '#D7F4F1',
          200: '#A8E6DF',
          300: '#6FD2C8',
          400: '#2FB5AA',
          500: '#008F87', // Primary — buttons, active nav (== --sb-primary)
          600: '#007A73', // text and links on white (5.2:1)
          700: '#006A65',
          800: '#005450',
          900: '#00403D',
        },
        // Surfaces
        // surface.page is a very subtle off-white so cards (#FFFFFF) lift off
        // the page with a hint of elevation. Matches the new dashboard design.
        surface: {
          page: '#F6FAFC',
          card: '#FFFFFF',
          muted: '#F3F4F6', // Nav pill background, search input bg
          subtle: '#F9FAFB',
        },
        // Text
        ink: {
          primary: '#111827',
          secondary: '#6B7280',
          tertiary: '#9CA3AF',
          inverse: '#FFFFFF',
        },
        // Semantic
        success: {
          50: '#ECFDF5',
          500: '#22C55E',
          600: '#16A34A',
        },
        danger: {
          50: '#FEF2F2',
          500: '#EF4444',
          600: '#DC2626',
        },
        warning: {
          50: '#FFFBEB',
          500: '#F59E0B',
          600: '#D97706',
        },
        // KPI accent backgrounds (from dashboard screenshot pastel chips)
        kpi: {
          mint: '#D1FAE5',
          lavender: '#E6F0F2',
          peach: '#FED7AA',
          rose: '#FCE7F3',
          slate: '#E5E7EB',
          sky: '#DBEAFE',
        },
        // Borders
        border: {
          subtle: '#E5E7EB',
          strong: '#D1D5DB',
        },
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
