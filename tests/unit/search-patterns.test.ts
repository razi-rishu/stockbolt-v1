/**
 * Header search matching rules (2026-12-03): loosely typed document numbers
 * must find their document, short queries must not drag in noise, and nothing
 * the user types may break out of the PostgREST or() filter.
 */
import { describe, it, expect } from 'vitest';
import { searchPatterns, rankMatches, normalizeKey } from '@/lib/search-patterns';

const find = (q: string, titles: string[], limit = 5) => {
  const p = searchPatterns(q);
  if (!p) return null;
  return rankMatches(titles, p.key, t => [t], limit);
};

describe('searchPatterns', () => {
  it('is null for less than 2 characters or only symbols', () => {
    expect(searchPatterns('a')).toBeNull();
    expect(searchPatterns('  ')).toBeNull();
    expect(searchPatterns('#$')).toBeNull();
  });

  it('drops characters that would change a PostgREST or() filter', () => {
    const p = searchPatterns('inv,1),name.eq."x"\\*%')!;
    for (const bad of [',', '(', ')', '"', '\\', '*']) {
      expect(p.text).not.toContain(bad);
      expect(p.code).not.toContain(bad);
    }
    // Only the wildcards we add remain.
    expect(p.text.startsWith('%') && p.text.endsWith('%')).toBe(true);
    expect(p.text.slice(1, -1)).not.toContain('%');
  });

  it('keeps Arabic letters', () => {
    expect(searchPatterns('أحمد')!.key).toBe(normalizeKey('أحمد'));
  });
});

describe('rankMatches', () => {
  const docs = ['INV-A121', 'INV-0012', 'INV-1000', 'EXP-S902', 'BILL-A104'];

  it('finds a number typed without separators', () => {
    expect(find('inva121', docs)).toEqual(['INV-A121']);
    expect(find('INV A121', docs)).toEqual(['INV-A121']);
    expect(find('bill a104', docs)).toEqual(['BILL-A104']);
  });

  it('keeps only close matches when there are any', () => {
    expect(find('inv1000', docs)).toEqual(['INV-1000']);
  });

  it('drops loose matches for short queries', () => {
    // "P02" letters appear in order in EXP-S902, but that is noise.
    expect(find('P02', docs)).toEqual([]);
  });

  it('falls back to loose matches from 4 characters when nothing is close', () => {
    // Zero-padding: "inv12" should still find INV-0012.
    expect(find('inv12', ['INV-0012'])).toEqual(['INV-0012']);
  });

  it('respects the limit', () => {
    expect(find('inv', ['INV-1', 'INV-2', 'INV-3'], 2)).toHaveLength(2);
  });
});
