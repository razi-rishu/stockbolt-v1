-- ============================================================================
-- phase202 — India e-way bill (queue item 12b)
-- ============================================================================
-- Goods worth more than ₹50,000 need an e-way bill before they move (CGST Rule
-- 138). StockBolt builds the bulk-upload JSON for the e-way bill portal from a
-- confirmed invoice; the user uploads it, and types back the 12-digit e-way bill
-- number the portal gives. This table keeps, per invoice, the transport details
-- (Part B), the last file built and the number received.
--
-- Additive only: one new table, its policies and two triggers. No existing
-- table or function changes, no posting, no GL. An e-way bill is a transport
-- record, so the invoice itself (locked once confirmed) is never edited.
--
-- Idempotent: CREATE TABLE IF NOT EXISTS, DROP POLICY/TRIGGER IF EXISTS, OR REPLACE.
-- Undo: nothing reads this table except the new panel; leaving it is harmless.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.eway_bills (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  invoice_id       uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  status           text NOT NULL DEFAULT 'draft',
  -- Part B: 1 road, 2 rail, 3 air, 4 ship
  trans_mode       smallint NOT NULL DEFAULT 1,
  distance_km      integer NOT NULL DEFAULT 0,   -- 0 = let the portal work it out from the PIN codes
  transporter_id   text,                         -- transporter GSTIN / TRANSIN (15)
  transporter_name text,
  trans_doc_no     text,                         -- LR / RR / airway bill / bill of lading
  trans_doc_date   date,
  vehicle_no       text,
  vehicle_type     text NOT NULL DEFAULT 'R',    -- R regular, O over-dimensional cargo
  payload          jsonb,                        -- the last file built for upload
  ewb_number       text,                         -- 12 digits, from the portal
  ewb_date         timestamptz,
  valid_until      timestamptz,
  created_by       uuid DEFAULT auth.uid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT eway_bills_status_chk       CHECK (status IN ('draft','generated','cancelled')),
  CONSTRAINT eway_bills_trans_mode_chk   CHECK (trans_mode BETWEEN 1 AND 4),
  CONSTRAINT eway_bills_distance_chk     CHECK (distance_km BETWEEN 0 AND 4000),
  CONSTRAINT eway_bills_vehicle_type_chk CHECK (vehicle_type IN ('R','O')),
  CONSTRAINT eway_bills_vehicle_no_chk   CHECK (vehicle_no IS NULL OR vehicle_no ~ '^[A-Z0-9]{4,15}$'),
  CONSTRAINT eway_bills_transporter_chk  CHECK (transporter_id IS NULL OR transporter_id ~ '^[0-9A-Z]{15}$'),
  CONSTRAINT eway_bills_ewb_number_chk   CHECK (ewb_number IS NULL OR ewb_number ~ '^[0-9]{12}$'),
  -- a generated e-way bill carries its number
  CONSTRAINT eway_bills_generated_chk    CHECK (status <> 'generated' OR (ewb_number IS NOT NULL AND ewb_date IS NOT NULL))
);

-- One live e-way bill per invoice; a cancelled one can be followed by a new one.
CREATE UNIQUE INDEX IF NOT EXISTS eway_bills_invoice_live_uq
  ON public.eway_bills (invoice_id) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS eway_bills_company_idx ON public.eway_bills (company_id);
CREATE INDEX IF NOT EXISTS eway_bills_invoice_idx ON public.eway_bills (invoice_id);

ALTER TABLE public.eway_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.eway_bills;
CREATE POLICY tenant_isolation ON public.eway_bills
  FOR ALL
  USING (company_id = current_user_company_id())
  WITH CHECK (company_id = current_user_company_id());

DROP POLICY IF EXISTS rbac_w_ins_eway_bills ON public.eway_bills;
CREATE POLICY rbac_w_ins_eway_bills ON public.eway_bills AS RESTRICTIVE
  FOR INSERT WITH CHECK (has_perm('sales.write'));
DROP POLICY IF EXISTS rbac_w_upd_eway_bills ON public.eway_bills;
CREATE POLICY rbac_w_upd_eway_bills ON public.eway_bills AS RESTRICTIVE
  FOR UPDATE USING (has_perm('sales.write')) WITH CHECK (has_perm('sales.write'));
-- No delete: a mistake is marked cancelled, so the record of what moved stays.
DROP POLICY IF EXISTS rbac_w_del_eway_bills ON public.eway_bills;
CREATE POLICY rbac_w_del_eway_bills ON public.eway_bills AS RESTRICTIVE
  FOR DELETE USING (false);

REVOKE ALL ON public.eway_bills FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.eway_bills TO authenticated;
GRANT ALL ON public.eway_bills TO service_role;

DROP TRIGGER IF EXISTS eway_bills_set_updated_at ON public.eway_bills;
CREATE TRIGGER eway_bills_set_updated_at BEFORE UPDATE ON public.eway_bills
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Only a confirmed invoice of the same company, in an India company, and the
-- invoice never changes once the row exists. Runs as the caller (RLS applies).
CREATE OR REPLACE FUNCTION public._eway_bill_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.invoice_id IS DISTINCT FROM OLD.invoice_id OR NEW.company_id IS DISTINCT FROM OLD.company_id) THEN
    RAISE EXCEPTION 'An e-way bill stays with its invoice.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'A cancelled e-way bill cannot be changed. Start a new one.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM invoices i JOIN companies c ON c.id = i.company_id
       WHERE i.id = NEW.invoice_id AND i.company_id = NEW.company_id
         AND i.status = 'confirmed' AND c.country_code = 'IN'
    ) THEN
      RAISE EXCEPTION 'An e-way bill needs a confirmed invoice of an India company.';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public._eway_bill_guard() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS eway_bills_guard ON public.eway_bills;
CREATE TRIGGER eway_bills_guard BEFORE INSERT OR UPDATE ON public.eway_bills
  FOR EACH ROW EXECUTE FUNCTION public._eway_bill_guard();

COMMIT;

-- Check: every value should be t.
SELECT
  to_regclass('public.eway_bills') IS NOT NULL                                             AS table_added,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.eway_bills'::regclass)          AS rls_on,
  (SELECT count(*) = 4 FROM pg_policies WHERE tablename = 'eway_bills')                    AS four_policies,
  NOT has_table_privilege('anon', 'public.eway_bills', 'SELECT')                           AS anon_cannot_read;
