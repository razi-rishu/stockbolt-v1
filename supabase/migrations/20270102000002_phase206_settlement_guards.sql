-- ============================================================================
-- phase206 — a payment can't settle more than is owed; a paid document can't
-- be voided, deleted or lowered below what was paid (audit PAY-01, PAY-02)
-- ============================================================================
--
-- WHY
--   PAY-01  The server let a payment be applied to an invoice for more than
--           was due, and more than once. Seven posting functions also worked
--           out "still owed" from amount_applied only, ignoring early-payment
--           discounts (phase177 follow-up), so they could over-settle too.
--   PAY-02  Voiding an invoice that had a confirmed receipt left the receipt
--           applied to a void invoice: the customer's money pointed nowhere.
--
-- WHAT (decided by Rashid 2026-12-14: refuse, don't convert to credit)
--   _doc_settled(type, id)   — what is already settled on a document, with
--                              the same arithmetic as the B1/B2 health checks
--                              and the app's "outstanding": allocations
--                              (amount + discount), posted TDS on bills,
--                              refunds of credit / debit notes.
--   payment_allocations_ceiling — DEFERRED constraint trigger: at commit, no
--                              document may be settled above its total, an
--                              allocation must point at a document of the
--                              same company, and never at a void one.
--                              Checked at commit so a draft's delete-and-
--                              reinsert of its lines is judged on the result.
--   settled_doc_guard        — on invoices, vendor_bills, credit_notes,
--                              debit_notes: refuses Void or Delete while
--                              anything is settled on the document, and a
--                              total lower than what is already settled.
--                              Message names the payments to void or reopen.
--   Applies to every role, posting functions included (that is the point).
--   Company reset / delete (postgres, service_role) may still delete.
--   No existing row changes. Documents already over-settled stay as they
--   are; they only refuse further over-settling. No posting rule changes.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   DROP TRIGGER IF EXISTS payment_allocations_ceiling ON public.payment_allocations;
--   DROP TRIGGER IF EXISTS settled_doc_guard ON public.invoices;
--   DROP TRIGGER IF EXISTS settled_doc_guard ON public.vendor_bills;
--   DROP TRIGGER IF EXISTS settled_doc_guard ON public.credit_notes;
--   DROP TRIGGER IF EXISTS settled_doc_guard ON public.debit_notes;
--   DROP FUNCTION IF EXISTS public.tg_payment_allocations_ceiling();
--   DROP FUNCTION IF EXISTS public.tg_settled_doc_guard();
--   DROP FUNCTION IF EXISTS public._doc_settled(text, uuid);
--   DROP FUNCTION IF EXISTS public._doc_settled_by(text, uuid);
-- ============================================================================

BEGIN;

-- What is already settled on one document. Same rules as the B1/B2 health checks
-- B1/B2 and invoices.listOpenForContact in the app.
CREATE OR REPLACE FUNCTION public._doc_settled(p_doc_type text, p_doc_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                     FROM public.payment_allocations pa
                    WHERE pa.doc_type = p_doc_type AND pa.doc_id = p_doc_id), 0)
       + CASE WHEN p_doc_type = 'vendor_bill' THEN
           COALESCE((SELECT SUM(d.amount) FROM public.tds_deductions d
                      WHERE d.vendor_bill_id = p_doc_id AND d.status = 'posted'), 0)
         ELSE 0 END
       + CASE WHEN p_doc_type IN ('credit_note', 'debit_note') THEN
           COALESCE((SELECT SUM(p.amount) FROM public.payments p
                      WHERE p.source_doc_type = p_doc_type AND p.source_doc_id = p_doc_id
                        AND p.status = 'confirmed'), 0)
         ELSE 0 END;
$$;

-- The payments / refunds / TDS that settle it, for the message.
CREATE OR REPLACE FUNCTION public._doc_settled_by(p_doc_type text, p_doc_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(concat_ws(', ',
    (SELECT string_agg(DISTINCT p.payment_number, ', ')
       FROM public.payment_allocations pa JOIN public.payments p ON p.id = pa.payment_id
      WHERE pa.doc_type = p_doc_type AND pa.doc_id = p_doc_id),
    (SELECT string_agg(DISTINCT p.payment_number, ', ')
       FROM public.payments p
      WHERE p_doc_type IN ('credit_note', 'debit_note')
        AND p.source_doc_type = p_doc_type AND p.source_doc_id = p_doc_id AND p.status = 'confirmed'),
    (SELECT CASE WHEN count(*) > 0 THEN 'TDS' END
       FROM public.tds_deductions d
      WHERE p_doc_type = 'vendor_bill' AND d.vendor_bill_id = p_doc_id AND d.status = 'posted')
  ), '');
$$;

REVOKE ALL ON FUNCTION public._doc_settled(text, uuid)    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._doc_settled_by(text, uuid) FROM PUBLIC, anon, authenticated;

-- ── Allocation ceiling ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tg_payment_allocations_ceiling()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total   numeric;
  v_status  text;
  v_company uuid;
  v_number  text;
  v_settled numeric;
BEGIN
  IF NEW.doc_type = 'invoice' THEN
    SELECT total_amount, status, company_id, invoice_number
      INTO v_total, v_status, v_company, v_number FROM public.invoices WHERE id = NEW.doc_id;
  ELSIF NEW.doc_type = 'vendor_bill' THEN
    SELECT total_amount, status, company_id, bill_number
      INTO v_total, v_status, v_company, v_number FROM public.vendor_bills WHERE id = NEW.doc_id;
  ELSIF NEW.doc_type = 'credit_note' THEN
    SELECT total_amount, status, company_id, credit_note_number
      INTO v_total, v_status, v_company, v_number FROM public.credit_notes WHERE id = NEW.doc_id;
  ELSIF NEW.doc_type = 'debit_note' THEN
    SELECT total_amount, status, company_id, debit_note_number
      INTO v_total, v_status, v_company, v_number FROM public.debit_notes WHERE id = NEW.doc_id;
  ELSE
    RETURN NULL;   -- other kinds are not settled documents
  END IF;

  -- Deferred: the line may have been removed again later in the same
  -- transaction (a draft re-saving its lines). Judge what is there now.
  IF NOT EXISTS (SELECT 1 FROM public.payment_allocations WHERE id = NEW.id) THEN
    RETURN NULL;
  END IF;

  IF v_company IS NULL OR v_company <> NEW.company_id THEN
    RAISE EXCEPTION 'settle: the document this payment is applied to was not found.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_status = 'void' THEN
    RAISE EXCEPTION 'settle: % is void; a payment can''t be applied to it.', v_number
      USING ERRCODE = 'P0001';
  END IF;

  v_settled := public._doc_settled(NEW.doc_type, NEW.doc_id);
  IF v_settled > v_total + 0.005 THEN
    RAISE EXCEPTION 'settle: % is for %, but % would be settled on it. Lower the amount applied.',
      v_number, trim_scale(v_total), trim_scale(v_settled) USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_payment_allocations_ceiling() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS payment_allocations_ceiling ON public.payment_allocations;
CREATE CONSTRAINT TRIGGER payment_allocations_ceiling
  AFTER INSERT OR UPDATE ON public.payment_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.tg_payment_allocations_ceiling();

-- ── A paid document can't be voided, deleted or lowered ─────────────────────
CREATE OR REPLACE FUNCTION public.tg_settled_doc_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type    text := TG_ARGV[0];
  v_number  text;
  v_settled numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Company reset and company delete remove everything at once.
    IF session_user IN ('postgres', 'supabase_admin') OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
      RETURN OLD;
    END IF;
    v_settled := public._doc_settled(v_type, OLD.id);
    IF v_settled > 0.005 THEN
      v_number := to_jsonb(OLD) ->> (TG_ARGV[1]);
      RAISE EXCEPTION 'settle: % has % applied to it. Void or reopen those first.',
        v_number, public._doc_settled_by(v_type, OLD.id) USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE
  IF NEW.status = 'void' AND OLD.status IS DISTINCT FROM 'void' THEN
    v_settled := public._doc_settled(v_type, NEW.id);
    IF v_settled > 0.005 THEN
      v_number := to_jsonb(NEW) ->> (TG_ARGV[1]);
      RAISE EXCEPTION 'settle: % has % applied to it. Void or reopen those first.',
        v_number, public._doc_settled_by(v_type, NEW.id) USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.total_amount < OLD.total_amount THEN
    v_settled := public._doc_settled(v_type, NEW.id);
    IF NEW.total_amount < v_settled - 0.005 THEN
      v_number := to_jsonb(NEW) ->> (TG_ARGV[1]);
      RAISE EXCEPTION 'settle: % can''t be lower than the % already settled on it (%).',
        v_number, trim_scale(v_settled), public._doc_settled_by(v_type, NEW.id) USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_settled_doc_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS settled_doc_guard ON public.invoices;
CREATE TRIGGER settled_doc_guard BEFORE UPDATE OF status, total_amount OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_settled_doc_guard('invoice', 'invoice_number');
DROP TRIGGER IF EXISTS settled_doc_guard ON public.vendor_bills;
CREATE TRIGGER settled_doc_guard BEFORE UPDATE OF status, total_amount OR DELETE ON public.vendor_bills
  FOR EACH ROW EXECUTE FUNCTION public.tg_settled_doc_guard('vendor_bill', 'bill_number');
DROP TRIGGER IF EXISTS settled_doc_guard ON public.credit_notes;
CREATE TRIGGER settled_doc_guard BEFORE UPDATE OF status, total_amount OR DELETE ON public.credit_notes
  FOR EACH ROW EXECUTE FUNCTION public.tg_settled_doc_guard('credit_note', 'credit_note_number');
DROP TRIGGER IF EXISTS settled_doc_guard ON public.debit_notes;
CREATE TRIGGER settled_doc_guard BEFORE UPDATE OF status, total_amount OR DELETE ON public.debit_notes
  FOR EACH ROW EXECUTE FUNCTION public.tg_settled_doc_guard('debit_note', 'debit_note_number');

COMMIT;

-- CHECK (expect 1 | 4 | f | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'payment_allocations_ceiling'),
--          (SELECT count(*) FROM pg_trigger WHERE tgname = 'settled_doc_guard'),
--          has_function_privilege('authenticated', 'public._doc_settled(text, uuid)', 'EXECUTE'),
--          has_function_privilege('authenticated', 'public.tg_settled_doc_guard()', 'EXECUTE');
