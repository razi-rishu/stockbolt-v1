/**
 * Shared design tokens — Phase 12.30.
 *
 * Adopted from the user-provided InventoryItemForm.jsx sample so the rest
 * of the ERP can re-use the same indigo-accent / soft-grey / inline-CSS
 * look that the product wizard already wears. Every new module-level
 * primitive should reach for these constants instead of hard-coding hex.
 */

export const theme = {
  // Colours are CSS variables (src/styles/theme-tokens.css) so inline styles
  // follow light and dark mode (2026-12-03). The brand was still the retired
  // violet here; since 2026-12-17 it is black (teal on public pages).
  // Never append hex alpha to these (`${theme.brand}33`): they are var() strings.

  // Brand & accent
  brand: 'var(--sb-primary)',
  /** Behind white text. In dark mode `brand` is near-white, so never fill with it. */
  brandFill: 'var(--sb-primary-fill)',
  brandDeep: 'var(--sb-primary-hover)',
  brandSoft: 'var(--sb-primary-soft)',
  brandSoftText: 'var(--sb-primary-dark)',
  brandRing: 'var(--sb-ring)',
  brandGradient: 'var(--sb-primary-fill)', // flat (unslop: no gradients on chrome)

  // Surfaces
  page:       'var(--sb-background)',
  card:       'var(--sb-surface)',
  muted:      'rgb(var(--c-surface-muted))',
  panelHead:  'rgb(var(--c-surface-subtle))',

  // Text
  ink:        'var(--sb-text)',
  inkMuted:   'var(--sb-text-secondary)',
  inkFaint:   'rgb(var(--c-ink-tertiary))',

  // Borders
  border:     'var(--t-input-border)',
  borderStrong: 'rgb(var(--c-border-strong))',

  // Status
  success:    'var(--sb-success)',
  successSoft:'var(--t-success-soft)',
  successBorder:'var(--t-success-border)',
  warn:       'var(--t-warn)',
  warnSoft:   'var(--t-warn-soft)',
  warnBorder: 'var(--t-warn-border)',
  danger:     'var(--sb-danger)',
  dangerSoft: 'var(--t-danger-soft)',
  dangerBorder:'var(--t-danger-border)',
  info:       'var(--t-info)',
  infoSoft:   'var(--t-info-soft)',
  infoBorder: 'var(--t-info-border)',
  purple:     'var(--t-purple)',
  purpleSoft: 'var(--t-purple-soft)',
  purpleBorder:'var(--t-purple-border)',

  // Radii
  radius:     '7px',
  radiusLg:   '12px',
  radiusXl:   '16px',
  radiusPill: '999px',

  // Shadows
  shadowSm:   '0 1px 2px rgba(15,23,42,.04)',
  shadowMd:   '0 2px 8px rgba(15,23,42,.06)',
  shadowLg:   '0 10px 30px rgba(15,23,42,.10)',

  // Typography
  font:       '"SB Currency", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  fontMono:   '"SB Currency", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  fontXs:     '11px',
  fontSm:     '12px',
  fontBase:   '13px',
  fontMd:     '14px',
  fontLg:     '16px',

  // Spacing
  gap2: '4px',
  gap3: '8px',
  gap4: '12px',
  gap5: '16px',
  gap6: '24px',
} as const;

/** Base style for text inputs / selects / textareas. Apply focus ring on top. */
export const inputBaseStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  fontSize: theme.fontBase,
  border: `1px solid ${theme.border}`,
  borderRadius: theme.radius,
  background: 'var(--t-input-bg)',
  color: theme.ink,
  outline: 'none',
  transition: 'border-color .15s, box-shadow .15s',
  fontFamily: theme.font,
};

/** Tiny uppercase label that sits above wizard / form fields. */
export const labelStyle: React.CSSProperties = {
  fontSize: theme.fontXs,
  fontWeight: 600,
  color: theme.inkMuted,
  textTransform: 'uppercase',
  letterSpacing: '.05em',
  marginBottom: '4px',
  display: 'flex',
  gap: '3px',
  alignItems: 'center',
};

/** Style to merge into an input/select/textarea on focus. */
export function focusRing(focused: boolean): React.CSSProperties {
  return focused
    ? { borderColor: theme.brand, boxShadow: `0 0 0 3px ${theme.brandRing}` }
    : {};
}
