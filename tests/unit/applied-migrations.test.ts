/**
 * phase214 — a migration and its record must land together. Static: reads the
 * repo's files only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrationFiles, statusSql } from '../../scripts/migration-status.mjs';

const DIR = join(__dirname, '../../supabase/migrations');
const RECORDED_SINCE = '20270102000010'; // phase214
const files = migrationFiles(DIR);

describe('applied migrations record', () => {
  it('no two migrations share a version', () => {
    const recent = files.filter((f) => f.version >= RECORDED_SINCE).map((f) => f.version);
    expect(new Set(recent).size).toBe(recent.length);
  });

  for (const f of files.filter((x) => x.version >= RECORDED_SINCE)) {
    it(`${f.file} records itself inside its own transaction`, () => {
      const code = readFileSync(join(DIR, f.file), 'utf8').replace(/--.*$/gm, '');
      const call = code.indexOf(`record_migration('${f.version}', '${f.name}')`);
      expect(call, 'ends with record_migration(version, name) taken from the file name').toBeGreaterThan(-1);
      expect(code.slice(call), 'the record comes before COMMIT').toMatch(/COMMIT;/);
      expect(code.slice(0, call), 'and after BEGIN').toMatch(/BEGIN;/);
    });
  }

  it('the status query only reads, and names every migration after the baseline', () => {
    const q = statusSql(files);
    expect(q).not.toMatch(/\b(insert|update|delete|create|alter|drop|grant)\b\s+(into|table|from|or|on|function)/i);
    expect(q).toContain('20270102000001');
    expect(q).toContain(RECORDED_SINCE);
  });
});
