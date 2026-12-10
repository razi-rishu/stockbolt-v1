-- ════════════════════════════════════════════════════════════════════════════
-- phase185 — money columns hold 3 decimals (country queue item 1, stage A)
--
-- Kuwaiti dinar, Bahraini dinar and Omani rial have 1,000 fils/baisa, so
-- money needs 3 decimals. Every company shares the same tables, so the money
-- columns widen for everyone:
--     numeric(15,2) -> numeric(18,3)     (all 15,2 columns are money)
--     numeric(18,2) -> numeric(21,3)     (approvals, e-invoice inbox)
--     companies.rounding_step  numeric(6,2) -> numeric(7,3)   (0.005 steps)
-- Existing values do not change (12.50 is stored as 12.500). Nothing posts
-- differently yet: the posting functions still round to 2 until stage B
-- (rounding by the company's currency), so 2-decimal currencies are unchanged.
--
-- Not widened: percentages and rates (7,2 / 5,2), leave days (6,2), overtime
-- hours (8,2), and StockBolt's own subscription billing (12,2).
--
-- gl_active and stock_active read these columns, so they are dropped and
-- re-created from their LIVE definition, grants and comment, WITH
-- security_invoker = true (without it they leak every tenant's ledger — see
-- reference-view-security-invoker-trap / phase71, phase107).
--
-- Each table is rewritten once (one ALTER TABLE per table) and is locked for
-- the few seconds that takes. Idempotent: only columns still at scale 2 are
-- changed; a second run changes nothing (the views are re-created the same).
-- Apply after phase184.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TEMP TABLE _p185_views ON COMMIT DROP AS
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
  IF (SELECT count(*) FROM _p185_views) <> 2 THEN
    RAISE EXCEPTION 'phase185: expected views gl_active and stock_active';
  END IF;
END $$;

DROP VIEW public.gl_active;
DROP VIEW public.stock_active;

-- Triggers that name these columns (UPDATE OF … / WHEN …) block a type
-- change: keep their exact live definitions, drop them, re-create them after.
-- (2026-12: employees_y_salary_history, payments_recompute_alloc_status.)
CREATE TEMP TABLE _p185_triggers ON COMMIT DROP AS
SELECT DISTINCT t.tgname AS name, cl.relname AS tbl, pg_get_triggerdef(t.oid) AS def, t.tgenabled AS enabled
  FROM pg_depend d
  JOIN pg_trigger t ON d.classid = 'pg_trigger'::regclass AND t.oid = d.objid
  JOIN pg_class cl ON cl.oid = d.refobjid
  JOIN pg_namespace n ON n.oid = cl.relnamespace
  JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
 WHERE n.nspname = 'public' AND cl.relkind = 'r' AND NOT t.tgisinternal
   AND a.atttypid = 'numeric'::regtype AND ((a.atttypmod - 4) & 65535) = 2
   AND ((a.atttypmod - 4) >> 16) IN (15, 18) AND cl.relname NOT LIKE 'subscription%';

DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT * FROM _p185_triggers LOOP
    EXECUTE format('DROP TRIGGER %I ON public.%I', t.name, t.tbl);
  END LOOP;
END $$;

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.table_name,
           string_agg(format('ALTER COLUMN %I TYPE numeric(%s,3)', c.column_name,
                             CASE WHEN c.table_name = 'companies' AND c.column_name = 'rounding_step' THEN 7
                                  ELSE c.numeric_precision + 3 END), ', ' ORDER BY c.column_name) AS alters
      FROM information_schema.columns c
      JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
     WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE' AND c.data_type = 'numeric'
       AND c.numeric_scale = 2
       AND (c.numeric_precision IN (15, 18)
            OR (c.table_name = 'companies' AND c.column_name = 'rounding_step'))
       AND c.table_name NOT IN ('subscription_payments', 'subscription_plans', 'subscriptions')
     GROUP BY c.table_name
  LOOP
    EXECUTE format('ALTER TABLE public.%I %s', t.table_name, t.alters);
  END LOOP;
END $$;

DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT * FROM _p185_triggers LOOP
    EXECUTE t.def;
    IF t.enabled = 'D' THEN EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER %I', t.tbl, t.name); END IF;
  END LOOP;
END $$;

DO $$
DECLARE v record;
BEGIN
  FOR v IN SELECT * FROM _p185_views LOOP
    EXECUTE format('CREATE VIEW public.%I WITH (security_invoker = true) AS %s', v.name, v.def);
    EXECUTE format('ALTER VIEW public.%I OWNER TO %I', v.name, v.owner);
    IF v.note IS NOT NULL THEN EXECUTE format('COMMENT ON VIEW public.%I IS %L', v.name, v.note); END IF;
    IF v.grants IS NOT NULL THEN EXECUTE v.grants; END IF;
  END LOOP;
END $$;

-- Check row: every value should be true.
SELECT
  NOT EXISTS (SELECT 1 FROM information_schema.columns c
                JOIN information_schema.tables tb USING (table_schema, table_name)
               WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE' AND c.data_type = 'numeric'
                 AND c.numeric_scale = 2 AND c.numeric_precision IN (15, 18)
                 AND c.table_name NOT LIKE 'subscription%') AS all_money_3dp,
  (SELECT numeric_scale FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'general_ledger' AND column_name = 'debit') = 3 AS gl_3dp,
  (SELECT reloptions FROM pg_class WHERE oid = 'public.gl_active'::regclass) @> ARRAY['security_invoker=true'] AS gl_active_invoker,
  (SELECT reloptions FROM pg_class WHERE oid = 'public.stock_active'::regclass) @> ARRAY['security_invoker=true'] AS stock_active_invoker,
  has_table_privilege('authenticated', 'public.gl_active', 'SELECT') AS gl_active_granted,
  has_table_privilege('authenticated', 'public.stock_active', 'SELECT') AS stock_active_granted,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'employees_y_salary_history') AS salary_trigger_back,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'payments_recompute_alloc_status') AS payments_trigger_back;

COMMIT;
