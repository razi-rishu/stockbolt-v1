-- ════════════════════════════════════════════════════════════════════════════
-- phase189 — round money on save to the company's decimals
--             (fix for phase185, country queue item 1)
--
-- Before phase185 a numeric(15,2) column silently rounded anything written to
-- it: a computed 3.375 was stored as 3.38. phase185 widened 183 money columns
-- to 3 decimals, so for AED/SAR/QAR/INR companies a value with a 3rd decimal
-- (computed in the app, imported, or sent straight to an RPC) is now kept as
-- is. Posting rounds lines to 2, so the document and the ledger can differ by
-- 0.005, or the entry no longer balances and is refused.
--
-- Fix: every table phase185 widened gets one BEFORE INSERT OR UPDATE trigger,
-- named to run after all other BEFORE triggers (the moment the old column
-- cast happened), that rounds each widened money column to
--     2 decimals  for AED / SAR / QAR / INR ...   (exactly what the column did)
--     3 decimals  for KWD / BHD / OMR
-- The company comes from the row's company_id, or for a line table without
-- one from its parent document (found by foreign key), else the signed-in
-- user's company.
--
-- Columns: exactly the ones phase185 widened — numeric(18,3) and (21,3).
-- Older 3-decimal columns (quantities numeric(15,3), rates, days) are a
-- different precision and are never touched. companies.rounding_step is a
-- setting, not money: left out.
--
-- Those columns also become plain `numeric` (no fixed decimals). Otherwise
-- Postgres cuts a value to 3 decimals BEFORE the trigger sees it, and the
-- trigger's 2-decimal rounding becomes a double rounding (2.2449 -> 2.245 ->
-- 2.25, where the old 2-decimal column gave 2.24). numeric(18,3) -> numeric
-- needs no table rewrite. gl_active / stock_active and triggers that name the
-- columns are re-created from their live definitions exactly as in phase185
-- (views WITH security_invoker = true, same owner, comment and grants).
-- The trigger then stores every value at exactly the company's decimals.
--
-- Idempotent: the column list is the widened columns still typed (18,3) /
-- (21,3) plus the columns already named by the triggers; a second run changes
-- nothing. Re-run after a migration that adds a money column. Apply after 188.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── 1. The money columns (survives re-runs: the type is gone after step 4) ──
CREATE TEMP TABLE _p189_cols ON COMMIT DROP AS
SELECT c.table_name::text AS tbl, c.column_name::text AS col, c.ordinal_position AS pos
  FROM information_schema.columns c
  JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
 WHERE c.table_schema = 'public' AND c.data_type = 'numeric' AND c.numeric_scale = 3 AND c.numeric_precision IN (18, 21)
UNION
SELECT cl.relname::text, a.arg, att.attnum
  FROM pg_trigger tg
  JOIN pg_class cl ON cl.oid = tg.tgrelid
  CROSS JOIN LATERAL unnest((string_to_array(encode(tg.tgargs, 'escape'), E'\\000'))[2:]) AS a(arg)
  JOIN pg_attribute att ON att.attrelid = tg.tgrelid AND att.attname = a.arg AND NOT att.attisdropped
 WHERE tg.tgname = 'zzzz_money_dp_round' AND a.arg <> '';

DO $$ BEGIN
  IF (SELECT count(*) FROM _p189_cols) < 183 THEN
    RAISE EXCEPTION 'phase189: expected at least 183 money columns, found % — is phase185 applied?', (SELECT count(*) FROM _p189_cols);
  END IF;
END $$;

-- ── 2. Views and column-dependent triggers out (live definitions kept) ──────
CREATE TEMP TABLE _p189_views ON COMMIT DROP AS
SELECT c.relname AS name, pg_get_viewdef(c.oid, true) AS def, obj_description(c.oid) AS note,
       pg_get_userbyid(c.relowner) AS owner,
       (SELECT string_agg(format('GRANT %s ON public.%I TO %I;', g.privs, c.relname, g.grantee), ' ')
          FROM (SELECT grantee, string_agg(privilege_type, ', ') AS privs
                  FROM information_schema.role_table_grants
                 WHERE table_schema = 'public' AND table_name = c.relname AND grantee <> pg_get_userbyid(c.relowner)
                 GROUP BY grantee) g) AS grants
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relname IN ('gl_active', 'stock_active') AND c.relkind = 'v';

DO $$ BEGIN
  IF (SELECT count(*) FROM _p189_views) <> 2 THEN RAISE EXCEPTION 'phase189: expected views gl_active and stock_active'; END IF;
  -- any OTHER view on these columns would block the type change: stop rather than guess
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid JOIN pg_class v ON v.oid = r.ev_class
               JOIN pg_class t ON t.oid = d.refobjid JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
               JOIN _p189_cols m ON m.tbl = t.relname AND m.col = a.attname
              WHERE v.oid <> t.oid AND v.relname NOT IN ('gl_active', 'stock_active')
                AND a.atttypmod <> -1) THEN
    RAISE EXCEPTION 'phase189: another view reads a money column; extend the view handling first';
  END IF;
END $$;

DROP VIEW public.gl_active;
DROP VIEW public.stock_active;

CREATE TEMP TABLE _p189_triggers ON COMMIT DROP AS
SELECT DISTINCT t.tgname AS name, cl.relname AS tbl, pg_get_triggerdef(t.oid) AS def, t.tgenabled AS enabled
  FROM pg_depend d
  JOIN pg_trigger t ON d.classid = 'pg_trigger'::regclass AND t.oid = d.objid
  JOIN pg_class cl ON cl.oid = d.refobjid
  JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
  JOIN _p189_cols m ON m.tbl = cl.relname AND m.col = a.attname
 WHERE NOT t.tgisinternal AND a.atttypmod <> -1;

DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT * FROM _p189_triggers LOOP EXECUTE format('DROP TRIGGER %I ON public.%I', t.name, t.tbl); END LOOP;
END $$;

-- ── 3. numeric(18,3) / (21,3) -> numeric  (no table rewrite) ───────────────
DO $$ DECLARE t record; BEGIN
  FOR t IN
    SELECT m.tbl, string_agg(format('ALTER COLUMN %I TYPE numeric', m.col), ', ' ORDER BY m.col) AS alters
      FROM _p189_cols m
      JOIN pg_attribute a ON a.attrelid = ('public.' || quote_ident(m.tbl))::regclass AND a.attname = m.col
     WHERE a.atttypmod <> -1
     GROUP BY m.tbl
  LOOP
    EXECUTE format('ALTER TABLE public.%I %s', t.tbl, t.alters);
  END LOOP;
END $$;

-- ── 4. Triggers and views back ──────────────────────────────────────────────
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT * FROM _p189_triggers LOOP
    EXECUTE t.def;
    IF t.enabled = 'D' THEN EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER %I', t.tbl, t.name); END IF;
  END LOOP;
END $$;

DO $$ DECLARE v record; BEGIN
  FOR v IN SELECT * FROM _p189_views LOOP
    EXECUTE format('CREATE VIEW public.%I WITH (security_invoker = true) AS %s', v.name, v.def);
    EXECUTE format('ALTER VIEW public.%I OWNER TO %I', v.name, v.owner);
    IF v.note IS NOT NULL THEN EXECUTE format('COMMENT ON VIEW public.%I IS %L', v.name, v.note); END IF;
    IF v.grants IS NOT NULL THEN EXECUTE v.grants; END IF;
  END LOOP;
END $$;

-- ── 5. Round on save ────────────────────────────────────────────────────────
-- TG_ARGV[0] = '' (row has company_id) or 'parent_table:fk_column'
-- TG_ARGV[1..] = money columns
CREATE OR REPLACE FUNCTION public.tg_money_dp_round()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  j jsonb := to_jsonb(NEW); fix jsonb := '{}'::jsonb; v_co uuid; v_dp int; v numeric; i int;
BEGIN
  IF TG_ARGV[0] = '' THEN
    v_co := (j->>'company_id')::uuid;
  ELSIF j->>split_part(TG_ARGV[0], ':', 2) IS NOT NULL THEN
    EXECUTE format('SELECT company_id FROM public.%I WHERE id = $1', split_part(TG_ARGV[0], ':', 1))
      INTO v_co USING (j->>split_part(TG_ARGV[0], ':', 2))::uuid;
  END IF;
  v_dp := public._money_dp(v_co);
  FOR i IN 1 .. TG_NARGS - 1 LOOP
    v := (j->>TG_ARGV[i])::numeric;
    -- always written back: stores exactly v_dp decimals, as the old column did
    IF v IS NOT NULL THEN fix := fix || jsonb_build_object(TG_ARGV[i], round(v, v_dp)); END IF;
  END LOOP;
  IF fix <> '{}'::jsonb THEN NEW := jsonb_populate_record(NEW, fix); END IF;
  RETURN NEW;
END; $function$;
REVOKE ALL ON FUNCTION public.tg_money_dp_round() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE r record; v_arg text; v_parent record; n int := 0;
BEGIN
  FOR r IN
    SELECT m.tbl, array_agg(m.col ORDER BY m.pos) AS cols,
           EXISTS (SELECT 1 FROM information_schema.columns x
                    WHERE x.table_schema = 'public' AND x.table_name = m.tbl AND x.column_name = 'company_id') AS has_co
      FROM _p189_cols m GROUP BY m.tbl
  LOOP
    IF r.has_co THEN
      v_arg := '';
    ELSE
      -- parent document: a single-column FK to a table that has company_id
      SELECT pc.relname AS parent, a.attname AS fk INTO v_parent
        FROM pg_constraint k
        JOIN pg_class pc ON pc.oid = k.confrelid
        JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
       WHERE k.conrelid = ('public.' || quote_ident(r.tbl))::regclass AND k.contype = 'f'
         AND array_length(k.conkey, 1) = 1
         AND EXISTS (SELECT 1 FROM pg_attribute pa WHERE pa.attrelid = k.confrelid AND pa.attname = 'company_id' AND NOT pa.attisdropped)
       ORDER BY (k.confdeltype = 'c') DESC, k.conname   -- prefer the ON DELETE CASCADE parent (the header)
       LIMIT 1;
      IF NOT FOUND THEN RAISE EXCEPTION 'phase189: no parent with company_id for %', r.tbl; END IF;
      v_arg := v_parent.parent || ':' || v_parent.fk;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS zzzz_money_dp_round ON public.%I', r.tbl);
    EXECUTE format('CREATE TRIGGER zzzz_money_dp_round BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tg_money_dp_round(%s)',
                   r.tbl, (SELECT string_agg(quote_literal(x), ', ') FROM unnest(ARRAY[v_arg] || r.cols) x));
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'phase189: % tables', n;
END $$;

-- Check row: every value should be true.
SELECT
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'zzzz_money_dp_round') = 65 AS triggers_65,
  (SELECT count(*) FROM _p189_cols) = 183 AS money_cols_183,
  NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'numeric'
                AND numeric_scale = 3 AND numeric_precision IN (18, 21)) AS money_cols_plain_numeric,
  (SELECT numeric_precision FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'invoice_items' AND column_name = 'quantity') = 15 AS quantity_untouched,
  NOT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
               WHERE t.tgname = 'zzzz_money_dp_round' AND c.relname = 'companies') AS rounding_step_left_out,
  (SELECT pg_get_triggerdef(oid) ~ 'invoices:invoice_id' FROM pg_trigger
    WHERE tgname = 'zzzz_money_dp_round' AND tgrelid = 'public.invoice_items'::regclass) AS invoice_items_by_parent,
  (SELECT reloptions FROM pg_class WHERE oid = 'public.gl_active'::regclass) @> ARRAY['security_invoker=true'] AS gl_active_invoker,
  (SELECT reloptions FROM pg_class WHERE oid = 'public.stock_active'::regclass) @> ARRAY['security_invoker=true'] AS stock_active_invoker,
  has_table_privilege('authenticated', 'public.gl_active', 'SELECT') AS gl_active_granted,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'employees_y_salary_history') AS salary_trigger_back,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'payments_recompute_alloc_status') AS payments_trigger_back,
  NOT has_function_privilege('anon', 'public.tg_money_dp_round()', 'EXECUTE') AS anon_out;

COMMIT;
