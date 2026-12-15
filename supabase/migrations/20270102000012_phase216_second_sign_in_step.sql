-- ============================================================================
-- phase216 — two-step sign-in, kept by the database (plan 5.4)
--
-- WHAT
--   A user may add an authenticator app to their own login (Settings →
--   Sign-in security). From then on a session that only gave the password is
--   refused everywhere until it also gives the code.
--
--   Nobody is forced, and a user without an authenticator sees no change.
--
-- HOW
--   Supabase Auth puts "aal2" in the session once the code was given. Over a
--   hundred posting functions look the user up by themselves, so the check is
--   not repeated in each: the API runs ONE function before every request
--   (PostgREST's db_pre_request), which covers every table, view and function.
--   File storage does not go through that, so it gets a rule of its own. The
--   Vercel endpoints check the same thing in api/_lib/supa.ts.
--
-- COST: one look at the session; only a password-only session also costs one
--   indexed lookup, once per request.
--
-- ROLLBACK (in this order: the setting must go before the function, or the API
-- refuses every request):
--   ALTER ROLE authenticator RESET pgrst.db_pre_request;
--   NOTIFY pgrst, 'reload config';
--   DROP POLICY IF EXISTS second_step_given ON storage.objects;
--   -- wait a minute, then:
--   DROP FUNCTION IF EXISTS public.check_request();
--   DROP FUNCTION IF EXISTS public._second_step_missing();
-- ============================================================================
BEGIN;

-- Stop rather than replace a check somebody else installed.
DO $$
DECLARE v_now text;
BEGIN
  SELECT s INTO v_now
    FROM pg_db_role_setting d JOIN pg_roles r ON r.oid = d.setrole, unnest(d.setconfig) s
   WHERE r.rolname = 'authenticator' AND s LIKE 'pgrst.db_pre_request=%';
  IF v_now IS NOT NULL AND v_now NOT LIKE '%public.check_request' THEN
    RAISE EXCEPTION 'phase216: the API already runs a check before each request (%). Nothing was changed.', v_now;
  END IF;
END $$;

-- True when this user has an authenticator and this session has not used it.
-- SECURITY DEFINER: app users cannot read auth.mfa_factors. It answers only
-- about the caller and takes no argument.
CREATE OR REPLACE FUNCTION public._second_step_missing()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT auth.uid() IS NOT NULL
     AND COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2'
     AND EXISTS (SELECT 1 FROM auth.mfa_factors f
                  WHERE f.user_id = auth.uid() AND f.status = 'verified');
$$;

CREATE OR REPLACE FUNCTION public.check_request()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
BEGIN
  IF public._second_step_missing() THEN
    -- PT403 = answer with HTTP 403. The app knows the "second_step:" prefix.
    RAISE EXCEPTION 'second_step: Enter the code from your authenticator app to continue.'
      USING ERRCODE = 'PT403';
  END IF;
END;
$$;

-- Every API role runs these before its request, signed out included.
REVOKE ALL ON FUNCTION public._second_step_missing() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._second_step_missing() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_request() TO anon, authenticated, service_role;

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_request';

-- Uploaded files. RESTRICTIVE: it can only take access away.
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS second_step_given ON storage.objects;
    CREATE POLICY second_step_given ON storage.objects
      AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT NOT public._second_step_missing()))
      WITH CHECK ((SELECT NOT public._second_step_missing()));
  END IF;
END $$;

SELECT public.record_migration('20270102000012', 'phase216_second_sign_in_step');

COMMIT;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
