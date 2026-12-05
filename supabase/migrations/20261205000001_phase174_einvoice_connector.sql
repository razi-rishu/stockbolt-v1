-- ════════════════════════════════════════════════════════════════════════════
-- phase174 — UAE e-invoicing E3: provider connector (send queue + results)
--
-- The Vercel functions in api/einvoice/ send an e-invoice to the company's
-- Accredited Service Provider (ASP) and record what came back. This migration
-- gives them a safe place to work:
--
--   einvoice_provider_accounts  one provider per company; the API key lives in
--                               Supabase Vault (encrypted), never in this table
--                               and never readable by the browser
--   e_invoice_documents         two new states: 'sending' (the queue — locked
--                               like a sent document) and 'rejected' (unlocked,
--                               fix and regenerate); provider + message id +
--                               attempt counters
--   einvoice_send_attempts      one row per try (what happened, the reply)
--   einvoice_provider_events    raw status callbacks, deduped per provider
--
--   set_einvoice_provider / disconnect_einvoice_provider   settings.write
--   queue_einvoice_send                                     sales.write
--   einvoice_claim_send / einvoice_record_send_result /
--   einvoice_record_webhook                                 SERVICE ROLE ONLY
--
-- The service-only functions return or write secrets and provider results, so
-- EXECUTE is revoked from PUBLIC, anon and authenticated (Finding E rule).
-- No posting function, journal entry or ledger row changes.
-- SAFE TO RE-RUN. UNDO: drop the functions, the three tables, the two new
-- columns groups on e_invoice_documents (none hold accounting data), and put
-- back the phase59 status check + phase173 active indexes and _einvoice_sent.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── e_invoice_documents: new states and provider fields ───────────────────
ALTER TABLE public.e_invoice_documents DROP CONSTRAINT IF EXISTS e_invoice_documents_status_check;
ALTER TABLE public.e_invoice_documents ADD CONSTRAINT e_invoice_documents_status_check
  CHECK (status IN ('generated','sending','submitted','rejected','cancelled','superseded'));
ALTER TABLE public.e_invoice_documents ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE public.e_invoice_documents ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE public.e_invoice_documents ADD COLUMN IF NOT EXISTS send_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.e_invoice_documents ADD COLUMN IF NOT EXISTS last_send_at timestamptz;
CREATE INDEX IF NOT EXISTS e_invoice_documents_provider_msg_idx
  ON public.e_invoice_documents (provider, provider_message_id) WHERE provider_message_id IS NOT NULL;

-- A rejected document is history: a fresh one may be generated beside it.
DROP INDEX IF EXISTS public.e_invoice_documents_active_per_invoice;
CREATE UNIQUE INDEX e_invoice_documents_active_per_invoice
  ON public.e_invoice_documents (invoice_id)
  WHERE invoice_id IS NOT NULL AND status NOT IN ('superseded','cancelled','rejected');
DROP INDEX IF EXISTS public.e_invoice_documents_active_per_credit_note;
CREATE UNIQUE INDEX e_invoice_documents_active_per_credit_note
  ON public.e_invoice_documents (credit_note_id)
  WHERE credit_note_id IS NOT NULL AND status NOT IN ('superseded','cancelled','rejected');

-- 'sending' locks the document exactly like 'submitted' (phase173 lock).
CREATE OR REPLACE FUNCTION public._einvoice_sent(p_invoice_id uuid, p_credit_note_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.e_invoice_documents e
     WHERE e.status IN ('submitted','sending')
       AND ((p_invoice_id IS NOT NULL AND e.invoice_id = p_invoice_id)
         OR (p_credit_note_id IS NOT NULL AND e.credit_note_id = p_credit_note_id)));
$fn$;
REVOKE ALL ON FUNCTION public._einvoice_sent(uuid, uuid) FROM PUBLIC, anon;

-- No new snapshot while one is on its way to the provider.
CREATE OR REPLACE FUNCTION public.tg_einvoice_no_regenerate_while_sending()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.e_invoice_documents e
              WHERE e.status = 'sending'
                AND ((NEW.invoice_id IS NOT NULL AND e.invoice_id = NEW.invoice_id)
                  OR (NEW.credit_note_id IS NOT NULL AND e.credit_note_id = NEW.credit_note_id))) THEN
    RAISE EXCEPTION 'This e-invoice is being sent to your service provider. Wait for the result.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS e_invoice_documents_no_regen_while_sending ON public.e_invoice_documents;
CREATE TRIGGER e_invoice_documents_no_regen_while_sending BEFORE INSERT ON public.e_invoice_documents
  FOR EACH ROW EXECUTE FUNCTION public.tg_einvoice_no_regenerate_while_sending();

-- ── Provider account (one per company) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.einvoice_provider_accounts (
  company_id     uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  provider       text NOT NULL CHECK (provider IN ('mock')),   -- real ASPs added in E6
  environment    text NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox','production')),
  participant_id text,                                         -- id the ASP assigned, if any
  secret_id      uuid,                                         -- vault.secrets id of the API key
  status         text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','disconnected')),
  connected_at   timestamptz NOT NULL DEFAULT now(),
  connected_by   uuid,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.einvoice_provider_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS einvoice_provider_accounts_read ON public.einvoice_provider_accounts;
CREATE POLICY einvoice_provider_accounts_read ON public.einvoice_provider_accounts
  FOR SELECT USING (company_id = public.current_user_company_id());
REVOKE ALL ON public.einvoice_provider_accounts FROM anon, authenticated;
-- Everything except the vault pointer.
GRANT SELECT (company_id, provider, environment, participant_id, status, connected_at, connected_by, updated_at)
  ON public.einvoice_provider_accounts TO authenticated;

-- ── Attempt log + provider events ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.einvoice_send_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  document_id  uuid NOT NULL REFERENCES public.e_invoice_documents(id) ON DELETE CASCADE,
  provider     text NOT NULL,
  outcome      text NOT NULL CHECK (outcome IN ('accepted','rejected','error')),
  message_id   text,
  error        text,
  response     jsonb,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS einvoice_send_attempts_doc_idx ON public.einvoice_send_attempts (document_id, attempted_at DESC);
CREATE INDEX IF NOT EXISTS einvoice_send_attempts_company_idx ON public.einvoice_send_attempts (company_id);
ALTER TABLE public.einvoice_send_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS einvoice_send_attempts_read ON public.einvoice_send_attempts;
CREATE POLICY einvoice_send_attempts_read ON public.einvoice_send_attempts
  FOR SELECT USING (company_id = public.current_user_company_id());
REVOKE ALL ON public.einvoice_send_attempts FROM anon, authenticated;
GRANT SELECT ON public.einvoice_send_attempts TO authenticated;

CREATE TABLE IF NOT EXISTS public.einvoice_provider_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider    text NOT NULL,
  event_id    text NOT NULL,
  message_id  text,
  status      text,
  payload     jsonb NOT NULL,
  document_id uuid REFERENCES public.e_invoice_documents(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);
CREATE INDEX IF NOT EXISTS einvoice_provider_events_document_idx ON public.einvoice_provider_events (document_id);
ALTER TABLE public.einvoice_provider_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.einvoice_provider_events FROM anon, authenticated;   -- server only

-- ── Settings: connect / disconnect (settings.write) ──────────────────────
CREATE OR REPLACE FUNCTION public.set_einvoice_provider(
  p_provider text, p_environment text DEFAULT 'sandbox', p_api_key text DEFAULT NULL, p_participant_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_row     public.einvoice_provider_accounts%ROWTYPE;
  v_secret  uuid;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('settings.write');
  IF p_provider NOT IN ('mock') THEN
    RAISE EXCEPTION 'Unknown e-invoicing provider %.', p_provider USING ERRCODE = 'P0001';
  END IF;
  IF p_environment NOT IN ('sandbox','production') THEN
    RAISE EXCEPTION 'Unknown environment %.', p_environment USING ERRCODE = 'P0001';
  END IF;
  -- The pretend provider is for testing only.
  IF p_provider = 'mock' AND p_environment <> 'sandbox' THEN
    RAISE EXCEPTION 'The pretend provider only runs in the test environment.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row FROM public.einvoice_provider_accounts WHERE company_id = v_company FOR UPDATE;
  v_secret := v_row.secret_id;
  -- A new key replaces the old one in Vault; no key keeps what was there.
  IF p_api_key IS NOT NULL AND length(trim(p_api_key)) > 0 THEN
    IF v_secret IS NOT NULL THEN
      PERFORM vault.update_secret(v_secret, trim(p_api_key));
    ELSE
      v_secret := vault.create_secret(trim(p_api_key), 'einvoice_' || v_company::text || '_' || extract(epoch FROM now())::bigint,
                                      'E-invoicing provider API key');
    END IF;
  END IF;

  INSERT INTO public.einvoice_provider_accounts AS a
    (company_id, provider, environment, participant_id, secret_id, status, connected_at, connected_by, updated_at)
  VALUES (v_company, p_provider, p_environment, NULLIF(trim(p_participant_id), ''), v_secret, 'connected', now(), v_user, now())
  ON CONFLICT (company_id) DO UPDATE SET
    provider = EXCLUDED.provider, environment = EXCLUDED.environment,
    participant_id = EXCLUDED.participant_id, secret_id = EXCLUDED.secret_id,
    status = 'connected', connected_at = now(), connected_by = v_user, updated_at = now();

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'update', 'einvoice_provider', v_company,
      jsonb_build_object('step', 'connect', 'provider', p_provider, 'environment', p_environment, 'key_changed', p_api_key IS NOT NULL));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('provider', p_provider, 'environment', p_environment, 'status', 'connected');
END;
$fn$;
REVOKE ALL ON FUNCTION public.set_einvoice_provider(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_einvoice_provider(text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.disconnect_einvoice_provider()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_secret  uuid;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('settings.write');
  SELECT secret_id INTO v_secret FROM public.einvoice_provider_accounts WHERE company_id = v_company FOR UPDATE;
  IF v_secret IS NOT NULL THEN
    DELETE FROM vault.secrets WHERE id = v_secret;   -- the key is gone, not just hidden
  END IF;
  UPDATE public.einvoice_provider_accounts
     SET status = 'disconnected', secret_id = NULL, updated_at = now()
   WHERE company_id = v_company;
  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'delete', 'einvoice_provider', v_company, jsonb_build_object('step', 'disconnect'));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('status', 'disconnected');
END;
$fn$;
REVOKE ALL ON FUNCTION public.disconnect_einvoice_provider() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disconnect_einvoice_provider() TO authenticated, service_role;

-- ── Queue a send (sales.write) ────────────────────────────────────────────
-- generated → sending (locks the document). Calling it again while sending is
-- a no-op that returns 'sending', so a double click never sends twice.
CREATE OR REPLACE FUNCTION public.queue_einvoice_send(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  v_doc     public.e_invoice_documents%ROWTYPE;
  v_acct    public.einvoice_provider_accounts%ROWTYPE;
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('sales.write');

  SELECT * INTO v_acct FROM public.einvoice_provider_accounts WHERE company_id = v_company;
  IF NOT FOUND OR v_acct.status <> 'connected' THEN
    RAISE EXCEPTION 'Connect an e-invoicing service provider first (Settings → Company).' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_doc FROM public.e_invoice_documents
    WHERE id = p_document_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'E-invoice not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_doc.status = 'sending' THEN
    RETURN jsonb_build_object('document_id', v_doc.id, 'status', 'sending', 'already', true);
  END IF;
  IF v_doc.status <> 'generated' THEN
    RAISE EXCEPTION 'This e-invoice cannot be sent from its current state (%).', v_doc.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.e_invoice_documents
     SET status = 'sending', provider = v_acct.provider, error_message = NULL, updated_at = now()
   WHERE id = v_doc.id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company, v_user, 'update', 'e_invoice_document', v_doc.id,
      jsonb_build_object('step', 'queue_send', 'provider', v_acct.provider, 'invoice_id', v_doc.invoice_id, 'credit_note_id', v_doc.credit_note_id));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('document_id', v_doc.id, 'status', 'sending', 'already', false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.queue_einvoice_send(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.queue_einvoice_send(uuid) TO authenticated, service_role;

-- ── Server only: claim, record result, record webhook ────────────────────
-- Returns what the connector needs to send, including the decrypted key.
CREATE OR REPLACE FUNCTION public.einvoice_claim_send(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_doc  public.e_invoice_documents%ROWTYPE;
  v_acct public.einvoice_provider_accounts%ROWTYPE;
  v_key  text;
BEGIN
  SELECT * INTO v_doc FROM public.e_invoice_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'sending' THEN
    RETURN jsonb_build_object('claimed', false, 'status', v_doc.status);
  END IF;
  SELECT * INTO v_acct FROM public.einvoice_provider_accounts WHERE company_id = v_doc.company_id;
  IF NOT FOUND OR v_acct.status <> 'connected' THEN
    RETURN jsonb_build_object('claimed', false, 'status', 'no_provider');
  END IF;
  IF v_acct.secret_id IS NOT NULL THEN
    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE id = v_acct.secret_id;
  END IF;
  UPDATE public.e_invoice_documents
     SET send_attempts = send_attempts + 1, last_send_at = now(), updated_at = now()
   WHERE id = v_doc.id;
  RETURN jsonb_build_object(
    'claimed', true, 'document_id', v_doc.id, 'company_id', v_doc.company_id,
    'kind', CASE WHEN v_doc.credit_note_id IS NOT NULL THEN 'credit_note' ELSE 'invoice' END,
    'format', v_doc.format, 'payload', v_doc.payload, 'content_hash', v_doc.content_hash,
    'provider', v_acct.provider, 'environment', v_acct.environment,
    'participant_id', v_acct.participant_id, 'api_key', v_key,
    'attempt', v_doc.send_attempts + 1);
END;
$fn$;
REVOKE ALL ON FUNCTION public.einvoice_claim_send(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.einvoice_claim_send(uuid) TO service_role;

-- accepted → submitted (sent, locked) · rejected → rejected (unlocked)
-- error → stays sending, so it can be retried; the reason is kept.
CREATE OR REPLACE FUNCTION public.einvoice_record_send_result(
  p_document_id uuid, p_outcome text, p_message_id text DEFAULT NULL, p_reference text DEFAULT NULL,
  p_error text DEFAULT NULL, p_response jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_doc public.e_invoice_documents%ROWTYPE;
BEGIN
  IF p_outcome NOT IN ('accepted','rejected','error') THEN
    RAISE EXCEPTION 'Unknown send outcome %.', p_outcome USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_doc FROM public.e_invoice_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'E-invoice not found.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.einvoice_send_attempts (company_id, document_id, provider, outcome, message_id, error, response)
  VALUES (v_doc.company_id, v_doc.id, COALESCE(v_doc.provider, 'unknown'), p_outcome, p_message_id, p_error, p_response);

  -- A late reply for a document no longer in flight is logged, not applied.
  IF v_doc.status <> 'sending' THEN
    RETURN jsonb_build_object('document_id', v_doc.id, 'status', v_doc.status, 'applied', false);
  END IF;

  IF p_outcome = 'accepted' THEN
    UPDATE public.e_invoice_documents SET
      status = 'submitted', provider_message_id = COALESCE(p_message_id, provider_message_id),
      reference_number = COALESCE(p_reference, p_message_id, reference_number),
      submitted_at = now(), error_message = NULL, updated_at = now()
     WHERE id = v_doc.id;
  ELSIF p_outcome = 'rejected' THEN
    UPDATE public.e_invoice_documents SET
      status = 'rejected', provider_message_id = COALESCE(p_message_id, provider_message_id),
      error_message = COALESCE(p_error, 'Rejected by the service provider.'), updated_at = now()
     WHERE id = v_doc.id;
  ELSE
    UPDATE public.e_invoice_documents SET
      provider_message_id = COALESCE(p_message_id, provider_message_id),
      error_message = COALESCE(p_error, 'The service provider could not be reached.'), updated_at = now()
     WHERE id = v_doc.id;
  END IF;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_doc.company_id, NULL, 'update', 'e_invoice_document', v_doc.id,
      jsonb_build_object('step', 'send_result', 'outcome', p_outcome, 'message_id', p_message_id, 'error', p_error));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN jsonb_build_object('document_id', v_doc.id, 'outcome', p_outcome, 'applied', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.einvoice_record_send_result(uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.einvoice_record_send_result(uuid, text, text, text, text, jsonb) TO service_role;

-- A provider's status callback. Deduped on (provider, event_id): a replayed
-- event is acknowledged and ignored.
CREATE OR REPLACE FUNCTION public.einvoice_record_webhook(
  p_provider text, p_event_id text, p_message_id text, p_status text, p_payload jsonb,
  p_reference text DEFAULT NULL, p_error text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_doc_id uuid;
  v_new    boolean;
BEGIN
  SELECT id INTO v_doc_id FROM public.e_invoice_documents
   WHERE provider = p_provider AND provider_message_id = p_message_id
   ORDER BY generated_at DESC LIMIT 1;

  INSERT INTO public.einvoice_provider_events (provider, event_id, message_id, status, payload, document_id)
  VALUES (p_provider, p_event_id, p_message_id, p_status, p_payload, v_doc_id)
  ON CONFLICT (provider, event_id) DO NOTHING
  RETURNING true INTO v_new;
  IF v_new IS NULL THEN
    RETURN jsonb_build_object('duplicate', true);
  END IF;
  IF v_doc_id IS NULL OR p_status NOT IN ('accepted','rejected') THEN
    RETURN jsonb_build_object('duplicate', false, 'applied', false);
  END IF;
  RETURN public.einvoice_record_send_result(v_doc_id, p_status, p_message_id, p_reference, p_error, p_payload);
END;
$fn$;
REVOKE ALL ON FUNCTION public.einvoice_record_webhook(text, text, text, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.einvoice_record_webhook(text, text, text, text, jsonb, text, text) TO service_role;

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'
     AND tablename IN ('einvoice_provider_accounts','einvoice_send_attempts','einvoice_provider_events')) AS tables_added,          -- expect 3
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN
     ('set_einvoice_provider','disconnect_einvoice_provider','queue_einvoice_send',
      'einvoice_claim_send','einvoice_record_send_result','einvoice_record_webhook')) AS functions_added,                         -- expect 6
  (has_function_privilege('authenticated', 'public.einvoice_claim_send(uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.einvoice_claim_send(uuid)', 'EXECUTE')) AS clients_can_read_keys,                   -- expect false
  (has_column_privilege('authenticated', 'public.einvoice_provider_accounts', 'secret_id', 'SELECT')) AS clients_see_secret_ref, -- expect false
  (SELECT count(*) FROM public.e_invoice_documents WHERE status NOT IN
     ('generated','sending','submitted','rejected','cancelled','superseded')) AS bad_status_rows;                                  -- expect 0

COMMIT;
