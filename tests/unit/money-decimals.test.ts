/**
 * Stage C (country queue item 1) — money shows, rounds and is typed at the
 * company's decimals: 3 for KWD/BHD/OMR, 2 for everything else.
 *
 * 1. src/lib/money.ts gives exactly the old 2-decimal results for 2-decimal
 *    currencies, and 3 decimals for the dinar/rial ones.
 * 2. Guard: the areas already converted may not bring back a fixed 2-decimal
 *    money format, rounding or input step. Each later part of Stage C adds its
 *    folders to GUARDED. Percent and rate inputs (max="100") stay 0.01.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  currencyDecimals, moneyDp, roundMoney, roundMoneyPlain, fmtMoney, toFixedMoney,
  moneyStep, moneyEpsilon, useMoneyStore,
} from '@/lib/money';
import { formatCurrency } from '@/lib/locale';
import { calcLine } from '@/core/sales/invoice-calc';
import { amountInWords } from '@/modules/print/engine/amount-in-words';

describe('money decimals helper', () => {
  beforeEach(() => useMoneyStore.getState().setCurrency(''));

  it('3 decimals only for KWD, BHD and OMR', () => {
    for (const c of ['KWD', 'bhd', 'OMR']) expect(currencyDecimals(c)).toBe(3);
    for (const c of ['AED', 'SAR', 'QAR', 'INR', 'USD', '', null, undefined]) expect(currencyDecimals(c)).toBe(2);
  });

  it('falls back to the company currency, and an amount\'s own currency wins', () => {
    useMoneyStore.getState().setCurrency('KWD');
    expect(moneyDp()).toBe(3);
    expect(moneyDp('AED')).toBe(2);
    useMoneyStore.getState().setCurrency('AED');
    expect(moneyDp()).toBe(2);
    expect(moneyDp('OMR')).toBe(3);
  });

  it('2-decimal companies get the old results', () => {
    useMoneyStore.getState().setCurrency('AED');
    for (const n of [1.005, 2.2449, 3.375, 0.16875, -12.345, 1234.5678]) {
      expect(roundMoney(n)).toBe(Math.round((n + Number.EPSILON) * 100) / 100);
      expect(roundMoneyPlain(n)).toBe(Math.round(n * 100) / 100);
      expect(toFixedMoney(n)).toBe(n.toFixed(2));
      expect(fmtMoney(n)).toBe(n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    }
    expect(moneyStep()).toBe('0.01');
    expect(moneyEpsilon()).toBe(0.005);
    expect(formatCurrency(1234.5, 'AED')).toBe('AED 1,234.50');
  });

  it('dinar companies keep the third decimal', () => {
    useMoneyStore.getState().setCurrency('KWD');
    expect(roundMoney(3.3745)).toBe(3.375);
    expect(roundMoneyPlain(0.16875)).toBe(0.169);
    expect(toFixedMoney(1.5)).toBe('1.500');
    expect(fmtMoney(1234.5)).toBe('1,234.500');
    expect(moneyStep()).toBe('0.001');
    expect(moneyEpsilon()).toBe(0.0005);
    expect(formatCurrency(1234.5, 'KWD')).toBe('KWD 1,234.500');
  });

  it('amount in words counts fils/baisa out of 1,000 for dinars and rials', () => {
    expect(amountInWords(12.5, 'AED')).toBe('Twelve UAE Dirhams and Fifty Fils Only');
    expect(amountInWords(12.345, 'KWD')).toBe('Twelve Kuwaiti Dinars and Three Hundred Forty-Five Fils Only');
    expect(amountInWords(1.05, 'OMR')).toBe('One Omani Rials and Fifty Baisa Only');
    expect(amountInWords(0.999, 'AED')).toBe('One UAE Dirhams Only');
  });

  it('invoice lines round to the company decimals', () => {
    const line = { quantity: 1.5, unit_price: 2.25, discount_percent: 0, tax_rate: 5, inclusive: false } as Parameters<typeof calcLine>[0];
    useMoneyStore.getState().setCurrency('AED');
    const aed = calcLine(line);
    expect(aed.tax_amount).toBe(0.17);
    useMoneyStore.getState().setCurrency('KWD');
    const kwd = calcLine(line);
    expect(kwd.tax_amount).toBe(0.169);
    expect(kwd.line_total).toBe(3.544);
  });
});

// ── guard ──────────────────────────────────────────────────────────────────
// C4 (2026-12-10): the whole of src/ is guarded. These files stay at fixed
// 2 decimals on purpose: data contracts in one fixed currency (UAE/India
// e-invoice XML, India e-way bill JSON, Saudi ZATCA XML (always SAR) and QR, UAE WPS and Qatar SIF salary files and their
// totals), the money helper itself, and a percentage helper.
const GUARDED = ['src'];
const ALLOWED_FILES = new Set([
  'src/lib/money.ts', 'src/lib/comparative.ts',
  'src/lib/einvoice/canonical.ts', 'src/lib/einvoice/pint-ae.ts', 'src/lib/einvoice/zatca.ts', 'src/lib/zatca-qr.ts',
  'src/lib/einvoice/eway-bill.ts', // India e-way bill upload file: always INR, 2 decimals
  'src/modules/payroll/wps-sif.ts', 'src/modules/payroll/qatar-sif.ts', 'src/modules/payroll/qatar-sif-modal.tsx',
  'src/modules/leave/leave-helpers.ts', // leave days, not money
]);
const BANNED = [
  /\.toFixed\(2\)/,
  /minimumFractionDigits:\s*2\b/,
  /maximumFractionDigits:\s*2\b/,
  /step=["{']+0\.01/,
  /\*\s*100\)\s*\/\s*100\b/,
  /(?<![\d.])0\.005\b/,
];
// Percent / rate inputs keep 0.01 steps; stock quantities keep their own tolerance.
// Percent/rate inputs and values, stock tolerance, day counts, the UAE WPS total.
const ALLOWED_LINE = /max="100"|projectedStock|tax_rate:|price_levels\.markup|settingsPages\.tax\.rate|const days =|fmtDays|AED \{wpsResult/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

describe('no fixed 2-decimal money in converted areas', () => {
  it.each(GUARDED)('%s', (dir) => {
    const hits: string[] = [];
    for (const f of walk(dir).map((x) => x.split('\\').join('/'))) {
      if (ALLOWED_FILES.has(f)) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (ALLOWED_LINE.test(line)) return;
        if (BANNED.some((rx) => rx.test(line))) hits.push(`${f}:${i + 1}  ${line.trim().slice(0, 120)}`);
      });
    }
    expect(hits, 'use src/lib/money.ts (moneyDp, roundMoney, moneyStep, …)').toEqual([]);
  });
});
