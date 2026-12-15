/**
 * `npm run db:status` — prints a READ-ONLY query that lists the migrations in
 * this repo that a database does not have (applied_migrations, phase214).
 *
 * It connects to nothing: paste the output into Supabase → SQL Editor → Run.
 * No rows = the database has every migration in the repo.
 */
import { readdirSync } from 'node:fs';

/** The baseline row covers everything up to here; see phase214. */
export const BASELINE = '20270101000001';

export function migrationFiles(dir = 'supabase/migrations') {
  return readdirSync(dir)
    .map((f) => /^(\d{14})_(.+)\.sql$/.exec(f))
    .filter(Boolean)
    .map(([file, version, name]) => ({ file, version, name }))
    .sort((a, b) => a.version.localeCompare(b.version));
}

export function statusSql(files) {
  const rows = files.filter((f) => f.version > BASELINE)
    .map((f) => `  ('${f.version}', '${f.name}')`).join(',\n');
  return `-- READ-ONLY. Lists migrations this database does not have yet, in the order to apply them.
WITH repo(version, name) AS (VALUES
${rows})
SELECT r.version, r.name AS "not applied yet"
  FROM repo r LEFT JOIN public.applied_migrations a USING (version)
 WHERE a.version IS NULL ORDER BY r.version;`;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/migration-status.mjs')) {
  console.log(statusSql(migrationFiles()));
}
