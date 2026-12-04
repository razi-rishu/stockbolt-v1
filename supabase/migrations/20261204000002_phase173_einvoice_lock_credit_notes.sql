-- ════════════════════════════════════════════════════════════════════════════
-- phase173 — UAE e-invoicing E2: lock after sending + e-credit notes
--
-- 1. LOCK. Once a document's e-invoice is 'submitted' (sent), what was sent
--    can no longer change: the invoice / credit note header fields that the
--    e-invoice carries, and its lines. Voiding is a status change, so it is
--    refused too. The correction is a credit note (Doc 3 rule: corrections are
--    new documents). Lifts only if the e-invoice is cancelled — which a UAE
--    e-invoice can no longer be once sent (point 3); India IRNs still can.
--    Internal fields (salesperson, project, notes, warehouse, terms) stay
--    editable. Enforced by triggers, so every path is covered: the editor,
--    save_invoice_edit, void_invoice, the API and direct REST writes.
--
-- 2. E-CREDIT NOTES. e_invoice_documents gains credit_note_id (exactly one of
--    invoice_id / credit_note_id is set) and record_credit_note_einvoice()
--    snapshots a confirmed credit note's PINT AE file. A UAE e-credit note must
--    name the invoice it corrects. mark_einvoice_submitted() works for both.
--
-- 3. cancel_einvoice_document(): a SENT UAE e-invoice cannot be cancelled
--    (there is no cancel on the Peppol network; issue a credit note). Patched
--    from the live definition (md5 98039634…), only the guard is added.
--
-- No posting function, journal entry or ledger row changes. Additive except
-- invoice_id becoming nullable (every existing row keeps its invoice).
-- SAFE TO RE-RUN. UNDO: drop the four triggers and their functions, drop
-- record_credit_note_einvoice, restore cancel_einvoice_document from phase59,
-- and (only if no credit-note rows exist) drop credit_note_id + the check.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 2a. Register: credit notes ────────────────────────────────────────────
ALTER TABLE public.e_invoice_documents
  ADD COLUMN IF NOT EXISTS credit_note_id uuid REFERENCES public.credit_notes(id) ON DELETE CASCADE;
ALTER TABLE public.e_invoice_documents ALTER COLUMN invoice_id DROP NOT NULL;
ALTER TABLE public.e_invoice_documents DROP CONSTRAINT IF EXISTS e_invoice_documents_one_doc_chk;
ALTER TABLE public.e_invoice_documents ADD CONSTRAINT e_invoice_documents_one_doc_chk
  CHECK (num_nonnulls(invoice_id, credit_note_id) = 1);
CREATE UNIQUE INDEX IF NOT EXISTS e_invoice_documents_active_per_credit_note
  ON public.e_invoice_documents (credit_note_id)
  WHERE credit_note_id IS NOT NULL AND status NOT IN ('superseded','cancelled');
CREATE INDEX IF NOT EXISTS e_invoice_documents_credit_note_idx
  ON public.e_invoice_documents (credit_note_id);

-- Branch access: a credit-note row is visible when its credit note is
-- (same shape as global06 used for invoices).
DROP POLICY IF EXISTS branch_scope ON public.e_invoice_documents;
CREATE POLICY branch_scope ON public.e_invoice_documents AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public._branch_restricted()) = false
         OR EXISTS (SELECT 1 FROM public.invoices d WHERE d.id = e_invoice_documents.invoice_id)
         OR EXISTS (SELECT 1 FROM public.credit_notes c WHERE c.id = e_invoice_documents.credit_note_id))
  WITH CHECK ((SELECT public._branch_restricted()) = false
         OR EXISTS (SELECT 1 FROM public.invoices d WHERE d.id = e_invoice_documents.invoice_id)
         OR EXISTS (SELECT 1 FROM public.credit_notes c WHERE c.id = e_invoice_documents.credit_note_id));

-- ── 2b. record_credit_note_einvoice ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.record_credit_note_einvoice(
  p_credit_note_id uuid, p_format text, p_jurisdiction text, p_payload text, p_content_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_user     uuid := auth.uid();
  v_company  uuid := public.current_user_company_id();
  v_status   text;
  v_linked   uuid;
  v_existing public.e_invoice_documents%ROWTYPE;
  v_id       uuid;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('sales.write');

  IF p_format NOT IN ('india_gst_json','pint_ae_ubl') THEN
    RAISE EXCEPTION 'Unknown e-invoice format %.', p_format USING ERRCODE = 'P0001';
  END IF;
  IF p_jurisdiction NOT IN ('AE_VAT','IN_GST') THEN
    RAISE EXCEPTION 'Unknown e-invoice jurisdiction %.', p_jurisdiction USING ERRCODE = 'P0001';
  END IF;
  IF p_payload IS NULL OR length(p_payload) = 0 THEN
    RAISE EXCEPTION 'E-invoice payload is empty.' USING ERRCODE = 'P0001';
  END IF;

  SELECT status, linked_invoice_id INTO v_status, v_linked FROM public.credit_notes
    WHERE id = p_credit_note_id AND company_id = v_company
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credit note not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_status <> 'confirmed' THEN
    RAISE EXCEPTION 'An e-credit note requires a confirmed credit note (status is %).', v_status USING ERRCODE = 'P0001';
  END IF;
  -- PINT AE IBT-025: a UAE e-credit note names the invoice it corrects.
  IF p_jurisdiction = 'AE_VAT' AND v_linked IS NULL THEN
    RAISE EXCEPTION 'Link this credit note to the original invoice before making its e-credit note.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_existing FROM public.e_invoice_documents
    WHERE credit_note_id = p_credit_note_id AND status = 'submitted' FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION 'This e-credit note was already sent.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_existing FROM public.e_invoice_documents
    WHERE credit_note_id = p_credit_note_id AND status = 'generated' AND content_hash = p_content_hash FOR UPDATE;
  IF FOUND THEN
    RETURN jsonb_build_object('document_id', v_existing.id, 'status', 'generated', 'unchanged', true);
  END IF;

  UPDATE public.e_invoice_documents SET status = 'superseded', updated_at = now()
    WHERE credit_note_id = p_credit_note_id AND status = 'generated';

  INSERT INTO public.e_invoice_documents (
    company_id, credit_note_id, jurisdiction, format, status,
    payload, content_hash, generated_at, generated_by
  ) VALUES (
    v_company, p_credit_note_id, p_jurisdiction, p_format, 'generated',
    p_payload, p_content_hash, now(), v_user
  ) RETURNING id INTO v_id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'record_einvoice_document', 'e_invoice_document', v_id,
      jsonb_build_object('credit_note_id', p_credit_note_id, 'format', p_format, 'jurisdiction', p_jurisdiction));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('document_id', v_id, 'status', 'generated', 'unchanged', false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.record_credit_note_einvoice(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_credit_note_einvoice(uuid, text, text, text, text) TO authenticated, service_role;

-- ── 3. cancel_einvoice_document: a sent UAE e-invoice cannot be cancelled ──
CREATE OR REPLACE FUNCTION public.cancel_einvoice_document(p_document_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_row     public.e_invoice_documents%ROWTYPE;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('sales.write');

  SELECT * INTO v_row FROM public.e_invoice_documents
    WHERE id = p_document_id AND company_id = v_company
    FOR UPDATE;
  IF NOT FOUND OR v_row.status NOT IN ('generated','submitted') THEN
    RAISE EXCEPTION 'E-invoice cannot be cancelled from its current state.' USING ERRCODE = 'P0001';
  END IF;
  -- phase173 — Peppol has no cancel: once a UAE e-invoice is sent, the
  -- correction is a credit note. (India IRNs can still be cancelled.)
  IF v_row.status = 'submitted' AND v_row.jurisdiction = 'AE_VAT' THEN
    RAISE EXCEPTION 'A sent UAE e-invoice cannot be cancelled. Issue a credit note to correct it.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.e_invoice_documents SET
    status = 'cancelled', cancel_reason = p_reason,
    cancelled_at = now(), cancelled_by = v_user, updated_at = now()
    WHERE id = v_row.id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'cancel_einvoice_document', 'e_invoice_document', v_row.id,
      jsonb_build_object('invoice_id', v_row.invoice_id, 'credit_note_id', v_row.credit_note_id, 'reason', p_reason));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('document_id', v_row.id, 'status', 'cancelled');
END;
$function$;

-- ── 1. The lock ───────────────────────────────────────────────────────────
-- True when the document has a sent (submitted) e-invoice.
CREATE OR REPLACE FUNCTION public._einvoice_sent(p_invoice_id uuid, p_credit_note_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.e_invoice_documents e
     WHERE e.status = 'submitted'
       AND ((p_invoice_id IS NOT NULL AND e.invoice_id = p_invoice_id)
         OR (p_credit_note_id IS NOT NULL AND e.credit_note_id = p_credit_note_id)));
$fn$;
REVOKE ALL ON FUNCTION public._einvoice_sent(uuid, uuid) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.tg_einvoice_lock_header()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_new jsonb := to_jsonb(NEW);
  v_col text;
  v_cols text[] := CASE TG_TABLE_NAME
    WHEN 'invoices' THEN ARRAY['contact_id','invoice_number','date','due_date','currency','exchange_rate',
      'prices_inclusive','subtotal','discount_amount','tax_amount','round_off_amount','total_amount','status',
      'is_export','place_of_supply_code','transaction_flags','reference']
    ELSE ARRAY['contact_id','credit_note_number','linked_invoice_id','date','currency','exchange_rate','reason',
      'subtotal','discount_amount','tax_amount','round_off_amount','total_amount','status','restocking_fee']
  END;
BEGIN
  IF NOT public._einvoice_sent(
       CASE WHEN TG_TABLE_NAME = 'invoices' THEN OLD.id END,
       CASE WHEN TG_TABLE_NAME = 'credit_notes' THEN OLD.id END) THEN
    RETURN NEW;
  END IF;
  FOREACH v_col IN ARRAY v_cols LOOP
    IF (v_old -> v_col) IS DISTINCT FROM (v_new -> v_col) THEN
      RAISE EXCEPTION 'einvoice_locked: %',
        CASE WHEN TG_TABLE_NAME = 'invoices'
          THEN 'this invoice was sent as an e-invoice, so it can''t be changed or voided. Issue a credit note to correct it.'
          ELSE 'this credit note was sent as an e-credit note, so it can''t be changed or voided. Correct it with a new invoice or credit note.' END
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.tg_einvoice_lock_lines()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_row jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  v_inv uuid  := CASE WHEN TG_TABLE_NAME = 'invoice_items' THEN (v_row->>'invoice_id')::uuid END;
  v_cn  uuid  := CASE WHEN TG_TABLE_NAME = 'credit_note_items' THEN (v_row->>'credit_note_id')::uuid END;
BEGIN
  -- A parent being deleted (e.g. a company cascade) has nothing left to lock.
  IF v_inv IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.invoices WHERE id = v_inv) THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF v_cn IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.credit_notes WHERE id = v_cn) THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF public._einvoice_sent(v_inv, v_cn) THEN
    RAISE EXCEPTION 'einvoice_locked: %',
      CASE WHEN v_inv IS NOT NULL
        THEN 'this invoice was sent as an e-invoice, so its lines can''t be changed. Issue a credit note to correct it.'
        ELSE 'this credit note was sent as an e-credit note, so its lines can''t be changed. Correct it with a new invoice or credit note.' END
      USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$fn$;

DROP TRIGGER IF EXISTS invoices_einvoice_lock ON public.invoices;
CREATE TRIGGER invoices_einvoice_lock BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_einvoice_lock_header();
DROP TRIGGER IF EXISTS credit_notes_einvoice_lock ON public.credit_notes;
CREATE TRIGGER credit_notes_einvoice_lock BEFORE UPDATE ON public.credit_notes
  FOR EACH ROW EXECUTE FUNCTION public.tg_einvoice_lock_header();
DROP TRIGGER IF EXISTS invoice_items_einvoice_lock ON public.invoice_items;
CREATE TRIGGER invoice_items_einvoice_lock BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.tg_einvoice_lock_lines();
DROP TRIGGER IF EXISTS credit_note_items_einvoice_lock ON public.credit_note_items;
CREATE TRIGGER credit_note_items_einvoice_lock BEFORE INSERT OR UPDATE OR DELETE ON public.credit_note_items
  FOR EACH ROW EXECUTE FUNCTION public.tg_einvoice_lock_lines();

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM pg_trigger WHERE tgname IN
     ('invoices_einvoice_lock','credit_notes_einvoice_lock','invoice_items_einvoice_lock','credit_note_items_einvoice_lock')) AS lock_triggers,   -- expect 4
  (SELECT count(*) FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'e_invoice_documents' AND column_name = 'credit_note_id') AS credit_note_column,             -- expect 1
  (SELECT count(*) FROM pg_proc WHERE proname = 'record_credit_note_einvoice') AS credit_note_rpc,                                            -- expect 1
  (SELECT has_function_privilege('anon', 'public.record_credit_note_einvoice(uuid,text,text,text,text)', 'EXECUTE')) AS anon_can_call,        -- expect false
  (SELECT count(*) FROM public.e_invoice_documents WHERE invoice_id IS NULL AND credit_note_id IS NULL) AS orphan_rows;                       -- expect 0

COMMIT;
