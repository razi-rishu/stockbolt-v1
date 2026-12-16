/**
 * The working behind a gratuity figure, for showing only. The amount itself is
 * the database's (_gratuity_due, one calculation for payroll, the employee
 * list and the settlement); these lines explain it from the same inputs.
 * Null when the rule mixes old and new rates (Oman, Bahrain): only the total is shown.
 */
import type { GratuityDue } from '@/data/adapter';

export interface GratuityStep { key: 'first' | 'after' | 'cap' | 'share'; years?: number; days?: number; percent?: number; amount: number }

export function gratuitySteps(g: GratuityDue): { daily: number; steps: GratuityStep[] } | null {
  const p = g.params;
  if (!p || !g.eligible || p.old_until || !p.month_days) return null;
  // counted_years arrives rounded to 4 decimals; the days behind it are exact,
  // so the lines add up to the amount.
  const exact = (g.service_days - g.unpaid_days) / 365;
  const years = Math.abs(exact - g.counted_years) < 0.0001 ? exact : g.counted_years;
  const daily = g.wage / p.month_days;
  const first = Math.min(years, p.first_years);
  const after = Math.max(years - p.first_years, 0);
  const steps: GratuityStep[] = [{ key: 'first', years: first, days: p.days_first, amount: first * p.days_first * daily }];
  if (after > 0) steps.push({ key: 'after', years: after, days: p.days_after, amount: after * p.days_after * daily });
  let total = steps.reduce((s, x) => s + x.amount, 0);
  if (g.cap != null && total > g.cap) { total = g.cap; steps.push({ key: 'cap', amount: g.cap }); }
  if (g.share < 1) steps.push({ key: 'share', percent: g.share * 100, amount: total * g.share });
  return { daily, steps };
}
