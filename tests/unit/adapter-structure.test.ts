/**
 * Step 4 (2026-12-15): the adapter was one file of 9,396 lines. It is now one
 * file per module under src/data/supabase; this keeps it that way.
 */
import { describe, expect, it } from 'vitest';
import { adapterFiles } from './_adapter-source';

const MAX_LINES = 800;

describe('the Supabase adapter stays split by module', () => {
  const files = Object.entries(adapterFiles());

  it('has no part longer than the limit', () => {
    const long = files.map(([f, s]) => [f, s.split('\n').length] as const).filter(([, n]) => n > MAX_LINES);
    expect(long, 'split the part by module').toEqual([]);
  });

  it('reads and writes nothing in the file that assembles it', () => {
    expect(adapterFiles()['src/data/supabaseAdapter.ts']).not.toMatch(/\.(from|rpc|select|insert|update)\(/);
  });
});
