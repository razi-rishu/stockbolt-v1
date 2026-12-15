import { afterEach, describe, it, expect } from 'vitest';
import { useCurrencyDisplayStore } from '../../src/lib/currency-display';
import { formatCurrency, getTaxLabels, defaultTaxRate } from '../../src/lib/locale';

// Production-readiness audit — Issue 6 test checklist for the localization layer.
// Pure functions, no DB: verifies UAE vs India currency + tax terminology.

describe('formatCurrency', () => {
  afterEach(() => useCurrencyDisplayStore.setState({ mode: 'code' }));

  it('formats AED with the code', () => {
    const s = formatCurrency(0, 'AED');
    expect(s).toContain('AED');
    expect(s).toContain('0.00');
  });

  // phase143: the code by default, the symbol when the company chooses it.
  it('formats INR with its code by default', () => {
    expect(formatCurrency(1234.5, 'INR')).toBe('INR 1,234.50');
  });

  it('formats INR with the rupee symbol when the company shows symbols', () => {
    useCurrencyDisplayStore.setState({ mode: 'symbol' });
    const s = formatCurrency(1234.5, 'INR');
    expect(s).toContain('₹');
    expect(s).toContain('1,234.50');
    expect(s).not.toContain('AED');
  });

  it('handles SAR and other GCC codes', () => {
    expect(formatCurrency(100, 'SAR')).toContain('100');
    expect(formatCurrency(100, 'SAR')).not.toContain('AED');
  });

  it('coerces null/undefined/strings to 0-safe output', () => {
    expect(formatCurrency(null, 'AED')).toContain('0.00');
    expect(formatCurrency(undefined, 'INR')).toContain('0.00');
    expect(formatCurrency('2500', 'AED')).toContain('2,500.00');
  });

  it('falls back gracefully for an unknown currency code', () => {
    const s = formatCurrency(50, 'ZZZ');
    expect(s).toContain('50.00');
  });
});

describe('getTaxLabels', () => {
  it('returns VAT / TRN for UAE', () => {
    expect(getTaxLabels('AE')).toEqual({ taxName: 'VAT', registrationName: 'TRN' });
  });

  it('returns VAT / TRN for the UAE and the no-VAT GCC countries', () => {
    for (const c of ['AE', 'KW', 'QA']) {
      expect(getTaxLabels(c)).toEqual({ taxName: 'VAT', registrationName: 'TRN' });
    }
  });

  it('Bahrain and Oman say VAT No. (their authorities\' term), not TRN', () => {
    for (const c of ['BH', 'OM']) {
      expect(getTaxLabels(c)).toEqual({ taxName: 'VAT', registrationName: 'VAT No.' });
    }
  });

  it('Saudi Arabia says VAT No. (ZATCA term), not TRN', () => {
    expect(getTaxLabels('SA')).toEqual({ taxName: 'VAT', registrationName: 'VAT No.' });
  });

  it('returns GST / GSTIN for India', () => {
    expect(getTaxLabels('IN')).toEqual({ taxName: 'GST', registrationName: 'GSTIN' });
  });

  it('defaults to VAT / TRN when country is missing', () => {
    expect(getTaxLabels(undefined)).toEqual({ taxName: 'VAT', registrationName: 'TRN' });
    expect(getTaxLabels(null)).toEqual({ taxName: 'VAT', registrationName: 'TRN' });
  });
});

describe('defaultTaxRate', () => {
  it('is the verified standard rate of each country (Phase 4, 2026-11-07)', () => {
    expect(defaultTaxRate('AE')).toBe(5);
    expect(defaultTaxRate('OM')).toBe(5);
    expect(defaultTaxRate('SA')).toBe(15);
    expect(defaultTaxRate('BH')).toBe(10);
    expect(defaultTaxRate('KW')).toBe(0);   // no VAT law in force
    expect(defaultTaxRate('QA')).toBe(0);   // no VAT law in force
    expect(defaultTaxRate('IN')).toBe(18);
    expect(defaultTaxRate('sa')).toBe(15);
    expect(defaultTaxRate(null)).toBe(0);
  });
});
