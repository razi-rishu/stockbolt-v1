-- Security tripwires — read-only. Changes nothing; safe to run on production.
-- Run in the Supabase SQL editor (or psql). Every row should show pass = t.
-- Each check guards one of the holes from docs/SECURITY_AUDIT_2026-07-19.md so a
-- future migration cannot silently reopen it. See the security-guardian skill.
--
-- NOTE on check 4: local Docker staging keeps Supabase's default table grants to
-- anon, so check 4 is expected to FAIL there and PASS on production (where the
-- default privileges were revoked). The other checks pass everywhere.

WITH checks AS (
  -- SEC-1: no arbitrary-SQL / definer helper reachable by anon or authenticated.
  SELECT 'SEC-1 no anon/auth EXECUTE on _regression_test_query' AS check_name,
         (SELECT count(*) FROM information_schema.routine_privileges
            WHERE routine_name = '_regression_test_query'
              AND grantee IN ('anon','authenticated'))::text AS actual,
         '0' AS healthy
  UNION ALL
  -- SEC-2: audit trail is append-only (no FOR ALL / UPDATE / DELETE for clients).
  SELECT 'SEC-2 audit_logs has no ALL/UPDATE/DELETE policy',
         (SELECT count(*) FROM pg_policies
            WHERE tablename = 'audit_logs' AND cmd IN ('ALL','UPDATE','DELETE'))::text,
         '0'
  UNION ALL
  -- Tenant isolation: every base table in public has RLS enabled.
  SELECT 'RLS enabled on every public table',
         (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false)::text,
         '0'
  UNION ALL
  -- Ledgers are writable only through the posting engine (SELECT-only to clients).
  SELECT 'Ledgers grant no write to authenticated',
         (SELECT count(*) FROM information_schema.role_table_grants
            WHERE grantee = 'authenticated' AND table_schema = 'public'
              AND table_name IN ('general_ledger','journal_entries','stock_ledger')
              AND privilege_type IN ('INSERT','UPDATE','DELETE'))::text,
         '0'
  UNION ALL
  -- phase216: the API runs the two-step sign-in check before every request.
  SELECT 'Two-step sign-in check runs before every request',
         (SELECT count(*) FROM pg_db_role_setting d JOIN pg_roles r ON r.oid = d.setrole
            WHERE r.rolname = 'authenticator'
              AND 'pgrst.db_pre_request=public.check_request' = ANY (d.setconfig))::text,
         '1'
  UNION ALL
  -- PROD-ONLY (see note above): anon holds no direct write on any table.
  SELECT 'PROD-ONLY anon has no direct table write',
         (SELECT count(DISTINCT table_name) FROM information_schema.role_table_grants
            WHERE grantee = 'anon' AND table_schema = 'public'
              AND privilege_type IN ('INSERT','UPDATE','DELETE'))::text,
         '0'
)
SELECT check_name, actual, healthy, (actual = healthy) AS pass FROM checks ORDER BY check_name;
