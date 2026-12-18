import { describe, it, expect } from 'vitest';
import { matchesQuery, rowSearchText } from '@/lib/list-search';

describe('list search', () => {
  const row = { quote_number: 'QT-A120', total_amount: 105, contact: { name: 'Customer 1', name_ar: 'عميل' }, id: 'x' };
  const text = rowSearchText(row, ['Sent']);

  it('finds a row by number, name, joined record and amount', () => {
    expect(matchesQuery(text, 'qt-a120')).toBe(true);
    expect(matchesQuery(text, 'customer')).toBe(true);
    expect(matchesQuery(text, 'عميل')).toBe(true);
    expect(matchesQuery(text, '105')).toBe(true);
    expect(matchesQuery(text, 'sent')).toBe(true);
  });

  it('matches the phrase typed, and reads Arabic digits', () => {
    expect(matchesQuery(text, 'Customer  1')).toBe(true);
    expect(matchesQuery(rowSearchText({ name: 'Customer 2', date: '2026-11-10' }), 'customer 1')).toBe(false);
    expect(matchesQuery(text, 'customer zzz')).toBe(false);
    expect(matchesQuery(text, '١٠٥')).toBe(true);
    expect(matchesQuery(text, '   ')).toBe(true);
  });
});
