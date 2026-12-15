import { useTranslation } from 'react-i18next';
/**
 * StatusBadge — Option B multi-color dot-badge system.
 *
 * Single source of truth for every status pill in the app.
 * Import this instead of defining inline StatusBadge functions per page.
 *
 *   import { StatusBadge } from '@/ui/status-badge';
 *   <StatusBadge status={row.status} />
 */

type Tone = 'neutral' | 'success' | 'warn' | 'danger' | 'info';

// Each tone is a set of CSS variables with light and dark values
// (src/styles/theme-tokens.css, --st-*). A status maps to a tone, plus an
// optional English fallback label.
const palette: Record<string, Tone | [Tone, string]> = {
  // Document lifecycle
  draft:     'neutral',
  confirmed: 'success',
  posted:    'success',
  approved:  'success',
  received:  'success',
  delivered: 'success',
  void:      'neutral',
  voided:    'neutral',
  cancelled: 'neutral',

  // Payment states
  paid:      'success',
  partial:   'warn',
  overdue:   'danger',
  unpaid:    'info',

  // Inventory / purchasing
  open:      'info',
  closed:    'success',
  pending:   'warn',
  partial_received: ['warn', 'Partial'],

  // Banking
  reconciled:   'success',
  unreconciled: 'warn',
  cleared:      'success',
  bounced:      'danger',

  // Projects / jobs (phase104)
  planned:   'info',
  completed: 'success',

  // Boolean-ish
  active:   'success',
  inactive: 'neutral',
};

const DEFAULT: Tone = 'neutral';

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const key = (status ?? '').toLowerCase().replace(/\s+/g, '_');
  const entry = palette[key] ?? DEFAULT;
  const [tone, fixedLabel] = Array.isArray(entry) ? entry : [entry, undefined];
  // English label stays the fallback; `docStatus.<key>` translates it.
  const fallback = fixedLabel ?? (status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' '));
  const label = t(`docStatus.${key}`, { defaultValue: fallback });
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '5px',
      padding: '3px 9px', borderRadius: '999px',
      fontSize: '11px', fontWeight: 600,
      background: `var(--st-${tone}-bg)`, color: `var(--st-${tone}-text)`, border: `1px solid var(--st-${tone}-border)`,
      whiteSpace: 'nowrap',
    }}>
      <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: `var(--st-${tone}-dot)`, flexShrink: 0 }} />
      {label}
    </span>
  );
}
