#!/usr/bin/env node
/**
 * The throwaway test database (improvement plan 3.1).
 *
 *   node scripts/test-stack.mjs start      build it from the repo and write .env.teststack.local
 *   node scripts/test-stack.mjs sql        run scripts/staging-test-phase*.sql against it
 *   node scripts/test-stack.mjs stop       delete it, data included
 *   node scripts/test-stack.mjs snapshot   refresh schema.sql + demo-company.sql from local staging
 *
 * WHAT IT IS BUILT FROM (tests/stack)
 *   schema.sql         structure only, no rows: pg_dump of the local staging
 *                      schema, whose first line names the last migration in it
 *   migrations         any file newer than that, applied in order, so a new
 *                      migration is tested without refreshing the snapshot
 *   reference data     supabase/seeds/staging_reference_data.sql
 *   demo-company.sql   "Lumen Trading Co.", an invented company
 *
 * HOW IT STAYS AWAY FROM REAL DATA
 * It takes no URL, host or key. Every statement goes through `docker exec`
 * into one named container that must carry its Supabase CLI project label, so
 * neither production nor local staging can be reached by `start` or `sql`.
 * `snapshot` only reads local staging.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STACK = join(ROOT, 'tests/stack');
const SCHEMA = join(STACK, 'schema.sql');
const DEMO = join(STACK, 'demo-company.sql');
const ENV_FILE = join(ROOT, '.env.teststack.local');
const TYPES = join(ROOT, 'src/types/database.ts');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
// Pinned: a new CLI release must not change what CI runs.
const CLI = 'supabase@3.6.0';
const CI = 'stockbolt_ci';
const STAGING = 'stockbolt_local';
const DEMO_COMPANY = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
const DEMO_USER = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';

function fail(message) {
  console.error(`\n[test-stack] ${message}\n`);
  process.exit(1);
}
function run(cmd, args, input) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 512 * 1024 * 1024, cwd: ROOT, shell: false });
  if (r.error) fail(`${cmd}: ${r.error.message}`);
  return r;
}
/** The Supabase CLI. npx is a .cmd file on Windows, which needs a shell. */
function supabase(...args) {
  const r = spawnSync(`npx --yes ${CLI} ${args.join(' ')} --workdir tests/stack`, { encoding: 'utf8', cwd: ROOT, shell: true });
  if (r.status !== 0) fail(`supabase ${args[0]} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
function container(project) {
  const name = `supabase_db_${project}`;
  const r = run('docker', ['inspect', '--type', 'container', name, '--format', '{{.State.Running}}|{{index .Config.Labels "com.supabase.cli.project"}}']);
  if (r.status !== 0) fail(`container ${name} not found.`);
  if (r.stdout.trim() !== `true|${project}`) fail(`${name} is not a running ${project} container.`);
  return name;
}
/** psql in the container over its own socket; stops at the first error. */
function psql(project, sql, { user = 'postgres', stop = true, label = 'sql' } = {}) {
  const r = run('docker', ['exec', '-i', container(project), 'psql', '-X', '-q', '-At', '-U', user, '-d', 'postgres', ...(stop ? ['-v', 'ON_ERROR_STOP=1'] : [])], sql);
  if (stop && r.status !== 0) fail(`${label} failed:\n${r.stderr.slice(-4000)}`);
  return stop ? r.stdout : r.stdout + r.stderr;
}
const migrationFiles = () => readdirSync(MIGRATIONS).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();

function start() {
  const other = run('docker', ['inspect', '--format', '{{.State.Running}}', `supabase_kong_${STAGING}`]);
  if (other.status === 0 && other.stdout.trim() === 'true') fail('local staging is running and uses the same ports. Stop it first (its data is kept): supabase stop in stockbolt_local.');
  console.log('[test-stack] starting an empty Supabase stack…');
  spawnSync(`npx --yes ${CLI} stop --no-backup --workdir tests/stack`, { cwd: ROOT, shell: true, stdio: 'ignore' });
  supabase('start');

  // Local Supabase hands every new object in public to anon and authenticated.
  // pg_dump only writes grants, never the missing ones, so without this the
  // copy would be more open than production and the security tests would lie.
  const wide = ['postgres', 'supabase_admin'].flatMap((r) => ['FUNCTIONS', 'TABLES', 'SEQUENCES'].map((o) =>
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${r} IN SCHEMA public REVOKE ALL ON ${o} FROM postgres, anon, authenticated, service_role;`)).join('\n');
  // phase119's role lives outside the schema, so the snapshot can't carry it.
  psql(CI, `${wide}
    CREATE ROLE ledger_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
    GRANT authenticated TO ledger_writer;
    GRANT ledger_writer TO postgres WITH INHERIT TRUE, SET TRUE;
    CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;`, { user: 'supabase_admin', label: 'roles' });
  const schema = readFileSync(SCHEMA, 'utf8');
  psql(CI, schema, { user: 'supabase_admin', label: 'schema.sql' });

  const upTo = /^-- snapshot-up-to: (\S+)/m.exec(schema)?.[1] ?? fail('schema.sql does not say which migration it stops at.');
  const newer = migrationFiles().filter((f) => f > upTo);
  for (const f of newer) psql(CI, readFileSync(join(MIGRATIONS, f), 'utf8'), { label: f });
  console.log(`[test-stack] schema up to ${upTo}${newer.length ? ` + ${newer.length} newer migration(s)` : ''}`);

  psql(CI, readFileSync(join(ROOT, 'supabase/seeds/staging_reference_data.sql'), 'utf8'), { label: 'reference data' });
  // One-row settings tables, as their migrations create them: everything off.
  psql(CI, `INSERT INTO public.legal_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
            INSERT INTO public.billing_settings (id) VALUES (1) ON CONFLICT DO NOTHING;`, { label: 'settings rows' });
  // A password nobody knows in advance; the browser tests read it from the env file.
  const password = randomBytes(18).toString('base64url');
  psql(CI, readFileSync(DEMO, 'utf8'), { user: 'supabase_admin', label: 'demo-company.sql' });
  psql(CI, `UPDATE auth.users SET encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')) WHERE id = '${DEMO_USER}';
            NOTIFY pgrst, 'reload schema';`, { user: 'supabase_admin', label: 'demo password' });

  const status = supabase('status', '-o', 'env');
  const get = (k) => new RegExp(`^${k}="?([^"\\r\\n]+)"?`, 'm').exec(status)?.[1];
  const env = {
    STOCKBOLT_TARGET: 'local-staging',
    VITE_SUPABASE_URL: get('API_URL'),
    VITE_SUPABASE_PUBLISHABLE_KEY: get('PUBLISHABLE_KEY') ?? get('ANON_KEY'),
    SUPABASE_SECRET_KEY: get('SECRET_KEY') ?? get('SERVICE_ROLE_KEY'),
    SUPABASE_DB_URL: get('DB_URL'),
    STAGING_DB_CONTAINER: container(CI),
    DEMO_EMAIL: psql(CI, `SELECT email FROM auth.users WHERE id = '${DEMO_USER}'`, { user: 'supabase_admin' }).trim(),
    DEMO_PASSWORD: password,
  };
  for (const [k, v] of Object.entries(env)) if (!v) fail(`supabase status gave no ${k}.`);
  writeFileSync(ENV_FILE, `# Throwaway test stack. Written by scripts/test-stack.mjs; safe to delete.\n${Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
  console.log('[test-stack] ready. Use it with STAGING_ENV_FILE=.env.teststack.local');
}

/** Every scripts/staging-test-phase*.sql prints PASS/FAIL lines and rolls back. */
function sql() {
  const files = readdirSync(join(ROOT, 'scripts')).filter((f) => /^staging-test-phase\d+\w*\.sql$/.test(f)).sort();
  let bad = 0;
  for (const f of files) {
    const out = psql(CI, readFileSync(join(ROOT, 'scripts', f), 'utf8'), { stop: false });
    const lines = out.split(/\r?\n/);
    const pass = lines.filter((l) => /^\s*(?:NOTICE:\s*)?PASS\b/.test(l)).length;
    const failed = lines.filter((l) => /^\s*(?:NOTICE:\s*)?FAIL\b/.test(l));
    // Errors a script expects are declared in it: -- expect-error: <text>
    const expected = [...readFileSync(join(ROOT, 'scripts', f), 'utf8').matchAll(/^-- expect-error: (.+?)\s*$/gm)].map((m) => m[1]);
    const errors = lines.filter((l) => /ERROR:/.test(l) && !expected.some((e) => l.includes(e)));
    const unseen = expected.filter((e) => !lines.some((l) => /ERROR:/.test(l) && l.includes(e)));
    const ok = pass > 0 && !failed.length && !errors.length && !unseen.length;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${f}: ${pass} passed${failed.length ? `, ${failed.length} failed` : ''}`);
    for (const l of [...failed, ...errors, ...unseen.map((e) => `expected error not raised: ${e}`)]) console.log(`       ${l.trim()}`);
    if (!ok) bad++;
  }
  if (!files.length) fail('no staging-test scripts found.');
  if (bad) process.exit(1);
}

function snapshot() {
  const dump = run('docker', ['exec', container(STAGING), 'pg_dump', '-U', 'postgres', '-d', 'postgres', '-s', '-n', 'public']);
  if (dump.status !== 0) fail(dump.stderr);
  const last = migrationFiles().at(-1);
  const body = dump.stdout.replace(/\r\n/g, '\n')
    // pg_dump's session keys change on every run; the schema already exists.
    .replace(/^\\(un)?restrict .*\n/gm, '')
    .replace(/^CREATE SCHEMA public;$/m, 'CREATE SCHEMA IF NOT EXISTS public;')
    // The stack creates pg_trgm itself, before any index needs it.
    .replace(/^ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin .*\n/gm, '');
  writeFileSync(SCHEMA, `-- Structure of the StockBolt database, no rows. Generated by:\n--   node scripts/test-stack.mjs snapshot\n-- Never run this on production.\n-- snapshot-up-to: ${last}\n${body}`);

  const json = psql(STAGING, `
    CREATE FUNCTION pg_temp.demo() RETURNS SETOF text LANGUAGE plpgsql AS $f$
    DECLARE r record; cols text; filter text; n int; rows text;
    BEGIN
      FOR r IN SELECT c.oid, c.relname,
                      EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'company_id' AND NOT a.attisdropped) AS own
                 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                  AND c.relname NOT IN ('audit_logs','api_keys','api_request_log','notifications','company_invites')
                ORDER BY c.relname LOOP
        IF r.relname = 'companies' THEN filter := format('id = %L', '${DEMO_COMPANY}');
        ELSIF r.own THEN filter := format('company_id = %L', '${DEMO_COMPANY}');
        ELSE
          -- Item tables: the rows of this company's headers.
          SELECT format('%I IN (SELECT id FROM public.%I WHERE company_id = %L)', a.attname, p.relname, '${DEMO_COMPANY}') INTO filter
            FROM pg_constraint k JOIN pg_class p ON p.oid = k.confrelid
            JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
           WHERE k.conrelid = r.oid AND k.contype = 'f' AND k.confdeltype = 'c' AND cardinality(k.conkey) = 1
             AND p.relnamespace = 'public'::regnamespace
             AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = p.oid AND x.attname = 'company_id')
           ORDER BY k.conname LIMIT 1;
          IF filter IS NULL THEN CONTINUE; END IF;
        END IF;
        EXECUTE format('SELECT count(*), string_agg(to_jsonb(t)::text, E'',\\n'' ORDER BY to_jsonb(t)::text) FROM public.%I t WHERE %s', r.relname, filter) INTO n, rows;
        CONTINUE WHEN n = 0;
        SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols FROM pg_attribute
         WHERE attrelid = r.oid AND attnum > 0 AND NOT attisdropped AND attgenerated = '';
        RETURN NEXT format(E'INSERT INTO public.%I (%s)\\nSELECT %s FROM jsonb_populate_recordset(NULL::public.%I, $demo$[\\n%s\\n]$demo$);\\n',
                           r.relname, cols, cols, r.relname, rows);
      END LOOP;
    END $f$;
    SELECT pg_temp.demo();`, { label: 'demo company' });
  const email = psql(STAGING, `SELECT email FROM auth.users WHERE id = '${DEMO_USER}'`).trim();
  if (!/@stockbolt\.test$/.test(email)) fail('the demo user is not a synthetic @stockbolt.test address.');
  if (/supabase\.co|sb_secret|-----BEGIN/.test(json)) fail('the demo rows hold something that looks like a key or a cloud address.');
  writeFileSync(DEMO, `-- The invented demo company "Lumen Trading Co." for the test stack. Generated by:
--   node scripts/test-stack.mjs snapshot
-- Loaded with triggers off: these are finished rows, not new postings.
DO $$ BEGIN IF inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'demo company refused: not a local-socket session'; END IF; END $$;
BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
VALUES ('00000000-0000-0000-0000-000000000000', '${DEMO_USER}', 'authenticated', 'authenticated', '${email}', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
VALUES ('${DEMO_USER}', '${DEMO_USER}', jsonb_build_object('sub', '${DEMO_USER}', 'email', '${email}', 'email_verified', true), 'email', now(), now(), now());
${json.replace(/\r\n/g, '\n')}COMMIT;
`);
  console.log(`[test-stack] wrote schema.sql (up to ${last}) and demo-company.sql`);
}

function stop() {
  supabase('stop', '--no-backup');
  if (existsSync(ENV_FILE)) rmSync(ENV_FILE);
  console.log('[test-stack] removed.');
}

/**
 * src/types/database.ts as the running test stack (or local staging) has it.
 * Two corrections to what the CLI prints: the PostgREST version the app's
 * client reads, and NULL for optional function arguments, which Postgres
 * always accepts and the CLI leaves out.
 */
async function generatedTypes() {
  const up = [CI, STAGING].find((p) => run('docker', ['inspect', '--format', '{{.State.Running}}', `supabase_db_${p}`]).stdout.trim() === 'true');
  if (!up) fail('start the test stack or local staging first.');
  container(up);
  const raw = supabase('gen', 'types', 'typescript', '--remote=postgresql://postgres:postgres@127.0.0.1:54322/postgres', '--schema', 'public');
  const at = raw.indexOf('export type Json');
  if (at < 0) fail('the CLI gave no types.');
  const text = raw.slice(at)
    .replace('export type Database = {', `export type Database = {
  // Lets createClient pick the right options by itself.
  __InternalSupabase: { PostgrestVersion: '14.5' };`)
    .replace(/\{ Args: \{[^}]*\}/g, (args) => args.replace(/("\w+"\?: )([^,}]+?)(?=,|\s*\})/g, '$1$2 | null'));
  const { format } = await import('prettier');
  const options = JSON.parse(readFileSync(join(ROOT, '.prettierrc.json'), 'utf8'));
  return format(`// Generated from the database by: npm run db:types. Do not edit by hand.\n${text}`, { ...options, parser: 'typescript' });
}
async function types() {
  writeFileSync(TYPES, await generatedTypes());
  console.log('[test-stack] wrote src/types/database.ts');
}
/** CI: a migration that changes a table must bring the new types with it. */
async function typesCheck() {
  if ((await generatedTypes()) !== readFileSync(TYPES, 'utf8').replace(/\r\n/g, '\n')) fail('src/types/database.ts does not match the database. Run: npm run db:types');
  console.log('[test-stack] src/types/database.ts matches the database.');
}

const commands = { start, sql, stop, snapshot, types, 'types-check': typesCheck };
const cmd = commands[process.argv[2]];
if (!cmd || process.argv.length !== 3) fail(`usage: node scripts/test-stack.mjs ${Object.keys(commands).join('|')}`);
await cmd();
