/**
 * useGlobalSearch — the data behind the header search (Ctrl+K), 2026-12-03.
 *
 * Every record search runs in the database through the adapter, so a company
 * with 50,000 invoices finds invoice #1 as easily as the newest one. The old
 * palette downloaded whole tables into the browser (capped at 1,000 rows) and
 * asked for contacts of type 'both' only, so it never found a plain customer.
 *
 * Groups appear only when the user's role may read them; the database (RLS)
 * still decides what each query returns.
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import type { GlobalSearchKind } from '@/data/adapter';
import { useAuthStore } from '@/store/auth';
import { hasPerm, type Permission } from '@/lib/permissions';
import { DOC_REGISTRY } from '@/lib/doc-links';
import { formatCurrency, formatDate } from '@/lib/locale';
import { useCompanyCurrency } from '@/hooks/use-company-currency';
import { searchPatterns } from '@/lib/search-patterns';

export type PaletteGroup = 'pages' | 'contacts' | 'products' | 'documents' | 'employees';

export interface PaletteItem {
  key: string;
  group: PaletteGroup;
  label: string;
  /** Kind of record, and who it is for. */
  sub: string;
  /** Date and amount, shown left-to-right. */
  meta?: string;
  route: string;
}

const PAGES: { key: string; route: string; perm: Permission | null }[] = [
  { key: 'dashboard',       route: '/dashboard',                    perm: null },
  { key: 'invoices',        route: '/sales/invoices',               perm: 'sales.read' },
  { key: 'quotes',          route: '/sales/quotes',                 perm: 'sales.read' },
  { key: 'sales_orders',    route: '/sales/orders',                 perm: 'sales.read' },
  { key: 'delivery_notes',  route: '/sales/deliveries',             perm: 'sales.read' },
  { key: 'receipts',        route: '/sales/payments',               perm: 'sales.read' },
  { key: 'credit_notes',    route: '/sales/credit-notes',           perm: 'sales.read' },
  { key: 'customers',       route: '/contacts/customers',           perm: 'sales.read' },
  { key: 'bills',           route: '/purchasing/bills',             perm: 'purchasing.read' },
  { key: 'purchase_orders', route: '/purchasing/orders',            perm: 'purchasing.read' },
  { key: 'expenses',        route: '/purchasing/expenses',          perm: 'purchasing.read' },
  { key: 'suppliers',       route: '/contacts/suppliers',           perm: 'purchasing.read' },
  { key: 'products',        route: '/products',                     perm: 'inventory.read' },
  { key: 'coa',             route: '/accounting/chart-of-accounts', perm: 'accounting.read' },
  { key: 'journal',         route: '/accounting/journal-entries',   perm: 'accounting.read' },
  { key: 'reports',         route: '/reports/trial-balance',        perm: 'reports.read' },
  { key: 'employees',       route: '/payroll/employees',            perm: 'hr.read' },
  { key: 'settings',        route: '/settings',                     perm: 'settings.read' },
];

const SALES_KINDS: GlobalSearchKind[] = ['invoice', 'quote', 'sales_order', 'delivery_note', 'customer_payment', 'credit_note'];
const PURCHASE_KINDS: GlobalSearchKind[] = ['vendor_bill', 'vendor_payment', 'purchase_order', 'goods_receipt', 'expense', 'debit_note'];

/** Waits until typing pauses, so each keystroke is not a round trip. */
function useDebounced(value: string, ms: number): string {
  const [v, setV] = useState(value);
  useEffect(() => { const h = setTimeout(() => setV(value), ms); return () => clearTimeout(h); }, [value, ms]);
  return v;
}

export function useGlobalSearch(query: string, open: boolean) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  const company_id = useAuthStore(s => s.company_id);
  const role = useAuthStore(s => s.role);
  const perms = useAuthStore(s => s.permissions);
  const can = (p: Permission | null) => p === null || hasPerm(role, perms, p);
  const sales = can('sales.read'), purchasing = can('purchasing.read');
  const inventory = can('inventory.read'), hr = can('hr.read');
  const currency = useCompanyCurrency();

  const q = useDebounced(query.trim(), 250);
  const searchable = open && !!company_id && searchPatterns(q) !== null;
  const kinds = [...(sales ? SALES_KINDS : []), ...(purchasing ? PURCHASE_KINDS : []), ...(hr ? ['employee' as const] : [])];

  const contacts = useQuery({
    queryKey: ['global-search', 'contacts', company_id, q],
    queryFn: () => getAdapter().contacts.smartSearch({ company_id: company_id!, q, limit: 6 }),
    enabled: searchable && (sales || purchasing), staleTime: 30_000,
  });
  const products = useQuery({
    queryKey: ['global-search', 'products', company_id, q],
    queryFn: () => getAdapter().products.smartSearch({ company_id: company_id!, q, limit: 6 }),
    enabled: searchable && inventory, staleTime: 30_000,
  });
  const docs = useQuery({
    queryKey: ['global-search', 'documents', company_id, q, kinds.join(',')],
    queryFn: () => getAdapter().globalSearch.documents(company_id!, q, kinds, 5),
    enabled: searchable && kinds.length > 0, staleTime: 30_000,
  });

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    const typed = query.trim().toLowerCase();
    for (const p of PAGES) {
      if (!can(p.perm)) continue;
      const label = t(`globalSearch.page.${p.key}`);
      if (!typed || label.toLowerCase().includes(typed)) out.push({ key: `page-${p.key}`, group: 'pages', label, sub: '', route: p.route });
    }
    if (!searchable) return out;
    for (const c of contacts.data ?? []) {
      const asSupplier = c.type === 'supplier' || (c.type === 'both' && !sales);
      if (asSupplier ? !purchasing : !sales) continue;
      out.push({
        key: `c-${c.id}`, group: 'contacts', label: (ar && c.name_ar) || c.name,
        sub: t(c.type === 'both' ? 'globalSearch.customer_supplier' : asSupplier ? 'globalSearch.supplier' : 'globalSearch.customer'),
        meta: c.phone ?? c.tax_id ?? undefined,
        route: `${asSupplier ? '/contacts/suppliers' : '/contacts/customers'}/${c.id}`,
      });
    }
    for (const p of products.data ?? []) {
      out.push({
        key: `p-${p.id}`, group: 'products', label: (ar && p.name_ar) || p.name,
        sub: [p.sku, p.oe_number, p.brand_name].filter(Boolean).join(' · '),
        route: `/products/${p.id}`,
      });
    }
    for (const d of docs.data ?? []) {
      const employee = d.kind === 'employee';
      out.push({
        key: `d-${d.kind}-${d.id}`, group: employee ? 'employees' : 'documents', label: d.title,
        sub: [t(`globalSearch.kind.${d.kind}`), d.party].filter(Boolean).join(' · '),
        meta: employee ? undefined : [formatDate(d.date), d.amount === null ? '' : formatCurrency(d.amount, d.currency ?? currency)].filter(Boolean).join(' · '),
        route: d.kind === 'employee' ? `/payroll/employees/${d.id}` : DOC_REGISTRY[d.kind].route(d.id),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `can` reads role/perms, listed below
  }, [query, searchable, contacts.data, products.data, docs.data, ar, t, role, perms, sales, purchasing, currency]);

  const pending = query.trim() !== q;
  return {
    items,
    loading: searchable && (pending || contacts.isFetching || products.isFetching || docs.isFetching),
    error: contacts.isError || products.isError || docs.isError,
    tooShort: query.trim().length > 0 && searchPatterns(query) === null,
  };
}
