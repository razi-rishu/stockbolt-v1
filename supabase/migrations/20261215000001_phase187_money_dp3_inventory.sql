-- ════════════════════════════════════════════════════════════════════════════
-- phase187 — posting in 3 decimals for KWD / BHD / OMR, part B2
--             (stock cost, moving average, COGS)   — country queue item 1, stage B
--
-- Builds on phase186 (apply that first). Same rule: 2-decimal companies keep
-- exactly the code they run today.
--
-- 1. The generator learns two things:
--    - a per-function dispatch condition (_dp3_rebuild_when). Functions that
--      receive a company decide by THAT company, not the signed-in user:
--        _stock_issue_cost         -> _money_dp(p_company) = 3
--        recompute_stock_valuation -> p_company_id IS NOT NULL AND _money_dp(p_company_id) = 3
--      The twin's guard uses the same condition. _dp3_rebuild(fn) keeps the
--      condition already in the function (phase186 functions are unchanged).
--    - functions with OUT parameters hand over with SELECT * INTO … ; RETURN.
-- 2. The moving average is written by the statement trigger
--    stock_ledger_recompute_valuation, which cannot be twinned. It is left
--    as it is; a second trigger stock_ledger_recompute_valuation_dp3 runs
--    after it (same event, name sorts after) and re-writes the average with
--    3 decimals for the KWD/BHD/OMR companies in the inserted rows only. For
--    every other company it finds nothing to do.
-- 3. _credit_note_line_cost is a one-statement SQL function (no place for a
--    dispatch block): its ROUND(…, 2) becomes ROUND(…, public._money_dp()),
--    which is 2 for every 2-decimal company — same result.
--
-- Known limit (documented): run WITHOUT a signed-in user (service role),
-- recompute_stock_valuation(NULL) and repair_flushed_cogs_subledger sweep
-- every company at 2 decimals. Both are old repair tools; for a KWD/BHD/OMR
-- company run recompute_stock_valuation(<company id>) instead.
--
-- MAINTENANCE: after patching tg_recompute_stock_valuation run
--     SELECT public._dp3_rebuild_stock_trigger();
-- public._dp3_stale() now reports that twin too.
-- Idempotent. Built from live definitions.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT CREATE ON SCHEMA public TO ledger_writer;   -- for ALTER OWNER of the twins; revoked below

-- The condition in a function's dispatch block (default: the signed-in company).
-- One line only: in Postgres regexes the first quantifier sets greediness for
-- the whole pattern, so a lazy (.*?) here would run greedy.
CREATE OR REPLACE FUNCTION public._dp3_when(p_src text)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((regexp_match(p_src, '-- dp3 dispatch \(begin\)[^\n]*\n\s*IF ([^\n]*) THEN\n'))[1],
                  'public._money_dp() = 3');
$function$;

CREATE OR REPLACE FUNCTION public._dp3_twin_src(p_src text)
 RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v text := public._dp3_transform(public._dp3_strip(p_src)); v_pos int; v_when text := public._dp3_when(p_src);
BEGIN
  v_pos := (SELECT position(m[1] IN v) + length(m[1]) - 1
              FROM regexp_matches(v, '((?:^|\n)\s*BEGIN\s*?(?=\n))', 'i') m);
  IF v_pos IS NULL OR v_pos < 1 THEN RAISE EXCEPTION '_dp3_twin_src: no top-level BEGIN'; END IF;
  RETURN substr(v, 1, v_pos)
      || E'\n  IF ' || CASE WHEN v_when = 'public._money_dp() = 3' THEN 'public._money_dp() <> 3'
                          ELSE 'NOT (' || v_when || ')' END || E' THEN\n'
      || E'    RAISE EXCEPTION ''3-decimal posting is only for KWD, BHD or OMR books.'' USING ERRCODE = ''42501'';\n'
      || E'  END IF;'
      || substr(v, v_pos + 1);
END; $function$;

-- Build / refresh the twin and the dispatch block, with an explicit condition
-- (NULL = keep the function's current condition, or the default).
CREATE OR REPLACE FUNCTION public._dp3_rebuild_when(p_fn regprocedure, p_when text)
 RETURNS text LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  p pg_proc%ROWTYPE; v_def text; v_body text; v_base text; v_twin text; v_twin_name text; v_ident text;
  v_args text; v_outs text; v_call text; v_guards text; v_block text; v_pos int; v_ret text; v_when text;
  v_new text; a record; v_i int; v_modes "char"[]; v_names text[];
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
  v_ident := pg_get_function_identity_arguments(p_fn);
  v_when := COALESCE(p_when, public._dp3_when(v_body));

  -- 1. the dispatch block in the original
  v_modes := COALESCE(p.proargmodes, array_fill('i'::"char", ARRAY[p.pronargs]));
  v_names := COALESCE(p.proargnames, array_fill(''::text, ARRAY[array_length(v_modes, 1)]));
  v_args := ''; v_outs := ''; v_i := 0;
  FOR a IN SELECT * FROM unnest(v_modes, v_names) WITH ORDINALITY AS u(m, nm, k) LOOP
    IF a.m IN ('i', 'b', 'v') THEN
      v_i := v_i + 1;
      v_args := v_args || CASE WHEN v_args = '' THEN '' ELSE ', ' END
                || CASE WHEN COALESCE(a.nm, '') <> '' THEN quote_ident(a.nm) ELSE '$' || v_i END;
    END IF;
    IF a.m IN ('o', 'b') THEN
      v_outs := v_outs || CASE WHEN v_outs = '' THEN '' ELSE ', ' END || quote_ident(a.nm);
    END IF;
  END LOOP;
  v_call := format('public.%I(%s)', v_twin_name, v_args);
  SELECT string_agg(m[1], E'\n    ') INTO v_guards
    FROM regexp_matches(v_base, '(PERFORM\s+(?:public\.)?_require_post\w*\([^;]*\);)', 'gi') m;
  v_ret := CASE
    WHEN p.proretset THEN format('RETURN QUERY SELECT * FROM %s; RETURN;', v_call)
    WHEN v_outs <> '' THEN format('SELECT * INTO %s FROM %s; RETURN;', v_outs, v_call)
    WHEN p.prorettype = 'void'::regtype THEN format('PERFORM %s; RETURN;', v_call)
    ELSE format('RETURN %s;', v_call) END;
  v_block := E'\n  -- dp3 dispatch (begin) — KWD/BHD/OMR books: 3-decimal twin (phase186)\n'
          || '  IF ' || v_when || E' THEN\n'
          || CASE WHEN v_guards IS NOT NULL THEN '    ' || v_guards || E'\n' ELSE '' END
          || '    ' || v_ret || E'\n  END IF;\n  -- dp3 dispatch (end)';
  v_pos := (SELECT position(m[1] IN v_base) + length(m[1]) - 1
              FROM regexp_matches(v_base, '((?:^|\n)\s*BEGIN\s*?(?=\n))', 'i') m);
  IF v_pos IS NULL OR v_pos < 1 THEN RAISE EXCEPTION '_dp3_rebuild: no top-level BEGIN in %', p_fn; END IF;
  v_new := substr(v_base, 1, v_pos) || v_block || substr(v_base, v_pos + 1);
  IF v_new <> v_body THEN
    EXECUTE replace(v_def, v_body, v_new);
    v_def := pg_get_functiondef(p_fn);
    v_body := v_new;
  END IF;

  -- 2. the twin, from the (new) original
  v_twin := replace(v_def, v_body, public._dp3_twin_src(v_body));
  v_twin := regexp_replace(v_twin, '^CREATE OR REPLACE FUNCTION public\.' || p.proname || '\(',
                           'CREATE OR REPLACE FUNCTION public.' || v_twin_name || '(');
  EXECUTE v_twin;
  EXECUTE format('ALTER FUNCTION public.%I(%s) OWNER TO %I', v_twin_name, v_ident, pg_get_userbyid(p.proowner));
  EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC', v_twin_name, v_ident);
  FOR a IN SELECT DISTINCT grantee FROM aclexplode(p.proacl) WHERE privilege_type = 'EXECUTE' AND grantee <> 0 LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO %I', v_twin_name, v_ident, pg_get_userbyid(a.grantee));
  END LOOP;
  EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM anon', v_twin_name, v_ident);
  RETURN v_twin_name || ' (' || v_when || ')';
END; $function$;

-- phase186 signature, kept: refresh with the function's current condition.
CREATE OR REPLACE FUNCTION public._dp3_rebuild(p_fn regprocedure)
 RETURNS text LANGUAGE sql SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public._dp3_rebuild_when(p_fn, NULL); $function$;

-- The 3-decimal moving-average trigger function, from the live 2-decimal one.
CREATE OR REPLACE FUNCTION public._dp3_stock_trigger_src()
 RETURNS text LANGUAGE plpgsql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v text; v_from text := 'SELECT DISTINCT company_id, product_id FROM new_rows';
BEGIN
  SELECT prosrc INTO v FROM pg_proc WHERE oid = 'public.tg_recompute_stock_valuation()'::regprocedure;
  IF position(v_from IN v) = 0 THEN
    RAISE EXCEPTION '_dp3_stock_trigger_src: tg_recompute_stock_valuation changed shape; update phase187 logic';
  END IF;
  RETURN replace(public._dp3_transform(v), v_from,
                 v_from || ' WHERE public._money_dp(company_id) = 3   -- dp3: KWD/BHD/OMR only');
END; $function$;

CREATE OR REPLACE FUNCTION public._dp3_rebuild_stock_trigger()
 RETURNS text LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.tg_recompute_stock_valuation()'::regprocedure);
  v_def := replace(v_def, (SELECT prosrc FROM pg_proc WHERE oid = 'public.tg_recompute_stock_valuation()'::regprocedure),
                   public._dp3_stock_trigger_src());
  v_def := replace(v_def, 'FUNCTION public.tg_recompute_stock_valuation()', 'FUNCTION public.tg_recompute_stock_valuation__dp3()');
  EXECUTE v_def;
  EXECUTE format('ALTER FUNCTION public.tg_recompute_stock_valuation__dp3() OWNER TO %I',
                 (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = 'public.tg_recompute_stock_valuation()'::regprocedure));
  REVOKE ALL ON FUNCTION public.tg_recompute_stock_valuation__dp3() FROM PUBLIC, anon, authenticated;
  DROP TRIGGER IF EXISTS stock_ledger_recompute_valuation_dp3 ON public.stock_ledger;
  CREATE TRIGGER stock_ledger_recompute_valuation_dp3 AFTER INSERT ON public.stock_ledger
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
    EXECUTE FUNCTION public.tg_recompute_stock_valuation__dp3();
  RETURN 'stock trigger twin built';
END; $function$;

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
     AND o.prorettype <> 'trigger'::regtype
     AND (t.oid IS NULL OR o.prosrc !~ 'dp3 dispatch \(begin\)'
          OR t.prosrc <> public._dp3_twin_src(o.prosrc))
  UNION ALL
  SELECT 'tg_recompute_stock_valuation()', 'stock trigger twin missing or out of date'
   WHERE NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.tg_recompute_stock_valuation__dp3()')
                       AND prosrc = public._dp3_stock_trigger_src())
      OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'stock_ledger_recompute_valuation_dp3'
                       AND tgrelid = 'public.stock_ledger'::regclass);
$function$;

REVOKE ALL ON FUNCTION public._dp3_when(text), public._dp3_twin_src(text), public._dp3_rebuild_when(regprocedure, text),
                       public._dp3_rebuild(regprocedure), public._dp3_stock_trigger_src(), public._dp3_rebuild_stock_trigger(),
                       public._dp3_stale() FROM PUBLIC, anon, authenticated;

-- B2: stock cost, moving average, COGS.
SELECT public._dp3_rebuild_when('public._stock_issue_cost(uuid,uuid,numeric,numeric)', 'public._money_dp(p_company) = 3');
SELECT public._dp3_rebuild_when('public.recompute_stock_valuation(uuid)',
                                'p_company_id IS NOT NULL AND public._money_dp(p_company_id) = 3');
SELECT public._dp3_rebuild(f::regprocedure) FROM unnest(ARRAY[
  'public.confirm_inventory_adjustment(uuid)',
  'public.confirm_stock_repack(uuid)',
  'public.confirm_stock_transfer(uuid)',
  'public.post_opening_stock(uuid,uuid,numeric,numeric,date)',
  'public.flush_stranded_deferred_cogs(boolean,date)',
  'public.repair_flushed_cogs_subledger(boolean)',
  'public.repair_vendor_bill_je(uuid)'
]) AS f;
SELECT public._dp3_rebuild_stock_trigger();

-- _credit_note_line_cost: one SQL statement; its single ROUND(…, 2) follows the company.
DO $$
DECLARE v_def text := pg_get_functiondef('public._credit_note_line_cost(uuid)'::regprocedure);
BEGIN
  IF v_def !~ 'public\._money_dp\(\)' THEN
    IF (SELECT count(*) FROM regexp_matches(v_def, ', 2\)', 'g')) <> 1 THEN
      RAISE EXCEPTION '_credit_note_line_cost changed shape; update phase187';
    END IF;
    EXECUTE replace(v_def, ', 2)', ', public._money_dp())');
  END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;

-- Check row: every value should be true.
SELECT
  NOT EXISTS (SELECT 1 FROM public._dp3_stale()) AS no_stale_twins,
  (SELECT count(*) FROM pg_proc WHERE proname LIKE '%\_\_dp3' AND pronamespace = 'public'::regnamespace) >= 40 AS twins_40,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'stock_ledger_recompute_valuation_dp3') AS stock_trigger_dp3,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'stock_ledger_recompute_valuation') AS stock_trigger_kept,
  (SELECT prosrc ~ 'public\._money_dp\(p_company\) = 3' FROM pg_proc WHERE oid = 'public._stock_issue_cost(uuid,uuid,numeric,numeric)'::regprocedure) AS issue_cost_by_company,
  (SELECT prosrc ~ 'dp3 dispatch' FROM pg_proc WHERE oid = 'public.confirm_invoice(uuid)'::regprocedure) AS b1_still_there,
  NOT has_schema_privilege('ledger_writer', 'public', 'CREATE') AS lw_create_revoked;

COMMIT;
