-- ============================================================================
-- phase211 — two people editing one draft: the later save is told
-- (audit GEN-01)
-- ============================================================================
--
-- WHY
--   Two users open the same draft invoice; both save. The second save quietly
--   overwrote the first one's lines and amounts, and nobody knew.
--
-- WHAT
--   The editors now send back the updated_at they loaded. A trigger that fires
--   before the one that stamps updated_at refuses the save when that value is
--   OLDER than the row's current updated_at — someone saved in between.
--   A save that sends no updated_at (older apps, other screens, every posting
--   function) keeps the row's value and is never refused. Functions that set
--   updated_at = NOW() are later than the stored value, so they pass too.
--   App users only. No row changes.
--   Tables: the drafts edited on a screen — invoices, vendor_bills,
--   credit_notes, debit_notes, goods_receipts, stock_transfers,
--   inventory_adjustments, bank_transfers, sales_quotes, purchase_orders.
--   (Receipts / payments save through update_payment_draft: a later step.)
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   DO $$ DECLARE r record; BEGIN
--     FOR r IN SELECT tgrelid::regclass t FROM pg_trigger WHERE tgname = 'aaa_edit_conflict' LOOP
--       EXECUTE format('DROP TRIGGER aaa_edit_conflict ON %s', r.t);
--     END LOOP; END $$;
--   DROP FUNCTION IF EXISTS public.tg_edit_conflict();
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.tg_edit_conflict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'edit_conflict: someone else saved this document after you opened it. Reload it to see their changes, then make yours again.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_edit_conflict() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoices', 'vendor_bills', 'credit_notes', 'debit_notes', 'goods_receipts',
                           'stock_transfers', 'inventory_adjustments', 'bank_transfers',
                           'sales_quotes', 'purchase_orders']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'phase211: table % not found, skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS aaa_edit_conflict ON public.%I', t);
    -- "aaa_" so it fires before <table>_set_updated_at stamps NOW().
    EXECUTE format('CREATE TRIGGER aaa_edit_conflict BEFORE UPDATE ON public.%I
                      FOR EACH ROW EXECUTE FUNCTION public.tg_edit_conflict()', t);
  END LOOP;
END $$;

COMMIT;

-- CHECK (expect 10 | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'aaa_edit_conflict'),
--          has_function_privilege('authenticated', 'public.tg_edit_conflict()', 'EXECUTE');
