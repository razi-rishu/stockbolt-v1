-- ════════════════════════════════════════════════════════════════════════════
-- phase178 — payment settlement guards
--
-- A. update_payment_draft kept only the CASH part of each allocation when a
--    draft receipt was edited, so a post-sale discount (phase 12.23,
--    payment_allocations.discount_amount) was silently dropped, and a
--    discount-only row (a write-off) was refused. Now it:
--      • stores discount_amount (customer invoices only — vendor discounts
--        are not posted by confirm_vendor_payment, so they are refused);
--      • allows a row with no cash when it carries a discount;
--      • refuses a row whose cash + discount is more than the document still
--        owes (invoices and bills; notes unchanged).
--
-- B. apply_advance / apply_vendor_advance checked only the advance's own
--    remaining balance, never what the invoice / bill still owes. Only the
--    screen stopped an over-application. Now the database refuses it too.
--
-- "Still owes" is the app's own rule (supabaseAdapter listOpenForContact /
-- listOpenForSupplier): total − (cash + discount) − posted TDS (bills).
--
-- Each function is patched IN PLACE from its live definition (regex on known
-- text), so anything else the live function holds is kept, and SECURITY
-- DEFINER / search_path / owner (ledger_writer) stay as they are. Each patch
-- raises — changing nothing — if the expected text is not found exactly once.
-- No posting changes: nothing posts differently, no existing row changes.
-- SAFE TO RE-RUN: a function already carrying 'phase178' is skipped.
-- UNDO: redeploy the previous definitions (pg_get_functiondef backup).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.p178_sub(p_src text, p_re text, p_new text, p_what text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM regexp_matches(p_src, p_re, 'g');
  IF n <> 1 THEN
    RAISE EXCEPTION 'phase178: % — expected text found % times (want 1). Nothing changed.', p_what, n;
  END IF;
  RETURN regexp_replace(p_src, p_re, p_new);
END $$;

-- ── A. update_payment_draft ────────────────────────────────────────────────
DO $a$
DECLARE
  d text := pg_get_functiondef('public.update_payment_draft(uuid, jsonb, jsonb)'::regprocedure);
BEGIN
  IF d ~ 'phase178' THEN RAISE NOTICE 'phase178: update_payment_draft already patched'; RETURN; END IF;

  d := pg_temp.p178_sub(d,
    $re$(v_new_amount\s+NUMERIC\(15,2\);)$re$,
    E'\\1\n  v_discount     NUMERIC(15,2);  -- phase178\n  v_doc_open     NUMERIC(15,2);  -- phase178',
    'update_payment_draft DECLARE');

  d := pg_temp.p178_sub(d,
    $re$v_amount\s+:= \(v_alloc->>'amount_applied'\)::NUMERIC\(15,2\);\s+IF v_amount IS NULL OR v_amount <= 0 THEN\s+RAISE EXCEPTION\s+'update_payment_draft: allocation amount must be > 0 \(got %\)', v_amount\s+USING ERRCODE = 'P0001';\s+END IF;$re$,
    $new$v_amount   := COALESCE((v_alloc->>'amount_applied')::NUMERIC(15,2), 0);
      -- phase178 — keep the receipt's post-sale discount (phase 12.23); it was
      -- dropped here, so editing a draft receipt silently lost it.
      v_discount := COALESCE((v_alloc->>'discount_amount')::NUMERIC(15,2), 0);

      IF v_amount < 0 OR v_discount < 0 OR v_amount + v_discount <= 0 THEN
        RAISE EXCEPTION
          'update_payment_draft: allocation amount must be > 0 (got % + discount %)', v_amount, v_discount
          USING ERRCODE = 'P0001';
      END IF;
      IF v_discount > 0 AND v_doc_type <> 'invoice' THEN
        RAISE EXCEPTION
          'update_payment_draft: a discount can only be given on a customer invoice (got %)', v_doc_type
          USING ERRCODE = 'P0001';
      END IF;$new$,
    'update_payment_draft amount check');

  d := pg_temp.p178_sub(d,
    $re$INSERT INTO public\.payment_allocations\s+\(company_id, payment_id, doc_type, doc_id, amount_applied\)\s+VALUES\s+\(v_company_id, p_payment_id, v_doc_type, v_doc_id, v_amount\);$re$,
    $new$-- phase178 — never settle more than the document still owes (the
      -- app's rule: total − (cash + discount) − posted TDS on bills). This
      -- payment's own rows were deleted above, so they are not counted.
      v_doc_open := NULL;
      IF v_doc_type = 'invoice' THEN
        SELECT i.total_amount
               - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                             FROM public.payment_allocations pa
                            WHERE pa.doc_type = 'invoice' AND pa.doc_id = i.id), 0)
          INTO v_doc_open
          FROM public.invoices i WHERE i.id = v_doc_id;
      ELSIF v_doc_type = 'vendor_bill' THEN
        SELECT b.total_amount
               - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                             FROM public.payment_allocations pa
                            WHERE pa.doc_type = 'vendor_bill' AND pa.doc_id = b.id), 0)
               - COALESCE((SELECT SUM(t.amount) FROM public.tds_deductions t
                            WHERE t.vendor_bill_id = b.id AND t.status = 'posted'), 0)
          INTO v_doc_open
          FROM public.vendor_bills b WHERE b.id = v_doc_id;
      END IF;
      IF v_doc_open IS NOT NULL AND v_amount + v_discount > v_doc_open + 0.005 THEN
        RAISE EXCEPTION
          'update_payment_draft: % + discount % is more than the % still owed on this document',
          v_amount, v_discount, round(v_doc_open, 2)
          USING ERRCODE = 'P0001';
      END IF;

      INSERT INTO public.payment_allocations
        (company_id, payment_id, doc_type, doc_id, amount_applied, discount_amount)
      VALUES
        (v_company_id, p_payment_id, v_doc_type, v_doc_id, v_amount, v_discount);$new$,
    'update_payment_draft insert');

  EXECUTE d;
END
$a$;

-- ── B1. apply_advance — not more than the invoice still owes ──────────────
DO $b1$
DECLARE
  d text := pg_get_functiondef('public.apply_advance(uuid, uuid, numeric)'::regprocedure);
BEGIN
  IF d ~ 'phase178' THEN RAISE NOTICE 'phase178: apply_advance already patched'; RETURN; END IF;

  d := pg_temp.p178_sub(d,
    $re$(RAISE EXCEPTION 'apply_advance: amount must be positive, got %', p_amount;\s+END IF;)$re$,
    $new$\1

  -- phase178 — the advance's balance was the only cap; the invoice's own
  -- open amount (total − cash − discount) was checked by the screen only.
  IF p_amount > v_inv.total_amount
       - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                     FROM public.payment_allocations pa
                    WHERE pa.doc_type = 'invoice' AND pa.doc_id = p_invoice_id), 0) + 0.005 THEN
    RAISE EXCEPTION 'apply_advance: amount % is more than invoice % still owes',
      p_amount, v_inv.invoice_number;
  END IF;$new$,
    'apply_advance positive check');

  EXECUTE d;
END
$b1$;

-- ── B2. apply_vendor_advance — not more than the bill still owes ──────────
DO $b2$
DECLARE
  d text := pg_get_functiondef('public.apply_vendor_advance(uuid, uuid, numeric)'::regprocedure);
BEGIN
  IF d ~ 'phase178' THEN RAISE NOTICE 'phase178: apply_vendor_advance already patched'; RETURN; END IF;

  d := pg_temp.p178_sub(d,
    $re$(RAISE EXCEPTION 'apply_vendor_advance: amount must be positive';\s+END IF;)$re$,
    $new$\1

  -- phase178 — also cap at what the bill still owes (total − cash −
  -- discount − posted TDS), not only at the advance's balance.
  IF p_amount > v_bill.total_amount
       - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                     FROM public.payment_allocations pa
                    WHERE pa.doc_type = 'vendor_bill' AND pa.doc_id = p_bill_id), 0)
       - COALESCE((SELECT SUM(t.amount) FROM public.tds_deductions t
                    WHERE t.vendor_bill_id = p_bill_id AND t.status = 'posted'), 0) + 0.005 THEN
    RAISE EXCEPTION 'apply_vendor_advance: amount % is more than bill % still owes',
      p_amount, v_bill.bill_number;
  END IF;$new$,
    'apply_vendor_advance positive check');

  EXECUTE d;
END
$b2$;

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('update_payment_draft', 'apply_advance', 'apply_vendor_advance')
     AND pg_get_functiondef(oid) ~ 'phase178')                                   AS patched,        -- expect 3
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('update_payment_draft', 'apply_advance', 'apply_vendor_advance')) AS still_definer, -- expect true
  (SELECT string_agg(proname || '=' || pg_get_userbyid(proowner), ', ' ORDER BY proname)
     FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('update_payment_draft', 'apply_advance', 'apply_vendor_advance'))  AS owners;      -- expect apply_*=ledger_writer, update_payment_draft=postgres

COMMIT;
