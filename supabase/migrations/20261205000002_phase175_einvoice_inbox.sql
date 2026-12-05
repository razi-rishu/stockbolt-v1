-- ════════════════════════════════════════════════════════════════════════════
-- phase175 — UAE e-invoicing E4: receiving supplier e-invoices (the inbox)
--
-- Under the UAE mandate a supplier's e-invoice reaches us through our
-- company's Accredited Service Provider (ASP), which calls our webhook. This
-- migration stores what arrives and lets the user turn it into a bill:
--
--   einvoice_inbound_documents   one row per received document (the supplier's
--                                PINT AE XML kept exactly as received, plus the
--                                fields read from it); never edited by users
--
--   einvoice_record_inbound      SERVICE ROLE ONLY — the webhook stores a
--                                document: finds the company by the receiving
--                                Peppol ID, dedupes on the provider message id,
--                                matches the supplier by TRN / Peppol ID
--   record_inbound_einvoice      purchasing.write — marks a document as
--                                recorded, optionally linked to the bill made
--                                from it (the bill is created by the normal
--                                bill editor; this function never writes bills)
--   ignore_inbound_einvoice      purchasing.write — set aside with a reason
--   restore_inbound_einvoice     purchasing.write — back to the inbox
--
-- No posting function, journal entry or ledger row changes: a received
-- e-invoice only becomes accounting when the user saves the bill as usual.
-- Audit rows use the existing 'update' action (audit CHECK stays phase110).
-- SAFE TO RE-RUN. UNDO: drop the four functions and the table (it holds only
-- received copies; the bills made from them are ordinary bills).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS public.einvoice_inbound_documents (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  provider            text NOT NULL,
  provider_message_id text NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('invoice','credit_note')),
  format              text NOT NULL DEFAULT 'pint_ae_ubl',
  payload             text NOT NULL,
  content_hash        text,
  receiver_endpoint   text,
  supplier_endpoint   text,
  supplier_tax_id     text,
  supplier_name       text,
  document_number     text,
  issue_date          date,
  due_date            date,
  currency            text,
  tax_amount          numeric(18,2),
  total_amount        numeric(18,2),
  parsed              jsonb NOT NULL DEFAULT '{}'::jsonb,
  supplier_id         uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  status              text NOT NULL DEFAULT 'received' CHECK (status IN ('received','recorded','ignored')),
  vendor_bill_id      uuid REFERENCES public.vendor_bills(id) ON DELETE SET NULL,
  ignore_reason       text,
  handled_at          timestamptz,
  handled_by          uuid,
  received_at         timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_message_id)
);
CREATE INDEX IF NOT EXISTS einvoice_inbound_company_status_idx
  ON public.einvoice_inbound_documents (company_id, status, received_at DESC);
CREATE INDEX IF NOT EXISTS einvoice_inbound_supplier_idx ON public.einvoice_inbound_documents (supplier_id);
CREATE INDEX IF NOT EXISTS einvoice_inbound_bill_idx ON public.einvoice_inbound_documents (vendor_bill_id);

ALTER TABLE public.einvoice_inbound_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS einvoice_inbound_read ON public.einvoice_inbound_documents;
CREATE POLICY einvoice_inbound_read ON public.einvoice_inbound_documents
  FOR SELECT USING (company_id = public.current_user_company_id());
-- Read-only to the app: every change goes through the functions below.
REVOKE ALL ON public.einvoice_inbound_documents FROM anon, authenticated;
GRANT SELECT ON public.einvoice_inbound_documents TO authenticated;

-- ── Webhook: store one received document (service role only) ────────────
CREATE OR REPLACE FUNCTION public.einvoice_record_inbound(
  p_provider text, p_event_id text, p_message_id text, p_receiver text,
  p_kind text, p_payload text, p_content_hash text, p_parsed jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_new      boolean;
  v_company  uuid;
  v_supplier uuid;
  v_id       uuid;
  v_tax      text := nullif(trim(p_parsed->>'supplier_tax_id'), '');
  v_ep       text := nullif(trim(p_parsed->>'supplier_endpoint'), '');
BEGIN
  INSERT INTO public.einvoice_provider_events (provider, event_id, message_id, status, payload)
  VALUES (p_provider, p_event_id, p_message_id, 'document_received',
          jsonb_build_object('receiver', p_receiver, 'kind', p_kind, 'parsed', p_parsed))
  ON CONFLICT (provider, event_id) DO NOTHING
  RETURNING true INTO v_new;
  IF v_new IS NULL THEN
    RETURN jsonb_build_object('duplicate', true);
  END IF;

  IF p_kind NOT IN ('invoice','credit_note') OR coalesce(p_payload, '') = '' OR coalesce(p_message_id, '') = '' THEN
    RETURN jsonb_build_object('duplicate', false, 'stored', false, 'reason', 'incomplete');
  END IF;

  -- The receiving company: connected to this provider, and the document is
  -- addressed to its participant id (or its own Peppol ID).
  SELECT a.company_id INTO v_company
    FROM public.einvoice_provider_accounts a
    JOIN public.companies c ON c.id = a.company_id
   WHERE a.provider = p_provider AND a.status = 'connected'
     AND p_receiver IS NOT NULL
     AND (a.participant_id = p_receiver OR c.peppol_endpoint_id = p_receiver)
   ORDER BY (a.participant_id = p_receiver) DESC NULLS LAST
   LIMIT 1;
  IF v_company IS NULL THEN
    RETURN jsonb_build_object('duplicate', false, 'stored', false, 'reason', 'unknown_receiver');
  END IF;

  -- The supplier, when exactly one active supplier matches (TRN first).
  IF v_tax IS NOT NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN min(id::text)::uuid END INTO v_supplier
      FROM public.contacts
     WHERE company_id = v_company AND type IN ('supplier','both') AND coalesce(is_active, true)
       AND regexp_replace(coalesce(tax_id, ''), '\s', '', 'g') = regexp_replace(v_tax, '\s', '', 'g');
  END IF;
  IF v_supplier IS NULL AND v_ep IS NOT NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN min(id::text)::uuid END INTO v_supplier
      FROM public.contacts
     WHERE company_id = v_company AND type IN ('supplier','both') AND coalesce(is_active, true)
       AND peppol_endpoint_id = v_ep;
  END IF;

  INSERT INTO public.einvoice_inbound_documents (
    company_id, provider, provider_message_id, kind, payload, content_hash, receiver_endpoint,
    supplier_endpoint, supplier_tax_id, supplier_name, document_number, issue_date, due_date,
    currency, tax_amount, total_amount, parsed, supplier_id)
  VALUES (
    v_company, p_provider, p_message_id, p_kind, p_payload, p_content_hash, p_receiver,
    v_ep, v_tax, nullif(p_parsed->>'supplier_name', ''), nullif(p_parsed->>'number', ''),
    CASE WHEN p_parsed->>'issue_date' ~ '^\d{4}-\d{2}-\d{2}$' THEN (p_parsed->>'issue_date')::date END,
    CASE WHEN p_parsed->>'due_date'   ~ '^\d{4}-\d{2}-\d{2}$' THEN (p_parsed->>'due_date')::date END,
    nullif(p_parsed->>'currency', ''),
    CASE WHEN p_parsed->>'tax_total'   ~ '^-?\d+(\.\d+)?$' THEN (p_parsed->>'tax_total')::numeric END,
    CASE WHEN p_parsed->>'payable'     ~ '^-?\d+(\.\d+)?$' THEN (p_parsed->>'payable')::numeric END,
    coalesce(p_parsed, '{}'::jsonb), v_supplier)
  ON CONFLICT (provider, provider_message_id) DO NOTHING
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('duplicate', v_id IS NULL, 'stored', v_id IS NOT NULL,
                            'inbound_id', v_id, 'supplier_matched', v_supplier IS NOT NULL);
END;
$fn$;
REVOKE ALL ON FUNCTION public.einvoice_record_inbound(text, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.einvoice_record_inbound(text, text, text, text, text, text, text, jsonb) TO service_role;

-- ── App: mark recorded (optionally linked to the bill made from it) ──────
CREATE OR REPLACE FUNCTION public.record_inbound_einvoice(p_inbound_id uuid, p_vendor_bill_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_doc     public.einvoice_inbound_documents%ROWTYPE;
  v_bill    public.vendor_bills%ROWTYPE;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('purchasing.write');

  SELECT * INTO v_doc FROM public.einvoice_inbound_documents
   WHERE id = p_inbound_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Received e-invoice not found.' USING ERRCODE = 'P0001';
  END IF;

  IF p_vendor_bill_id IS NOT NULL THEN
    SELECT * INTO v_bill FROM public.vendor_bills WHERE id = p_vendor_bill_id AND company_id = v_company;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Bill not found.' USING ERRCODE = 'P0001';
    END IF;
    IF v_doc.kind <> 'invoice' THEN
      RAISE EXCEPTION 'A supplier credit note is not recorded as a bill.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Same call again (e.g. a retried save): nothing to do.
  IF v_doc.status = 'recorded' AND v_doc.vendor_bill_id IS NOT DISTINCT FROM p_vendor_bill_id THEN
    RETURN jsonb_build_object('inbound_id', v_doc.id, 'status', 'recorded', 'already', true);
  END IF;
  IF v_doc.status = 'recorded' AND v_doc.vendor_bill_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.vendor_bills b WHERE b.id = v_doc.vendor_bill_id AND b.status <> 'void') THEN
    RAISE EXCEPTION 'This e-invoice is already recorded as another bill.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.einvoice_inbound_documents
     SET status = 'recorded', vendor_bill_id = p_vendor_bill_id,
         supplier_id = coalesce(v_bill.supplier_id, supplier_id),
         ignore_reason = NULL, handled_at = now(), handled_by = v_user, updated_at = now()
   WHERE id = v_doc.id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'update', 'einvoice_inbound', v_doc.id,
      jsonb_build_object('step', 'recorded', 'vendor_bill_id', p_vendor_bill_id, 'document_number', v_doc.document_number));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('inbound_id', v_doc.id, 'status', 'recorded', 'already', false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.record_inbound_einvoice(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_inbound_einvoice(uuid, uuid) TO authenticated, service_role;

-- ── App: set aside / bring back ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ignore_inbound_einvoice(p_inbound_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_status  text;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('purchasing.write');
  IF coalesce(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'Give a reason.' USING ERRCODE = 'P0001';
  END IF;

  SELECT status INTO v_status FROM public.einvoice_inbound_documents
   WHERE id = p_inbound_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Received e-invoice not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_status <> 'received' THEN
    RAISE EXCEPTION 'Only an e-invoice still in the inbox can be set aside.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.einvoice_inbound_documents
     SET status = 'ignored', ignore_reason = trim(p_reason), handled_at = now(), handled_by = v_user, updated_at = now()
   WHERE id = p_inbound_id;
  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'update', 'einvoice_inbound', p_inbound_id,
      jsonb_build_object('step', 'ignored', 'reason', trim(p_reason)));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('inbound_id', p_inbound_id, 'status', 'ignored');
END;
$fn$;
REVOKE ALL ON FUNCTION public.ignore_inbound_einvoice(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ignore_inbound_einvoice(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.restore_inbound_einvoice(p_inbound_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_doc     public.einvoice_inbound_documents%ROWTYPE;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('purchasing.write');

  SELECT * INTO v_doc FROM public.einvoice_inbound_documents
   WHERE id = p_inbound_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Received e-invoice not found.' USING ERRCODE = 'P0001';
  END IF;
  -- A recorded one comes back only when its bill is gone or void.
  IF v_doc.status = 'recorded' AND v_doc.vendor_bill_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.vendor_bills b WHERE b.id = v_doc.vendor_bill_id AND b.status <> 'void') THEN
    RAISE EXCEPTION 'Void or delete the bill made from this e-invoice first.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.einvoice_inbound_documents
     SET status = 'received', vendor_bill_id = NULL, ignore_reason = NULL,
         handled_at = NULL, handled_by = NULL, updated_at = now()
   WHERE id = p_inbound_id;
  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'update', 'einvoice_inbound', p_inbound_id, jsonb_build_object('step', 'restored'));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('inbound_id', p_inbound_id, 'status', 'received');
END;
$fn$;
REVOKE ALL ON FUNCTION public.restore_inbound_einvoice(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_inbound_einvoice(uuid) TO authenticated, service_role;

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'einvoice_inbound_documents') AS table_added,   -- expect 1
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN
     ('einvoice_record_inbound','record_inbound_einvoice','ignore_inbound_einvoice','restore_inbound_einvoice')) AS functions_added, -- expect 4
  (has_function_privilege('authenticated', 'public.einvoice_record_inbound(text, text, text, text, text, text, text, jsonb)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.einvoice_record_inbound(text, text, text, text, text, text, text, jsonb)', 'EXECUTE')) AS clients_can_inject, -- expect false
  has_table_privilege('authenticated', 'public.einvoice_inbound_documents', 'INSERT') AS clients_can_insert;            -- expect false

COMMIT;
