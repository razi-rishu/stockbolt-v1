-- ============================================================================
-- phase210 — opening balances respect the period lock (audit ACC-02)
-- ============================================================================
--
-- WHY
--   post_journal_entry refuses a date on or before the company's
--   period_lock_date, but the opening-balance functions write their journals
--   themselves and never looked: post_opening_balance, post_gl_opening_balance,
--   post_bank_opening_balance, post_opening_stock, edit_opening_balance and
--   their voids could all change a locked (even year-end-closed) period.
--
-- WHAT
--   A BEFORE INSERT trigger on journal_entries: an entry whose source_type is
--   opening_balance, opening_gl or opening_bank (every journal those functions
--   write, opening stock included) is refused when its date is on or before
--   the company's period_lock_date. To add or change an opening in a locked
--   period, move the lock back first — the same as every other document.
--   Every role. No row changes; nothing already posted is touched.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   DROP TRIGGER IF EXISTS opening_period_lock ON public.journal_entries;
--   DROP FUNCTION IF EXISTS public.tg_opening_period_lock();
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.tg_opening_period_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lock date;
BEGIN
  SELECT period_lock_date INTO v_lock FROM public.companies WHERE id = NEW.company_id;
  IF v_lock IS NOT NULL AND NEW.date <= v_lock THEN
    RAISE EXCEPTION 'period_lock: % is in a locked period (locked up to %). Move the lock date back first.',
      NEW.date, v_lock USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_opening_period_lock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS opening_period_lock ON public.journal_entries;
CREATE TRIGGER opening_period_lock
  BEFORE INSERT ON public.journal_entries
  FOR EACH ROW
  WHEN (NEW.source_type IN ('opening_balance', 'opening_gl', 'opening_bank'))
  EXECUTE FUNCTION public.tg_opening_period_lock();

COMMIT;

-- CHECK (expect 1 | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'opening_period_lock'),
--          has_function_privilege('authenticated', 'public.tg_opening_period_lock()', 'EXECUTE');
