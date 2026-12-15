-- ============================================================================
-- phase213 — cheques recorded on their own count as paid on account
-- (audit RPT-06)
-- ============================================================================
--
-- WHY
--   A post-dated cheque recorded on its own (Banking → Cheques, not through a
--   receipt or payment) posts straight away: received Dr 1250 / Cr 1200,
--   issued Dr 2100 / Cr 2450. Clearing or bouncing it later never touches
--   1200 / 2100 again. So the customer's or supplier's account moves, but no
--   invoice or bill is marked paid. The health checks compare the open
--   documents with the control accounts and failed by exactly those cheques
--   (Lumen: B1 by 6,520, B2 by 10,000), and the per-customer mismatch list
--   showed the same customers as wrong.
--
-- WHAT (no rows change; reads only)
--   A standalone cheque (pdc_cheques.linked_payment_id IS NULL) is money on
--   account for its customer or supplier, like an advance. Its effect is the
--   net of the 1200 / 2100 lines its own journals posted (any pdc_* journal
--   whose source is the cheque), so a cancelled cheque nets to zero by itself.
--   Cheques entered through a receipt / payment are left alone: they already
--   settle documents through allocations.
--     1. verify_invariants — B1 and B2 take these cheques off the open
--        documents before comparing with 1200 / 2100.
--     2. find_ar_mismatches — the same, per customer.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   Re-run phase177's two blocks (they define both functions as before).
-- ============================================================================

BEGIN;

-- ── 1. verify_invariants: B1 / B2 ─────────────────────────────────────────
DO $mig$
DECLARE
  v_def  text := pg_get_functiondef('public.verify_invariants(uuid, date)'::regprocedure);
  v_new  text;
  -- The lines that read the 1200 and 2100 balances, CRLF-safe.
  v_ar   constant text := '(\n  SELECT COALESCE\(SUM\(debit - credit\), 0\)\r?\n  INTO v_ar_tb\r?\n)';
  v_ap   constant text := '(\n  SELECT COALESCE\(SUM\(credit - debit\), 0\)\r?\n  INTO v_ap_tb\r?\n)';
  v_ar_block constant text := E'\n  -- phase213 — standalone cheques received are paid on account (RPT-06).\n'
    || E'  v_ar_aging := v_ar_aging - COALESCE((\n'
    || E'    SELECT SUM(g.credit - g.debit)\n'
    || E'      FROM general_ledger g\n'
    || E'      JOIN journal_entries je ON je.id = g.journal_entry_id\n'
    || E'      JOIN pdc_cheques c ON c.id = je.source_id\n'
    || E'     WHERE g.company_id = p_company_id AND g.account_code = ''1200'' AND g.date <= p_as_of_date\n'
    || E'       AND je.source_type LIKE ''pdc\\_%'' AND c.linked_payment_id IS NULL), 0);\n';
  v_ap_block constant text := E'\n  -- phase213 — standalone cheques issued are paid on account (RPT-06).\n'
    || E'  v_ap_aging := v_ap_aging - COALESCE((\n'
    || E'    SELECT SUM(g.debit - g.credit)\n'
    || E'      FROM general_ledger g\n'
    || E'      JOIN journal_entries je ON je.id = g.journal_entry_id\n'
    || E'      JOIN pdc_cheques c ON c.id = je.source_id\n'
    || E'     WHERE g.company_id = p_company_id AND g.account_code = ''2100'' AND g.date <= p_as_of_date\n'
    || E'       AND je.source_type LIKE ''pdc\\_%'' AND c.linked_payment_id IS NULL), 0);\n';
BEGIN
  IF v_def LIKE '%phase213%' THEN
    RAISE NOTICE 'phase213: verify_invariants already counts cheques, skipped';
  ELSE
    IF (SELECT count(*) FROM regexp_matches(v_def, v_ar, 'g')) <> 1
       OR (SELECT count(*) FROM regexp_matches(v_def, v_ap, 'g')) <> 1 THEN
      RAISE EXCEPTION 'phase213: verify_invariants does not look as expected (1200 / 2100 balance lines not found exactly once). Nothing changed.';
    END IF;
    v_new := regexp_replace(v_def, v_ar, replace(v_ar_block, '\', '\\') || '\1');
    v_new := regexp_replace(v_new, v_ap, replace(v_ap_block, '\', '\\') || '\1');
    EXECUTE v_new;
  END IF;
END $mig$;

-- ── 2. find_ar_mismatches: the same, per customer ─────────────────────────
-- Full definition (phase177's, plus chq_per_contact). SECURITY INVOKER as before.
CREATE OR REPLACE FUNCTION public.find_ar_mismatches(p_company_id uuid, p_as_of_date date DEFAULT CURRENT_DATE)
 RETURNS TABLE(contact_id uuid, contact_name text, gl_balance numeric, aging_balance numeric, difference numeric)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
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
    -- phase213 — standalone cheques received: paid on account (RPT-06).
    chq_per_contact AS (
      SELECT g.contact_id AS cid, SUM(g.credit - g.debit) AS chq
      FROM general_ledger g
      JOIN journal_entries je ON je.id = g.journal_entry_id
      JOIN pdc_cheques c ON c.id = je.source_id
      WHERE g.company_id = p_company_id
        AND g.account_code = '1200'
        AND g.date <= p_as_of_date
        AND je.source_type LIKE 'pdc\_%'
        AND c.linked_payment_id IS NULL
      GROUP BY g.contact_id
    ),
    ids AS (
      SELECT cid FROM gl_per_contact
      UNION SELECT cid FROM inv_per_contact
      UNION SELECT cid FROM cn_per_contact
      UNION SELECT cid FROM chq_per_contact
    ),
    combined AS (
      SELECT ids.cid,
             COALESCE(g.gl_bal, 0) AS gl_balance,
             COALESCE(a.inv_open, 0) - COALESCE(c.cn_open, 0) - COALESCE(q.chq, 0) AS aging_balance
      FROM ids
      LEFT JOIN gl_per_contact  g ON g.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN inv_per_contact a ON a.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN cn_per_contact  c ON c.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN chq_per_contact q ON q.cid IS NOT DISTINCT FROM ids.cid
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
$function$;

COMMIT;

-- CHECK (expect t | t | f):
--   SELECT pg_get_functiondef('public.verify_invariants(uuid, date)'::regprocedure) LIKE '%phase213%',
--          pg_get_functiondef('public.find_ar_mismatches(uuid, date)'::regprocedure) LIKE '%chq_per_contact%',
--          EXISTS (SELECT 1 FROM pg_proc WHERE prosecdef AND pronamespace = 'public'::regnamespace
--                   AND proname IN ('verify_invariants', 'find_ar_mismatches'));
