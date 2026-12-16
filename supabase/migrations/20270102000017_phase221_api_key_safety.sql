-- ============================================================================
-- Phase 221 — API keys leave a trace, and their tables close to clients
-- ============================================================================
-- WHY
--   An API key can read the whole customer list and create invoices, yet making
--   or revoking one left nothing in the audit log. A company could also make
--   any number of keys, each with its own 120 requests a minute, so the limit
--   limited nothing. And the per-minute counters were never cleaned up.
-- WHAT
--   1. create_api_key / revoke_api_key write to audit_logs (name, prefix and
--      scopes; never the hash), and a company may hold 20 keys in use at once.
--      Keys that exist already keep working, whatever their number.
--   2. api_rate_increment removes that key's counters older than a day.
--   3. anon / authenticated lose their table rights on api_keys and
--      api_rate_buckets (row security already returned nothing), and anon
--      loses EXECUTE on the key functions.
-- SAFE
--   No data is changed. Safe to run again. Same function names and parameters.
-- ROLLBACK
--   Run the functions of phase49 and phase55 again;
--   GRANT ALL ON public.api_keys, public.api_rate_buckets TO anon, authenticated;
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.create_api_key(
  p_name TEXT, p_scopes TEXT[], p_key_prefix TEXT, p_key_hash TEXT
) RETURNS TABLE(id UUID, created_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company UUID;
  v_scopes  TEXT[];
  s         TEXT;
  v_id      UUID;
  v_at      TIMESTAMPTZ;
BEGIN
  PERFORM public.auth_require('settings.write');
  v_company := public.current_user_company_id();

  IF NOT public.company_has_api_access() THEN
    RAISE EXCEPTION 'create_api_key: API access is not included in your plan' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(BTRIM(p_name), '') = '' THEN
    RAISE EXCEPTION 'create_api_key: name is required';
  END IF;
  IF p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'create_api_key: key_hash must be a 64-char sha256 hex digest';
  END IF;
  -- The first characters only: a full key here would store the secret itself.
  IF COALESCE(BTRIM(p_key_prefix), '') = '' OR length(p_key_prefix) > 20 THEN
    RAISE EXCEPTION 'create_api_key: key_prefix must be the first characters of the key';
  END IF;

  v_scopes := COALESCE(p_scopes, ARRAY['read']::TEXT[]);
  IF array_length(v_scopes, 1) IS NULL THEN v_scopes := ARRAY['read']::TEXT[]; END IF;
  FOREACH s IN ARRAY v_scopes LOOP
    IF s IS NULL OR s NOT IN ('read','write:contacts','write:orders') THEN
      RAISE EXCEPTION 'create_api_key: invalid scope %', s;
    END IF;
  END LOOP;

  -- One at a time per company, so two requests cannot both take the last place.
  PERFORM pg_advisory_xact_lock(hashtextextended('api_keys:' || v_company::text, 0));
  IF (SELECT count(*) FROM public.api_keys k
       WHERE k.company_id = v_company AND k.revoked_at IS NULL
         AND (k.expires_at IS NULL OR k.expires_at > now())) >= 20 THEN
    RAISE EXCEPTION 'create_api_key: 20 keys are in use already. Revoke one you no longer need first.';
  END IF;

  INSERT INTO public.api_keys (company_id, name, key_prefix, key_hash, scopes, created_by)
    VALUES (v_company, left(BTRIM(p_name), 100), p_key_prefix, p_key_hash, v_scopes, auth.uid())
    RETURNING api_keys.id, api_keys.created_at INTO v_id, v_at;

  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, auth.uid(), 'create', 'api_key', v_id,
            jsonb_build_object('name', left(BTRIM(p_name), 100), 'key_prefix', p_key_prefix, 'scopes', v_scopes));

  RETURN QUERY SELECT v_id, v_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_api_key(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_company UUID; v_name TEXT; v_prefix TEXT;
BEGIN
  PERFORM public.auth_require('settings.write');
  v_company := public.current_user_company_id();
  UPDATE public.api_keys
     SET revoked_at = NOW()
   WHERE id = p_id AND company_id = v_company AND revoked_at IS NULL
   RETURNING name, key_prefix INTO v_name, v_prefix;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'revoke_api_key: key not found or already revoked';
  END IF;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, auth.uid(), 'void', 'api_key', p_id,
            jsonb_build_object('name', v_name, 'key_prefix', v_prefix, 'revoked', true));
END;
$$;

CREATE OR REPLACE FUNCTION public.api_rate_increment(p_api_key_id uuid, p_limit integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_bucket timestamptz := date_trunc('minute', now());
  v_n      integer;
BEGIN
  INSERT INTO public.api_rate_buckets (api_key_id, bucket, n)
    VALUES (p_api_key_id, v_bucket, 1)
  ON CONFLICT (api_key_id, bucket)
    DO UPDATE SET n = public.api_rate_buckets.n + 1
  RETURNING public.api_rate_buckets.n INTO v_n;

  -- First request of a minute: drop this key's counters older than a day.
  IF v_n = 1 THEN
    DELETE FROM public.api_rate_buckets b
     WHERE b.api_key_id = p_api_key_id AND b.bucket < now() - interval '1 day';
  END IF;

  RETURN v_n > p_limit;
END;
$$;

REVOKE ALL ON public.api_keys, public.api_rate_buckets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_rate_increment(uuid, integer)          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_api_key(TEXT, TEXT[], TEXT, TEXT)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_api_key(UUID)                       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_api_keys()                            FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_has_api_access()                   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_rate_increment(uuid, integer)        TO service_role;
GRANT EXECUTE ON FUNCTION public.create_api_key(TEXT, TEXT[], TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_api_key(UUID)                     TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_api_keys()                          TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_has_api_access()                 TO authenticated;

SELECT public.record_migration('20270102000017', 'phase221_api_key_safety');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect t | f | f):
--   SELECT pg_get_functiondef('public.create_api_key(text, text[], text, text)'::regprocedure) LIKE '%audit_logs%',
--          has_table_privilege('authenticated', 'public.api_keys', 'SELECT'),
--          has_function_privilege('anon', 'public.create_api_key(text, text[], text, text)', 'EXECUTE');
