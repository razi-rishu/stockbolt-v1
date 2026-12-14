-- ============================================================================
-- phase208 — a document's total must equal its lines when it is confirmed
-- (audit SAL-02)
-- ============================================================================
--
-- WHY
--   The header total of a draft is written by the client. confirm_invoice and
--   the other confirm functions post the header figures, and nothing checked
--   them against the lines: an invoice with lines worth 105 could be posted
--   for 1 (audit INV-B500). save_invoice_edit (phase159) already refuses this
--   on edits; first confirmation did not.
--
-- WHAT
--   On invoices, vendor_bills, credit_notes and debit_notes, when a draft
--   becomes confirmed: total_amount must equal SUM(line_total) + round_off
--   within 0.05 (the phase159 tolerance). Opening-balance documents have no
--   lines and are skipped. Every role, posting functions included.
--   The formula matches every confirmed note on staging and every confirmed
--   invoice / bill except opening balances and the audit's deliberate
--   mismatches. Nothing already confirmed is re-checked or changed.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   DROP TRIGGER IF EXISTS total_matches_lines ON public.invoices;
--   DROP TRIGGER IF EXISTS total_matches_lines ON public.vendor_bills;
--   DROP TRIGGER IF EXISTS total_matches_lines ON public.credit_notes;
--   DROP TRIGGER IF EXISTS total_matches_lines ON public.debit_notes;
--   DROP FUNCTION IF EXISTS public.tg_total_matches_lines();
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.tg_total_matches_lines()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- TG_ARGV: line table, its parent column, the header's number column
  v_lines numeric;
  v_want  numeric;
  v_row   jsonb := to_jsonb(NEW);
BEGIN
  IF NOT (OLD.status = 'draft' AND NEW.status = 'confirmed') THEN
    RETURN NEW;
  END IF;
  IF COALESCE((v_row ->> 'is_opening')::boolean, false) THEN
    RETURN NEW;
  END IF;
  EXECUTE format('SELECT COALESCE(SUM(line_total), 0) FROM public.%I WHERE %I = $1', TG_ARGV[0], TG_ARGV[1])
    INTO v_lines USING NEW.id;
  v_want := v_lines + COALESCE((v_row ->> 'round_off_amount')::numeric, 0);
  IF abs(v_want - NEW.total_amount) > 0.05 THEN
    RAISE EXCEPTION 'total_lines: the total of % (%) does not match its lines (%). Open it and save it again.',
      v_row ->> TG_ARGV[2], trim_scale(NEW.total_amount), trim_scale(v_want) USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_total_matches_lines() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS total_matches_lines ON public.invoices;
CREATE TRIGGER total_matches_lines BEFORE UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_total_matches_lines('invoice_items', 'invoice_id', 'invoice_number');
DROP TRIGGER IF EXISTS total_matches_lines ON public.vendor_bills;
CREATE TRIGGER total_matches_lines BEFORE UPDATE OF status ON public.vendor_bills
  FOR EACH ROW EXECUTE FUNCTION public.tg_total_matches_lines('vendor_bill_items', 'bill_id', 'bill_number');
DROP TRIGGER IF EXISTS total_matches_lines ON public.credit_notes;
CREATE TRIGGER total_matches_lines BEFORE UPDATE OF status ON public.credit_notes
  FOR EACH ROW EXECUTE FUNCTION public.tg_total_matches_lines('credit_note_items', 'credit_note_id', 'credit_note_number');
DROP TRIGGER IF EXISTS total_matches_lines ON public.debit_notes;
CREATE TRIGGER total_matches_lines BEFORE UPDATE OF status ON public.debit_notes
  FOR EACH ROW EXECUTE FUNCTION public.tg_total_matches_lines('debit_note_items', 'debit_note_id', 'debit_note_number');

COMMIT;

-- CHECK (expect 4 | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'total_matches_lines'),
--          has_function_privilege('authenticated', 'public.tg_total_matches_lines()', 'EXECUTE');
