-- phase196 — ZATCA phase 2, part Z4: send invoices and credit notes
-- (country queue item 11).
--
-- After a Saudi company connects (phase195), every confirmed invoice and
-- credit note dated on or after the day it connected goes to ZATCA:
-- standard (B2B) documents are CLEARED, simplified (B2C) ones REPORTED.
-- The server (api/zatca/send) builds, signs and chains the document, then
-- sends it. This migration holds the state:
--
--   • zatca_queue_document (user, sales.write) — may this document be sent
--     now? Returns what the server needs, or the document already in flight.
--   • zatca_pending_documents (user) — what still needs sending, for the
--     app's background sender and the settings page.
--   • zatca_record_document (server) — now records status 'sending' (the
--     phase173 lock then holds the invoice and its lines) and the QR.
--   • zatca_record_result (server) — CLEARED/REPORTED → submitted (stays
--     locked; the fix is a credit note), refused → rejected (unlocked: fix
--     and send again, which makes a new document), no answer → stays sending.
--   • zatca_devices.auto_retry — the company chooses whether unsent
--     documents are retried automatically.
--   • cancel_einvoice_document refuses ZATCA documents (patched in place).
--
-- No books change: no journal, ledger or document amount is written.
-- Additive and re-runnable. zatca_record_document's argument list changes;
-- the old one is dropped (only phase194/195 defined it, nothing calls it).

BEGIN;

-- ── 1. Columns ─────────────────────────────────────────────────────────────
ALTER TABLE public.zatca_devices ADD COLUMN IF NOT EXISTS auto_retry boolean NOT NULL DEFAULT true;
GRANT SELECT (auto_retry) ON public.zatca_devices TO authenticated;

-- ZATCA's stamped copy of a cleared (B2B) invoice: the legal document.
ALTER TABLE public.e_invoice_documents ADD COLUMN IF NOT EXISTS zatca_cleared_xml text;
-- What ZATCA said (CLEARED / REPORTED / NOT_CLEARED …) and its warnings.
ALTER TABLE public.e_invoice_documents ADD COLUMN IF NOT EXISTS zatca_result jsonb;

-- ── 2. Record a signed document into the chain (server) ────────────────────
DROP FUNCTION IF EXISTS public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text);
CREATE OR REPLACE FUNCTION public.zatca_record_document(
  p_company_id     uuid,
  p_invoice_id     uuid,
  p_credit_note_id uuid,
  p_kind           text,
  p_icv            bigint,
  p_pih            text,
  p_invoice_hash   text,
  p_uuid           uuid,
  p_payload        text,
  p_qr             text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  d  public.zatca_devices%ROWTYPE;
  v_id uuid;
BEGIN
  IF num_nonnulls(p_invoice_id, p_credit_note_id) <> 1 THEN
    RAISE EXCEPTION 'zatca_record_document: give exactly one of invoice or credit note';
  END IF;
  IF p_kind NOT IN ('standard', 'simplified') THEN
    RAISE EXCEPTION 'zatca_record_document: kind must be standard or simplified';
  END IF;
  IF coalesce(p_invoice_hash, '') = '' OR coalesce(p_payload, '') = '' OR p_uuid IS NULL OR coalesce(p_qr, '') = '' THEN
    RAISE EXCEPTION 'zatca_record_document: hash, payload, uuid and QR are required';
  END IF;
  IF p_invoice_id IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM public.invoices WHERE id = p_invoice_id AND company_id = p_company_id AND status = 'confirmed') THEN
    RAISE EXCEPTION 'zatca_record_document: confirmed invoice not found for this company';
  END IF;
  IF p_credit_note_id IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM public.credit_notes WHERE id = p_credit_note_id AND company_id = p_company_id AND status = 'confirmed') THEN
    RAISE EXCEPTION 'zatca_record_document: confirmed credit note not found for this company';
  END IF;

  SELECT * INTO d FROM public.zatca_devices WHERE company_id = p_company_id FOR UPDATE;
  IF NOT FOUND OR d.status <> 'onboarded' THEN
    RAISE EXCEPTION 'zatca_record_document: this company is not onboarded with ZATCA';
  END IF;
  IF p_icv <> d.invoice_counter + 1 OR p_pih <> d.last_invoice_hash THEN
    RAISE EXCEPTION 'zatca_record_document: chain moved (next ICV %, built with %); rebuild and retry',
      d.invoice_counter + 1, p_icv USING ERRCODE = 'serialization_failure';
  END IF;

  -- The active-per-document unique index refuses a second live document.
  INSERT INTO public.e_invoice_documents
    (company_id, invoice_id, credit_note_id, jurisdiction, format, status, payload, content_hash, qr_data, provider,
     zatca_kind, zatca_icv, zatca_pih, zatca_invoice_hash, zatca_uuid, zatca_environment)
  VALUES
    (p_company_id, p_invoice_id, p_credit_note_id, 'SA_VAT', 'zatca_ubl', 'sending', p_payload,
     encode(extensions.digest(p_payload, 'sha256'), 'hex'), p_qr, 'zatca',
     p_kind, p_icv, p_pih, p_invoice_hash, p_uuid, d.environment)
  RETURNING id INTO v_id;

  UPDATE public.zatca_devices
     SET invoice_counter = p_icv, last_invoice_hash = p_invoice_hash
   WHERE id = d.id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text, text)
  TO service_role;

-- ── 3. The user's step ─────────────────────────────────────────────────────
-- Returns { action: 'build' } (send a new document), { action: 'resend',
-- document_id } (one is in flight: send the stored copy again) or
-- { action: 'done' } (already cleared / reported). Errors are 'zatca:<code>'.
CREATE OR REPLACE FUNCTION public.zatca_queue_document(p_invoice_id uuid, p_credit_note_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  d         public.zatca_devices%ROWTYPE;
  v_status  text;
  v_date    date;
  v_doc     public.e_invoice_documents%ROWTYPE;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('sales.write');
  IF num_nonnulls(p_invoice_id, p_credit_note_id) <> 1 THEN
    RAISE EXCEPTION 'zatca:bad_document' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO d FROM public.zatca_devices WHERE company_id = v_company;
  IF NOT FOUND OR d.status <> 'onboarded' THEN
    RAISE EXCEPTION 'zatca:not_connected' USING ERRCODE = 'P0001';
  END IF;

  IF p_invoice_id IS NOT NULL THEN
    SELECT status, date INTO v_status, v_date FROM public.invoices WHERE id = p_invoice_id AND company_id = v_company;
  ELSE
    SELECT status, date INTO v_status, v_date FROM public.credit_notes WHERE id = p_credit_note_id AND company_id = v_company;
  END IF;
  IF v_status IS NULL THEN RAISE EXCEPTION 'zatca:bad_document' USING ERRCODE = 'P0001'; END IF;
  IF v_status <> 'confirmed' THEN RAISE EXCEPTION 'zatca:not_confirmed' USING ERRCODE = 'P0001'; END IF;
  -- Only what is dated from the day the company connected (Riyadh time).
  IF v_date < (d.onboarded_at AT TIME ZONE 'Asia/Riyadh')::date THEN
    RAISE EXCEPTION 'zatca:before_connection' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_doc FROM public.e_invoice_documents
   WHERE company_id = v_company
     AND ((p_invoice_id IS NOT NULL AND invoice_id = p_invoice_id) OR (p_credit_note_id IS NOT NULL AND credit_note_id = p_credit_note_id))
     AND status NOT IN ('superseded', 'cancelled', 'rejected')
   FOR UPDATE;
  IF FOUND THEN
    IF v_doc.jurisdiction <> 'SA_VAT' THEN
      RAISE EXCEPTION 'zatca:other_einvoice' USING ERRCODE = 'P0001';
    END IF;
    -- A test (simulation / sandbox) document does not count once live.
    IF v_doc.zatca_environment IS DISTINCT FROM d.environment THEN
      UPDATE public.e_invoice_documents SET status = 'superseded', updated_at = now() WHERE id = v_doc.id;
    ELSIF v_doc.status = 'submitted' THEN
      RETURN jsonb_build_object('action', 'done', 'document_id', v_doc.id, 'company_id', v_company);
    ELSE
      RETURN jsonb_build_object('action', 'resend', 'document_id', v_doc.id, 'company_id', v_company);
    END IF;
  END IF;
  RETURN jsonb_build_object('action', 'build', 'company_id', v_company, 'user_id', v_user);
END $$;
REVOKE ALL ON FUNCTION public.zatca_queue_document(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.zatca_queue_document(uuid, uuid) TO authenticated, service_role;

-- ── 4. What still needs sending (user; RLS-free count for this company) ────
-- Confirmed, dated from the connection day, and with no cleared / reported
-- document in the current environment; or in flight for over two minutes.
CREATE OR REPLACE FUNCTION public.zatca_pending_documents(p_limit int DEFAULT 50)
RETURNS TABLE (kind text, id uuid, number text, date date, document_status text, error_message text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  d public.zatca_devices%ROWTYPE;
  v_from date;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('sales.read');
  SELECT * INTO d FROM public.zatca_devices WHERE company_id = v_company;
  IF NOT FOUND OR d.status <> 'onboarded' THEN RETURN; END IF;
  v_from := (d.onboarded_at AT TIME ZONE 'Asia/Riyadh')::date;

  RETURN QUERY
  WITH docs AS (
    SELECT 'invoice'::text AS kind, i.id, i.invoice_number AS number, i.date, i.created_at
      FROM public.invoices i
     WHERE i.company_id = v_company AND i.status = 'confirmed' AND i.date >= v_from AND NOT coalesce(i.is_opening, false)
    UNION ALL
    SELECT 'credit_note', c.id, c.credit_note_number, c.date, c.created_at
      FROM public.credit_notes c
     WHERE c.company_id = v_company AND c.status = 'confirmed' AND c.date >= v_from
  )
  SELECT x.kind, x.id, x.number, x.date, e.status, e.error_message
    FROM docs x
    LEFT JOIN LATERAL (
      SELECT ed.status, ed.error_message, ed.last_send_at, ed.created_at
        FROM public.e_invoice_documents ed
       WHERE ed.company_id = v_company AND ed.jurisdiction = 'SA_VAT' AND ed.zatca_environment = d.environment
         AND ((x.kind = 'invoice' AND ed.invoice_id = x.id) OR (x.kind = 'credit_note' AND ed.credit_note_id = x.id))
       ORDER BY ed.created_at DESC LIMIT 1
    ) e ON true
   WHERE e.status IS NULL
      OR (e.status = 'sending' AND coalesce(e.last_send_at, e.created_at) < now() - interval '2 minutes')
      OR e.status = 'rejected'
   ORDER BY x.date, x.created_at
   LIMIT greatest(1, least(coalesce(p_limit, 50), 200));
END $$;
REVOKE ALL ON FUNCTION public.zatca_pending_documents(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.zatca_pending_documents(int) TO authenticated, service_role;

-- ── 5. Server: what ZATCA answered ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.zatca_record_result(
  p_document_id  uuid,
  p_outcome      text,     -- accepted | rejected | error
  p_status       text,     -- ZATCA's word: CLEARED, REPORTED, NOT_CLEARED …
  p_cleared_xml  text,
  p_cleared_qr   text,
  p_error        text,
  p_response     jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_doc public.e_invoice_documents%ROWTYPE;
BEGIN
  IF p_outcome NOT IN ('accepted', 'rejected', 'error') THEN
    RAISE EXCEPTION 'zatca_record_result: unknown outcome %', p_outcome;
  END IF;
  SELECT * INTO v_doc FROM public.e_invoice_documents WHERE id = p_document_id AND jurisdiction = 'SA_VAT' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'zatca_record_result: document not found'; END IF;

  INSERT INTO public.einvoice_send_attempts (company_id, document_id, provider, outcome, message_id, error, response)
  VALUES (v_doc.company_id, v_doc.id, 'zatca', p_outcome, p_status, p_error, p_response);

  UPDATE public.e_invoice_documents SET send_attempts = send_attempts + 1, last_send_at = now(), updated_at = now()
   WHERE id = v_doc.id;
  -- A late answer for a document no longer in flight is logged, not applied.
  IF v_doc.status <> 'sending' THEN
    RETURN jsonb_build_object('document_id', v_doc.id, 'status', v_doc.status, 'applied', false);
  END IF;

  IF p_outcome = 'accepted' THEN
    UPDATE public.e_invoice_documents SET
      status = 'submitted', submitted_at = now(), reference_number = p_status, error_message = NULL,
      zatca_cleared_xml = p_cleared_xml, qr_data = coalesce(nullif(p_cleared_qr, ''), qr_data),
      zatca_result = p_response
     WHERE id = v_doc.id;
  ELSIF p_outcome = 'rejected' THEN
    UPDATE public.e_invoice_documents SET
      status = 'rejected', reference_number = p_status, error_message = left(coalesce(p_error, 'Refused by ZATCA.'), 4000),
      zatca_result = p_response
     WHERE id = v_doc.id;
  ELSE
    UPDATE public.e_invoice_documents SET error_message = left(coalesce(p_error, 'ZATCA could not be reached.'), 4000)
     WHERE id = v_doc.id;
  END IF;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_doc.company_id, NULL, 'update', 'e_invoice_document', v_doc.id,
      jsonb_build_object('step', 'zatca_send', 'outcome', p_outcome, 'zatca_status', p_status,
                         'invoice_id', v_doc.invoice_id, 'credit_note_id', v_doc.credit_note_id));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('document_id', v_doc.id, 'applied', true);
END $$;
REVOKE ALL ON FUNCTION public.zatca_record_result(uuid, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_record_result(uuid, text, text, text, text, text, jsonb) TO service_role;

-- ── 6. Server: everything due for retry, all companies (daily backstop) ────
CREATE OR REPLACE FUNCTION public.zatca_retry_queue(p_limit int DEFAULT 100)
RETURNS TABLE (company_id uuid, kind text, id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT e.company_id, CASE WHEN e.invoice_id IS NOT NULL THEN 'invoice' ELSE 'credit_note' END, coalesce(e.invoice_id, e.credit_note_id)
    FROM public.e_invoice_documents e
    JOIN public.zatca_devices d ON d.company_id = e.company_id AND d.status = 'onboarded' AND d.auto_retry
   WHERE e.jurisdiction = 'SA_VAT' AND e.status = 'sending' AND e.zatca_environment = d.environment
     AND coalesce(e.last_send_at, e.created_at) < now() - interval '10 minutes'
   ORDER BY e.created_at
   LIMIT greatest(1, least(coalesce(p_limit, 100), 500));
$$;
REVOKE ALL ON FUNCTION public.zatca_retry_queue(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_retry_queue(int) TO service_role;

-- ── 7. The company's retry choice ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.zatca_set_auto_retry(p_on boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('settings.write');
  UPDATE public.zatca_devices SET auto_retry = coalesce(p_on, true) WHERE company_id = v_company;
END $$;
REVOKE ALL ON FUNCTION public.zatca_set_auto_retry(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.zatca_set_auto_retry(boolean) TO authenticated;

-- ── 8. A ZATCA document cannot be cancelled the UAE / India way ────────────
-- Patched from the live definition: one guard added before the UAE one.
DO $patch$
DECLARE
  v_def    text := pg_get_functiondef('public.cancel_einvoice_document(uuid, text)'::regprocedure);
  v_anchor text := 'IF v_row.status = ''submitted'' AND v_row.jurisdiction = ''AE_VAT'' THEN';
BEGIN
  IF position('A ZATCA e-invoice cannot be cancelled' IN v_def) > 0 THEN
    RETURN;   -- already patched
  END IF;
  IF position(v_anchor IN v_def) = 0 THEN
    RAISE EXCEPTION 'phase196: cancel_einvoice_document no longer has the expected guard; patch by hand';
  END IF;
  v_def := replace(v_def, v_anchor,
    'IF v_row.jurisdiction = ''SA_VAT'' THEN' || chr(10) ||
    '    RAISE EXCEPTION ''A ZATCA e-invoice cannot be cancelled. Issue a credit note to correct it.'' USING ERRCODE = ''P0001'';' || chr(10) ||
    '  END IF;' || chr(10) || '  ' || v_anchor);
  EXECUTE v_def;
END $patch$;

-- ── Check row (every value should be true) ─────────────────────────────────
SELECT
  position('A ZATCA e-invoice cannot be cancelled' IN pg_get_functiondef('public.cancel_einvoice_document(uuid, text)'::regprocedure)) > 0 AS cancel_guarded,
  has_function_privilege('authenticated', 'public.zatca_queue_document(uuid, uuid)', 'EXECUTE')                  AS queue_for_users,
  NOT has_function_privilege('authenticated', 'public.zatca_record_result(uuid, text, text, text, text, text, jsonb)', 'EXECUTE') AS result_server_only,
  NOT has_function_privilege('authenticated', 'public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text, text)', 'EXECUTE') AS record_server_only,
  NOT has_function_privilege('authenticated', 'public.zatca_retry_queue(int)', 'EXECUTE')                       AS retry_server_only,
  NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'zatca_record_document' AND pronargs = 9)                     AS old_record_gone,
  has_column_privilege('authenticated', 'public.zatca_devices', 'auto_retry', 'SELECT')                          AS auto_retry_visible;

COMMIT;
