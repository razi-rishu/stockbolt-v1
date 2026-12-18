/**
 * The search box every list has (OceanTable, 2026-12-18).
 *
 * A row matches when what was typed appears in it as one phrase: its own text
 * and number fields, one level into joined records (a contact's name on an
 * invoice row), and each column's sort value (names looked up from maps).
 * Case and Arabic/Latin digits are ignored.
 */
type Primitive = string | number | boolean | null | undefined;

const norm = (s: string) => s.toLowerCase().replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).trim();

function collect(v: unknown, out: string[], depth: number): void {
  if (v === null || v === undefined) return;
  if (typeof v === 'string' || typeof v === 'number') { out.push(String(v)); return; }
  if (depth > 0 && typeof v === 'object' && !Array.isArray(v)) {
    for (const x of Object.values(v as Record<string, unknown>)) collect(x, out, depth - 1);
  }
}

/** Everything a person might type to find this row, in one lowercase string. */
export function rowSearchText<T>(row: T, extra: Primitive[] = []): string {
  const out: string[] = [];
  collect(row, out, 2);
  for (const e of extra) if (e !== null && e !== undefined && typeof e !== 'boolean') out.push(String(e));
  return norm(out.join(' | ').replace(/\s+/g, ' '));
}

/**
 * True when the row's text holds what was typed, as one phrase: "customer 1"
 * finds Customer 1, not every row with a 1 somewhere in a date.
 */
export function matchesQuery(text: string, query: string): boolean {
  const q = norm(query).replace(/\s+/g, ' ');
  return q === '' || text.includes(q);
}
