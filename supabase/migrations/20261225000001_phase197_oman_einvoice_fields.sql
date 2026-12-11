-- ════════════════════════════════════════════════════════════════════════════
-- phase197 — Oman e-invoicing data (Fawtara, part O1)
--
-- What a Peppol PINT OM (v1.0.1) e-invoice needs that StockBolt does not hold:
--   companies / contacts  om_zone_code — CL-13-OM country subdivision
--                         (BTOM-024 seller / BTOM-026 buyer): mainland Oman
--                         or a special / free zone
--   exemption reason      on invoice lines and products also accepts the
--                         Oman codes: VATEX-OM-01..12 (exempt, CL-05-OM) and
--                         VATZR-OM-01..16 (zero-rated, CL-10-OM)
--
-- Not stored, derived when the file is built: the 20-position transaction
-- type (BTOM-001, from the buyer's VAT number, export and zones), the credit
-- note reason code (BTOM-032, from credit_notes.reason) and the version 5
-- UUID (BTOM-002, from the document id). The HS code reuses products.hsn_code,
-- and the Peppol address (scheme 0248) is the Oman VAT number.
--
-- Additive only: one nullable column on two tables, and two checks widened
-- (every value accepted before is still accepted). No posting function,
-- trigger, RLS policy or grant changes; nothing touches the ledger or stock.
--
-- SAFE TO RE-RUN (ADD COLUMN IF NOT EXISTS; constraints dropped and re-added).
-- UNDO: drop om_zone_code and re-add the phase172 checks (only if no Oman
-- codes were saved).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── Zone (CL-13-OM) ───────────────────────────────────────────────────────
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS om_zone_code text;
ALTER TABLE public.contacts  ADD COLUMN IF NOT EXISTS om_zone_code text;

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_om_zone_code_chk;
ALTER TABLE public.companies ADD CONSTRAINT companies_om_zone_code_chk
  CHECK (om_zone_code IS NULL OR om_zone_code IN ('MO','AFZ','SHRFZ','SEZAD','SLLFZ','OTH'));
ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_om_zone_code_chk;
ALTER TABLE public.contacts ADD CONSTRAINT contacts_om_zone_code_chk
  CHECK (om_zone_code IS NULL OR om_zone_code IN ('MO','AFZ','SHRFZ','SEZAD','SLLFZ','OTH'));

-- ── Exemption / zero-rating reason: UAE codes, or Oman ones ───────────────
ALTER TABLE public.invoice_items DROP CONSTRAINT IF EXISTS invoice_items_exemption_reason_chk;
ALTER TABLE public.invoice_items ADD CONSTRAINT invoice_items_exemption_reason_chk
  CHECK (exemption_reason_code IS NULL
      OR exemption_reason_code IN ('DL8.46.1','DL8.46.2','DL8.46.3','DL8.46.4')
      OR exemption_reason_code ~ '^VATEX-OM-(0[1-9]|1[0-2])$'
      OR exemption_reason_code ~ '^VATZR-OM-(0[1-9]|1[0-6])$');
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_exemption_reason_chk;
ALTER TABLE public.products ADD CONSTRAINT products_exemption_reason_chk
  CHECK (default_exemption_reason_code IS NULL
      OR default_exemption_reason_code IN ('DL8.46.1','DL8.46.2','DL8.46.3','DL8.46.4')
      OR default_exemption_reason_code ~ '^VATEX-OM-(0[1-9]|1[0-2])$'
      OR default_exemption_reason_code ~ '^VATZR-OM-(0[1-9]|1[0-6])$');

COMMIT;

-- ── Check row (all true) ──────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'om_zone_code' AND table_name IN ('companies','contacts')) = 2 AS zone_columns,
  position('VATZR-OM' IN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'products_exemption_reason_chk'))) > 0 AS product_codes,
  position('VATEX-OM' IN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'invoice_items_exemption_reason_chk'))) > 0 AS line_codes;
