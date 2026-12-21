/** What every part of the Supabase adapter uses: errors and paging. */
import { readOnlyErrorMessage } from '@/lib/company-access';
import { fetchAllPages } from '@/lib/paging';
import { plainError, type PlainError, type PlainKind } from '@/lib/plain-error';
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

/**
 * Every database error in the app. `message` is what the user reads: a plain
 * sentence that says what is wrong and where to put it right (plain-error.ts).
 * `raw` keeps the original for the console and for code that looks for a marker.
 */
export class SupabaseDataError extends Error {
  readonly raw: string;
  readonly kind: PlainKind;
  constructor(raw: string) {
    // phase151 — a save refused because the company is read-only, and phase205's
    // own refusals, already have their sentence.
    const written = readOnlyErrorMessage(raw) ?? serverRefusalMessage(raw);
    const plain: PlainError = written ? { text: written, kind: 'reason' } : plainError(raw);
    super(plain.text);
    this.name = 'SupabaseDataError';
    this.raw = raw;
    this.kind = plain.kind;
    // The user no longer sees the technical text, so support finds it here.
    console.warn('[data]', raw);
  }
}

export function assertNoError(error: { message: string; details?: string | null } | null, context: string): void {
  if (!error) return;
  throw new SupabaseDataError(`${context}: ${error.message || error.details || ''}`);
}

export function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST106') return true;
  return /does not exist|schema cache/i.test(error.message || '');
}
