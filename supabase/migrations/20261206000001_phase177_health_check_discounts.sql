-- ════════════════════════════════════════════════════════════════════════════
-- phase177 — System health: count receipt / payment discounts
--
-- Found on a live company 2026-12-06: B1 (AR aging = 1200) failed by 0.70.
-- The books were right. A receipt settled a 295.70 invoice with 295.00 cash
-- plus a 0.70 post-sale discount (phase 12.23: Dr 6850 Discount Allowed,
-- allocation row amount_applied 295.00 + discount_amount 0.70). The ledger
-- and every app screen count the discount; the health check did not, so it
-- saw 0.70 still open on the invoice.
--
--   1. verify_invariants — B1 and B2 subtract amount_applied + discount_amount.
--      Patched IN PLACE from the live definition (regex on the two
--      sub-queries), so whatever else the live function holds is kept. It
--      raises if the expected text is not found, instead of guessing.
--   2. find_ar_mismatches — the per-customer table under B1 still used the
--      phase 12 arithmetic (every credit note subtracted in full, refunded or
--      not, and no discounts), so it listed customers that were fine. It now
--      uses exactly B1's rules, per customer.
--
-- Read-only functions (SECURITY INVOKER). Writes nothing, changes no books.
-- SAFE TO RE-RUN: step 1 skips when already patched; step 2 is CREATE OR
-- REPLACE. UNDO: re-run the previous definitions (phase154 verify_invariants
-- from the live backup, phase12_09 find_ar_mismatches).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. verify_invariants: B1 / B2 count discounts ─────────────────────────
DO $patch$
DECLARE
  v_def  text := pg_get_functiondef('public.verify_invariants(uuid, date)'::regprocedure);
  v_new  text;
  v_ar   text := $re$SUM\(pa\.amount_applied\)(\s+FROM payment_allocations pa\s+WHERE pa\.doc_id = i\.id AND pa\.doc_type = 'invoice')$re$;
  v_ap   text := $re$SUM\(pa\.amount_applied\)(\s+FROM payment_allocations pa\s+WHERE pa\.doc_id = b\.id AND pa\.doc_type = 'vendor_bill')$re$;
BEGIN
  IF v_def ~ 'pa\.amount_applied \+ COALESCE\(pa\.discount_amount' THEN
    RAISE NOTICE 'phase177: verify_invariants already counts discounts, skipped';
    RETURN;
  END IF;
  IF (SELECT count(*) FROM regexp_matches(v_def, v_ar, 'g')) <> 1
     OR (SELECT count(*) FROM regexp_matches(v_def, v_ap, 'g')) <> 1 THEN
    RAISE EXCEPTION 'phase177: verify_invariants does not look as expected (B1/B2 sub-query not found exactly once). Nothing changed.';
  END IF;
  v_new := regexp_replace(v_def, v_ar, 'SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))\1');
  v_new := regexp_replace(v_new, v_ap, 'SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))\1');
  EXECUTE v_new;
END
$patch$;

-- ── 2. find_ar_mismatches: same rules as B1, per customer ─────────────────
CREATE OR REPLACE FUNCTION public.find_ar_mismatches(
  p_company_id  UUID,
  p_as_of_date  DATE DEFAULT CURRENT_DATE
)
RETURNS TABLE (
  contact_id      UUID,
  contact_name    TEXT,
  gl_balance      NUMERIC,
  aging_balance   NUMERIC,
  difference      NUMERIC
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tol NUMERIC := 0.01;
BEGIN
  RETURN QUERY
  WITH
    gl_per_contact AS (
      SELECT gl.contact_id AS cid, SUM(gl.debit - gl.credit) AS gl_bal
      FROM general_ledger gl
      WHERE gl.company_id = p_company_id
        AND gl.account_code = '1200'
        AND gl.date <= p_as_of_date
      GROUP BY gl.contact_id
    ),
    -- Open invoices: total less cash applied AND discount given (phase 12.23).
    inv_per_contact AS (
      SELECT i.contact_id AS cid,
             SUM(i.total_amount
                 - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                               FROM payment_allocations pa
                              WHERE pa.doc_id = i.id AND pa.doc_type = 'invoice'), 0)) AS inv_open
      FROM invoices i
      WHERE i.company_id = p_company_id
        AND i.status = 'confirmed'
        AND i.date <= p_as_of_date
      GROUP BY i.contact_id
    ),
    -- Credit notes still standing against the receivable: less any refund
    -- and any application to another document (phase 94 rule).
    cn_per_contact AS (
      SELECT cn.contact_id AS cid,
             SUM(cn.total_amount
                 - COALESCE((SELECT SUM(p.amount) FROM payments p
                              WHERE p.source_doc_type = 'credit_note'
                                AND p.source_doc_id   = cn.id
                                AND p.status          = 'confirmed'
                                AND p.date           <= p_as_of_date), 0)
                 - COALESCE((SELECT SUM(pa.amount_applied)
                               FROM payment_allocations pa
                               JOIN payments p2 ON p2.id = pa.payment_id
                              WHERE pa.doc_type = 'credit_note'
                                AND pa.doc_id   = cn.id
                                AND p2.status   = 'confirmed'
                                AND p2.date    <= p_as_of_date), 0)) AS cn_open
      FROM credit_notes cn
      WHERE cn.company_id = p_company_id
        AND cn.status = 'confirmed'
        AND cn.date <= p_as_of_date
      GROUP BY cn.contact_id
    ),
    ids AS (
      SELECT cid FROM gl_per_contact
      UNION SELECT cid FROM inv_per_contact
      UNION SELECT cid FROM cn_per_contact
    ),
    combined AS (
      SELECT ids.cid,
             COALESCE(g.gl_bal, 0) AS gl_balance,
             COALESCE(a.inv_open, 0) - COALESCE(c.cn_open, 0) AS aging_balance
      FROM ids
      LEFT JOIN gl_per_contact  g ON g.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN inv_per_contact a ON a.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN cn_per_contact  c ON c.cid IS NOT DISTINCT FROM ids.cid
    )
  SELECT cb.cid,
         COALESCE(con.name, '—'),
         cb.gl_balance,
         cb.aging_balance,
         cb.gl_balance - cb.aging_balance
  FROM combined cb
  LEFT JOIN contacts con ON con.id = cb.cid
  WHERE ABS(cb.gl_balance - cb.aging_balance) > v_tol
  ORDER BY ABS(cb.gl_balance - cb.aging_balance) DESC;
END;
$$;

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  pg_get_functiondef('public.verify_invariants(uuid, date)'::regprocedure)
    ~ 'pa\.amount_applied \+ COALESCE\(pa\.discount_amount, 0\)\)\s+FROM payment_allocations pa\s+WHERE pa\.doc_id = i\.id' AS b1_counts_discount,   -- expect true
  pg_get_functiondef('public.verify_invariants(uuid, date)'::regprocedure)
    ~ 'pa\.amount_applied \+ COALESCE\(pa\.discount_amount, 0\)\)\s+FROM payment_allocations pa\s+WHERE pa\.doc_id = b\.id' AS b2_counts_discount,   -- expect true
  pg_get_functiondef('public.find_ar_mismatches(uuid, date)'::regprocedure) ~ 'cn_open'  AS drilldown_updated,   -- expect true
  (SELECT bool_or(prosecdef) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('verify_invariants', 'find_ar_mismatches'))                         AS any_definer;        -- expect false

COMMIT;
