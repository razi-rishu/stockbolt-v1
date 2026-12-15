import { describe, expect, it } from 'vitest';
import { guessColumns, hasNeededColumns, parseStatementAmount, parseStatementDate, readStatement, statementEnd, type Cell } from './bank-statement';
import { matchStatement, type LedgerLine } from './statement-match';

const read = (rows: Cell[][]) => readStatement(rows, guessColumns(rows));

describe('reading a statement', () => {
  it('finds the table under the bank’s own heading, with two amount columns, newest first', () => {
    const rows: Cell[][] = [
      ['Demo Bank', null], ['Account statement from 01/11/2026 to 30/11/2026'], [],
      ['Transaction Date', 'Value Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
      ['28/11/2026', '28/11/2026', 'RENT', '000482', '1,500.00', '', '3,500.00'],
      ['03/11/2026', '03/11/2026', 'INV-1001 GULF', '', '', '5,000.00', '5,000.00'],
      ['', '', 'Total', '', '1,500.00', '5,000.00', ''],
    ];
    const lines = read(rows);
    expect(lines.map((l) => [l.date, l.amount])).toEqual([['2026-11-28', -1500], ['2026-11-03', 5000]]);
    expect(lines[0]!.description).toBe('RENT · 000482');
    expect(statementEnd(lines)).toEqual({ date: '2026-11-28', balance: 3500 });
  });
  it('reads one signed amount column, and one with a Dr/Cr column', () => {
    expect(read([['Date', 'Details', 'Amount'], ['2026-11-01', 'a', '-20.500'], ['2026-11-02', 'b', '7']]).map((l) => l.amount)).toEqual([-20.5, 7]);
    expect(read([['Date', 'Details', 'Amount', 'Dr/Cr'], ['1-Nov-26', 'a', 20, 'DR'], ['2-Nov-26', 'b', 7, 'CR']]).map((l) => [l.date, l.amount])).toEqual([['2026-11-01', -20], ['2026-11-02', 7]]);
  });
  it('reads Arabic headings and digits', () => {
    const lines = read([['التاريخ', 'البيان', 'مدين', 'دائن', 'الرصيد'], ['٠٥/١١/٢٠٢٦', 'إيجار', '١٬٢٠٠٫٥٠', '', '٨٠٠']]);
    expect(lines).toMatchObject([{ date: '2026-11-05', amount: -1200.5, balance: 800 }]);
  });
  it('says when the columns are not found', () => {
    expect(hasNeededColumns(guessColumns([['a', 'b'], ['1', '2']]))).toBe(false);
  });
  it('takes month first only when the file shows it', () => {
    expect(guessColumns([['Date', 'Amount'], ['11/05/2026', '1'], ['11/25/2026', '1']]).date_order).toBe('mdy');
    expect(guessColumns([['Date', 'Amount'], ['11/05/2026', '1']]).date_order).toBe('dmy');
  });
  it('dates: real ones only', () => {
    expect(parseStatementDate('31/02/2026', 'dmy')).toBeNull();
    expect(parseStatementDate(46357, 'dmy')).toBe('2026-12-01');
    expect(parseStatementDate('Nov 5, 2026', 'dmy')).toBe('2026-11-05');
    expect(parseStatementDate('Opening balance', 'dmy')).toBeNull();
  });
  it('amounts in the ways banks write them', () => {
    const cases: [Cell, number | null][] = [['(1,234.50)', -1234.5], ['100.00 DR', -100], ['100.00 Cr', 100], ['1.234,50', 1234.5], ['1,234', 1234], ['AED 5.00', 5], ['50.00-', -50], ['', null], ['—', null], ['12.345', 12.345]];
    for (const [text, n] of cases) expect(parseStatementAmount(text), String(text)).toBe(n);
  });
});

const gl = (id: string, date: string, net: number, text = '', reversed = false): LedgerLine => ({ id, date, debit: Math.max(net, 0), credit: Math.max(-net, 0), je_number: `JE-${id}`, description: text, reversed });
const st = (date: string, amount: number, description = '') => ({ row: 0, date, amount, description, balance: null });

describe('matching', () => {
  const ids = (lines: ReturnType<typeof st>[], ledger: LedgerLine[]) => matchStatement(lines, ledger).matched.map((m) => m.ledger.id);
  it('same amount, nearest date, each entry once', () => {
    const r = matchStatement([st('2026-11-10', 100), st('2026-11-20', 100), st('2026-11-21', 100)], [gl('b', '2026-11-19', 100), gl('a', '2026-11-10', 100)]);
    expect(r.matched.map((m) => m.ledger.id)).toEqual(['a', 'b']);
    expect(r.unmatched).toHaveLength(1);
  });
  it('a reference beats a nearer date, and reaches back further', () => {
    expect(ids([st('2026-11-10', -100, 'CHQ 000482')], [gl('near', '2026-11-10', -100), gl('cheque', '2026-08-01', -100, 'Cheque 482')])).toEqual(['cheque']);
  });
  it('money in never matches money out, and a different amount never matches', () => {
    expect(ids([st('2026-11-10', 100), st('2026-11-10', 99.99)], [gl('out', '2026-11-10', -100)])).toEqual([]);
  });
  it('leaves old entries and reversal pairs alone', () => {
    expect(ids([st('2026-11-10', 100)], [gl('old', '2026-08-01', 100), gl('later', '2026-11-30', 100), gl('rev', '2026-11-10', 100, '', true)])).toEqual([]);
  });
});
