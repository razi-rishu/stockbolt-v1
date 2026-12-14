-- ============================================================================
-- phase207 — a goods receipt is billed once; a supplier's bill number is used
-- once (audit PUR-02, PUR-05)
-- ============================================================================
--
-- WHY
--   PUR-02  The same goods receipt could be billed twice. confirm_vendor_bill
--           clears the WHOLE receipt from GRN Accrual (2150) for a linked bill,
--           so a second bill cleared it again and drove 2150 negative.
--   PUR-05  The same supplier bill number was accepted twice for one
--           supplier; the screen only warned. A bill entered twice is paid
--           twice. (Decided by Rashid 2026-12-14: block it.)
--
-- WHAT
--   One trigger on vendor_bills, for every role, checked only when a bill is
--   created, when its goods receipt / supplier / supplier bill number changes,
--   or when a void bill is brought back. Void bills never count. Blank numbers
--   are ignored; numbers compare without case and outer spaces.
--   Duplicates saved before this phase stay as they are and can still be
--   edited, reopened and voided; only a NEW duplicate is refused.
--   A transaction lock per receipt / number stops two saves racing.
--   No unique index: existing duplicates would make it fail to build.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   DROP TRIGGER IF EXISTS vendor_bill_duplicates ON public.vendor_bills;
--   DROP FUNCTION IF EXISTS public.tg_vendor_bill_duplicates();
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.tg_vendor_bill_duplicates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_back   boolean := TG_OP = 'UPDATE' AND OLD.status = 'void';
  v_no     text    := lower(btrim(COALESCE(NEW.supplier_bill_number, '')));
  v_other  text;
  v_grn    text;
BEGIN
  IF NEW.status = 'void' THEN
    RETURN NEW;
  END IF;

  -- One bill per goods receipt.
  IF NEW.linked_grn_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR v_back OR NEW.linked_grn_id IS DISTINCT FROM OLD.linked_grn_id) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('vendor_bill_grn:' || NEW.linked_grn_id::text, 0));
    SELECT b.bill_number INTO v_other
      FROM public.vendor_bills b
     WHERE b.company_id = NEW.company_id
       AND b.linked_grn_id = NEW.linked_grn_id
       AND b.status <> 'void'
       AND b.id <> NEW.id
     LIMIT 1;
    IF v_other IS NOT NULL THEN
      SELECT grn_number INTO v_grn FROM public.goods_receipts WHERE id = NEW.linked_grn_id;
      RAISE EXCEPTION 'bill_dup: goods receipt % is already billed on %.', COALESCE(v_grn, '?'), v_other
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- One supplier bill number per supplier.
  IF v_no <> '' AND NEW.supplier_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR v_back
          OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
          OR v_no IS DISTINCT FROM lower(btrim(COALESCE(OLD.supplier_bill_number, '')))) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'vendor_bill_no:' || NEW.company_id::text || ':' || NEW.supplier_id::text || ':' || v_no, 0));
    SELECT b.bill_number INTO v_other
      FROM public.vendor_bills b
     WHERE b.company_id = NEW.company_id
       AND b.supplier_id = NEW.supplier_id
       AND lower(btrim(COALESCE(b.supplier_bill_number, ''))) = v_no
       AND b.status <> 'void'
       AND b.id <> NEW.id
     LIMIT 1;
    IF v_other IS NOT NULL THEN
      RAISE EXCEPTION 'bill_dup: supplier bill number % is already used on % for this supplier.',
        btrim(NEW.supplier_bill_number), v_other USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_vendor_bill_duplicates() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS vendor_bill_duplicates ON public.vendor_bills;
CREATE TRIGGER vendor_bill_duplicates
  BEFORE INSERT OR UPDATE OF linked_grn_id, supplier_id, supplier_bill_number, status ON public.vendor_bills
  FOR EACH ROW EXECUTE FUNCTION public.tg_vendor_bill_duplicates();

COMMIT;

-- CHECK (expect 1 | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'vendor_bill_duplicates'),
--          has_function_privilege('authenticated', 'public.tg_vendor_bill_duplicates()', 'EXECUTE');
