/** What every part of the Supabase adapter uses: errors and paging. */
import { readOnlyErrorMessage } from '@/lib/company-access';
import { fetchAllPages } from '@/lib/paging';
import { serverRefusalMessage } from '@/lib/server-refusals';

/**
 * Every row of a list screen, fetched page by page. PostgREST stops at 1,000
 * rows and says nothing, so a plain .select() made invoice #1,001 vanish from
 * its list AND from the list's search box (2026-12-03). `build` must return a
 * fresh, fully filtered and ordered query each time (a supabase-js builder can
 * be awaited only once); `id` is added as the last sort key so the pages never
 * overlap or skip a row when dates tie.
 */
export interface PagedQuery<T> {
  order(column: string, opts?: { ascending?: boolean }): PagedQuery<T>;
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
}

export function listAllRows<T>(context: string, build: () => unknown): Promise<T[]> {
  return fetchAllPages<T>(context, (f, t) => (build() as PagedQuery<T>).order('id').range(f, t), assertNoError);
}

export class SupabaseDataError extends Error {
  // phase151 — a save refused because the company is read-only reads as one
  // clear sentence instead of a database error.
  constructor(message: string) { super(readOnlyErrorMessage(message) ?? serverRefusalMessage(message) ?? message); this.name = 'SupabaseDataError'; }
}

export function assertNoError(error: { message: string } | null, context: string): void {
  if (!error) return;
  const msg = error.message || '';
  // A browser-level fetch failure means the request never reached Supabase
  // (no internet, or — most common on free tier — the project is paused).
  // Translate the cryptic "TypeError: Failed to fetch" into a clear action.
  if (/failed to fetch|networkerror|network error|load failed/i.test(msg)) {
    throw new SupabaseDataError(
      `${context}: Can't reach the server. Check your internet — or your Supabase project may be paused (open the Supabase dashboard and Resume it), then try again.`,
    );
  }
  // A unique-constraint violation reaches the operator as
  // 'duplicate key value violates unique constraint "products_company_id_sku_key"',
  // which tells them nothing they can act on. The forms warn BEFORE saving,
  // but a CSV import, two tabs, or a stale list all route around that, so
  // the message is translated here - one chokepoint, every table.
  const uniq = /duplicate key value violates unique constraint "([a-z0-9_]+)"/i.exec(msg);
  if (uniq) {
    const BY_CONSTRAINT: Record<string, string> = {
      products_company_id_sku_key:          'A product with this SKU already exists. SKUs have to be unique - change it, or edit the existing product.',
      brands_company_id_name_key:           'A brand with this name already exists.',
      brands_company_sku_code_key:          'Another brand already uses this SKU code.',
      warehouses_company_id_code_key:       'A warehouse with this code already exists.',
      chart_of_accounts_company_id_code_key: 'An account with this code already exists in the chart of accounts.',
    };
    throw new SupabaseDataError(
      `${context}: ${BY_CONSTRAINT[uniq[1]!] ?? 'That value is already used by another record.'}`,
    );
  }
  throw new SupabaseDataError(`${context}: ${msg}`);
}

export function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST106') return true;
  return /does not exist|schema cache/i.test(error.message || '');
}
