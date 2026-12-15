/** The Supabase adapter's source: the file that assembles it and every part of it. */
import { readFileSync, readdirSync } from 'node:fs';

const PARTS = 'src/data/supabase';

export const adapterFiles = (): Record<string, string> =>
  Object.fromEntries(['src/data/supabaseAdapter.ts', ...readdirSync(PARTS).sort().map((f) => `${PARTS}/${f}`)]
    .map((f) => [f, readFileSync(f, 'utf8').replace(/\r\n/g, '\n')]));

export const adapterSource = (): string => Object.values(adapterFiles()).join('\n');
