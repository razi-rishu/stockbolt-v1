import { describe, expect, it } from 'vitest';
import { nextStep, overdueTotal, salesWave } from '@/modules/dashboard/_business-banner';

const days = (...sales: number[]) => sales.map((s, i) => ({ date: `2026-12-0${i + 1}`, sales: s }));

describe('dashboard banner', () => {
  it('draws the sales line and marks its best point', () => {
    const w = salesWave(days(10, 40, 20));
    expect(w?.best).toBe(1);
    expect(w?.x).toBe(50);
    expect(w?.line.startsWith('M0,73')).toBe(true);
    expect(w?.line.endsWith('1000,52')).toBe(true);
  });
  it('draws nothing without sales or with a single point', () => {
    expect(salesWave(days(0, 0, 0))).toBeNull();
    expect(salesWave(days(50))).toBeNull();
  });
  it('takes credits off what is overdue, and counts only who still owes', () => {
    expect(overdueTotal([
      { overdue: 100, net_due: 60 },   // a cheque of 40 is held
      { overdue: 50, net_due: 80 },    // 30 more is not due yet
      { overdue: 20, net_due: -5 },    // in credit
      { overdue: 0, net_due: 10 },
    ])).toEqual({ amount: 110, count: 2 });
  });
  it('suggests money in first, then money out, then stock', () => {
    expect(nextStep(5, 5, 5).key).toBe('next_collect');
    expect(nextStep(0, 5, 5).key).toBe('next_pay');
    expect(nextStep(0, 0, 5).key).toBe('next_reorder');
    expect(nextStep(0, 0, 0).to).toBe('/sales/invoices/new');
  });
});
