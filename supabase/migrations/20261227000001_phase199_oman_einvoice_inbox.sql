-- ════════════════════════════════════════════════════════════════════════════
-- phase199 — Oman e-invoicing O4: supplier e-invoices reach an Oman company
--
-- einvoice_record_inbound finds the receiving company by the Peppol ID the
-- document is addressed to: the provider account's participant id, or the
-- company's UAE Peppol ID (peppol_endpoint_id, digits only). On the Oman
-- network (scheme 0248) a company is addressed by its Oman VAT number
-- (OM + 10 characters), which StockBolt keeps in companies.tax_id. This adds
-- that one match, for Oman companies only:
--   OR (c.country_code = 'OM' AND upper(spaceless tax_id) = upper(receiver))
--
-- Patched from the LIVE definition by exact text (the anchor must be found
-- exactly once, else the whole script stops), so nothing else changes.
-- CREATE OR REPLACE keeps owner, SECURITY DEFINER, search_path and grants.
--
-- No table, posting function, ledger, stock, RLS or grant change.
-- SAFE TO RE-RUN: a function already patched is left alone.
-- UNDO: patch the one line back (the UAE match is unchanged either way).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

DO $$
DECLARE
  fn text := 'public.einvoice_record_inbound(text,text,text,text,text,text,text,jsonb)';
  d  text := pg_get_functiondef(fn::regprocedure);
  a  text := $a$AND (a.participant_id = p_receiver OR c.peppol_endpoint_id = p_receiver)$a$;
  n  int;
BEGIN
  IF position('phase199' IN d) > 0 THEN
    RETURN;
  END IF;
  n := (length(d) - length(replace(d, a, ''))) / length(a);
  IF n <> 1 THEN
    RAISE EXCEPTION 'phase199: % — expected the anchor once, found %', fn, n;
  END IF;
  d := replace(d, a, $b$AND (a.participant_id = p_receiver OR c.peppol_endpoint_id = p_receiver
          -- phase199 — Oman (scheme 0248): addressed by the Oman VAT number.
          OR (c.country_code = 'OM'
              AND upper(regexp_replace(coalesce(c.tax_id, ''), '\s', '', 'g')) = upper(trim(p_receiver))))$b$);
  EXECUTE d;
END $$;

COMMIT;

-- ── Check row (all true) ──────────────────────────────────────────────────
SELECT
  position('phase199' IN pg_get_functiondef('public.einvoice_record_inbound(text,text,text,text,text,text,text,jsonb)'::regprocedure)) > 0 AS oman_receiver_ok,
  position('c.peppol_endpoint_id = p_receiver' IN pg_get_functiondef('public.einvoice_record_inbound(text,text,text,text,text,text,text,jsonb)'::regprocedure)) > 0 AS uae_match_kept,
  (SELECT prosecdef FROM pg_proc WHERE oid = 'public.einvoice_record_inbound(text,text,text,text,text,text,text,jsonb)'::regprocedure) AS still_definer;
