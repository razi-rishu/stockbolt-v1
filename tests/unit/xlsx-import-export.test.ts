/** Plan 5.2 — spreadsheets: the safe library version, and files read as before. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { parseXLSX, stringifyXLSX } from '@/lib/io-export';

const toArrayBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('spreadsheet import and export', () => {
  it('uses the maker\'s own release, past both known holes (fixed in 0.19.3 and 0.20.2)', () => {
    // npm's copy stopped at 0.18.5; `npm install xlsx` would quietly bring it back.
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version: string; resolved: string; integrity: string }> };
    const pkg = lock.packages['node_modules/xlsx']!;
    const [major, minor, patch] = pkg.version.split('.').map(Number) as [number, number, number];
    expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(20_002);
    expect(pkg.resolved).toMatch(/^https:\/\/cdn\.sheetjs\.com\//);
    expect(pkg.integrity).toMatch(/^sha512-/);
  });

  it('gives back what was exported', async () => {
    const rows = [{ sku: '00123', name: 'فرامل', price: 1.235 }, { sku: 'B-2', name: '', price: 0 }];
    const back = await parseXLSX(await stringifyXLSX(rows, ['sku', 'name', 'price']));
    expect(back).toEqual({ headers: ['sku', 'name', 'price'], errors: [], rows: [
      { sku: '00123', name: 'فرامل', price: '1.235' }, { sku: 'B-2', name: '', price: '0' }] });
  });

  it('still reads old .xls files, with dates and leading zeros as the sheet shows them', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([['code', 'date'], ['007', new Date(Date.UTC(2026, 0, 31))]]);
    (sheet['B2'] as XLSX.CellObject).z = 'yyyy-mm-dd';
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Data');
    const file = XLSX.write(book, { type: 'buffer', bookType: 'biff8' }) as Uint8Array;
    expect((await parseXLSX(toArrayBuffer(file))).rows).toEqual([{ code: '007', date: '2026-01-31' }]);
  });
});
