-- ════════════════════════════════════════════════════════════════════════════
-- phase201 — India item 12a: MSME supplier details and the 45-day report
--
-- India: a buyer must pay a micro or small enterprise (registered on Udyam)
-- within 15 days, or within the agreed term if there is a written agreement,
-- never more than 45 days (MSMED Act s.15). A purchase paid later is deducted
-- from taxable profit only in the year it is paid (Income-tax Act 1961
-- s.43B(h); Income-tax Act 2025 s.37(2)(g)), and the supplier is owed interest
-- (MSMED Act s.16). Companies also report MSME dues unpaid after 45 days
-- twice a year (MSME Form 1).
--
-- Adds (approved by Rashid 2026-12-13):
--   contacts.msme_category  'micro' | 'small' | 'medium' | NULL (not MSME)
--   contacts.udyam_number   Udyam registration, UDYAM-XX-00-0000000
--   msme_payment_report(p_from, p_to, p_as_of)  jsonb, read-only
--
-- The report follows each confirmed bill from a micro/small supplier dated in
-- the period: its payment limit (the supplier's payment terms, capped at 45;
-- 15 days when there are none), what settled it and when (confirmed
-- payments incl. cash discounts and advances applied, posted TDS, confirmed
-- debit notes against the bill), and what was still unpaid on p_as_of.
-- It changes nothing: no posting, no ledger, no stock. SECURITY INVOKER, so
-- RLS limits it to the caller's own company.
--
-- SAFE TO RE-RUN: ADD COLUMN IF NOT EXISTS, checks dropped and re-added,
-- CREATE OR REPLACE. UNDO: drop the function and the two columns (no other
-- object uses them).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS msme_category text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS udyam_number text;

ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_msme_category_chk;
ALTER TABLE public.contacts ADD CONSTRAINT contacts_msme_category_chk
  CHECK (msme_category IS NULL OR msme_category IN ('micro','small','medium'));
ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_udyam_number_chk;
ALTER TABLE public.contacts ADD CONSTRAINT contacts_udyam_number_chk
  CHECK (udyam_number IS NULL OR udyam_number ~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$');

CREATE OR REPLACE FUNCTION public.msme_payment_report(p_from date, p_to date, p_as_of date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
WITH me AS (
  SELECT public.current_user_company_id() AS company_id
),
bills AS (
  SELECT b.id, b.bill_number, b.supplier_bill_number, b.date, b.total_amount, b.currency,
         s.id AS supplier_id, s.name AS supplier, s.msme_category, s.udyam_number,
         CASE WHEN coalesce(s.payment_terms_days, 0) > 0 THEN least(s.payment_terms_days, 45) ELSE 15 END AS limit_days,
         coalesce(s.payment_terms_days, 0) > 0 AS has_terms
    FROM public.vendor_bills b
    JOIN public.contacts s ON s.id = b.supplier_id
    JOIN me ON b.company_id = me.company_id
   WHERE b.status = 'confirmed'
     AND s.msme_category IN ('micro','small')
     AND b.date BETWEEN p_from AND p_to
     AND b.date <= p_as_of
),
-- Everything that settled a bill, with its date (up to the as-of date).
settled AS (
  SELECT a.doc_id AS bill_id, p.date, a.amount_applied + coalesce(a.discount_amount, 0) AS amount
    FROM public.payment_allocations a
    JOIN public.payments p ON p.id = a.payment_id AND p.status = 'confirmed'
    JOIN me ON a.company_id = me.company_id
   WHERE a.doc_type = 'vendor_bill' AND p.date <= p_as_of
  UNION ALL
  SELECT t.vendor_bill_id, t.deduction_date, t.amount
    FROM public.tds_deductions t
    JOIN me ON t.company_id = me.company_id
   WHERE t.status = 'posted' AND t.deduction_date <= p_as_of
  UNION ALL
  SELECT d.linked_bill_id, d.date, d.total_amount
    FROM public.debit_notes d
    JOIN me ON d.company_id = me.company_id
   WHERE d.status = 'confirmed' AND d.linked_bill_id IS NOT NULL AND d.date <= p_as_of
),
rows AS (
  SELECT b.*,
         b.date + b.limit_days AS deadline,
         coalesce(sum(s.amount) FILTER (WHERE s.date <= b.date + b.limit_days), 0) AS paid_on_time,
         coalesce(sum(s.amount) FILTER (WHERE s.date >  b.date + b.limit_days), 0) AS paid_late,
         max(s.date) FILTER (WHERE s.date > b.date + b.limit_days) AS last_late_payment
    FROM bills b
    LEFT JOIN settled s ON s.bill_id = b.id
   GROUP BY b.id, b.bill_number, b.supplier_bill_number, b.date, b.total_amount, b.currency,
            b.supplier_id, b.supplier, b.msme_category, b.udyam_number, b.limit_days, b.has_terms
),
final AS (
  SELECT r.*,
         greatest(r.total_amount - r.paid_on_time - r.paid_late, 0) AS unpaid,
         p_as_of - r.date AS days_since_bill,
         -- only while something is still unpaid
         CASE WHEN r.total_amount - r.paid_on_time - r.paid_late > 0.0005
              THEN greatest(p_as_of - r.deadline, 0) ELSE 0 END AS days_overdue,
         -- how late the last late payment was
         coalesce(r.last_late_payment - r.deadline, 0) AS days_late
    FROM rows r
),
classified AS (
  SELECT f.*,
         CASE
           WHEN f.unpaid > 0.0005 AND p_as_of > f.deadline THEN 'overdue'
           WHEN f.unpaid > 0.0005 THEN 'not_due'
           WHEN f.paid_late > 0.0005 THEN 'paid_late'
           ELSE 'paid_on_time'
         END AS state
    FROM final f
)
SELECT jsonb_build_object(
  'from', p_from, 'to', p_to, 'as_of', p_as_of,
  'totals', jsonb_build_object(
    'bills',        count(*),
    'overdue',      coalesce(sum(unpaid)    FILTER (WHERE state = 'overdue'), 0),
    'not_due',      coalesce(sum(unpaid)    FILTER (WHERE state = 'not_due'), 0),
    'paid_late',    coalesce(sum(paid_late), 0),
    'over_45_days', coalesce(sum(unpaid)    FILTER (WHERE days_since_bill > 45), 0)),
  'bills', coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'bill_number', bill_number, 'supplier_bill_number', supplier_bill_number,
      'date', date, 'deadline', deadline, 'limit_days', limit_days, 'has_terms', has_terms,
      'supplier_id', supplier_id, 'supplier', supplier, 'msme_category', msme_category,
      'udyam_number', udyam_number, 'currency', currency, 'total_amount', total_amount,
      'paid_on_time', paid_on_time, 'paid_late', paid_late, 'last_late_payment', last_late_payment,
      'unpaid', unpaid, 'days_since_bill', days_since_bill, 'days_overdue', days_overdue,
      'days_late', days_late, 'state', state)
    ORDER BY CASE state WHEN 'overdue' THEN 1 WHEN 'paid_late' THEN 2 WHEN 'not_due' THEN 3 ELSE 4 END,
             days_overdue DESC, days_late DESC, date, bill_number), '[]'::jsonb)
) FROM classified;
$fn$;

REVOKE ALL ON FUNCTION public.msme_payment_report(date, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.msme_payment_report(date, date, date) TO authenticated, service_role;

COMMIT;

-- ── Check row (all true) ──────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts'
     AND column_name IN ('msme_category','udyam_number')) = 2 AS columns_added,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contacts_udyam_number_chk') AS udyam_check,
  NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.msme_payment_report(date,date,date)'::regprocedure) AS is_invoker,
  NOT has_function_privilege('anon', 'public.msme_payment_report(date,date,date)', 'EXECUTE') AS anon_cannot_run;
