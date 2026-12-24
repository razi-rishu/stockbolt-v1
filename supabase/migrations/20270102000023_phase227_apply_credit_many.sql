-- ════════════════════════════════════════════════════════════════════════════
-- phase227 — Apply credit: many bills/invoices in one step, safely
--
-- WHY
--   "Apply credit" opened ONE payment (the newest with money left) and applied
--   it to ONE document. A supplier holding 2,261.50 across several advances
--   showed only 163.50. Customers had the same problem.
--   Supplier credit also posted at the BILL's date with no period-lock check,
--   so applying an advance to an old bill wrote into a closed month.
--   And nothing serialised two applications of the same contact's credit:
--   two tabs could both pass the "money left" check at the same moment.
--
-- WHAT
--   1. apply_vendor_advance (+ its __dp3 twin): post at today's date like the
--      customer side, refuse a locked period, take the contact's credit lock.
--   2. apply_advance (+ __dp3): take the same credit lock. Nothing else.
--   3. apply_vendor_credits / apply_customer_credits (new): apply a list of
--      {doc_id, amount} in one transaction, drawing on the contact's
--      advances oldest first (or only the ones passed in p_payment_ids).
--      Each piece goes through the EXISTING apply function above, so the
--      posting is unchanged (Dr 2100 / Cr 1400; Dr 2400 / Cr 1200), every
--      existing guard runs (posting rights, money left, what the document
--      still owes, phase206 ceiling), and one failure rolls back them all.
--      Refund rows (source_doc_type set) are never used as credit.
--
-- Patched IN PLACE from the live definitions (regex on known text, each must
-- match the expected number of times or nothing changes); SECURITY DEFINER,
-- search_path, owner (ledger_writer) and grants are kept.
-- No existing row changes. No new posting rule.
-- SAFE TO RE-RUN: functions already carrying 'phase227' are skipped.
-- UNDO: scripts/undo-phase227-apply-credit.sql (redeploys the phase226-era
--       bodies with the date and lock lines removed, and drops the two new fns).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.p227_sub(p_src text, p_re text, p_new text, p_want int, p_what text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM regexp_matches(p_src, p_re, 'g');
  IF n <> p_want THEN
    RAISE EXCEPTION 'phase227: % — expected text found % times (want %). Nothing changed.', p_what, n, p_want;
  END IF;
  RETURN regexp_replace(p_src, p_re, p_new, 'g');
END $$;

-- ── 1. Supplier apply: today's date, period lock, credit lock ─────────────
DO $v$
DECLARE
  f text;
  d text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.apply_vendor_advance(uuid, uuid, numeric)',
                           'public.apply_vendor_advance__dp3(uuid, uuid, numeric)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF d ~ 'phase227' THEN RAISE NOTICE 'phase227: % already patched', f; CONTINUE; END IF;

    d := pg_temp.p227_sub(d,
      $re$(RAISE EXCEPTION 'apply_vendor_advance: bill % must be confirmed', p_bill_id;\s+END IF;)$re$,
      $new$\1

  -- phase227 — post at today's date (like customer credit) and never into a
  -- locked period; one application of this supplier's credit at a time.
  IF EXISTS (SELECT 1 FROM public.companies c
              WHERE c.id = v_company_id AND c.period_lock_date IS NOT NULL
                AND CURRENT_DATE <= c.period_lock_date) THEN
    RAISE EXCEPTION 'apply_vendor_advance: today % is in a locked period', CURRENT_DATE;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('sb_credit:' || v_pmt.contact_id::text, 0));$new$,
      1, f || ' bill check');

    d := pg_temp.p227_sub(d, $re$v_bill\.date,$re$, 'CURRENT_DATE,', 3, f || ' posting date');
    EXECUTE d;
  END LOOP;
END
$v$;

-- ── 2. Customer apply: credit lock only ───────────────────────────────────
DO $c$
DECLARE
  f text;
  d text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.apply_advance(uuid, uuid, numeric)',
                           'public.apply_advance__dp3(uuid, uuid, numeric)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF d ~ 'phase227' THEN RAISE NOTICE 'phase227: % already patched', f; CONTINUE; END IF;

    d := pg_temp.p227_sub(d,
      $re$(RAISE EXCEPTION 'apply_advance: today % on or before period lock %', CURRENT_DATE, v_lock_date;\s+END IF;)$re$,
      $new$\1

  -- phase227 — one application of this customer's credit at a time.
  PERFORM pg_advisory_xact_lock(hashtextextended('sb_credit:' || v_pmt.contact_id::text, 0));$new$,
      1, f || ' period lock');
    EXECUTE d;
  END LOOP;
END
$c$;

-- ── 3. Apply many in one step ─────────────────────────────────────────────
-- SECURITY INVOKER on purpose: it only reads what the caller can already see
-- (RLS) and posts through the definer apply functions, which do every check.
CREATE OR REPLACE FUNCTION public._apply_credits(
  p_side text, p_contact_id uuid, p_lines jsonb, p_payment_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- phase227
  v_company uuid := public.current_user_company_id();
  v_type    text := CASE p_side WHEN 'vendor' THEN 'outbound' ELSE 'inbound' END;
  v_line    record;
  v_src     record;
  v_left    numeric;
  v_take    numeric;
  v_pieces  int := 0;
  v_total   numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'apply_credits: not signed in to a company';
  END IF;
  IF p_side NOT IN ('vendor', 'customer') THEN
    RAISE EXCEPTION 'apply_credits: unknown side %', p_side;
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'apply_credits: nothing to apply';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT l->>'doc_id') FROM jsonb_array_elements(p_lines) l) THEN
    RAISE EXCEPTION 'apply_credits: the same document is listed twice';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('sb_credit:' || p_contact_id::text, 0));

  FOR v_line IN
    SELECT (l->>'doc_id')::uuid AS doc_id,
           round((l->>'amount')::numeric, public._money_dp()) AS amount
      FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS t(l, ord)
     ORDER BY ord
  LOOP
    IF v_line.amount IS NULL OR v_line.amount <= 0 THEN
      RAISE EXCEPTION 'apply_credits: amount must be positive';
    END IF;
    IF p_side = 'vendor' AND NOT EXISTS (
         SELECT 1 FROM public.vendor_bills b
          WHERE b.id = v_line.doc_id AND b.company_id = v_company AND b.supplier_id = p_contact_id) THEN
      RAISE EXCEPTION 'apply_credits: bill not found';
    END IF;
    IF p_side = 'customer' AND NOT EXISTS (
         SELECT 1 FROM public.invoices i
          WHERE i.id = v_line.doc_id AND i.company_id = v_company AND i.contact_id = p_contact_id) THEN
      RAISE EXCEPTION 'apply_credits: invoice not found';
    END IF;

    v_left := v_line.amount;
    FOR v_src IN
      SELECT p.id,
             p.amount - COALESCE((SELECT SUM(pa.amount_applied) FROM public.payment_allocations pa
                                   WHERE pa.payment_id = p.id), 0) AS money_left
        FROM public.payments p
       WHERE p.company_id = v_company
         AND p.contact_id = p_contact_id
         AND p.type = v_type
         AND p.status = 'confirmed'
         AND p.source_doc_type IS NULL          -- refunds are never credit
         AND (p_payment_ids IS NULL OR p.id = ANY (p_payment_ids))
       ORDER BY p.date, p.created_at, p.id
    LOOP
      EXIT WHEN v_left <= 0;
      CONTINUE WHEN v_src.money_left <= 0;
      v_take := LEAST(v_left, v_src.money_left);
      IF p_side = 'vendor' THEN
        PERFORM public.apply_vendor_advance(v_src.id, v_line.doc_id, v_take);
      ELSE
        PERFORM public.apply_advance(v_src.id, v_line.doc_id, v_take);
      END IF;
      v_left   := v_left - v_take;
      v_pieces := v_pieces + 1;
    END LOOP;

    IF v_left > 0 THEN
      RAISE EXCEPTION 'apply_credits: amount % exceeds available balance', v_line.amount;
    END IF;
    v_total := v_total + v_line.amount;
  END LOOP;

  RETURN jsonb_build_object('documents', jsonb_array_length(p_lines),
                            'pieces', v_pieces, 'amount', v_total);
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_vendor_credits(
  p_supplier_id uuid, p_lines jsonb, p_payment_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public', 'pg_temp'
AS $$ SELECT public._apply_credits('vendor', p_supplier_id, p_lines, p_payment_ids) $$; -- phase227

CREATE OR REPLACE FUNCTION public.apply_customer_credits(
  p_customer_id uuid, p_lines jsonb, p_payment_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public', 'pg_temp'
AS $$ SELECT public._apply_credits('customer', p_customer_id, p_lines, p_payment_ids) $$; -- phase227

REVOKE ALL ON FUNCTION public._apply_credits(text, uuid, jsonb, uuid[]),
                       public.apply_vendor_credits(uuid, jsonb, uuid[]),
                       public.apply_customer_credits(uuid, jsonb, uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._apply_credits(text, uuid, jsonb, uuid[]),
                          public.apply_vendor_credits(uuid, jsonb, uuid[]),
                          public.apply_customer_credits(uuid, jsonb, uuid[])
  TO authenticated, service_role;

SELECT public.record_migration('20270102000023', 'phase227_apply_credit_many');

-- ── Check (expect: patched 4, definer true, owners all ledger_writer, new 3) ─
SELECT
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('apply_advance', 'apply_advance__dp3', 'apply_vendor_advance', 'apply_vendor_advance__dp3')
     AND pg_get_functiondef(oid) ~ 'phase227')                                  AS patched,
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('apply_advance', 'apply_advance__dp3', 'apply_vendor_advance', 'apply_vendor_advance__dp3')) AS definer,
  (SELECT string_agg(DISTINCT pg_get_userbyid(proowner), ',') FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname IN ('apply_advance', 'apply_advance__dp3', 'apply_vendor_advance', 'apply_vendor_advance__dp3')) AS owners,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('_apply_credits', 'apply_vendor_credits', 'apply_customer_credits')) AS new_functions;

COMMIT;
