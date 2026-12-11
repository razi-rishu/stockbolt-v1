-- phase195 — ZATCA phase 2, part Z3: onboarding (country queue item 11).
--
-- A Saudi company connects to ZATCA once: Settings → E-invoicing, it types
-- the one-time code (OTP) from its Fatoora portal, and the server
-- (api/zatca/onboard) makes a signing key and CSR, gets the compliance
-- certificate, passes ZATCA's six compliance checks and gets the production
-- certificate. This migration holds the result:
--   • the signing key and ZATCA's token + secret live in Supabase Vault
--     (encrypted; same as the UAE provider key, phase174). Only server
--     functions read them; users see status, environment and dates only.
--   • zatca_begin_onboarding — the user's step: checks rights and that the
--     company has everything ZATCA needs, before anything is sent.
--   • zatca_finish_onboarding / zatca_onboarding_failed / zatca_signing_material
--     — server only (service_role).
--   • documents remember which ZATCA environment they went to: a test
--     (simulation) chain and the live chain are separate, so moving from test
--     to live starts a new chain at ICV 1.
--
-- Additive and re-runnable. UNDO (forward only): nothing uses these until a
-- company onboards.

BEGIN;

-- ── 1. Device: onboarding fields (secret ids stay server-side) ─────────────
ALTER TABLE public.zatca_devices
  ADD COLUMN IF NOT EXISTS egs_serial           uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS key_secret_id        uuid,      -- vault: signing key (PEM)
  ADD COLUMN IF NOT EXISTS production_secret_id uuid,      -- vault: {"token","secret"} for the production CSID
  ADD COLUMN IF NOT EXISTS compliance_request_id text,
  ADD COLUMN IF NOT EXISTS checks               jsonb,     -- results of the six compliance checks
  ADD COLUMN IF NOT EXISTS last_error           text,
  ADD COLUMN IF NOT EXISTS last_attempt_at      timestamptz,
  ADD COLUMN IF NOT EXISTS onboarded_by         uuid REFERENCES auth.users(id);

-- Users read the device without the secret ids.
REVOKE ALL ON public.zatca_devices FROM anon, authenticated;
GRANT SELECT (id, company_id, environment, status, invoice_counter, certificate_expires_at, onboarded_at,
              onboarded_by, checks, last_error, last_attempt_at, created_at, updated_at)
  ON public.zatca_devices TO authenticated;

-- ── 2. Documents: which environment's chain they belong to ─────────────────
ALTER TABLE public.e_invoice_documents
  ADD COLUMN IF NOT EXISTS zatca_environment text CHECK (zatca_environment IN ('sandbox', 'simulation', 'production'));
DROP INDEX IF EXISTS public.e_invoice_documents_zatca_icv;
CREATE UNIQUE INDEX IF NOT EXISTS e_invoice_documents_zatca_env_icv
  ON public.e_invoice_documents (company_id, zatca_environment, zatca_icv) WHERE zatca_icv IS NOT NULL;

-- zatca_record_document (phase194) now records the environment too. Whole
-- body: phase194 is its only definition and nothing has called it yet.
CREATE OR REPLACE FUNCTION public.zatca_record_document(
  p_company_id     uuid,
  p_invoice_id     uuid,
  p_credit_note_id uuid,
  p_kind           text,
  p_icv            bigint,
  p_pih            text,
  p_invoice_hash   text,
  p_uuid           uuid,
  p_payload        text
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
  IF coalesce(p_invoice_hash, '') = '' OR coalesce(p_payload, '') = '' OR p_uuid IS NULL THEN
    RAISE EXCEPTION 'zatca_record_document: hash, payload and uuid are required';
  END IF;
  IF p_invoice_id IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM public.invoices WHERE id = p_invoice_id AND company_id = p_company_id) THEN
    RAISE EXCEPTION 'zatca_record_document: invoice not found for this company';
  END IF;
  IF p_credit_note_id IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM public.credit_notes WHERE id = p_credit_note_id AND company_id = p_company_id) THEN
    RAISE EXCEPTION 'zatca_record_document: credit note not found for this company';
  END IF;

  SELECT * INTO d FROM public.zatca_devices WHERE company_id = p_company_id FOR UPDATE;
  IF NOT FOUND OR d.status <> 'onboarded' THEN
    RAISE EXCEPTION 'zatca_record_document: this company is not onboarded with ZATCA';
  END IF;
  IF p_icv <> d.invoice_counter + 1 OR p_pih <> d.last_invoice_hash THEN
    RAISE EXCEPTION 'zatca_record_document: chain moved (next ICV %, built with %); rebuild and retry',
      d.invoice_counter + 1, p_icv USING ERRCODE = 'serialization_failure';
  END IF;

  INSERT INTO public.e_invoice_documents
    (company_id, invoice_id, credit_note_id, jurisdiction, format, status, payload, content_hash,
     zatca_kind, zatca_icv, zatca_pih, zatca_invoice_hash, zatca_uuid, zatca_environment)
  VALUES
    (p_company_id, p_invoice_id, p_credit_note_id, 'SA_VAT', 'zatca_ubl', 'generated', p_payload,
     encode(extensions.digest(p_payload, 'sha256'), 'hex'),
     p_kind, p_icv, p_pih, p_invoice_hash, p_uuid, d.environment)
  RETURNING id INTO v_id;

  UPDATE public.zatca_devices
     SET invoice_counter = p_icv, last_invoice_hash = p_invoice_hash
   WHERE id = d.id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text)
  TO service_role;

-- ── 3. The user's step: rights + readiness, before anything is sent ────────
-- Returns what the server needs for the CSR and the sample documents.
-- Errors start with "zatca:" and a code the screen translates.
CREATE OR REPLACE FUNCTION public.zatca_begin_onboarding(p_environment text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user    uuid := auth.uid();
  v_company uuid := public.current_user_company_id();
  c         public.companies%ROWTYPE;
  d         public.zatca_devices%ROWTYPE;
  v_missing text[] := '{}';
BEGIN
  IF v_user IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('settings.write');
  IF p_environment NOT IN ('sandbox', 'simulation', 'production') THEN
    RAISE EXCEPTION 'zatca:bad_environment' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO c FROM public.companies WHERE id = v_company;
  IF c.country_code IS DISTINCT FROM 'SA' THEN
    RAISE EXCEPTION 'zatca:not_saudi' USING ERRCODE = 'P0001';
  END IF;
  IF NOT coalesce(c.is_tax_registered, false) OR coalesce(c.tax_id, '') !~ '^3[0-9]{13}3$' THEN v_missing := array_append(v_missing, 'vat'); END IF;
  IF coalesce(trim(c.registration_number), '') = '' THEN v_missing := array_append(v_missing, 'cr'); END IF;
  IF coalesce(trim(c.address_street), '') = '' THEN v_missing := array_append(v_missing, 'street'); END IF;
  IF coalesce(c.address_building_number, '') !~ '^[0-9]{4}$' THEN v_missing := array_append(v_missing, 'building_number'); END IF;
  IF coalesce(trim(c.address_district), '') = '' THEN v_missing := array_append(v_missing, 'district'); END IF;
  IF coalesce(trim(c.city), '') = '' THEN v_missing := array_append(v_missing, 'city'); END IF;
  IF coalesce(c.address_postal, '') !~ '^[0-9]{5}$' THEN v_missing := array_append(v_missing, 'postal_code'); END IF;
  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'zatca:missing:%', array_to_string(v_missing, ',') USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.zatca_devices (company_id, environment) VALUES (v_company, p_environment)
    ON CONFLICT (company_id) DO NOTHING;
  SELECT * INTO d FROM public.zatca_devices WHERE company_id = v_company FOR UPDATE;
  -- Once live, a company does not go back to a test environment.
  IF d.status = 'onboarded' AND d.environment = 'production' AND p_environment <> 'production' THEN
    RAISE EXCEPTION 'zatca:already_live' USING ERRCODE = 'P0001';
  END IF;
  -- One attempt at a time: each one uses the taxpayer's OTP at ZATCA.
  IF d.last_attempt_at IS NOT NULL AND d.last_attempt_at > now() - interval '20 seconds' THEN
    RAISE EXCEPTION 'zatca:busy' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.zatca_devices SET last_attempt_at = now(), last_error = NULL WHERE id = d.id;

  RETURN jsonb_build_object(
    'company_id', v_company, 'user_id', v_user, 'environment', p_environment, 'egs_serial', d.egs_serial,
    'taxpayer_name', coalesce(nullif(trim(c.legal_name), ''), c.name), 'vat_number', c.tax_id,
    'cr_number', trim(c.registration_number), 'street', trim(c.address_street),
    'building_number', c.address_building_number, 'district', trim(c.address_district),
    'city', trim(c.city), 'postal_code', c.address_postal);
END $$;
REVOKE ALL ON FUNCTION public.zatca_begin_onboarding(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.zatca_begin_onboarding(text) TO authenticated, service_role;

-- ── 4. Server: store the result ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.zatca_finish_onboarding(
  p_company_id    uuid,
  p_environment   text,
  p_private_key   text,
  p_token         text,
  p_secret        text,
  p_certificate   text,
  p_expires_at    timestamptz,
  p_compliance_request_id text,
  p_checks        jsonb,
  p_user          uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  d     public.zatca_devices%ROWTYPE;
  v_key uuid;
  v_csid uuid;
  v_creds text := jsonb_build_object('token', p_token, 'secret', p_secret)::text;
  v_tag text := 'zatca_' || p_company_id::text || '_' || extract(epoch FROM now())::bigint;
BEGIN
  IF p_environment NOT IN ('sandbox', 'simulation', 'production')
     OR coalesce(p_private_key, '') = '' OR coalesce(p_token, '') = '' OR coalesce(p_secret, '') = '' OR coalesce(p_certificate, '') = '' THEN
    RAISE EXCEPTION 'zatca_finish_onboarding: missing values';
  END IF;
  SELECT * INTO d FROM public.zatca_devices WHERE company_id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'zatca_finish_onboarding: no device for this company'; END IF;

  -- New secrets replace the old ones (a renewed certificate comes with a new key).
  IF d.key_secret_id IS NOT NULL THEN
    PERFORM vault.update_secret(d.key_secret_id, p_private_key);
    v_key := d.key_secret_id;
  ELSE
    v_key := vault.create_secret(p_private_key, v_tag || '_key', 'ZATCA signing key');
  END IF;
  IF d.production_secret_id IS NOT NULL THEN
    PERFORM vault.update_secret(d.production_secret_id, v_creds);
    v_csid := d.production_secret_id;
  ELSE
    v_csid := vault.create_secret(v_creds, v_tag || '_csid', 'ZATCA production token and secret');
  END IF;

  UPDATE public.zatca_devices SET
    status = 'onboarded',
    environment = p_environment,
    certificate = p_certificate,
    certificate_expires_at = p_expires_at,
    compliance_request_id = p_compliance_request_id,
    key_secret_id = v_key,
    production_secret_id = v_csid,
    checks = p_checks,
    last_error = NULL,
    onboarded_at = now(),
    onboarded_by = p_user,
    -- A different environment is a different chain: start again at ICV 1.
    invoice_counter = CASE WHEN d.environment = p_environment AND d.status = 'onboarded' THEN d.invoice_counter ELSE 0 END,
    last_invoice_hash = CASE WHEN d.environment = p_environment AND d.status = 'onboarded' THEN d.last_invoice_hash
                             ELSE 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==' END
  WHERE id = d.id;
END $$;
REVOKE ALL ON FUNCTION public.zatca_finish_onboarding(uuid, text, text, text, text, text, timestamptz, text, jsonb, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_finish_onboarding(uuid, text, text, text, text, text, timestamptz, text, jsonb, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.zatca_onboarding_failed(p_company_id uuid, p_error text, p_checks jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE public.zatca_devices
     SET last_error = left(coalesce(p_error, 'unknown error'), 2000), checks = coalesce(p_checks, checks)
   WHERE company_id = p_company_id;
END $$;
REVOKE ALL ON FUNCTION public.zatca_onboarding_failed(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_onboarding_failed(uuid, text, jsonb) TO service_role;

-- ── 5. Server: what signing and sending need (Z4) ──────────────────────────
CREATE OR REPLACE FUNCTION public.zatca_signing_material(p_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  d public.zatca_devices%ROWTYPE;
  v_key text;
  v_creds jsonb;
BEGIN
  SELECT * INTO d FROM public.zatca_devices WHERE company_id = p_company_id;
  IF NOT FOUND OR d.status <> 'onboarded' THEN
    RAISE EXCEPTION 'zatca_signing_material: this company is not onboarded with ZATCA';
  END IF;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE id = d.key_secret_id;
  SELECT decrypted_secret::jsonb INTO v_creds FROM vault.decrypted_secrets WHERE id = d.production_secret_id;
  IF v_key IS NULL OR v_creds IS NULL THEN
    RAISE EXCEPTION 'zatca_signing_material: the stored key or certificate is missing';
  END IF;
  RETURN jsonb_build_object(
    'environment', d.environment, 'private_key', v_key, 'token', v_creds->>'token', 'secret', v_creds->>'secret',
    'certificate', d.certificate, 'certificate_expires_at', d.certificate_expires_at,
    'invoice_counter', d.invoice_counter, 'last_invoice_hash', d.last_invoice_hash);
END $$;
REVOKE ALL ON FUNCTION public.zatca_signing_material(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zatca_signing_material(uuid) TO service_role;

-- ── Check row (every value should be true) ─────────────────────────────────
SELECT
  NOT has_column_privilege('authenticated', 'public.zatca_devices', 'key_secret_id', 'SELECT')        AS key_id_hidden,
  NOT has_column_privilege('authenticated', 'public.zatca_devices', 'production_secret_id', 'SELECT') AS csid_id_hidden,
  has_column_privilege('authenticated', 'public.zatca_devices', 'status', 'SELECT')                   AS status_visible,
  has_function_privilege('authenticated', 'public.zatca_begin_onboarding(text)', 'EXECUTE')           AS begin_for_users,
  NOT has_function_privilege('authenticated', 'public.zatca_signing_material(uuid)', 'EXECUTE')       AS material_server_only,
  NOT has_function_privilege('anon', 'public.zatca_begin_onboarding(text)', 'EXECUTE')                AS begin_not_anon,
  EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'e_invoice_documents_zatca_env_icv')              AS env_chain_index;

COMMIT;
