-- ════════════════════════════════════════════════════════════════════════════
-- phase200 — Oman e-invoicing O5: the "sent and not sent" overview for Oman
--
-- einvoice_compliance (E5, phase176) reports, for the signed-in user's
-- company, which confirmed invoices / credit notes to business customers
-- were e-invoiced, and which business customers are missing details. It
-- read UAE e-invoices only and checked UAE customer details (Peppol ID,
-- emirate). For an Oman company it now:
--   • reads the Oman register rows (jurisdiction 'OM_VAT');
--   • asks a business customer for an Oman VAT number (new key missing_vat)
--     and an address, not a UAE Peppol ID or emirate.
-- A UAE company gets exactly the same answer as before (missing_vat false).
--
-- Patched from the LIVE definition by exact single-line text (each anchor
-- must be found exactly once, else the whole script stops), so nothing else
-- changes. The function stays STABLE, SECURITY INVOKER (RLS applies), with
-- its grants.
--
-- No table, posting function, ledger, stock, RLS or grant change.
-- SAFE TO RE-RUN: a function already patched is left alone.
-- UNDO: patch the six lines back.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp._p200_swap(src text, a text, b text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE n int := (length(src) - length(replace(src, a, ''))) / length(a);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'phase200: einvoice_compliance — expected the anchor once, found % (%)', n, left(a, 60);
  END IF;
  RETURN replace(src, a, b);
END $$;

DO $$
DECLARE
  d text := pg_get_functiondef('public.einvoice_compliance(date,date)'::regprocedure);
BEGIN
  IF position('phase200' IN d) > 0 THEN
    RETURN;
  END IF;
  -- The company's country, once, on every business customer row.
  d := pg_temp._p200_swap(d, $a$coalesce(c.is_active, true) AS is_active$a$,
    $b$coalesce(c.is_active, true) AS is_active,
         -- phase200 — Oman companies are checked against Oman rules.
         coalesce((SELECT co.country_code FROM public.companies co WHERE co.id = me.company_id) = 'OM', false) AS is_om$b$);
  -- The register rows of the company's own country.
  d := pg_temp._p200_swap(d, $a$e.jurisdiction = 'AE_VAT'$a$,
    $b$e.jurisdiction = CASE WHEN (SELECT co.country_code FROM public.companies co WHERE co.id = me.company_id) = 'OM' THEN 'OM_VAT' ELSE 'AE_VAT' END$b$);
  -- Customer details: Oman VAT number + address for Oman; unchanged for the UAE.
  d := pg_temp._p200_swap(d, $a$'missing_peppol',  NOT coalesce(b.peppol_endpoint_id ~ '^\d{10,15}$', false),$a$,
    $b$'missing_peppol',  NOT b.is_om AND NOT coalesce(b.peppol_endpoint_id ~ '^\d{10,15}$', false),
              'missing_vat',     b.is_om AND NOT coalesce(upper(regexp_replace(coalesce(b.tax_id, ''), '\s', '', 'g')) ~ '^OM[0-9]{9}[0-9X]$', false),$b$);
  d := pg_temp._p200_swap(d, $a$'missing_emirate', b.emirate_code IS NULL,$a$,
    $b$'missing_emirate', NOT b.is_om AND b.emirate_code IS NULL,$b$);
  d := pg_temp._p200_swap(d, $a$AND (NOT coalesce(bb.peppol_endpoint_id ~ '^\d{10,15}$', false)$a$,
    $b$AND ((NOT bb.is_om AND NOT coalesce(bb.peppol_endpoint_id ~ '^\d{10,15}$', false))
                     OR (bb.is_om AND NOT coalesce(upper(regexp_replace(coalesce(bb.tax_id, ''), '\s', '', 'g')) ~ '^OM[0-9]{9}[0-9X]$', false))$b$);
  d := pg_temp._p200_swap(d, $a$OR bb.emirate_code IS NULL$a$,
    $b$OR (NOT bb.is_om AND bb.emirate_code IS NULL)$b$);
  EXECUTE d;
END $$;

COMMIT;

-- ── Check row (all true) ──────────────────────────────────────────────────
SELECT
  position('phase200' IN pg_get_functiondef('public.einvoice_compliance(date,date)'::regprocedure)) > 0 AS patched,
  position($x$THEN 'OM_VAT' ELSE 'AE_VAT' END$x$ IN pg_get_functiondef('public.einvoice_compliance(date,date)'::regprocedure)) > 0 AS oman_register,
  position('missing_vat' IN pg_get_functiondef('public.einvoice_compliance(date,date)'::regprocedure)) > 0 AS oman_customers,
  NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.einvoice_compliance(date,date)'::regprocedure) AS still_invoker;
