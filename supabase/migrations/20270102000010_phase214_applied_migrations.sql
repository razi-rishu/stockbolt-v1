-- ============================================================================
-- phase214 — a record of which migrations this database has (INF-03)
--
-- WHY
--   Migrations are pasted by hand, so nothing in the database said which ones
--   it has. Twice a migration was believed applied and was not (phase184
--   reached production days after it was reported done).
--
-- WHAT
--   Table applied_migrations + function record_migration(version, name).
--   From this one on, every migration ends with a record_migration call inside
--   its own transaction, so a migration and its record succeed or fail together
--   (tests/unit/applied-migrations.test.ts refuses one that does not).
--   `npm run db:status` prints a read-only check that lists what is missing.
--
-- BASELINE, HONESTLY
--   phase205-213 are recorded only after their marker is found in the database;
--   if one is missing this migration stops and names it. Everything older gets
--   ONE baseline row that says it was never checked one by one.
--
-- SECURITY: platform table, no customer data. RLS on with no policy and no
--   grants: no app user and no API key can read or write it.
--
-- ROLLBACK:
--   DROP FUNCTION IF EXISTS public.record_migration(text, text);
--   DROP TABLE IF EXISTS public.applied_migrations;
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.applied_migrations (
  version    text PRIMARY KEY,                  -- the file's number, 20270102000010
  name       text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(), -- when it was RECORDED
  note       text
);
ALTER TABLE public.applied_migrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.applied_migrations FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_migration(p_version text, p_name text)
RETURNS void
LANGUAGE sql
SET search_path TO 'public', 'pg_temp'
AS $$
  -- Re-running a migration keeps the first date.
  INSERT INTO public.applied_migrations (version, name) VALUES (p_version, p_name)
  ON CONFLICT (version) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.record_migration(text, text) FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  m record;
  v_missing text := '';
BEGIN
  FOR m IN
    SELECT * FROM (VALUES
      ('20270102000001', 'phase205_posted_documents_locked',   EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'posted_doc_guard')),
      ('20270102000002', 'phase206_settlement_guards',         EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'settled_doc_guard')),
      ('20270102000003', 'phase207_bill_duplicates',           EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'vendor_bill_duplicates')),
      ('20270102000004', 'phase208_total_matches_lines',       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'total_matches_lines')),
      ('20270102000005', 'phase209_manual_journal_rules',      EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'post_journal_entry' AND prosrc LIKE '%_manual_journal_rules%')),
      ('20270102000006', 'phase210_opening_period_lock',       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'opening_period_lock')),
      ('20270102000007', 'phase211_edit_conflict',             EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'aaa_edit_conflict')),
      ('20270102000008', 'phase212_tax_return_matches_books',  EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'file_tax_return' AND prosrc LIKE '%phase212%')),
      ('20270102000009', 'phase213_cheques_on_account',        EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'verify_invariants' AND prosrc LIKE '%phase213%'))
    ) v(version, name, found)
  LOOP
    IF m.found THEN
      INSERT INTO public.applied_migrations (version, name, note)
      VALUES (m.version, m.name, 'found in the database when phase214 ran; the real date is earlier')
      ON CONFLICT (version) DO NOTHING;
    ELSE
      v_missing := v_missing || ' ' || m.name;
    END IF;
  END LOOP;
  IF v_missing <> '' THEN
    RAISE EXCEPTION 'phase214: apply these first:%. Nothing changed.', v_missing;
  END IF;
END $$;

INSERT INTO public.applied_migrations (version, name, note)
VALUES ('20270101000001', 'baseline_up_to_phase204',
        'Everything up to and including phase204 was applied by hand before this record existed. Not checked one by one.')
ON CONFLICT (version) DO NOTHING;

SELECT public.record_migration('20270102000010', 'phase214_applied_migrations');

COMMIT;

-- CHECK (expect 11 | f | f):
--   SELECT (SELECT count(*) FROM public.applied_migrations),
--          has_table_privilege('authenticated', 'public.applied_migrations', 'SELECT'),
--          has_function_privilege('authenticated', 'public.record_migration(text, text)', 'EXECUTE');
