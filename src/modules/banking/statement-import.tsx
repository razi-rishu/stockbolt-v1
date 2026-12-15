/**
 * "Bank statement file" card on the reconciliation page (plan item 6.2).
 *
 * The file is read in the browser and kept only while the page is open:
 * nothing from it is stored. It pairs the bank's lines with the books, ticks
 * the pairs when asked, and lists what the books are missing.
 */
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCheck, FileUp, RefreshCw, X } from 'lucide-react';
import type { ReconGlLine } from '@/data/adapter';
import {
  guessColumns, hasNeededColumns, readStatement, statementEnd,
  type Cell, type ColumnKey, type StatementColumns, type StatementLine,
} from '@/core/banking/bank-statement';
import { matchStatement } from '@/core/banking/statement-match';
import { readPickedCells } from '@/lib/io-export';
import { formatDate } from '@/lib/locale';
import { moneyEpsilon, moneyFractionDigits } from '@/lib/money';
import { Button } from '@/ui/button';

const fmt = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());
const KEYS: ColumnKey[] = ['date', 'description', 'reference', 'money_in', 'money_out', 'amount', 'direction', 'balance'];
const SHOWN = 50;

interface Props {
  bank_account_id: string;
  ledger: ReconGlLine[];
  checked: Record<string, boolean>;
  statement_date: string;
  /** Last day of the latest locked reconciliation: older lines are done. */
  locked_until: string | null;
  onRead: (end: { date: string; balance: number | null }) => void;
  onTick: (ids: string[]) => void;
  onRefresh: () => void;
}

export function StatementImport({ bank_account_id, ledger, checked, statement_date, locked_until, onRead, onTick, onRefresh }: Props) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; rows: Cell[][] } | null>(null);
  const [columns, setColumns] = useState<StatementColumns | null>(null);
  const [error, setError] = useState<string | null>(null);

  const usable = file && hasNeededColumns(columns) ? columns : null;
  const lines = useMemo(() => (file && usable ? readStatement(file.rows, usable) : []), [file, usable]);
  const inPeriod = useMemo(() => lines.filter((l) => l.date <= statement_date && (!locked_until || l.date > locked_until)), [lines, statement_date, locked_until]);
  const result = useMemo(() => matchStatement(inPeriod, ledger, moneyEpsilon() / 2), [inPeriod, ledger]);
  const toTick = result.matched.filter((m) => !checked[m.ledger.id]).map((m) => m.ledger.id);

  async function pick(f: File) {
    setError(null);
    try {
      const rows = await readPickedCells(f);
      const guess = guessColumns(rows);
      setFile({ name: f.name, rows });
      apply(rows, guess);
    } catch (e) {
      setFile(null);
      setError((e as Error).message);
    }
  }
  function apply(rows: Cell[][], next: StatementColumns) {
    setColumns(next);
    const end = hasNeededColumns(next) ? statementEnd(readStatement(rows, next)) : null;
    if (end) onRead(end);
  }

  return (
    <div className="sb-card sb-doc-card" data-testid="statement-import">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('bankFile.title')}</h2>
          <p className="sb-form-hint" style={{ margin: 0 }}>{file ? <bdi>{file.name}</bdi> : t('bankFile.hint')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".csv,.txt,.xlsx,.xls" hidden data-testid="statement-file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f); }} />
          <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>
            <FileUp size={15} aria-hidden="true" /> {file ? t('bankFile.another') : t('bankFile.choose')}
          </Button>
          {file && <Button size="sm" variant="ghost" onClick={() => { setFile(null); setColumns(null); }}><X size={15} aria-hidden="true" /> {t('bankFile.remove')}</Button>}
        </div>
      </div>
      {error && <p className="sb-alert sb-alert-danger mt-3" role="alert">{error}</p>}
      {file && columns && <ColumnPicker rows={file.rows} columns={columns} found={!!usable} onChange={(c) => apply(file.rows, c)} />}
      {file && usable && lines.length === 0 && <p className="sb-alert sb-alert-danger mt-3" role="alert">{t('bankFile.no_lines')}</p>}
      {lines.length > 0 && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="sb-pill sb-pill-good" data-testid="statement-matched">{t('bankFile.matched', { count: result.matched.length })}</span>
            <span className={`sb-pill ${result.unmatched.length ? 'sb-pill-warn' : 'sb-pill-muted'}`} data-testid="statement-missing">{t('bankFile.missing', { count: result.unmatched.length })}</span>
            {lines.length > inPeriod.length && <span className="sb-pill sb-pill-muted">{t('bankFile.outside', { count: lines.length - inPeriod.length })}</span>}
            {toTick.length > 0 && (
              <Button size="sm" data-testid="statement-tick" onClick={() => onTick(toTick)}>
                <CheckCheck size={15} aria-hidden="true" /> {t('bankFile.tick', { count: toTick.length })}
              </Button>
            )}
          </div>
          {result.unmatched.length > 0 && <MissingLines lines={result.unmatched} bank_account_id={bank_account_id} onRefresh={onRefresh} />}
        </>
      )}
    </div>
  );
}

function ColumnPicker({ rows, columns, found, onChange }: { rows: Cell[][]; columns: StatementColumns; found: boolean; onChange: (c: StatementColumns) => void }) {
  const { t } = useTranslation();
  const headings = rows[columns.header_row] ?? [];
  const width = Math.max(headings.length, ...rows.slice(0, 60).map((r) => r.length));
  const select = 'sb-field';
  return (
    <details className="mt-3" open={!found}>
      <summary className="cursor-pointer text-sm font-medium text-ink-secondary">{found ? t('bankFile.columns') : t('bankFile.columns_needed')}</summary>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-secondary">
          {t('bankFile.heading_row')}
          <select className={select} value={columns.header_row} onChange={(e) => onChange({ ...columns, header_row: Number(e.target.value) })}>
            {rows.slice(0, 60).map((r, i) => <option key={i} value={i}>{i + 1}: {r.filter((c) => c != null && c !== '').slice(0, 4).join(' | ').slice(0, 50)}</option>)}
          </select>
        </label>
        {KEYS.map((key) => (
          <label key={key} className="flex flex-col gap-1 text-xs font-medium text-ink-secondary">
            {t(`bankFile.col_${key}`)}
            <select className={select} value={columns.at[key] ?? ''} onChange={(e) => onChange({ ...columns, at: { ...columns.at, [key]: e.target.value === '' ? undefined : Number(e.target.value) } })}>
              <option value="">{t('bankFile.not_there')}</option>
              {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{String(headings[i] ?? '') || t('bankFile.column_n', { n: i + 1 })}</option>)}
            </select>
          </label>
        ))}
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-secondary">
          {t('bankFile.date_order')}
          <select className={select} value={columns.date_order} onChange={(e) => onChange({ ...columns, date_order: e.target.value as 'dmy' | 'mdy' })}>
            <option value="dmy">{t('bankFile.dmy')}</option>
            <option value="mdy">{t('bankFile.mdy')}</option>
          </select>
        </label>
      </div>
    </details>
  );
}

/** On the statement, not in the books: opens the right form with the date, amount and account filled in. */
function MissingLines({ lines, bank_account_id, onRefresh }: { lines: StatementLine[]; bank_account_id: string; onRefresh: () => void }) {
  const { t } = useTranslation();
  const link = (path: string, l: StatementLine) => `${path}?${new URLSearchParams({ date: l.date, amount: String(Math.abs(l.amount)), bank: bank_account_id })}`;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink-primary">{t('bankFile.missing_title')}</h3>
          <p className="sb-form-hint" style={{ margin: 0 }}>{t('bankFile.missing_hint')}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onRefresh}><RefreshCw size={15} aria-hidden="true" /> {t('bankFile.check_again')}</Button>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth: 620 }}>
          <thead>
            <tr className="border-b border-border-subtle text-ink-tertiary">
              <th className="px-3 py-2 text-start font-medium">{t('brOcean.col_date')}</th>
              <th className="px-3 py-2 text-start font-medium">{t('brOcean.col_desc')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('bankFile.col_amount')}</th>
              <th className="px-3 py-2"><span className="sr-only">{t('bankFile.add_it')}</span></th>
            </tr>
          </thead>
          <tbody>
            {lines.slice(0, SHOWN).map((l) => (
              <tr key={l.row} className="border-b border-border-subtle last:border-0" data-testid="statement-missing-line">
                <td className="whitespace-nowrap px-3 py-2 text-ink-secondary"><bdi dir="ltr">{formatDate(l.date)}</bdi></td>
                <td className="px-3 py-2 text-ink-primary"><bdi>{l.description || '—'}</bdi></td>
                <td className="px-3 py-2 text-end font-semibold"><bdi dir="ltr" style={{ color: l.amount > 0 ? 'var(--sb-success)' : 'var(--sb-danger)' }}>{fmt(l.amount)}</bdi></td>
                <td className="whitespace-nowrap px-3 py-2 text-end">
                  {l.amount > 0
                    ? <a className="sb-link text-sm" target="_blank" rel="noreferrer" href={link('/sales/payments/new', l)}>{t('bankFile.add_receipt')}</a>
                    : <>
                        <a className="sb-link text-sm" target="_blank" rel="noreferrer" href={link('/purchasing/expenses/new', l)}>{t('bankFile.add_expense')}</a>
                        <span className="px-2 text-ink-tertiary">·</span>
                        <a className="sb-link text-sm" target="_blank" rel="noreferrer" href={link('/purchasing/payments/new', l)}>{t('bankFile.add_payment')}</a>
                      </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lines.length > SHOWN && <p className="sb-form-hint">{t('bankFile.more', { count: lines.length - SHOWN })}</p>}
    </div>
  );
}
