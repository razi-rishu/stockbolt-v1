-- phase194 — ZATCA phase 2, part Z1: the document (country queue item 11).
--
-- Additive only. Nothing here signs, sends or changes an existing row:
--   1. Saudi national address parts on companies and contacts (ZATCA needs
--      street, building number, district, city and postal code).
--   2. zatca_devices — one ZATCA "EGS unit" per company: the invoice counter
--      (ICV) and the hash of the last invoice (PIH) that chain every e-invoice
--      to the one before it. Rows are created at onboarding (Z3); until then
--      the table is empty for everyone.
--   3. e_invoice_documents learns Saudi Arabia (SA_VAT / zatca_ubl) plus the
--      chain fields of each document.
--   4. zatca_record_document — the only way a document joins the chain.
--      Server only (service_role; the signing service of Z2 calls it), and it
--      refuses any company whose device is not onboarded, so it cannot run
--      for anyone before Z3.
--
-- Re-runnable: IF NOT EXISTS / DROP ... IF EXISTS / CREATE OR REPLACE.
-- UNDO (forward only): the new columns and table are unused by older code;
-- leaving them is harmless.

BEGIN;

-- ── 1. Saudi national address ──────────────────────────────────────────────
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS address_street          text,
  ADD COLUMN IF NOT EXISTS address_building_number text,
  ADD COLUMN IF NOT EXISTS address_district        text,
  ADD COLUMN IF NOT EXISTS address_postal          text;

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS address_building_number text,
  ADD COLUMN IF NOT EXISTS address_district        text;

COMMENT ON COLUMN public.companies.address_building_number IS 'phase194 — Saudi national address building number (4 digits), for ZATCA e-invoices';
COMMENT ON COLUMN public.companies.address_district        IS 'phase194 — district (CitySubdivisionName), for ZATCA e-invoices';
COMMENT ON COLUMN public.contacts.address_building_number  IS 'phase194 — Saudi national address building number (4 digits), for ZATCA standard invoices';
COMMENT ON COLUMN public.contacts.address_district         IS 'phase194 — district (CitySubdivisionName), for ZATCA standard invoices';

-- ── 2. ZATCA device (EGS unit), one per company ────────────────────────────
CREATE TABLE IF NOT EXISTS public.zatca_devices (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE RESTRICT,
  environment         text NOT NULL DEFAULT 'simulation'
                        CHECK (environment IN ('sandbox', 'simulation', 'production')),
  status              text NOT NULL DEFAULT 'not_onboarded'
                        CHECK (status IN ('not_onboarded', 'compliance', 'onboarded', 'revoked')),
  -- ICV of the last document in the chain; the next one is invoice_counter + 1.
  invoice_counter     bigint NOT NULL DEFAULT 0 CHECK (invoice_counter >= 0),
  -- PIH for the next document. The first document of a chain uses ZATCA's
  -- fixed value: base64 of the hex SHA-256 of "0".
  last_invoice_hash   text NOT NULL DEFAULT 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==',
  certificate         text,                -- ZATCA-issued certificate (public), Z3
  certificate_expires_at timestamptz,
  onboarded_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.zatca_devices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS zatca_devices_read ON public.zatca_devices;
CREATE POLICY zatca_devices_read ON public.zatca_devices
  FOR SELECT USING (company_id = public.current_user_company_id());
-- Read-only to users; every write goes through server functions (Z3).
REVOKE ALL ON public.zatca_devices FROM anon, authenticated;
GRANT SELECT ON public.zatca_devices TO authenticated;

DROP TRIGGER IF EXISTS zatca_devices_updated_at ON public.zatca_devices;
CREATE TRIGGER zatca_devices_updated_at BEFORE UPDATE ON public.zatca_devices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── 3. e_invoice_documents: Saudi Arabia + chain fields ────────────────────
ALTER TABLE public.e_invoice_documents DROP CONSTRAINT IF EXISTS e_invoice_documents_jurisdiction_check;
ALTER TABLE public.e_invoice_documents ADD CONSTRAINT e_invoice_documents_jurisdiction_check
  CHECK (jurisdiction = ANY (ARRAY['AE_VAT', 'IN_GST', 'SA_VAT']));
ALTER TABLE public.e_invoice_documents DROP CONSTRAINT IF EXISTS e_invoice_documents_format_check;
ALTER TABLE public.e_invoice_documents ADD CONSTRAINT e_invoice_documents_format_check
  CHECK (format = ANY (ARRAY['india_gst_json', 'pint_ae_ubl', 'zatca_ubl']));

ALTER TABLE public.e_invoice_documents
  ADD COLUMN IF NOT EXISTS zatca_kind         text CHECK (zatca_kind IN ('standard', 'simplified')),
  ADD COLUMN IF NOT EXISTS zatca_icv          bigint,
  ADD COLUMN IF NOT EXISTS zatca_pih          text,
  ADD COLUMN IF NOT EXISTS zatca_invoice_hash text,
  ADD COLUMN IF NOT EXISTS zatca_uuid         uuid;

-- One place in the chain per number, per company.
CREATE UNIQUE INDEX IF NOT EXISTS e_invoice_documents_zatca_icv
  ON public.e_invoice_documents (company_id, zatca_icv) WHERE zatca_icv IS NOT NULL;

-- ── 4. Join the chain (server only) ────────────────────────────────────────
-- The signing service builds the XML with the device's next ICV and PIH,
-- hashes it, then calls this. The device row is locked, and the ICV/PIH the
-- XML was built with must still be the next ones: if another document took
-- that place first, this refuses and the caller rebuilds with the new values.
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
     zatca_kind, zatca_icv, zatca_pih, zatca_invoice_hash, zatca_uuid)
  VALUES
    (p_company_id, p_invoice_id, p_credit_note_id, 'SA_VAT', 'zatca_ubl', 'generated', p_payload,
     encode(extensions.digest(p_payload, 'sha256'), 'hex'),
     p_kind, p_icv, p_pih, p_invoice_hash, p_uuid)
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

-- ── Check row (every value should be true) ─────────────────────────────────
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies'
     AND column_name IN ('address_street', 'address_building_number', 'address_district', 'address_postal')) = 4 AS company_address,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts'
     AND column_name IN ('address_building_number', 'address_district')) = 2                                  AS contact_address,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.zatca_devices'::regclass)                          AS devices_rls,
  pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'e_invoice_documents_format_check')) LIKE '%zatca_ubl%' AS format_widened,
  NOT has_function_privilege('authenticated',
    'public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text)', 'EXECUTE')        AS record_server_only,
  (SELECT count(*) FROM public.zatca_devices) = 0                                                             AS no_devices_yet;

COMMIT;
