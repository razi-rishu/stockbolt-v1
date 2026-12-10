/**
 * Money decimals (country queue item 1, stage C) — the ONE place that decides
 * how many decimals a money amount has in the app.
 *
 *   KWD, BHD, OMR → 3 decimals (1,000 fils / baisa)
 *   every other currency → 2 decimals
 *
 * Same rule as the database (public._money_dp, phase186): a company's books
 * use its base currency's decimals. For 2-decimal companies every helper here
 * gives exactly what the old hand-written 2-decimal code gave.
 *
 * The company's currency is kept here by <CurrencyDisplaySync/> (mounted once
 * at the app root, print pages included), so plain functions — calculations,
 * print helpers, exports — can use it without React. Screens that must
 * re-render when it changes use useMoneyDp().
 *
 * Not for percentages, rates, quantities or days: those keep their own
 * decimals.
 */
import { create } from 'zustand';

/** Currencies whose minor unit is 1/1000 (ISO 4217) that StockBolt serves. */
const THREE_DECIMAL = new Set(['KWD', 'BHD', 'OMR']);

/** Decimals of a currency: 3 for KWD/BHD/OMR, else 2. */
export function currencyDecimals(code: string | null | undefined): 2 | 3 {
  return THREE_DECIMAL.has((code ?? '').toUpperCase()) ? 3 : 2;
}

interface MoneyState { currency: string; setCurrency: (c: string) => void }

// The last company currency seen on this device, so a reload does not show
// a dinar company at 2 decimals before the company row arrives.
const LAST_KEY = 'stockbolt.moneyCurrency';
function lastCurrency(): string {
  try { return localStorage.getItem(LAST_KEY) ?? ''; } catch { return ''; }
}

export const useMoneyStore = create<MoneyState>((set) => ({
  currency: lastCurrency(),
  setCurrency: (currency) => {
    const c = (currency ?? '').toUpperCase();
    try { localStorage.setItem(LAST_KEY, c); } catch { /* private mode: in-memory only */ }
    set({ currency: c });
  },
}));

/**
 * Decimals for an amount: of its own currency when known, else of the
 * signed-in company's base currency.
 */
export function moneyDp(code?: string | null): 2 | 3 {
  return currencyDecimals(code || useMoneyStore.getState().currency);
}

/** Hook form of moneyDp(): re-renders when the company changes. */
export function useMoneyDp(code?: string | null): 2 | 3 {
  const company = useMoneyStore((s) => s.currency);
  return currencyDecimals(code || company);
}

/** 100 or 1000. */
export function moneyFactor(code?: string | null): number {
  return moneyDp(code) === 3 ? 1000 : 100;
}

/**
 * Round to the money decimals — Math.round((n + ε) × f) / f, the form most
 * of the app already used for 2 decimals.
 */
export function roundMoney(n: number, code?: string | null): number {
  const f = moneyFactor(code);
  return Math.round((n + Number.EPSILON) * f) / f;
}

/**
 * Round to the money decimals without the ε nudge — Math.round(n × f) / f,
 * for code that rounded that way before (kept, so 2-decimal results stay
 * byte-identical).
 */
export function roundMoneyPlain(n: number, code?: string | null): number {
  const f = moneyFactor(code);
  return Math.round(n * f) / f;
}

/** Number options for toLocaleString / Intl.NumberFormat: fixed money decimals. */
export function moneyFractionDigits(code?: string | null): { minimumFractionDigits: number; maximumFractionDigits: number } {
  const dp = moneyDp(code);
  return { minimumFractionDigits: dp, maximumFractionDigits: dp };
}

/** "1,234.50" / "1,234.500" — grouped, fixed money decimals, Western digits. */
export function fmtMoney(n: number | string | null | undefined, code?: string | null): string {
  return (Number(n) || 0).toLocaleString('en-US', moneyFractionDigits(code));
}

/** n.toFixed at the money decimals ("1234.50" / "1234.500"): no grouping. */
export function toFixedMoney(n: number | string | null | undefined, code?: string | null): string {
  return (Number(n) || 0).toFixed(moneyDp(code));
}

/** step attribute for a money <input type="number">: "0.01" or "0.001". */
export function moneyStep(code?: string | null): string {
  return moneyDp(code) === 3 ? '0.001' : '0.01';
}

/** Half of the smallest unit: 0.005 / 0.0005 — the "is it zero?" tolerance. */
export function moneyEpsilon(code?: string | null): number {
  return 0.5 / moneyFactor(code);
}
