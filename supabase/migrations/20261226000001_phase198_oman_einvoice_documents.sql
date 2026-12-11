-- ════════════════════════════════════════════════════════════════════════════
-- phase198 — Oman e-invoicing O2: Oman e-invoices in the document register
--
-- The register (e_invoice_documents) and the functions that write to it knew
-- India and the UAE only. This lets an Oman company record its PINT OM
-- e-invoices and e-credit notes:
--   e_invoice_documents  jurisdiction also 'OM_VAT', format also 'pint_om_ubl'
--   record_einvoice_document / record_credit_note_einvoice  accept them; an
--     Oman e-credit note, like a UAE one, must name the invoice it corrects
--   cancel_einvoice_document  a sent Oman e-invoice cannot be cancelled
--     (Peppol: the correction is a credit note), same rule as the UAE
--
-- The lock after sending (phase173 triggers, _einvoice_sent) already covers
-- every jurisdiction, so a sent Oman invoice is locked with no change here.
--
-- The three functions are patched from their LIVE definitions by exact text
-- (each anchor must be found exactly once, else the whole script stops), so
-- nothing else in them changes. CREATE OR REPLACE keeps owner, SECURITY
-- DEFINER, search_path and grants.
--
-- No posting function, ledger, stock, RLS or grant change.
-- SAFE TO RE-RUN: checks dropped and re-added; a function already patched is
-- left alone.
-- UNDO: re-add the two checks without the Oman values (only if no Oman rows)
-- and patch the three functions back.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.e_invoice_documents DROP CONSTRAINT IF EXISTS e_invoice_documents_jurisdiction_check;
ALTER TABLE public.e_invoice_documents ADD CONSTRAINT e_invoice_documents_jurisdiction_check
  CHECK (jurisdiction IN ('AE_VAT','IN_GST','SA_VAT','OM_VAT'));
ALTER TABLE public.e_invoice_documents DROP CONSTRAINT IF EXISTS e_invoice_documents_format_check;
ALTER TABLE public.e_invoice_documents ADD CONSTRAINT e_invoice_documents_format_check
  CHECK (format IN ('india_gst_json','pint_ae_ubl','zatca_ubl','pint_om_ubl'));

-- Replace `a` with `b` exactly once in the live text, or stop.
CREATE OR REPLACE FUNCTION pg_temp._p198_swap(src text, a text, b text, fn text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE n int := (length(src) - length(replace(src, a, ''))) / length(a);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'phase198: % — expected the anchor once, found % (%)', fn, n, left(a, 60);
  END IF;
  RETURN replace(src, a, b);
END $$;

DO $$
DECLARE
  d text;
  fn text;
BEGIN
  -- record_einvoice_document + record_credit_note_einvoice: accept Oman.
  FOREACH fn IN ARRAY ARRAY['public.record_einvoice_document(uuid,text,text,text,text)',
                            'public.record_credit_note_einvoice(uuid,text,text,text,text)'] LOOP
    d := pg_get_functiondef(fn::regprocedure);
    IF position('pint_om_ubl' IN d) = 0 THEN
      d := pg_temp._p198_swap(d, $a$IF p_format NOT IN ('india_gst_json','pint_ae_ubl') THEN$a$,
                                 $b$IF p_format NOT IN ('india_gst_json','pint_ae_ubl','pint_om_ubl') THEN$b$, fn);
      d := pg_temp._p198_swap(d, $a$IF p_jurisdiction NOT IN ('AE_VAT','IN_GST') THEN$a$,
                                 $b$IF p_jurisdiction NOT IN ('AE_VAT','IN_GST','OM_VAT') THEN$b$, fn);
      IF fn LIKE '%credit_note%' THEN
        d := pg_temp._p198_swap(d, $a$IF p_jurisdiction = 'AE_VAT' AND v_linked IS NULL THEN$a$,
                                   $b$IF p_jurisdiction IN ('AE_VAT','OM_VAT') AND v_linked IS NULL THEN$b$, fn);
      END IF;
      EXECUTE d;
    END IF;
  END LOOP;

  -- cancel_einvoice_document: a sent Oman e-invoice cannot be cancelled.
  fn := 'public.cancel_einvoice_document(uuid,text)';
  d := pg_get_functiondef(fn::regprocedure);
  IF position('OM_VAT' IN d) = 0 THEN
    d := pg_temp._p198_swap(d, $a$  IF v_row.status = 'submitted' AND v_row.jurisdiction = 'AE_VAT' THEN$a$,
      $b$  -- phase198 — Oman is Peppol too: a sent e-invoice is corrected by a credit note.
  IF v_row.status = 'submitted' AND v_row.jurisdiction = 'OM_VAT' THEN
    RAISE EXCEPTION 'A sent Oman e-invoice cannot be cancelled. Issue a credit note to correct it.' USING ERRCODE = 'P0001';
  END IF;
  IF v_row.status = 'submitted' AND v_row.jurisdiction = 'AE_VAT' THEN$b$, fn);
    EXECUTE d;
  END IF;
END $$;

COMMIT;

-- ── Check row (all true) ──────────────────────────────────────────────────
SELECT
  position('OM_VAT' IN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'e_invoice_documents_jurisdiction_check'))) > 0 AS jurisdiction_ok,
  position('pint_om_ubl' IN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'e_invoice_documents_format_check'))) > 0 AS format_ok,
  position('pint_om_ubl' IN pg_get_functiondef('public.record_einvoice_document(uuid,text,text,text,text)'::regprocedure)) > 0 AS record_ok,
  position($x$IN ('AE_VAT','OM_VAT') AND v_linked$x$ IN pg_get_functiondef('public.record_credit_note_einvoice(uuid,text,text,text,text)'::regprocedure)) > 0 AS credit_ok,
  position('sent Oman e-invoice' IN pg_get_functiondef('public.cancel_einvoice_document(uuid,text)'::regprocedure)) > 0 AS cancel_ok,
  (SELECT prosecdef FROM pg_proc WHERE oid = 'public.cancel_einvoice_document(uuid,text)'::regprocedure) AS still_definer;
