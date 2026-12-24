/**
 * What's new — the list of changes behind the bell's pinned entry and the
 * /whats-new page. Part of the app, so each user sees it when their own copy
 * (website or Android) has the changes.
 *
 * For the next release: replace `date` and the items, and write
 * whatsNew.<key> + whatsNew.<key>_text in both languages.
 */
import { navLinkEnabled, type ModuleKey } from '@/core/global-config';
import { hasPerm, type Permission } from '@/lib/permissions';

interface NewItem {
  key: string;
  /** Where "Open" goes; also decides by module whether the item shows. */
  to: string;
  perm?: Permission;
  /** Only companies with the part number rules on (phase222). */
  part_rules?: boolean;
}

const RELEASE: { date: string; items: NewItem[] } = {
  date: '2026-12-24',
  items: [
    { key: 'apply_credit',   to: '/sales/payments',             perm: 'sales.read' },
    { key: 'till',           to: '/pos',                        perm: 'sales.write' },
    { key: 'by_location',    to: '/reports/by-location',        perm: 'reports.read' },
    { key: 'clear_errors',   to: '/dashboard' },
    { key: 'part_search',    to: '/sales/invoices',             perm: 'sales.read' },
    { key: 'list_search',    to: '/sales/invoices',             perm: 'sales.read' },
    { key: 'dark_mode',      to: '/dashboard' },
    { key: 'how_it_works',   to: '/accounting/journal-entries', perm: 'accounting.read' },
    { key: 'new_look',       to: '/dashboard' },
    { key: 'part_rules',     to: '/settings/brands',            perm: 'inventory.write', part_rules: true },
    { key: 'end_of_service', to: '/payroll/end-of-service',     perm: 'hr.read' },
    { key: 'sales_orders',   to: '/sales/orders',               perm: 'sales.read' },
    { key: 'email',          to: '/sales/invoices',             perm: 'sales.read' },
    { key: 'credit_limit',   to: '/settings/company',           perm: 'settings.write' },
    { key: 'void',           to: '/purchasing/grns',            perm: 'purchasing.read' },
    { key: 'expenses',       to: '/purchasing/expenses',        perm: 'purchasing.read' },
    { key: 'bank_statement', to: '/banking/reconciliation',     perm: 'accounting.read' },
    { key: 'ledger',         to: '/accounting/general-ledger',  perm: 'accounting.read' },
    { key: 'item_brand',     to: '/settings/print',             perm: 'settings.write' },
    { key: 'two_step',       to: '/settings/security' },
  ],
};

/** The bell keeps the entry this long; the page stays under Help & support. */
const BELL_DAYS = 45;

export const WHATS_NEW_DATE = RELEASE.date;
export const WHATS_NEW_ID = `whats-new-${RELEASE.date}`;

export function whatsNewInBell(now = Date.now()): boolean {
  return now < new Date(RELEASE.date).getTime() + BELL_DAYS * 86400_000;
}

export function whatsNewItems(who: {
  role: string | null; permissions: string[]; modules: readonly ModuleKey[]; part_rules: boolean;
}): NewItem[] {
  return RELEASE.items.filter((i) =>
    (!i.perm || hasPerm(who.role, who.permissions, i.perm))
    && (!i.part_rules || who.part_rules)
    && navLinkEnabled(i.to, who.modules));
}
