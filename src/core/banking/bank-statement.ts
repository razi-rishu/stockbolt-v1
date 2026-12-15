/**
 * Reads a bank statement file (plan item 6.2). Every bank lays its file out
 * differently: lines of text above the table, one amount column or two, the
 * newest line first or last. This finds the columns, and the screen lets the
 * person correct them. Nothing is sent anywhere or saved.
 */
export type Cell = string | number | null | undefined;
export type DateOrder = 'dmy' | 'mdy';
export type ColumnKey = 'date' | 'description' | 'reference' | 'money_in' | 'money_out' | 'amount' | 'direction' | 'balance';

export interface StatementColumns {
  /** The row the headings are in. */
  header_row: number;
  date_order: DateOrder;
  /** Column position of each field; missing = not in this file. */
  at: Partial<Record<ColumnKey, number>>;
}

export interface StatementLine {
  row: number;
  date: string;
  description: string;
  /** Money into the account is positive, money out negative. */
  amount: number;
  balance: number | null;
}

const OUT = /withdraw|debit|paid out|money out|^dr\b|\bdr\.?$|مدين|سحب|مسحوب/i;
const IN = /deposit|credit|paid in|money in|^cr\b|\bcr\.?$|دائن|[إا]يداع|مودع/i;

function keyOf(heading: string): ColumnKey | null {
  const h = heading.trim();
  if (!h || h.length > 60) return null;
  if (/balance|رصيد/i.test(h)) return 'balance';
  if (/date|تاريخ/i.test(h)) return 'date';
  if (OUT.test(h) && IN.test(h)) return /amount|مبلغ/i.test(h) ? 'amount' : 'direction';
  if (OUT.test(h)) return 'money_out';
  if (IN.test(h)) return 'money_in';
  if (/amount|مبلغ|قيمة/i.test(h)) return 'amount';
  if (/^(type|dr ?\/ ?cr|نوع الحركة)$/i.test(h)) return 'direction';
  if (/ref|cheque|check no|chq|instrument|مرجع|شيك/i.test(h)) return 'reference';
  if (/desc|narrat|particular|detail|remark|transaction|البيان|بيان|وصف|تفاصيل|شرح/i.test(h)) return 'description';
  return null;
}

export function hasNeededColumns(c: StatementColumns | null): c is StatementColumns {
  return !!c && c.at.date !== undefined && (c.at.amount !== undefined || c.at.money_in !== undefined || c.at.money_out !== undefined);
}

/** The heading row is the first of the top rows that names the most columns. */
export function guessColumns(rows: Cell[][]): StatementColumns {
  let best: StatementColumns = { header_row: 0, date_order: 'dmy', at: {} };
  let score = 0;
  rows.slice(0, 60).forEach((row, header_row) => {
    const at: StatementColumns['at'] = {};
    row.forEach((cell, i) => {
      const heading = typeof cell === 'string' ? cell : '';
      const key = keyOf(heading);
      if (!key) return;
      // "Transaction date" is taken before "Value date".
      const value_date = key === 'date' && at.date !== undefined && /value/i.test(String(row[at.date]));
      if (at[key] === undefined || value_date) at[key] = i;
    });
    const found = Object.keys(at).length + (hasNeededColumns({ header_row, date_order: 'dmy', at }) ? 10 : 0);
    if (found > score) { score = found; best = { header_row, date_order: 'dmy', at }; }
  });
  const col = best.at.date;
  return { ...best, date_order: col === undefined ? 'dmy' : guessDateOrder(rows.slice(best.header_row + 1).map((r) => r[col])) };
}

const latin = (s: string) => s
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[‎‏؜‪-‮⁦-⁩]/g, '').trim();

/** Day first unless the file itself shows otherwise. */
export function guessDateOrder(cells: Cell[]): DateOrder {
  for (const c of cells) {
    const m = typeof c === 'string' ? /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ]\d{2,4}/.exec(latin(c)) : null;
    if (!m) continue;
    if (Number(m[1]) > 12) return 'dmy';
    if (Number(m[2]) > 12) return 'mdy';
  }
  return 'dmy';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseStatementDate(cell: Cell, order: DateOrder): string | null {
  if (typeof cell === 'number') {
    // An Excel date is the number of days since 1899-12-30.
    if (cell < 20000 || cell > 80000) return null;
    return new Date(Math.round((Math.floor(cell) - 25569) * 86_400_000)).toISOString().slice(0, 10);
  }
  const s = latin(cell ?? '');
  let y = 0, m = 0, d = 0;
  let r = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/.exec(s);
  if (r) { y = +r[1]!; m = +r[2]!; d = +r[3]!; }
  else if ((r = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})(?!\d)/.exec(s))) {
    y = +r[3]!; [d, m] = order === 'dmy' ? [+r[1]!, +r[2]!] : [+r[2]!, +r[1]!];
  } else if ((r = /^(\d{1,2})[/.\- ]?([A-Za-z]{3})[A-Za-z]*[/.\-, ]*(\d{4}|\d{2})(?!\d)/.exec(s))) {
    d = +r[1]!; m = MONTHS.indexOf(r[2]!.toLowerCase()) + 1; y = +r[3]!;
  } else if ((r = /^([A-Za-z]{3})[A-Za-z]*[. ]+(\d{1,2}),? +(\d{4})/.exec(s))) {
    m = MONTHS.indexOf(r[1]!.toLowerCase()) + 1; d = +r[2]!; y = +r[3]!;
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "1,234.50", "(100.00)", "100.00 DR", "1.234,50", "AED 5" → a number; blank → null. */
export function parseStatementAmount(cell: Cell): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  const s = latin(cell ?? '').replace(/٫/g, '.').replace(/٬/g, ',');
  let digits = s.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!digits) return null;
  // A comma is the decimal sign only when it comes last with 1–2 digits after it.
  digits = /,\d{1,2}$/.test(digits) ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return /^\(.*\)$|^[^\d]*[-−]|[-−]$|\bdr\.?$/i.test(s) ? -n : n;
}

const OUT_MARK = /^(d|dr|debit|withdrawal|w|مدين|سحب)\b|^(مدين|سحب)/i;

/** The lines with a date and an amount. Totals, opening balances and blank rows are left out. */
export function readStatement(rows: Cell[][], c: StatementColumns): StatementLine[] {
  const lines: StatementLine[] = [];
  for (let row = c.header_row + 1; row < rows.length; row++) {
    const cells = rows[row]!;
    const get = (k: ColumnKey) => (c.at[k] === undefined ? null : cells[c.at[k]!]);
    const date = parseStatementDate(get('date'), c.date_order);
    if (!date) continue;
    let amount: number;
    if (c.at.money_in !== undefined || c.at.money_out !== undefined) {
      // Some banks also put a minus in the "withdrawal" column.
      amount = Math.abs(parseStatementAmount(get('money_in')) ?? 0) - Math.abs(parseStatementAmount(get('money_out')) ?? 0);
    } else {
      amount = parseStatementAmount(get('amount')) ?? 0;
      if (c.at.direction !== undefined) amount = OUT_MARK.test(latin(String(get('direction') ?? ''))) ? -Math.abs(amount) : Math.abs(amount);
    }
    amount = Math.round(amount * 1000) / 1000;
    if (!amount) continue;
    const description = [get('description'), get('reference')].map((x) => String(x ?? '').trim()).filter(Boolean).join(' · ');
    lines.push({ row, date, description, amount, balance: parseStatementAmount(get('balance')) });
  }
  return lines;
}

/** Last day and closing balance, whichever way round the file is. */
export function statementEnd(lines: StatementLine[]): { date: string; balance: number | null } | null {
  const first = lines[0], last = lines[lines.length - 1];
  if (!first || !last) return null;
  let newest_last = first.date <= last.date;
  if (first.date === last.date && lines.length > 1 && first.balance !== null && lines[1]!.balance !== null) {
    newest_last = Math.abs(first.balance + lines[1]!.amount - lines[1]!.balance!) < 0.0005;
  }
  const end = newest_last ? last : first;
  return { date: end.date, balance: end.balance };
}
