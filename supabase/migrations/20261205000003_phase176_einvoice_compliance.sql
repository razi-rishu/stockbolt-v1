-- ════════════════════════════════════════════════════════════════════════════
-- phase176 — UAE e-invoicing E5: the compliance overview
--
-- One read-only function behind Settings → E-invoicing:
--
--   einvoice_compliance(p_from, p_to)   jsonb
--     invoices / credit_notes  confirmed documents to BUSINESS customers in the
--                              period, counted by e-invoice state:
--                              none · generated · sending · submitted · rejected
--     problems                 up to 100 of those still needing action
--                              (not e-invoiced, not sent, stuck, rejected)
--     customers                active business customers missing a Peppol ID,
--                              emirate or address (up to 200)
--     inbox_waiting            received supplier e-invoices still to record
--
-- "Business customer" is the rule the app already uses (einvoice-metadata.ts
-- suggestBuyerType): buyer_type 'registered', or no buyer_type and a TRN.
-- Exports are left out (no UAE Peppol buyer). Opening-balance and void
-- documents are left out.
--
-- SECURITY INVOKER: it reads through the caller's own RLS (company and branch
-- scope), and also filters on current_user_company_id(). Writes nothing.
-- SAFE TO RE-RUN. UNDO: DROP FUNCTION public.einvoice_compliance(date, date).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.einvoice_compliance(p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $fn$
WITH me AS (
  SELECT public.current_user_company_id() AS company_id
),
business AS (
  SELECT c.id, c.name, c.tax_id, c.peppol_endpoint_id, c.emirate_code, c.address_street, c.address_city,
         coalesce(c.is_active, true) AS is_active
    FROM public.contacts c, me
   WHERE c.company_id = me.company_id
     AND c.type IN ('customer','both')
     AND (c.buyer_type = 'registered'
          OR (c.buyer_type IS NULL AND nullif(trim(coalesce(c.tax_id, '')), '') IS NOT NULL))
),
-- Latest e-invoice per document (a rejected or cancelled one may sit beside a newer one).
latest AS (
  SELECT DISTINCT ON (coalesce(e.invoice_id, e.credit_note_id))
         e.invoice_id, e.credit_note_id, e.status, e.error_message
    FROM public.e_invoice_documents e, me
   WHERE e.company_id = me.company_id AND e.jurisdiction = 'AE_VAT'
     AND e.status <> 'superseded'
   ORDER BY coalesce(e.invoice_id, e.credit_note_id), e.generated_at DESC
),
docs AS (
  SELECT 'invoice'::text AS kind, i.id, i.invoice_number AS number, i.date, i.total_amount,
         b.name AS customer, coalesce(CASE WHEN l.status = 'cancelled' THEN NULL ELSE l.status END, 'none') AS state,
         CASE WHEN l.status IN ('rejected','sending') THEN l.error_message END AS error_message
    FROM public.invoices i
    JOIN business b ON b.id = i.contact_id
    JOIN me ON i.company_id = me.company_id
    LEFT JOIN latest l ON l.invoice_id = i.id
   WHERE i.status = 'confirmed' AND NOT coalesce(i.is_opening, false) AND NOT coalesce(i.is_export, false)
     AND i.date BETWEEN p_from AND p_to
  UNION ALL
  SELECT 'credit_note', n.id, n.credit_note_number, n.date, n.total_amount,
         b.name, coalesce(CASE WHEN l.status = 'cancelled' THEN NULL ELSE l.status END, 'none'),
         CASE WHEN l.status IN ('rejected','sending') THEN l.error_message END AS error_message
    FROM public.credit_notes n
    JOIN business b ON b.id = n.contact_id
    JOIN me ON n.company_id = me.company_id
    LEFT JOIN latest l ON l.credit_note_id = n.id
   WHERE n.status = 'confirmed' AND n.date BETWEEN p_from AND p_to
),
counts AS (
  SELECT kind,
         jsonb_build_object(
           'total',     count(*),
           'none',      count(*) FILTER (WHERE state = 'none'),
           'generated', count(*) FILTER (WHERE state = 'generated'),
           'sending',   count(*) FILTER (WHERE state = 'sending'),
           'submitted', count(*) FILTER (WHERE state = 'submitted'),
           'rejected',  count(*) FILTER (WHERE state = 'rejected')) AS c
    FROM docs GROUP BY kind
)
SELECT jsonb_build_object(
  'from', p_from, 'to', p_to,
  'invoices',     coalesce((SELECT c FROM counts WHERE kind = 'invoice'),
                           '{"total":0,"none":0,"generated":0,"sending":0,"submitted":0,"rejected":0}'::jsonb),
  'credit_notes', coalesce((SELECT c FROM counts WHERE kind = 'credit_note'),
                           '{"total":0,"none":0,"generated":0,"sending":0,"submitted":0,"rejected":0}'::jsonb),
  'problems', coalesce((
     SELECT jsonb_agg(to_jsonb(p) ORDER BY p.priority, p.date DESC, p.number)
       FROM (SELECT kind, id, number, date, total_amount, customer, state, error_message,
                    CASE state WHEN 'rejected' THEN 1 WHEN 'sending' THEN 2 WHEN 'none' THEN 3 ELSE 4 END AS priority
               FROM docs WHERE state <> 'submitted'
              ORDER BY CASE state WHEN 'rejected' THEN 1 WHEN 'sending' THEN 2 WHEN 'none' THEN 3 ELSE 4 END, date DESC
              LIMIT 100) p), '[]'::jsonb),
  'customers', coalesce((
     SELECT jsonb_agg(jsonb_build_object(
              'id', b.id, 'name', b.name, 'tax_id', b.tax_id,
              'missing_peppol',  NOT coalesce(b.peppol_endpoint_id ~ '^\d{10,15}$', false),
              'missing_emirate', b.emirate_code IS NULL,
              'missing_address', nullif(trim(coalesce(b.address_street, '')), '') IS NULL
                                 OR nullif(trim(coalesce(b.address_city, '')), '') IS NULL)
              ORDER BY b.name)
       FROM (SELECT * FROM business bb
              WHERE bb.is_active
                AND (NOT coalesce(bb.peppol_endpoint_id ~ '^\d{10,15}$', false)
                     OR bb.emirate_code IS NULL
                     OR nullif(trim(coalesce(bb.address_street, '')), '') IS NULL
                     OR nullif(trim(coalesce(bb.address_city, '')), '') IS NULL)
              ORDER BY bb.name LIMIT 200) b), '[]'::jsonb),
  'inbox_waiting', (SELECT count(*) FROM public.einvoice_inbound_documents d, me
                     WHERE d.company_id = me.company_id AND d.status = 'received')
);
$fn$;
REVOKE ALL ON FUNCTION public.einvoice_compliance(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.einvoice_compliance(date, date) TO authenticated, service_role;

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'einvoice_compliance') AS function_added, -- expect 1
  (SELECT prosecdef FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'einvoice_compliance')   AS is_definer,     -- expect false
  has_function_privilege('anon', 'public.einvoice_compliance(date, date)', 'EXECUTE')                                AS anon_can_run;   -- expect false

COMMIT;
