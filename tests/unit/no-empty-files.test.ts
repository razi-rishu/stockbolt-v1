/**
 * No migration or source file may be empty. Two migrations (phase172 and
 * phase185) were once committed at 0 bytes: a Python edit opened the file
 * for writing, which empties it, and then failed before writing. The commit
 * went through because nothing checked. This runs in the pre-commit hook
 * (test:security-static).
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p, ext);
    return ext.test(e.name) ? [p] : [];
  });
}

describe('no empty files', () => {
  it('every migration has content', () => {
    const empty = files('supabase/migrations', /\.sql$/).filter((f) => statSync(f).size < 100);
    expect(empty).toEqual([]);
  });

  it('every source and test file has content', () => {
    const empty = [...files('src', /\.(ts|tsx|json|css)$/), ...files('tests', /\.ts$/)]
      .filter((f) => statSync(f).size === 0);
    expect(empty).toEqual([]);
  });
});
