/**
 * Search pattern helpers shared by the data layer and the header search
 * (2026-12-03).
 */

/** Lower-case letters and digits only: "INV-0012" → "inv0012". */
export function normalizeKey(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * ILIKE patterns from what the user typed, or null when too short to search.
 * - `text`: the cleaned query as typed, for names and references.
 * - `code`: every letter and digit with a wildcard between, for document
 *   numbers, so "inva121" finds "INV-A121" and "inv12" finds "INV-0012". It
 *   over-matches on purpose; rankMatches() then keeps the close ones.
 * - `key`: the normalized query rankMatches() compares against.
 * Anything outside letters, digits, spaces and . @ + - / is dropped: the values
 * go into a PostgREST or() filter, where commas, brackets and quotes would
 * change its meaning.
 */
export function searchPatterns(raw: string): { text: string; code: string; key: string } | null {
  const clean = raw.normalize('NFKC').replace(/[^\p{L}\p{N}\s.@+\-/]/gu, ' ').replace(/\s+/g, ' ').trim();
  const key = normalizeKey(clean);
  if (clean.length < 2 || key.length === 0) return null;
  return { text: `%${clean}%`, code: `%${[...key].join('%')}%`, key };
}

/**
 * Close matches first: rows where some field, normalized, contains the
 * normalized query. Loose matches (the letters in order with gaps) are kept
 * only when nothing is close and the query has at least 4 letters or digits;
 * shorter loose matches are mostly noise ("P02" would find "EXP-S902").
 */
export function rankMatches<T>(rows: T[], key: string, fields: (r: T) => Array<string | null | undefined>, limit: number): T[] {
  const close = rows.filter(r => fields(r).some(f => !!f && normalizeKey(f).includes(key)));
  if (close.length > 0 || key.length < 4) return close.slice(0, limit);
  return rows.slice(0, limit);
}
