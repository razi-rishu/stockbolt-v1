-- ════════════════════════════════════════════════════════════════════════════
-- phase172 — UAE e-invoicing data (E1)
--
-- The data a PINT AE e-invoice needs that StockBolt did not hold yet
-- (docs/E1_UAE_EINVOICE_FIELD_MAP_2026-12-04.md):
--   companies  peppol_endpoint_id, emirate_code, registration_type
--   contacts   peppol_endpoint_id, emirate_code, is_free_zone
--   invoices   transaction_flags (PINT AE BTAE-02: eight 0/1 positions)
--   invoice_items / products  exemption reason (AE-Exempt, when VAT category E)
--   (credit notes: BTAE-03 reason comes from the existing credit_notes.reason)
--
-- Additive only: every column is nullable or has a default, so existing rows
-- and every existing screen keep working. No posting function, trigger, RLS
-- policy or grant changes; nothing here touches the ledger or stock.
--
-- SAFE TO RE-RUN (ADD COLUMN IF NOT EXISTS; constraints dropped and re-added).
-- UNDO: drop the columns listed above (they hold no accounting data).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── companies ─────────────────────────────────────────────────────────────
-- Peppol participant id of the seller (PINT AE IBT-034, scheme 0235 = UAE
-- TIN). Digits only; 10 (TIN) to 15 (TRN) until the ASP confirms which.
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS peppol_endpoint_id text;
-- Emirate of the seller's address (IBT-039), ISO 3166-2:AE.
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS emirate_code text;
-- Kind of the legal registration number (BTAE-15); mapped to the official
-- code when the list is confirmed.
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS registration_type text;

-- ── contacts ──────────────────────────────────────────────────────────────
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS peppol_endpoint_id text;   -- IBT-049
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS emirate_code text;         -- IBT-054
-- Customer sits in a designated free zone: pre-ticks BTAE-02 position 1.
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS is_free_zone boolean NOT NULL DEFAULT false;

-- ── invoices ──────────────────────────────────────────────────────────────
-- BTAE-02 positions: 1 free zone, 2 deemed supply, 3 profit margin scheme,
-- 4 summary invoice, 5 continuous supply, 6 agent billing, 7 e-commerce,
-- 8 exports. Position 8 is also implied by is_export when the file is built.
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS transaction_flags text NOT NULL DEFAULT '00000000';

-- ── invoice_items / products ──────────────────────────────────────────────
-- AE-Exempt: DL8.46.1 financial services, DL8.46.2 residential units,
-- DL8.46.3 bare land, DL8.46.4 local passenger transport.
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS exemption_reason_code text;
ALTER TABLE public.products      ADD COLUMN IF NOT EXISTS default_exemption_reason_code text;

-- ── Checks (drop + add so a re-run leaves one copy) ───────────────────────
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_peppol_endpoint_id_chk;
ALTER TABLE public.companies ADD CONSTRAINT companies_peppol_endpoint_id_chk
  CHECK (peppol_endpoint_id IS NULL OR peppol_endpoint_id ~ '^[0-9]{10,15}$');
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_emirate_code_chk;
ALTER TABLE public.companies ADD CONSTRAINT companies_emirate_code_chk
  CHECK (emirate_code IS NULL OR emirate_code IN ('AE-AZ','AE-DU','AE-SH','AE-AJ','AE-UQ','AE-RK','AE-FU'));
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_registration_type_chk;
ALTER TABLE public.companies ADD CONSTRAINT companies_registration_type_chk
  CHECK (registration_type IS NULL OR registration_type IN ('trade_license','emirates_id','passport','other'));

ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_peppol_endpoint_id_chk;
ALTER TABLE public.contacts ADD CONSTRAINT contacts_peppol_endpoint_id_chk
  CHECK (peppol_endpoint_id IS NULL OR peppol_endpoint_id ~ '^[0-9]{10,15}$');
ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_emirate_code_chk;
ALTER TABLE public.contacts ADD CONSTRAINT contacts_emirate_code_chk
  CHECK (emirate_code IS NULL OR emirate_code IN ('AE-AZ','AE-DU','AE-SH','AE-AJ','AE-UQ','AE-RK','AE-FU'));

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_transaction_flags_chk;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_transaction_flags_chk
  CHECK (transaction_flags ~ '^[01]{8}$');

ALTER TABLE public.invoice_items DROP CONSTRAINT IF EXISTS invoice_items_exemption_reason_chk;
ALTER TABLE public.invoice_items ADD CONSTRAINT invoice_items_exemption_reason_chk
  CHECK (exemption_reason_code IS NULL OR exemption_reason_code IN ('DL8.46.1','DL8.46.2','DL8.46.3','DL8.46.4'));
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_exemption_reason_chk;
ALTER TABLE public.products ADD CONSTRAINT products_exemption_reason_chk
  CHECK (default_exemption_reason_code IS NULL OR default_exemption_reason_code IN ('DL8.46.1','DL8.46.2','DL8.46.3','DL8.46.4'));

-- ── Check row ─────────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (
     (table_name = 'companies'     AND column_name IN ('peppol_endpoint_id','emirate_code','registration_type')) OR
     (table_name = 'contacts'      AND column_name IN ('peppol_endpoint_id','emirate_code','is_free_zone')) OR
     (table_name = 'invoices'      AND column_name = 'transaction_flags') OR
     (table_name = 'invoice_items' AND column_name = 'exemption_reason_code') OR
     (table_name = 'products'      AND column_name = 'default_exemption_reason_code'))) AS columns_added, -- expect 9
  (SELECT count(*) FROM pg_constraint WHERE conname IN (
     'companies_peppol_endpoint_id_chk','companies_emirate_code_chk','companies_registration_type_chk',
     'contacts_peppol_endpoint_id_chk','contacts_emirate_code_chk','invoices_transaction_flags_chk',
     'invoice_items_exemption_reason_chk','products_exemption_reason_chk')) AS checks_added, -- expect 8
  (SELECT count(*) FROM public.invoices WHERE transaction_flags <> '00000000') AS invoices_with_flags; -- expect 0

COMMIT;
