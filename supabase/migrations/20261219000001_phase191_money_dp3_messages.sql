-- phase191 — country queue item 1, stage C4: payroll error messages show
-- money in the company's decimals (3 for KWD/BHD/OMR, else 2).
--
-- settle_gratuity (6 messages) and settle_exit (1) format amounts with
-- to_char(x, 'FM999999999990.00'), so a dinar company would read
-- "owed 1234.57" for 1,234.567. Each format becomes
--   CASE public._money_dp() WHEN 3 THEN 'FM999999999990.000' ELSE 'FM999999999990.00' END
-- (_money_dp() with no argument = the signed-in user's company; both
-- functions are only called by signed-in users).
--
-- Messages only: no amount, rounding or posting changes. 2-decimal companies
-- get exactly the old text.
--
-- Edited in place by exact text with expected counts through
-- public._dp3_patch (phase188): it raises if the live function differs and
-- skips an edit that is already done, so this file is safe to run twice.
-- Needs phase188 (it defines _dp3_patch). Neither function has a __dp3 twin.
--
-- Undo: run phase191 with the two texts swapped (messages only).

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public._dp3_patch(regprocedure,text,text,integer)') IS NULL THEN
    RAISE EXCEPTION 'phase191 needs phase188 (_dp3_patch) first';
  END IF;
END $$;

SELECT public._dp3_patch(
  'public.settle_gratuity(uuid,numeric,uuid,date,boolean,boolean,text,text,boolean,numeric,date,uuid)',
  '''FM999999999990.00'')',
  'CASE public._money_dp() WHEN 3 THEN ''FM999999999990.000'' ELSE ''FM999999999990.00'' END)',
  6);

SELECT public._dp3_patch(
  'public.settle_exit(uuid,uuid,date,numeric,numeric,numeric,text,boolean,boolean)',
  '''FM999999999990.00'')',
  'CASE public._money_dp() WHEN 3 THEN ''FM999999999990.000'' ELSE ''FM999999999990.00'' END)',
  1);

-- Check row: both patched, no plain 2-decimal money format left in them,
-- still SECURITY DEFINER with a fixed search_path, owners unchanged.
SELECT
  (SELECT count(*) FROM pg_proc p WHERE p.proname IN ('settle_gratuity', 'settle_exit')
     AND pg_get_functiondef(p.oid) LIKE '%_money_dp() WHEN 3 THEN ''FM999999999990.000''%') = 2      AS both_patched,
  (SELECT count(*) FROM pg_proc p WHERE p.proname IN ('settle_gratuity', 'settle_exit')
     AND pg_get_functiondef(p.oid) ~ '''FM999999999990\.00''\)') = 0                                     AS none_left,
  (SELECT bool_and(p.prosecdef AND p.proconfig::text LIKE '%search_path%')
     FROM pg_proc p WHERE p.proname IN ('settle_gratuity', 'settle_exit'))                               AS definer_kept,
  (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'settle_gratuity') = 'ledger_writer'    AS gratuity_owner_kept;

COMMIT;
