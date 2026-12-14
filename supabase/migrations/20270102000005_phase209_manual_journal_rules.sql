-- ============================================================================
-- phase209 — manual journal rules (audit ACC-01)
-- ============================================================================
--
-- WHY
--   post_journal_entry is both the engine every posting function uses AND
--   what the Journal entry screen calls. Called straight through the API it
--   accepted:
--     * lines on the customer / supplier control accounts (1200, 2100, 2400,
--       1400) with no customer or supplier — the control account moves while
--       nobody's balance does (health check B3 then fails);
--     * lines on Inventory 1300 — the account moves while no stock moves
--       (health check E1 then fails);
--     * any source_type, so a hand-made entry could pose as 'sales_invoice';
--     * an entry with no lines at all.
--
-- WHAT (decided by Rashid 2026-12-14: 1300 refused, use a stock adjustment)
--   _manual_journal_rules(p_data), run first in post_journal_entry and its
--   3-decimal twin (patched from the LIVE definitions):
--     * called directly (no other function on the call stack): source_type
--       must be 'manual' (or empty, which already means manual);
--     * a manual journal: at least two lines and a non-zero amount; lines on
--       1200 / 2100 / 2400 / 1400 need a contact of the same company; no line
--       on 1300.
--   Postings made by the other functions (credit-note write-off, payroll,
--   depreciation, refunds, TDS, ...) never pass source_type 'manual' and are
--   untouched. The app's Journal entry screen already sends 'manual' only.
--   No row changes. Doc 3 unchanged (these are input rules, not postings).
--
-- SAFE TO RE-RUN. Stops if a function body is not shaped as expected.
--
-- ROLLBACK
--   Remove the line "PERFORM public._manual_journal_rules(p_data); -- phase209"
--   from post_journal_entry and post_journal_entry__dp3 (CREATE OR REPLACE from
--   pg_get_functiondef without it), then
--   DROP FUNCTION IF EXISTS public._manual_journal_rules(jsonb);
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public._manual_journal_rules(p_data jsonb)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx     text;
  v_outer   int;
  v_src     text := COALESCE(NULLIF(btrim(p_data ->> 'source_type'), ''), 'manual');
  v_company uuid;
  v_line    jsonb;
  v_code    text;
  v_contact uuid;
  v_lines   int := 0;
  v_amount  numeric := 0;
BEGIN
  -- Who called? Count the function frames that are neither this helper nor
  -- post_journal_entry / its twin. None = the API called it directly.
  GET DIAGNOSTICS v_ctx = PG_CONTEXT;
  SELECT count(*) INTO v_outer
    FROM regexp_split_to_table(v_ctx, E'\n') AS l
   WHERE l ~ '^(PL/pgSQL|SQL) function '
     AND l !~ '^PL/pgSQL function (public\.)?(_manual_journal_rules|post_journal_entry|post_journal_entry__dp3)\(';

  IF v_outer = 0 AND v_src <> 'manual' THEN
    RAISE EXCEPTION 'journal: only manual journals can be posted here; % entries are made by their own documents.', v_src
      USING ERRCODE = 'P0001';
  END IF;

  IF v_src <> 'manual' THEN
    RETURN;
  END IF;

  SELECT company_id INTO v_company FROM public.profiles WHERE id = auth.uid();

  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_data -> 'lines', '[]'::jsonb)) LOOP
    v_lines  := v_lines + 1;
    v_amount := v_amount + COALESCE((v_line ->> 'debit')::numeric, 0);
    v_code   := btrim(v_line ->> 'account_code');
    IF v_code = '1300' THEN
      RAISE EXCEPTION 'journal: Inventory (1300) moves with stock. Use a stock adjustment instead of a journal.'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_code IN ('1200', '2100', '2400', '1400') THEN
      v_contact := NULLIF(v_line ->> 'contact_id', '')::uuid;
      IF v_contact IS NULL THEN
        RAISE EXCEPTION 'journal: a line on account % needs a customer or supplier.', v_code
          USING ERRCODE = 'P0001';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.contacts WHERE id = v_contact AND company_id = v_company) THEN
        RAISE EXCEPTION 'journal: the customer or supplier on account % was not found.', v_code
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;

  IF v_lines < 2 OR v_amount <= 0 THEN
    RAISE EXCEPTION 'journal: a journal needs at least two lines and an amount.' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._manual_journal_rules(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._manual_journal_rules(jsonb) TO ledger_writer;

DO $$
DECLARE
  r     record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('post_journal_entry', 'post_journal_entry__dp3')
       AND pg_get_function_identity_arguments(p.oid) = 'p_data jsonb'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    CONTINUE WHEN position('_manual_journal_rules' IN v_def) > 0;   -- already done
    IF v_def !~ E'\\r?\\nBEGIN\\r?\\n' THEN
      RAISE EXCEPTION 'phase209: % has no body start line — not patched', r.proname;
    END IF;
    -- First BEGIN line = the start of the body (the DECLARE block has none).
    v_new := regexp_replace(v_def, E'(\\r?\\nBEGIN\\r?\\n)',
      E'\\1  PERFORM public._manual_journal_rules(p_data); -- phase209\n');
    EXECUTE v_new;
  END LOOP;
END $$;

COMMIT;

-- CHECK (expect 2 | f):
--   SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
--             AND proname IN ('post_journal_entry','post_journal_entry__dp3')
--             AND prosrc LIKE '%_manual_journal_rules%'),
--          has_function_privilege('authenticated', 'public._manual_journal_rules(jsonb)', 'EXECUTE');
