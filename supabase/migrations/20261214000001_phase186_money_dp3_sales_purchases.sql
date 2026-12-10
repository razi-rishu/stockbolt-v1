-- ════════════════════════════════════════════════════════════════════════════
-- phase186 — posting in 3 decimals for KWD / BHD / OMR, part B1
--             (sales, purchases, payments)   — country queue item 1, stage B
--
-- Design (2026-12-10): 2-decimal companies must keep EXACTLY today's code.
-- So the existing posting functions are not rewritten. Instead each one gets a
-- "3-decimal twin" <name>__dp3, generated mechanically from its LIVE body:
--     round(x, 2)              -> round(x, 3)
--     numeric(15,2)            -> numeric(18,3)
--     numeric(18,2)            -> numeric(21,3)
--     numeric(6,2)  (rounding step) -> numeric(7,3)
-- and the original gets one block at the top:
--     IF public._money_dp() = 3 THEN  <same permission check>;  RETURN twin(...);  END IF;
-- _money_dp() is 3 when the signed-in user's company keeps its books in KWD,
-- BHD or OMR, otherwise 2. AED / SAR / QAR / INR companies never enter the
-- block: their code path is unchanged.
--
-- The permission check is copied into the block because _require_post /
-- _require_post_payment skip their check when nested deeper than 2 calls,
-- and the twin adds one level.
--
-- MAINTENANCE RULE: a migration that patches one of these functions must call
--     SELECT public._dp3_rebuild('public.<fn>(<args>)'::regprocedure);
-- after its CREATE OR REPLACE, or the 3-decimal twin goes stale.
-- public._dp3_stale() lists stale twins (should return no rows).
--
-- Built from the live definitions on the database it runs on (no copy of
-- function bodies in this file), so production drift cannot be overwritten.
-- Idempotent: re-running regenerates the twins and keeps one dispatch block.
-- Apply after phase185.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT CREATE ON SCHEMA public TO ledger_writer;   -- for ALTER OWNER of the twins; revoked below

-- Decimals for money in the signed-in user's company (or a given company).
CREATE OR REPLACE FUNCTION public._money_dp(p_company uuid DEFAULT NULL)
 RETURNS integer LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((SELECT CASE WHEN upper(c.base_currency) IN ('KWD', 'BHD', 'OMR') THEN 3 ELSE 2 END
                     FROM public.companies c WHERE c.id = COALESCE(p_company, public.current_user_company_id())), 2);
$function$;
REVOKE ALL ON FUNCTION public._money_dp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._money_dp(uuid) TO authenticated, service_role;

-- round(<expr>, 2) -> round(<expr>, 3), parenthesis-aware; 2-decimal types widened.
CREATE OR REPLACE FUNCTION public._dp3_transform(p_src text)
 RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s text := p_src; out text := ''; i int := 1; n int; j int; depth int; lastc int; arg text; ch text; prev text;
BEGIN
  n := length(s);
  WHILE i <= n LOOP
    prev := CASE WHEN i > 1 THEN substr(s, i - 1, 1) ELSE ' ' END;
    IF lower(substr(s, i, 6)) = 'round(' AND prev !~ '[A-Za-z0-9_.]' THEN
      -- find the matching ')' and the last top-level comma
      j := i + 6; depth := 1; lastc := 0;
      WHILE j <= n AND depth > 0 LOOP
        ch := substr(s, j, 1);
        IF ch = '(' THEN depth := depth + 1;
        ELSIF ch = ')' THEN depth := depth - 1;
        ELSIF ch = ',' AND depth = 1 THEN lastc := j; END IF;
        IF depth > 0 THEN j := j + 1; END IF;
      END LOOP;
      IF depth = 0 AND lastc > 0 THEN
        arg := substr(s, lastc + 1, j - lastc - 1);
        IF btrim(arg) = '2' THEN
          -- transform the inner expression too (nested rounds), then close with 3
          out := out || substr(s, i, 6) || public._dp3_transform(substr(s, i + 6, lastc - i - 6)) || ', 3)';
          i := j + 1;
          CONTINUE;
        END IF;
      END IF;
    END IF;
    out := out || substr(s, i, 1);
    i := i + 1;
  END LOOP;
  out := regexp_replace(out, 'numeric\s*\(\s*15\s*,\s*2\s*\)', 'numeric(18,3)', 'gi');
  out := regexp_replace(out, 'numeric\s*\(\s*18\s*,\s*2\s*\)', 'numeric(21,3)', 'gi');
  out := regexp_replace(out, 'numeric\s*\(\s*6\s*,\s*2\s*\)', 'numeric(7,3)', 'gi');
  RETURN out;
END; $function$;

-- The original body without its dispatch block (what the twin is made from).
CREATE OR REPLACE FUNCTION public._dp3_strip(p_src text)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT regexp_replace(p_src, '\n  -- dp3 dispatch \(begin\).*?-- dp3 dispatch \(end\)', '', 's');
$function$;

-- Twin body: the stripped original, transformed, plus a guard so the twin
-- cannot be called directly to post 3-decimal amounts for a 2-decimal company.
CREATE OR REPLACE FUNCTION public._dp3_twin_src(p_src text)
 RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v text := public._dp3_transform(public._dp3_strip(p_src)); v_pos int;
BEGIN
  v_pos := (SELECT position(m[1] IN v) + length(m[1]) - 1
              FROM regexp_matches(v, '((?:^|\n)\s*BEGIN\s*?(?=\n))', 'i') m);
  IF v_pos IS NULL OR v_pos < 1 THEN RAISE EXCEPTION '_dp3_twin_src: no top-level BEGIN'; END IF;
  RETURN substr(v, 1, v_pos)
      || E'\n  IF public._money_dp() <> 3 THEN\n'
      || E'    RAISE EXCEPTION ''3-decimal posting is only for KWD, BHD or OMR books.'' USING ERRCODE = ''42501'';\n'
      || E'  END IF;'
      || substr(v, v_pos + 1);
END; $function$;

-- Build / refresh the twin of p_fn and make sure p_fn hands KWD/BHD/OMR to it.
CREATE OR REPLACE FUNCTION public._dp3_rebuild(p_fn regprocedure)
 RETURNS text LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  p pg_proc%ROWTYPE; v_def text; v_body text; v_base text; v_twin text; v_twin_name text;
  v_args text; v_call text; v_guards text; v_block text; v_pos int; v_ret text; v_owner text;
  a record; v_i int; v_modes "char"[];
BEGIN
  SELECT * INTO p FROM pg_proc WHERE oid = p_fn;
  IF p.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') THEN
    RAISE EXCEPTION '_dp3_rebuild: % is not plpgsql', p_fn;
  END IF;
  IF p.prorettype = 'trigger'::regtype THEN RAISE EXCEPTION '_dp3_rebuild: % is a trigger function', p_fn; END IF;
  v_def := pg_get_functiondef(p_fn);
  v_body := p.prosrc;
  v_base := public._dp3_strip(v_body);
  v_twin_name := p.proname || '__dp3';
  v_owner := pg_get_userbyid(p.proowner);

  -- 1. the twin: same definition, new name, transformed body
  v_twin := replace(v_def, v_body, public._dp3_twin_src(v_body));
  v_twin := regexp_replace(v_twin, '^CREATE OR REPLACE FUNCTION public\.' || p.proname || '\(',
                           'CREATE OR REPLACE FUNCTION public.' || v_twin_name || '(');
  EXECUTE v_twin;
  EXECUTE format('ALTER FUNCTION public.%I(%s) OWNER TO %I', v_twin_name, pg_get_function_identity_arguments(p_fn), v_owner);
  EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC', v_twin_name, pg_get_function_identity_arguments(p_fn));
  FOR a IN SELECT DISTINCT grantee FROM aclexplode(p.proacl) WHERE privilege_type = 'EXECUTE' AND grantee <> 0 LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO %I', v_twin_name,
                   pg_get_function_identity_arguments(p_fn), pg_get_userbyid(a.grantee));
  END LOOP;
  EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM anon', v_twin_name, pg_get_function_identity_arguments(p_fn));

  -- 2. the dispatch block in the original (once)
  IF v_body <> v_base THEN RETURN 'twin refreshed: ' || v_twin_name; END IF;
  v_modes := COALESCE(p.proargmodes, array_fill('i'::"char", ARRAY[p.pronargs]));
  v_args := ''; v_i := 0;
  FOR a IN SELECT * FROM unnest(v_modes, COALESCE(p.proargnames, array_fill(''::text, ARRAY[array_length(v_modes, 1)])))
             WITH ORDINALITY AS u(m, nm, k) LOOP
    IF a.m IN ('i', 'b', 'v') THEN
      v_i := v_i + 1;
      v_args := v_args || CASE WHEN v_args = '' THEN '' ELSE ', ' END
                || CASE WHEN COALESCE(a.nm, '') <> '' THEN quote_ident(a.nm) ELSE '$' || v_i END;
    END IF;
  END LOOP;
  v_call := format('public.%I(%s)', v_twin_name, v_args);
  SELECT string_agg(m[1], E'\n    ') INTO v_guards
    FROM regexp_matches(v_base, '(PERFORM\s+(?:public\.)?_require_post\w*\([^;]*\);)', 'gi') m;
  v_ret := CASE
    WHEN p.proretset THEN format('RETURN QUERY SELECT * FROM %s; RETURN;', v_call)
    WHEN p.prorettype = 'void'::regtype THEN format('PERFORM %s; RETURN;', v_call)
    ELSE format('RETURN %s;', v_call) END;
  v_block := E'\n  -- dp3 dispatch (begin) — KWD/BHD/OMR books: 3-decimal twin (phase186)\n'
          || E'  IF public._money_dp() = 3 THEN\n'
          || CASE WHEN v_guards IS NOT NULL THEN '    ' || v_guards || E'\n' ELSE '' END
          || '    ' || v_ret || E'\n  END IF;\n  -- dp3 dispatch (end)';
  v_pos := (SELECT position(m[1] IN v_body) + length(m[1]) - 1
              FROM regexp_matches(v_body, '((?:^|\n)\s*BEGIN\s*?(?=\n))', 'i') m);
  IF v_pos IS NULL OR v_pos < 1 THEN RAISE EXCEPTION '_dp3_rebuild: no top-level BEGIN in %', p_fn; END IF;
  EXECUTE replace(v_def, v_body, substr(v_body, 1, v_pos) || v_block || substr(v_body, v_pos + 1));
  RETURN 'twin built + dispatch added: ' || v_twin_name;
END; $function$;

-- Twins that no longer match their original (should return no rows).
CREATE OR REPLACE FUNCTION public._dp3_stale()
 RETURNS TABLE(fn text, problem text) LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT o.oid::regprocedure::text,
         CASE WHEN t.oid IS NULL THEN 'twin missing'
              WHEN o.prosrc !~ 'dp3 dispatch \(begin\)' THEN 'dispatch block missing'
              ELSE 'twin out of date' END
    FROM pg_proc o
    JOIN pg_namespace n ON n.oid = o.pronamespace AND n.nspname = 'public'
    LEFT JOIN pg_proc t ON t.pronamespace = o.pronamespace AND t.proname = o.proname || '__dp3'
                       AND t.proargtypes = o.proargtypes
   WHERE (o.prosrc ~ 'dp3 dispatch \(begin\)' OR t.oid IS NOT NULL) AND o.proname !~ '__dp3$' AND o.proname !~ '^_dp3_'
     AND (t.oid IS NULL OR o.prosrc !~ 'dp3 dispatch \(begin\)'
          OR t.prosrc <> public._dp3_twin_src(o.prosrc));
$function$;

REVOKE ALL ON FUNCTION public._dp3_transform(text), public._dp3_strip(text), public._dp3_twin_src(text), public._dp3_rebuild(regprocedure),
                       public._dp3_stale() FROM PUBLIC, anon, authenticated;

-- B1: sales, purchases, payments.
SELECT public._dp3_rebuild(f::regprocedure) FROM unnest(ARRAY[
  'public._recompute_payment_allocation_status(uuid)',
  'public.apply_advance(uuid,uuid,numeric)',
  'public.apply_vendor_advance(uuid,uuid,numeric)',
  'public.close_pos_session(uuid,numeric,text)',
  'public.confirm_credit_note(uuid)',
  'public.confirm_customer_credit_refund(uuid)',
  'public.confirm_customer_refund(uuid)',
  'public.confirm_debit_note(uuid)',
  'public.confirm_expense(uuid)',
  'public.confirm_grn(uuid)',
  'public.confirm_invoice(uuid)',
  'public.confirm_payment(uuid)',
  'public.confirm_pdc_payment(uuid,text,text,date)',
  'public.confirm_pdc_vendor_payment(uuid,text,text,date)',
  'public.confirm_pos_sale(uuid,jsonb,text,uuid,text)',
  'public.confirm_purchase_return(uuid)',
  'public.confirm_sales_return(uuid)',
  'public.confirm_vendor_bill(uuid)',
  'public.confirm_vendor_credit_refund(uuid)',
  'public.confirm_vendor_payment(uuid)',
  'public.confirm_vendor_refund(uuid)',
  'public.edit_invoice(uuid)',
  'public.post_credit_note_fee(uuid)',
  'public.post_credit_note_writeoff(uuid)',
  'public.post_journal_entry(jsonb)',
  'public.post_sales_return_fee(uuid)',
  'public.post_sales_return_writeoff(uuid)',
  'public.update_payment_draft(uuid,jsonb,jsonb)',
  'public._approval_doc(text,uuid)',
  'public._approval_journal_draft(uuid,uuid,jsonb)'
]) AS f;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;

-- Check row: every value should be true.
SELECT
  NOT EXISTS (SELECT 1 FROM public._dp3_stale()) AS no_stale_twins,
  (SELECT count(*) FROM pg_proc WHERE proname LIKE '%\_\_dp3' AND pronamespace = 'public'::regnamespace) >= 30 AS twins_30,
  (SELECT prosrc ~ 'dp3 dispatch \(begin\)' FROM pg_proc WHERE oid = 'public.confirm_invoice(uuid)'::regprocedure) AS invoice_dispatch,
  NOT has_function_privilege('anon', 'public.confirm_invoice__dp3(uuid)', 'EXECUTE') AS anon_out,
  (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = 'public.confirm_invoice__dp3(uuid)'::regprocedure) = 'ledger_writer' AS twin_owner,
  public._money_dp() = 2 AS default_two,
  NOT has_schema_privilege('ledger_writer', 'public', 'CREATE') AS lw_create_revoked;

COMMIT;
