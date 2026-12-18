/** Plan 5.2 — spreadsheets: the safe library version, and files read as before. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { parseCSV, parseXLSX, stringifyXLSX } from '@/lib/io-export';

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

  it('reads what the cell holds, not how Excel shows it (2026-12-18)', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['barcode', 'tax_id', 'date', 'rate', 'price', 'sku', 'active'],
      [6291041500213, 100123456700003, new Date(Date.UTC(2026, 9, 15, 12)), 0.05, 0.1 + 0.2, '00731', true],
    ]);
    (sheet['C2'] as XLSX.CellObject).z = 'dd/mm/yyyy';
    (sheet['D2'] as XLSX.CellObject).z = '0%';
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
    const file = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array;
    expect((await parseXLSX(toArrayBuffer(file))).rows).toEqual([{
      barcode: '6291041500213', tax_id: '100123456700003', date: '2026-10-15',
      rate: '5', price: '0.3', sku: '00731', active: 'true',
    }]);
  });

  it('report exports give amounts as numbers, and codes stay text', async () => {
    const rows = [{ code: '1100', sku: '00731', debit: '6010.50', credit: '0.000', name: 'Cash' }];
    const book = XLSX.read(new Uint8Array(await stringifyXLSX(rows, ['code', 'sku', 'debit', 'credit', 'name'], { amounts: true })), { cellNF: true });
    const sh = book.Sheets[book.SheetNames[0]!]!;
    expect([sh['A2']?.v, sh['B2']?.v, sh['C2']?.v, sh['D2']?.v]).toEqual(['1100', '00731', 6010.5, 0]);
    expect([sh['C2']?.z, sh['D2']?.z]).toEqual(['#,##0.00', '#,##0.000']);
  });

  it('reads a CSV that starts with the Excel byte-order mark', () => {
    expect(parseCSV('\uFEFFsku,name\nA-1,فرامل').rows).toEqual([{ sku: 'A-1', name: 'فرامل' }]);
  });
});
