/**
 * Format-agnostic file IO primitives (CSV / XLSX parse + download).
 *
 * Moved here from src/modules/settings/import-export/_io so that shared UI
 * (src/ui/report-actions.tsx and elsewhere) can reuse the download helpers
 * without a leaf `src/ui` component reaching into a feature module's private
 * folder. The old path (`import-export/_io`) still re-exports everything from
 * here, so existing import/export consumers are unaffected.
 *
 * One uniform shape (Array<Record<string, string>>) flows through the
 * import/export wizard regardless of whether the operator uploaded a CSV or
 * an XLSX. Each module adapter consumes that shape and decides how to
 * validate + transform each row into a DB write.
 *
 * CSV: PapaParse (small, sync, universally compatible).
 * XLSX: SheetJS — dynamic-imported on demand so the ~1 MB library doesn't
 *       bloat the default bundle for operators who only use CSV.
 */

import Papa from 'papaparse';
import { isNative } from '@/lib/platform';
import { shareBlob } from '@/native/document';

/** A single row from a parsed file. Keys = column headers as found in
 *  the file; values = string (even numbers are kept as strings so the
 *  adapter decides how to parse — preserves leading zeros, decimal
 *  separators, etc.). */
export type RawRow = Record<string, string>;

export interface ParseResult {
  rows: RawRow[];
  headers: string[];
  /** Format-level errors (e.g. CSV parse fault). Per-row validation
   *  errors are produced by the module adapter later. */
  errors: string[];
}

// ── CSV ────────────────────────────────────────────────────────────────────
export function parseCSV(text: string): ParseResult {
  const result = Papa.parse<RawRow>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
    transform: (v) => typeof v === 'string' ? v.trim() : v,
  });
  return {
    rows: result.data ?? [],
    headers: (result.meta?.fields ?? []).map(String),
    errors: (result.errors ?? []).map(e => `Row ${e.row ?? '?'}: ${e.message}`),
  };
}

export function stringifyCSV(rows: Record<string, unknown>[], headers: string[]): string {
  // Papa.unparse infers headers from the keys of the first row by default,
  // but we want a fixed column order even when the first row is missing a
  // value — so we pass headers explicitly.
  return Papa.unparse({
    fields: headers,
    data: rows.map(r => headers.map(h => r[h] ?? '')),
  });
}

// ── XLSX (lazy-loaded) ─────────────────────────────────────────────────────
// Dynamic import means the SheetJS bundle is only paid for when the
// operator actually picks an xlsx file (~1 MB chunk fetched on demand).
async function getXlsx() {
  return import('xlsx');
}

/** A cell as the import should read it: its real value, not how Excel shows
 *  it. A General column shows a 13-digit barcode as 6.29104E+12 and a date
 *  as 15/10/2026; reading the shown text corrupted barcodes and tax numbers
 *  and refused every Excel date (2026-12-18). */
export function cellText(cell: XlsxCell | undefined, isDate: (fmt: string) => boolean,
  dateCode: (v: number) => { y: number; m: number; d: number } | null): string {
  if (!cell || cell.v == null) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
  if (cell.v instanceof Date) return iso(cell.v.getFullYear(), cell.v.getMonth() + 1, cell.v.getDate());
  if (cell.t === 'n' && typeof cell.v === 'number') {
    const fmt = String(cell.z ?? '');
    if (cell.z != null && isDate(fmt)) {
      const d = dateCode(cell.v);
      if (d) return iso(d.y, d.m, d.d);
    }
    // 5% is stored as 0.05; the files ask for 5.
    const v = fmt.includes('%') ? cell.v * 100 : cell.v;
    return String(Number(v.toPrecision(15)));
  }
  if (cell.t === 'e') return '';
  return String(cell.v).trim();
}

/** The parts of a SheetJS cell the reader uses. */
export interface XlsxCell { t: string; v?: unknown; z?: unknown }

export async function parseXLSX(buffer: ArrayBuffer): Promise<ParseResult> {
  const XLSX = await getXlsx();
  // cellNF keeps each cell's number format, which tells dates apart from numbers.
  const wb = XLSX.read(buffer, { type: 'array', cellNF: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], headers: [], errors: ['Workbook has no sheets'] };
  }
  const sheet = wb.Sheets[sheetName];
  const ref = sheet?.['!ref'];
  if (!sheet || !ref) return { rows: [], headers: [], errors: ['Sheet is empty'] };
  const range = XLSX.utils.decode_range(ref);
  const isDate = (fmt: string) => XLSX.SSF.is_date(fmt);
  const dateCode = (v: number) => { const d = XLSX.SSF.parse_date_code(v); return d ? { y: d.y, m: d.m, d: d.d } : null; };
  // Same shape as the CSV path: a grid of strings, blank lines dropped.
  const matrix: string[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const line: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      line.push(cellText(sheet[XLSX.utils.encode_cell({ r, c })] as XlsxCell | undefined, isDate, dateCode));
    }
    if (line.some((v) => v !== '')) matrix.push(line);
  }
  if (matrix.length === 0) {
    return { rows: [], headers: [], errors: ['Sheet is empty'] };
  }
  const headers = (matrix[0] ?? []).map(h => h.trim());
  const rows: RawRow[] = matrix.slice(1).map(line => {
    const row: RawRow = {};
    for (let i = 0; i < headers.length; i++) {
      if (headers[i] === '') continue;
      row[headers[i]] = line[i] ?? '';
    }
    return row;
  });
  return { rows, headers, errors: [] };
}

/** An amount a report wrote as text ("6010.50", "-290.00"). Codes, SKUs and
 *  barcodes have no decimal point, so they stay text. */
const AMOUNT_TEXT = /^-?(0|[1-9]\d*)\.\d+$/;

export async function stringifyXLSX(
  rows: Record<string, unknown>[],
  headers: string[],
  opts: { amounts?: boolean } = {},
): Promise<ArrayBuffer> {
  const XLSX = await getXlsx();
  // Reports hand amounts over as text; as text Excel cannot add them up.
  // With `amounts`, they become numbers that keep their own decimals.
  const cell = (v: unknown) => {
    if (!opts.amounts || typeof v !== 'string' || !AMOUNT_TEXT.test(v)) return v ?? '';
    const dp = v.length - v.indexOf('.') - 1;
    return { t: 'n', v: Number(v), z: `#,##0.${'0'.repeat(dp)}` };
  };
  const aoa: unknown[][] = [
    headers,
    ...rows.map(r => headers.map(h => cell(r[h]))),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Data');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

/**
 * Write a multi-sheet workbook — one sheet per table — for the company backup.
 *
 * Headers are the union of every key present across the rows, not the first
 * row's keys: Postgres omits nothing, but a row whose nullable column came
 * back absent would otherwise silently drop that column for the whole sheet.
 *
 * Excel caps a sheet name at 31 characters and rejects : \ / ? * [ ], so names
 * are sanitised and de-duplicated. A collision would otherwise throw and lose
 * the entire backup over a long table name.
 */
/** Excel rejects these in a sheet name. A collision or a stray character
 *  throws inside SheetJS and loses the whole backup, so they are mapped
 *  to '_' rather than trusted not to appear. */
const FORBIDDEN_SHEET_CHARS = new Set([':', '\\', '/', '?', '*', '[', ']']);

export async function downloadWorkbook(
  sheets: { name: string; rows: Record<string, unknown>[] }[],
  filename: string,
) {
  const XLSX = await getXlsx();
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();

  for (const { name, rows } of sheets) {
    let safe = [...name]
      .map(c => (FORBIDDEN_SHEET_CHARS.has(c) ? '_' : c))
      .join('')
      .slice(0, 31);
    if (used.has(safe)) {
      let n = 2;
      while (used.has(`${safe.slice(0, 28)}_${n}`)) n++;
      safe = `${safe.slice(0, 28)}_${n}`;
    }
    used.add(safe);

    const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
    const aoa: unknown[][] = rows.length
      ? [headers, ...rows.map(r => headers.map(h => {
          const v = r[h];
          // Objects (jsonb columns) would render as [object Object].
          return v !== null && typeof v === 'object' ? JSON.stringify(v) : v ?? '';
        }))]
      : [['(no rows)']];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), safe);
  }

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  downloadBlob(buf, filename,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

// ── Browser download helper ────────────────────────────────────────────────
export function downloadBlob(data: BlobPart, filename: string, mime: string) {
  const blob = new Blob([data], { type: mime });
  // Android app: <a download> does nothing in a WebView — save + share sheet instead.
  if (isNative()) {
    void shareBlob(blob, filename).catch((err) => console.error('[native] share failed', err));
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revoke so the download has time to start in all browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Trigger a CSV download with a standard filename + content type. */
export function downloadCSV(rows: Record<string, unknown>[], headers: string[], filename: string) {
  // The byte-order mark tells Excel the file is UTF-8. Without it Excel on
  // Windows shows Arabic names as garbage, and saving the file keeps them so.
  // The import side strips it (parseCSV trims the first heading).
  downloadBlob('\uFEFF' + stringifyCSV(rows, headers), filename, 'text/csv;charset=utf-8');
}

/** Trigger an XLSX download. Lazy-loads the SheetJS module. */
export async function downloadXLSX(
  rows: Record<string, unknown>[], headers: string[], filename: string,
  opts: { amounts?: boolean } = {},
) {
  const buf = await stringifyXLSX(rows, headers, opts);
  downloadBlob(buf, filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

// ── Import upload guards (Audit H8-P1) ───────────────────────────────────────
/** Hard cap on import upload size. A crafted or oversized spreadsheet can hang
 *  the main-thread SheetJS parser (the xlsx HIGH ReDoS / memory-DoS advisory),
 *  so files are rejected BEFORE they are read into memory or XLSX.read() runs.
 *  10 MB comfortably covers real ERP imports (products, contacts, openings). */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

/** Extensions the importer accepts (CSV/TXT text path, XLSX/XLS binary path). */
const SUPPORTED_EXT = new Set(['csv', 'txt', 'xlsx', 'xls']);

/** Concrete MIME types a browser may report per extension. `file.type` is
 *  unreliable (often '' or a generic type), so unknown/generic types fall back
 *  to the extension and are NOT rejected — only a concrete type that clearly
 *  contradicts the extension is rejected. Stricter than an extension-only check
 *  without false-rejecting legitimate uploads. */
const ALLOWED_MIME: Record<string, Set<string>> = {
  csv:  new Set(['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel']),
  txt:  new Set(['text/plain', 'text/csv']),
  xlsx: new Set([
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/zip',
    'application/x-zip-compressed',
  ]),
  xls:  new Set(['application/vnd.ms-excel']),
};

/** Types browsers emit when they cannot classify a file — always tolerated
 *  (we fall back to the extension); never used to reject. */
const GENERIC_MIME = new Set(['', 'application/octet-stream']);

function rejected(message: string): { format: 'csv'; result: ParseResult } {
  return { format: 'csv', result: { rows: [], headers: [], errors: [message] } };
}

/** Why a picked file is refused, or null. Audit H8-P1: extension, size and MIME
 *  type are checked BEFORE any read or parse (i.e. before XLSX.read). */
function fileProblem(file: File): string | null {
  const ext = extOf(file);
  if (!SUPPORTED_EXT.has(ext)) return `Unsupported file type: .${ext}. Use .csv or .xlsx.`;
  if (file.size === 0) return 'File is empty.';
  if (file.size > MAX_IMPORT_BYTES) {
    const maxMb = (MAX_IMPORT_BYTES / (1024 * 1024)).toFixed(0);
    const gotMb = (file.size / (1024 * 1024)).toFixed(1);
    return `File is too large (${gotMb} MB). Maximum import size is ${maxMb} MB.`;
  }
  // MIME check IN ADDITION to the extension: reject only a concrete reported
  // type that contradicts the extension; tolerate '' / generic types.
  const type = (file.type || '').toLowerCase();
  if (type && !GENERIC_MIME.has(type) && !ALLOWED_MIME[ext]?.has(type)) return `File content type "${file.type}" does not match a .${ext} file.`;
  return null;
}

const extOf = (file: File) => file.name.toLowerCase().split('.').pop() ?? '';
const isText = (file: File) => ['csv', 'txt'].includes(extOf(file));

/** The whole sheet as rows of cells, no headings assumed — for files laid out
 *  by someone else, such as bank statements. Numbers (and Excel dates, which
 *  are numbers) stay numbers. Same guards as readPickedFile. */
export async function readPickedCells(file: File): Promise<(string | number | null)[][]> {
  const problem = fileProblem(file);
  if (problem) throw new Error(problem);
  const buffer = await file.arrayBuffer();
  if (isText(file)) {
    let text = new TextDecoder('utf-8').decode(buffer);
    // Older bank systems write Arabic in the Windows code page.
    if (text.includes('\uFFFD')) text = new TextDecoder('windows-1256').decode(buffer);
    return Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' }).data;
  }
  const XLSX = await getXlsx();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0] ?? ''];
  return sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, blankrows: false, defval: null }) : [];
}

/** Read a File picked from <input type="file"> as text (for CSV) or
 *  ArrayBuffer (for XLSX), chosen by extension, after the guards above. */
export async function readPickedFile(file: File): Promise<{ format: 'csv' | 'xlsx'; result: ParseResult }> {
  const problem = fileProblem(file);
  if (problem) return rejected(problem);

  // Guards passed — now, and only now, read + parse.
  if (isText(file)) {
    const text = await file.text();
    return { format: 'csv', result: parseCSV(text) };
  }
  // ext is 'xlsx' | 'xls'
  const buf = await file.arrayBuffer();
  return { format: 'xlsx', result: await parseXLSX(buf) };
}
