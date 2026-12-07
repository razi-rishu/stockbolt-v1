/**
 * List sorting (2026-12) — the pure comparison behind every sortable list.
 */
import { describe, it, expect } from 'vitest';
import { sortRows, statusRank, firstDir } from '@/hooks/use-list-sort';

type R = { id: string; v: string | number | null };
const ids = (rows: R[]) => rows.map((r) => r.id).join(',');

describe('sortRows', () => {
  it('numbers sort numerically, not as text', () => {
    const rows: R[] = [{ id: 'a', v: 9 }, { id: 'b', v: 100 }, { id: 'c', v: 20 }];
    expect(ids(sortRows(rows, (r) => r.v, 'number', 'asc', 'en'))).toBe('a,c,b');
    expect(ids(sortRows(rows, (r) => r.v, 'number', 'desc', 'en'))).toBe('b,c,a');
  });

  it('document numbers with digits sort naturally (INV-9 before INV-10)', () => {
    const rows: R[] = [{ id: 'x', v: 'INV-10' }, { id: 'y', v: 'INV-9' }, { id: 'z', v: 'INV-100' }];
    expect(ids(sortRows(rows, (r) => r.v, 'text', 'asc', 'en'))).toBe('y,x,z');
  });

  it('empty values go last in both directions', () => {
    const rows: R[] = [{ id: 'e', v: null }, { id: 'a', v: 'Apple' }, { id: 'f', v: '' }, { id: 'b', v: 'Banana' }];
    expect(ids(sortRows(rows, (r) => r.v, 'text', 'asc', 'en'))).toBe('a,b,e,f');
    expect(ids(sortRows(rows, (r) => r.v, 'text', 'desc', 'en'))).toBe('b,a,e,f');
  });

  it('is stable: ties keep the incoming order', () => {
    const rows: R[] = [{ id: '1', v: 5 }, { id: '2', v: 5 }, { id: '3', v: 1 }, { id: '4', v: 5 }];
    expect(ids(sortRows(rows, (r) => r.v, 'number', 'desc', 'en'))).toBe('1,2,4,3');
  });

  it('ISO dates sort by date', () => {
    const rows: R[] = [{ id: 'm', v: '2026-03-01' }, { id: 'j', v: '2026-01-15' }, { id: 'd', v: '2025-12-31' }];
    expect(ids(sortRows(rows, (r) => r.v, 'date', 'desc', 'en'))).toBe('m,j,d');
  });

  it('text ignores case', () => {
    const rows: R[] = [{ id: 'B', v: 'beta' }, { id: 'A', v: 'Alpha' }];
    expect(ids(sortRows(rows, (r) => r.v, 'text', 'asc', 'en'))).toBe('A,B');
  });

  it('does not change the array it was given', () => {
    const rows: R[] = [{ id: 'b', v: 2 }, { id: 'a', v: 1 }];
    sortRows(rows, (r) => r.v, 'number', 'asc', 'en');
    expect(ids(rows)).toBe('b,a');
  });
});

describe('helpers', () => {
  it('statusRank puts draft first and void last', () => {
    expect(statusRank('draft')!).toBeLessThan(statusRank('confirmed')!);
    expect(statusRank('confirmed')!).toBeLessThan(statusRank('void')!);
    expect(statusRank(null)).toBeNull();
  });

  it('first click: text A→Z, numbers and dates high/newest first', () => {
    expect(firstDir('text')).toBe('asc');
    expect(firstDir('number')).toBe('desc');
    expect(firstDir('date')).toBe('desc');
  });
});
