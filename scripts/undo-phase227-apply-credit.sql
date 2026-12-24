-- Undo phase227 (apply credit to many documents).
-- Removes the phase227 lines from the four apply functions (supplier credit
-- goes back to posting at the bill's date) and drops the three new functions.
-- Rows already written are left as they are: they are ordinary applications.
-- Run in the Supabase SQL Editor only if phase227 has to be taken back.
BEGIN;

DO $u$
DECLARE
  f text;
  d text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.apply_vendor_advance(uuid, uuid, numeric)',
                           'public.apply_vendor_advance__dp3(uuid, uuid, numeric)',
                           'public.apply_advance(uuid, uuid, numeric)',
                           'public.apply_advance__dp3(uuid, uuid, numeric)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    CONTINUE WHEN d !~ 'phase227';
    -- the inserted block runs from its comment to the advisory-lock line
    d := regexp_replace(d, '\n\n  -- phase227 — .*?pg_advisory_xact_lock\([^;]*\);', '', 's');
    IF f LIKE 'public.apply_vendor_advance%' THEN
      d := regexp_replace(d, 'CURRENT_DATE,', 'v_bill.date,', 'g');
    END IF;
    IF d ~ 'phase227' THEN
      RAISE EXCEPTION 'undo phase227: could not remove the block from %', f;
    END IF;
    EXECUTE d;
  END LOOP;
END
$u$;

DROP FUNCTION IF EXISTS public.apply_vendor_credits(uuid, jsonb, uuid[]);
DROP FUNCTION IF EXISTS public.apply_customer_credits(uuid, jsonb, uuid[]);
DROP FUNCTION IF EXISTS public._apply_credits(text, uuid, jsonb, uuid[]);

COMMIT;
