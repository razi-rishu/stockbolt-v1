-- ============================================================================
-- phase219 — Sales orders, delivery notes and reserved stock (plan 6.1, Doc 1)
-- ============================================================================
--
-- WHY
--   sales_orders has been in the schema since the start with no screen. Firms
--   that take an order today and deliver in parts had nowhere to keep it, and
--   nothing said how much of the stock on the shelf was already promised.
--
-- WHAT (decided by Rashid, 2026-12-15)
--   Orders and delivery notes POST NOTHING: no journal, no stock row. Stock and
--   cost leave at the invoice, as before (Doc 3 A1).
--   An order holds its goods back ("reserved") until they are invoiced; goods
--   delivered but not yet invoiced stay reserved.
--   Ordered / delivered / invoiced and reserved are always worked out from the
--   documents, never stored (Rule 1). The stored status is only what people
--   decide: draft, confirmed, closed (the rest will not come), void.
--     delivered = delivery notes marked delivered
--     invoiced  = confirmed invoices made from the order (invoices.source_order_id)
--   Matched per product, in base units, so packs and edited invoices count right.
--
-- ADDS
--   sales_orders: status 'closed', created_by, project_id, round_off_amount,
--     void_reason/voided_at/voided_by; sales_order_items: pack columns
--   delivery_notes, delivery_note_items (tenant + branch + role policies)
--   save_sales_order(), save_delivery_note()      header and lines together
--   sales_order_progress(), sales_orders_state(), reserved_stock()
--   Numbers: SO-… and DLV-…
--   record_pack_acceptance() and tg_packs_switch_guard() learn sales orders
--
-- RULES (in the database, so no screen can skip them)
--   A delivery can't go over what was ordered; an order's lines can't go under
--   what is delivered, and an invoiced product stays on the order; an order with a delivery note or an invoice
--   is closed, not voided; only drafts are deleted.
--
-- SAFE TO RE-RUN. No existing row changes (no company has an order yet).
--
-- ROLLBACK
--   DROP FUNCTION IF EXISTS public.save_sales_order(uuid, jsonb, jsonb), public.save_delivery_note(uuid, jsonb, jsonb),
--     public.sales_order_progress(uuid), public.sales_orders_state(), public.reserved_stock();
--   DROP TABLE IF EXISTS public.delivery_note_items, public.delivery_notes;
--   DROP TRIGGER IF EXISTS sales_order_rules ON public.sales_orders;
--   DROP TRIGGER IF EXISTS sales_order_draft_only ON public.sales_orders;
--   DROP TRIGGER IF EXISTS sales_order_lines_open ON public.sales_order_items;
--   DROP FUNCTION IF EXISTS public.tg_sales_order_rules(), public.tg_delivery_note_rules(), public.tg_order_draft_only(), public._sales_order_qty(uuid);
--   (leave the added columns)
--   DELETE FROM public.applied_migrations WHERE version = '20270102000015';
-- ============================================================================

BEGIN;

-- ── Orders ────────────────────────────────────────────────────────────────
ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS round_off_amount numeric(15,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.sales_order_items
  ADD COLUMN IF NOT EXISTS product_unit_id uuid REFERENCES public.product_units(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS unit_factor numeric,
  ADD COLUMN IF NOT EXISTS base_quantity numeric,
  ADD COLUMN IF NOT EXISTS unit_label text;
ALTER TABLE public.sales_orders DROP CONSTRAINT IF EXISTS sales_orders_status_check;
ALTER TABLE public.sales_orders ADD CONSTRAINT sales_orders_status_check
  CHECK (status = ANY (ARRAY['draft', 'confirmed', 'partially_fulfilled', 'fulfilled', 'partially_invoiced', 'fully_invoiced', 'closed', 'void']));
CREATE INDEX IF NOT EXISTS sales_orders_project_idx ON public.sales_orders (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS sales_orders_open_idx ON public.sales_orders (company_id) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS sales_order_items_pack_idx ON public.sales_order_items (product_unit_id) WHERE product_unit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoices_source_order_idx ON public.invoices (source_order_id) WHERE source_order_id IS NOT NULL;

-- ── Delivery notes ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_notes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  delivery_number text NOT NULL,
  sales_order_id  uuid NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  contact_id      uuid NOT NULL REFERENCES public.contacts(id),
  warehouse_id    uuid REFERENCES public.warehouses(id),
  date            date NOT NULL,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'delivered', 'void')),
  delivered_by    text,
  received_by     text,
  notes           text,
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, delivery_number)
);
CREATE INDEX IF NOT EXISTS delivery_notes_order_idx ON public.delivery_notes (sales_order_id);
CREATE INDEX IF NOT EXISTS delivery_notes_contact_idx ON public.delivery_notes (contact_id);
CREATE INDEX IF NOT EXISTS delivery_notes_company_date_idx ON public.delivery_notes (company_id, date DESC);
CREATE INDEX IF NOT EXISTS delivery_notes_warehouse_idx ON public.delivery_notes (warehouse_id);
CREATE TABLE IF NOT EXISTS public.delivery_note_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_note_id uuid NOT NULL REFERENCES public.delivery_notes(id) ON DELETE CASCADE,
  product_id       uuid NOT NULL REFERENCES public.products(id),
  description      text,
  quantity         numeric(15,3) NOT NULL CHECK (quantity > 0),
  product_unit_id  uuid REFERENCES public.product_units(id) ON DELETE RESTRICT,
  unit_factor      numeric,
  base_quantity    numeric,
  unit_label       text,
  sort_order       integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_note_items_note_idx ON public.delivery_note_items (delivery_note_id);
CREATE INDEX IF NOT EXISTS delivery_note_items_product_idx ON public.delivery_note_items (product_id);
CREATE INDEX IF NOT EXISTS delivery_note_items_pack_idx ON public.delivery_note_items (product_unit_id) WHERE product_unit_id IS NOT NULL;

ALTER TABLE public.delivery_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_note_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_notes, public.delivery_note_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_notes, public.delivery_note_items TO authenticated;
GRANT ALL ON public.delivery_notes, public.delivery_note_items TO service_role;
REVOKE ALL ON public.sales_orders, public.sales_order_items FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.sales_orders, public.sales_order_items FROM authenticated;

DROP POLICY IF EXISTS tenant_isolation ON public.delivery_notes;
CREATE POLICY tenant_isolation ON public.delivery_notes FOR ALL
  USING (company_id = public.current_user_company_id()) WITH CHECK (company_id = public.current_user_company_id());
DROP POLICY IF EXISTS branch_scope ON public.delivery_notes;
CREATE POLICY branch_scope ON public.delivery_notes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public._branch_restricted()) = false OR public._branch_allows_warehouse(warehouse_id))
  WITH CHECK ((SELECT public._branch_restricted()) = false OR public._branch_allows_warehouse(warehouse_id));
DROP POLICY IF EXISTS tenant_isolation ON public.delivery_note_items;
CREATE POLICY tenant_isolation ON public.delivery_note_items FOR ALL
  USING (EXISTS (SELECT 1 FROM public.delivery_notes d WHERE d.id = delivery_note_id AND d.company_id = public.current_user_company_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.delivery_notes d WHERE d.id = delivery_note_id AND d.company_id = public.current_user_company_id()));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['delivery_notes', 'delivery_note_items'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS rbac_w_ins_%1$s ON public.%1$s', t);
    EXECUTE format('DROP POLICY IF EXISTS rbac_w_upd_%1$s ON public.%1$s', t);
    EXECUTE format('DROP POLICY IF EXISTS rbac_w_del_%1$s ON public.%1$s', t);
    EXECUTE format('CREATE POLICY rbac_w_ins_%1$s ON public.%1$s AS RESTRICTIVE FOR INSERT WITH CHECK (public.has_perm(''sales.write'') OR public.has_perm(''inventory.write''))', t);
    EXECUTE format('CREATE POLICY rbac_w_upd_%1$s ON public.%1$s AS RESTRICTIVE FOR UPDATE USING (public.has_perm(''sales.write'') OR public.has_perm(''inventory.write'')) WITH CHECK (public.has_perm(''sales.write'') OR public.has_perm(''inventory.write''))', t);
    EXECUTE format('CREATE POLICY rbac_w_del_%1$s ON public.%1$s AS RESTRICTIVE FOR DELETE USING (public.has_perm(''sales.write'') OR public.has_perm(''inventory.write''))', t);
  END LOOP;
END $$;

-- ── Ordered, delivered, invoiced per product (base units) ─────────────────
-- Internal: no access check of its own; only the functions below may use it.
CREATE OR REPLACE FUNCTION public._sales_order_qty(p_order uuid)
RETURNS TABLE (product_id uuid, is_service boolean, ordered numeric, delivered numeric, invoiced numeric, on_draft_invoice numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH q AS (
    SELECT i.product_id AS pid, COALESCE(i.base_quantity, i.quantity) AS o, 0::numeric AS d, 0::numeric AS v, 0::numeric AS f
      FROM public.sales_order_items i WHERE i.order_id = p_order AND i.product_id IS NOT NULL
    UNION ALL
    SELECT i.product_id, 0, COALESCE(i.base_quantity, i.quantity), 0, 0
      FROM public.delivery_note_items i JOIN public.delivery_notes n ON n.id = i.delivery_note_id
     WHERE n.sales_order_id = p_order AND n.status = 'delivered'
    UNION ALL
    SELECT i.product_id, 0, 0, CASE WHEN v.status = 'confirmed' THEN COALESCE(i.base_quantity, i.quantity) ELSE 0 END,
           CASE WHEN v.status = 'draft' THEN COALESCE(i.base_quantity, i.quantity) ELSE 0 END
      FROM public.sales_orders so
      JOIN public.invoices v ON v.source_order_id = so.id AND v.company_id = so.company_id AND v.status IN ('confirmed', 'draft')
      JOIN public.invoice_items i ON i.invoice_id = v.id
     WHERE so.id = p_order AND i.product_id IS NOT NULL
  )
  SELECT q.pid, p.type IS NOT DISTINCT FROM 'service', SUM(q.o), SUM(q.d), SUM(q.v), SUM(q.f)
    FROM q JOIN public.products p ON p.id = q.pid GROUP BY q.pid, p.type;
$$;

CREATE OR REPLACE FUNCTION public.sales_order_progress(p_order_id uuid)
RETURNS TABLE (product_id uuid, is_service boolean, ordered numeric, delivered numeric, invoiced numeric, on_draft_invoice numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT q.* FROM public.sales_orders o CROSS JOIN LATERAL public._sales_order_qty(o.id) q
   WHERE o.id = p_order_id AND o.company_id = public.current_user_company_id() AND public._branch_allows_warehouse(o.warehouse_id);
$$;

-- {order id: {"delivered": "none|part|full|na", "invoiced": "none|part|full"}}
-- One value, so a long list is never cut at 1,000 rows.
CREATE OR REPLACE FUNCTION public.sales_orders_state()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(jsonb_object_agg(s.id, jsonb_build_object('delivered', s.d, 'invoiced', s.v)), '{}'::jsonb)
    FROM (
      SELECT o.id,
             CASE WHEN COALESCE(x.goods, 0) = 0 THEN 'na' WHEN x.goods_done = x.goods THEN 'full' WHEN x.any_d THEN 'part' ELSE 'none' END AS d,
             CASE WHEN COALESCE(x.n, 0) = 0 THEN CASE WHEN EXISTS (SELECT 1 FROM public.invoices v WHERE v.source_order_id = o.id AND v.company_id = o.company_id AND v.status = 'confirmed')
                                                      THEN 'full' ELSE 'none' END
                  WHEN x.n_done = x.n THEN 'full' WHEN x.any_v THEN 'part' ELSE 'none' END AS v
        FROM public.sales_orders o
        LEFT JOIN LATERAL (
          SELECT count(*) FILTER (WHERE q.ordered > 0) AS n,
                 count(*) FILTER (WHERE q.ordered > 0 AND q.invoiced >= q.ordered) AS n_done,
                 count(*) FILTER (WHERE q.ordered > 0 AND NOT q.is_service) AS goods,
                 count(*) FILTER (WHERE q.ordered > 0 AND NOT q.is_service AND q.delivered >= q.ordered) AS goods_done,
                 bool_or(q.delivered > 0) AS any_d, bool_or(q.invoiced > 0) AS any_v
            FROM public._sales_order_qty(o.id) q) x ON true
       WHERE o.company_id = public.current_user_company_id() AND o.status IN ('confirmed', 'closed')
    ) s;
$$;

-- {product id: {"total": 5, "by_warehouse": {warehouse id: 5}}} — goods on
-- confirmed orders that are not invoiced yet.
CREATE OR REPLACE FUNCTION public.reserved_stock()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH r AS (
    SELECT q.product_id, o.warehouse_id, SUM(GREATEST(q.ordered - q.invoiced, 0)) AS qty
      FROM public.sales_orders o CROSS JOIN LATERAL public._sales_order_qty(o.id) q
     WHERE o.company_id = public.current_user_company_id() AND o.status = 'confirmed' AND o.warehouse_id IS NOT NULL AND NOT q.is_service
       AND public._branch_allows_warehouse(o.warehouse_id)
     GROUP BY 1, 2 HAVING SUM(GREATEST(q.ordered - q.invoiced, 0)) > 0)
  SELECT COALESCE(jsonb_object_agg(p.product_id, jsonb_build_object('total', p.total, 'by_warehouse', p.wh)), '{}'::jsonb)
    FROM (SELECT product_id, SUM(qty) AS total, jsonb_object_agg(warehouse_id, qty) AS wh FROM r GROUP BY product_id) p;
$$;

-- ── Rules ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tg_sales_order_rules()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_doc text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'sales_order: a new order starts as a draft.' USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('closed', 'void') AND NEW.status = OLD.status
     AND (to_jsonb(NEW) - 'updated_at' - 'salesperson_id' - 'project_id') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'salesperson_id' - 'project_id') THEN
    RAISE EXCEPTION 'sales_order: % is %. Open it again before changing it.', OLD.order_number, OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;

  IF NOT ((OLD.status = 'draft' AND NEW.status IN ('confirmed', 'void')) OR (OLD.status = 'confirmed' AND NEW.status IN ('closed', 'void'))
          OR (OLD.status = 'closed' AND NEW.status = 'confirmed')) THEN
    RAISE EXCEPTION 'sales_order: % can''t go from % to %.', OLD.order_number, OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'confirmed' THEN
    IF NEW.warehouse_id IS NULL AND EXISTS (SELECT 1 FROM public.sales_order_items i JOIN public.products p ON p.id = i.product_id
                                             WHERE i.order_id = NEW.id AND p.type IS DISTINCT FROM 'service') THEN
      RAISE EXCEPTION 'sales_order: choose the warehouse the goods will come from.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sales_order_items WHERE order_id = NEW.id AND quantity > 0) THEN
      RAISE EXCEPTION 'sales_order: add at least one line first.' USING ERRCODE = 'P0001';
    END IF;
    -- The customer said yes. (A quote waiting for approval still refuses here.)
    UPDATE public.sales_quotes SET status = 'accepted'
     WHERE id = NEW.source_quote_id AND company_id = NEW.company_id AND status IN ('draft', 'sent');
  ELSIF NEW.status = 'void' THEN
    SELECT n INTO v_doc FROM (
      SELECT delivery_number AS n FROM public.delivery_notes WHERE sales_order_id = NEW.id AND status <> 'void'
      UNION ALL
      SELECT invoice_number FROM public.invoices WHERE source_order_id = NEW.id AND company_id = NEW.company_id AND status <> 'void') x LIMIT 1;
    IF v_doc IS NOT NULL THEN
      RAISE EXCEPTION 'sales_order: % already has %. Close the order instead, or void that first.', NEW.order_number, v_doc USING ERRCODE = 'P0001';
    END IF;
    NEW.voided_at := now(); NEW.voided_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_delivery_note_rules()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_order public.sales_orders%ROWTYPE;
  v_over  record;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.sales_order_id <> OLD.sales_order_id OR NEW.company_id <> OLD.company_id) THEN
    RAISE EXCEPTION 'sales_order: a delivery note stays with its order.' USING ERRCODE = 'P0001';
  END IF;
  -- One delivery at a time per order, so two can't both fit the same rest.
  SELECT * INTO v_order FROM public.sales_orders WHERE id = NEW.sales_order_id AND company_id = NEW.company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sales_order: order not found.' USING ERRCODE = 'P0001'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'sales_order: a new delivery note starts as a draft.' USING ERRCODE = 'P0001'; END IF;
    IF v_order.status <> 'confirmed' THEN RAISE EXCEPTION 'sales_order: confirm % before delivering from it.', v_order.order_number USING ERRCODE = 'P0001'; END IF;
    NEW.contact_id := v_order.contact_id; NEW.warehouse_id := v_order.warehouse_id;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'draft' AND NEW.status = OLD.status AND (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RAISE EXCEPTION 'sales_order: % is %, so it can''t be changed. Void it and make a new one.', OLD.delivery_number, OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NOT ((OLD.status = 'draft' AND NEW.status IN ('delivered', 'void')) OR (OLD.status = 'delivered' AND NEW.status = 'void')) THEN
    RAISE EXCEPTION 'sales_order: % can''t go from % to %.', OLD.delivery_number, OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'delivered' THEN
    IF v_order.status <> 'confirmed' THEN RAISE EXCEPTION 'sales_order: % is %, so nothing more is delivered from it.', v_order.order_number, v_order.status USING ERRCODE = 'P0001'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.delivery_note_items WHERE delivery_note_id = NEW.id) THEN
      RAISE EXCEPTION 'sales_order: add at least one line first.' USING ERRCODE = 'P0001';
    END IF;
    SELECT p.name, COALESCE(q.ordered, 0) - COALESCE(q.delivered, 0) AS rest, n.qty INTO v_over
      FROM (SELECT i.product_id, SUM(COALESCE(i.base_quantity, i.quantity)) AS qty FROM public.delivery_note_items i WHERE i.delivery_note_id = NEW.id GROUP BY 1) n
      JOIN public.products p ON p.id = n.product_id
      LEFT JOIN public._sales_order_qty(NEW.sales_order_id) q ON q.product_id = n.product_id
     WHERE n.qty > COALESCE(q.ordered, 0) - COALESCE(q.delivered, 0) ORDER BY p.name LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'sales_order: % of % is more than the % still to deliver on %.', trim_scale(v_over.qty), v_over.name, trim_scale(GREATEST(v_over.rest, 0)), v_order.order_number
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    NEW.voided_at := now(); NEW.voided_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

-- App users delete drafts only; company reset and company delete run as owner.
-- Lines follow their document.
CREATE OR REPLACE FUNCTION public.tg_order_draft_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_status text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_TABLE_NAME IN ('sales_orders', 'delivery_notes') THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'sales_order: only a draft can be deleted. Void it instead.' USING ERRCODE = 'P0001'; END IF;
    RETURN OLD;
  ELSIF TG_TABLE_NAME = 'delivery_note_items' THEN
    SELECT status INTO v_status FROM public.delivery_notes WHERE id = COALESCE(NEW.delivery_note_id, OLD.delivery_note_id);
    IF v_status IN ('delivered', 'void') THEN RAISE EXCEPTION 'sales_order: this delivery note is %, so its lines can''t be changed.', v_status USING ERRCODE = 'P0001'; END IF;
  ELSE
    SELECT status INTO v_status FROM public.sales_orders WHERE id = COALESCE(NEW.order_id, OLD.order_id);
    IF v_status IN ('closed', 'void') THEN RAISE EXCEPTION 'sales_order: this order is %, so its lines can''t be changed.', v_status USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('sales_orders',        'sales_order_rules',        'BEFORE INSERT OR UPDATE', 'tg_sales_order_rules()'),
    ('delivery_notes',      'delivery_note_rules',      'BEFORE INSERT OR UPDATE', 'tg_delivery_note_rules()'),
    ('sales_orders',        'sales_order_draft_only',   'BEFORE DELETE', 'tg_order_draft_only()'),
    ('delivery_notes',      'delivery_note_draft_only', 'BEFORE DELETE', 'tg_order_draft_only()'),
    ('sales_order_items',   'sales_order_lines_open',   'BEFORE INSERT OR UPDATE OR DELETE', 'tg_order_draft_only()'),
    ('delivery_note_items', 'delivery_lines_open',      'BEFORE INSERT OR UPDATE OR DELETE', 'tg_order_draft_only()'),
    ('sales_orders',        'aaa_edit_conflict',        'BEFORE UPDATE', 'tg_edit_conflict()'),
    ('delivery_notes',      'aaa_edit_conflict',        'BEFORE UPDATE', 'tg_edit_conflict()'),
    ('delivery_notes',      'delivery_notes_set_updated_at', 'BEFORE UPDATE', 'set_updated_at()'),
    ('sales_orders',        'sales_orders_created_by',  'BEFORE INSERT OR UPDATE OF created_by', 'tg_document_created_by()'),
    ('delivery_notes',      'delivery_notes_created_by','BEFORE INSERT OR UPDATE OF created_by', 'tg_document_created_by()'),
    ('sales_order_items',   'a_pack_line',              'BEFORE INSERT OR DELETE OR UPDATE OF product_id, product_unit_id, quantity, unit_factor, base_quantity, unit_label', 'tg_pack_line()'),
    ('delivery_note_items', 'a_pack_line',              'BEFORE INSERT OR DELETE OR UPDATE OF product_id, product_unit_id, quantity, unit_factor, base_quantity, unit_label', 'tg_pack_line()'),
    ('sales_orders',        'zzzz_money_dp_round',      'BEFORE INSERT OR UPDATE', 'tg_money_dp_round('''', ''subtotal'', ''discount_amount'', ''tax_amount'', ''total_amount'', ''round_off_amount'')')
  ) v(tbl, name, events, fn) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', r.name, r.tbl);
    EXECUTE format('CREATE TRIGGER %I %s ON public.%I FOR EACH ROW EXECUTE FUNCTION public.%s', r.name, r.events, r.tbl, r.fn);
  END LOOP;
END $$;

-- The status history (phase138) learns the two new documents.
CREATE OR REPLACE FUNCTION public.tg_document_status_log()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, old_data, new_data)
    VALUES (NEW.company_id, auth.uid(), 'update',
            CASE TG_TABLE_NAME WHEN 'sales_quotes' THEN 'sales_quote' WHEN 'sales_orders' THEN 'sales_order'
                               WHEN 'delivery_notes' THEN 'delivery_note' ELSE 'purchase_order' END,
            NEW.id,
            jsonb_build_object('status', OLD.status),
            jsonb_build_object('status', NEW.status) || jsonb_strip_nulls(jsonb_build_object('reason', to_jsonb(NEW) ->> 'void_reason')));
  EXCEPTION WHEN OTHERS THEN
    NULL;   -- the history is a convenience; never block the change itself
  END;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sales_orders_status_log ON public.sales_orders;
CREATE TRIGGER sales_orders_status_log AFTER UPDATE OF status ON public.sales_orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.tg_document_status_log();
DROP TRIGGER IF EXISTS delivery_notes_status_log ON public.delivery_notes;
CREATE TRIGGER delivery_notes_status_log AFTER UPDATE OF status ON public.delivery_notes
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.tg_document_status_log();

-- ── Saving: header and lines in one step, with the caller's own rights ────
CREATE OR REPLACE FUNCTION public.save_sales_order(p_id uuid, p_header jsonb, p_items jsonb)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_id      uuid := p_id;
  h         public.sales_orders;
  v_low     record;
BEGIN
  h := jsonb_populate_record(NULL::public.sales_orders, p_header);
  IF v_id IS NULL THEN
    INSERT INTO public.sales_orders (company_id, order_number, contact_id, salesperson_id, warehouse_id, project_id, source_quote_id, date, expected_delivery_date,
        reference, currency, exchange_rate, prices_inclusive, subtotal, discount_amount, tax_amount, round_off_amount, total_amount, terms, notes)
    VALUES (v_company, public.get_next_document_number(v_company, 'SO'), h.contact_id, h.salesperson_id, h.warehouse_id, h.project_id, h.source_quote_id, h.date, h.expected_delivery_date,
        h.reference, h.currency, COALESCE(h.exchange_rate, 1), COALESCE(h.prices_inclusive, false), COALESCE(h.subtotal, 0), COALESCE(h.discount_amount, 0), COALESCE(h.tax_amount, 0),
        COALESCE(h.round_off_amount, 0), COALESCE(h.total_amount, 0), h.terms, h.notes)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.sales_orders SET contact_id = h.contact_id, salesperson_id = h.salesperson_id, warehouse_id = h.warehouse_id, project_id = h.project_id, date = h.date,
        expected_delivery_date = h.expected_delivery_date, reference = h.reference, prices_inclusive = COALESCE(h.prices_inclusive, false), subtotal = COALESCE(h.subtotal, 0),
        discount_amount = COALESCE(h.discount_amount, 0), tax_amount = COALESCE(h.tax_amount, 0), round_off_amount = COALESCE(h.round_off_amount, 0),
        total_amount = COALESCE(h.total_amount, 0), terms = h.terms, notes = h.notes, updated_at = COALESCE(h.updated_at, now())
     WHERE id = v_id AND company_id = v_company;
    IF NOT FOUND THEN RAISE EXCEPTION 'sales_order: order not found.' USING ERRCODE = 'P0001'; END IF;
    DELETE FROM public.sales_order_items WHERE order_id = v_id;
  END IF;
  INSERT INTO public.sales_order_items (order_id, product_id, description, quantity, unit_price, discount_percent, discount_amount, tax_category, tax_rate, tax_amount,
      line_subtotal, line_total, sort_order, product_unit_id)
  SELECT v_id, i.product_id, i.description, i.quantity, i.unit_price, COALESCE(i.discount_percent, 0), COALESCE(i.discount_amount, 0), COALESCE(i.tax_category, 'standard'), i.tax_rate,
         COALESCE(i.tax_amount, 0), COALESCE(i.line_subtotal, 0), COALESCE(i.line_total, 0), (x.n - 1)::int, i.product_unit_id
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) WITH ORDINALITY x(j, n)
    CROSS JOIN LATERAL jsonb_populate_record(NULL::public.sales_order_items, x.j) i;

  IF p_id IS NOT NULL THEN
    SELECT p.name, q.ordered, GREATEST(q.delivered, q.invoiced) AS used INTO v_low
      FROM public.sales_order_progress(v_id) q
      JOIN public.products p ON p.id = q.product_id
     -- (invoicing more than was ordered is allowed, so that alone is no reason)
     WHERE q.ordered < q.delivered OR (q.ordered = 0 AND q.invoiced > 0)
     ORDER BY p.name LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'sales_order: % of % is already delivered or invoiced, so the order can''t go down to %.', trim_scale(v_low.used), v_low.name, trim_scale(v_low.ordered) USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sales_orders o JOIN public.sales_order_items i ON i.order_id = o.id JOIN public.products p ON p.id = i.product_id
                WHERE o.id = v_id AND o.status = 'confirmed' AND o.warehouse_id IS NULL AND p.type IS DISTINCT FROM 'service') THEN
      RAISE EXCEPTION 'sales_order: choose the warehouse the goods will come from.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_delivery_note(p_id uuid, p_header jsonb, p_items jsonb)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_id      uuid := p_id;
  h         public.delivery_notes;
BEGIN
  h := jsonb_populate_record(NULL::public.delivery_notes, p_header);
  IF v_id IS NULL THEN
    -- customer and warehouse come from the order (delivery_note_rules)
    INSERT INTO public.delivery_notes (company_id, delivery_number, sales_order_id, contact_id, warehouse_id, date, delivered_by, received_by, notes)
    SELECT v_company, public.get_next_document_number(v_company, 'DLV'), o.id, o.contact_id, o.warehouse_id, h.date, h.delivered_by, h.received_by, h.notes
      FROM public.sales_orders o WHERE o.id = h.sales_order_id AND o.company_id = v_company
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'sales_order: order not found.' USING ERRCODE = 'P0001'; END IF;
  ELSE
    UPDATE public.delivery_notes SET date = h.date, delivered_by = h.delivered_by, received_by = h.received_by, notes = h.notes, updated_at = COALESCE(h.updated_at, now())
     WHERE id = v_id AND company_id = v_company;
    IF NOT FOUND THEN RAISE EXCEPTION 'sales_order: delivery note not found.' USING ERRCODE = 'P0001'; END IF;
    DELETE FROM public.delivery_note_items WHERE delivery_note_id = v_id;
  END IF;
  INSERT INTO public.delivery_note_items (delivery_note_id, product_id, description, quantity, product_unit_id, sort_order)
  SELECT v_id, i.product_id, i.description, i.quantity, i.product_unit_id, (x.n - 1)::int
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) WITH ORDINALITY x(j, n)
    CROSS JOIN LATERAL jsonb_populate_record(NULL::public.delivery_note_items, x.j) i;
  RETURN v_id;
END;
$$;

-- ── Packs: orders count as documents too ──────────────────────────────────
-- Both functions are patched from the live text (one added line each).
DO $$
DECLARE
  v_src text;
  v_new text;
BEGIN
  v_src := replace(pg_get_functiondef('public.record_pack_acceptance(text, uuid)'::regprocedure), chr(13), '');
  IF v_src NOT LIKE '%sales_order_items%' THEN
    v_new := replace(v_src, $f$      ('invoice',        'invoices',        'invoice_items',        'invoice_id',     'sales.write'),$f$,
      $f$      ('sales_order',    'sales_orders',    'sales_order_items',    'order_id',       'sales.write'),$f$ || chr(10)
      || $f$      ('invoice',        'invoices',        'invoice_items',        'invoice_id',     'sales.write'),$f$);
    IF v_new = v_src THEN RAISE EXCEPTION 'phase219: record_pack_acceptance is not the version this migration knows'; END IF;
    EXECUTE v_new;
  END IF;
  v_src := replace(pg_get_functiondef('public.tg_packs_switch_guard()'::regprocedure), chr(13), '');
  IF v_src NOT LIKE '%sales_order_items%' THEN
    v_new := replace(v_src, $f$    INTO v_n;$f$,
      $f$       + (SELECT count(DISTINCT d.id) FROM public.sales_orders d    JOIN public.sales_order_items i    ON i.order_id = d.id       WHERE d.company_id = NEW.company_id AND d.status IN ('draft','confirmed') AND i.product_unit_id IS NOT NULL)$f$ || chr(10)
      || $f$    INTO v_n;$f$);
    IF v_new = v_src THEN RAISE EXCEPTION 'phase219: tg_packs_switch_guard is not the version this migration knows'; END IF;
    EXECUTE v_new;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public._sales_order_qty(uuid), public.tg_sales_order_rules(), public.tg_delivery_note_rules(), public.tg_order_draft_only()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sales_order_progress(uuid), public.sales_orders_state(), public.reserved_stock(),
  public.save_sales_order(uuid, jsonb, jsonb), public.save_delivery_note(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_order_progress(uuid), public.sales_orders_state(), public.reserved_stock(),
  public.save_sales_order(uuid, jsonb, jsonb), public.save_delivery_note(uuid, jsonb, jsonb) TO authenticated, service_role;

SELECT public.record_migration('20270102000015', 'phase219_sales_orders');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect 2 | 5 | f):
--   SELECT (SELECT count(*) FROM pg_class WHERE relname IN ('delivery_notes','delivery_note_items') AND relrowsecurity),
--          (SELECT count(*) FROM pg_proc WHERE proname IN ('save_sales_order','save_delivery_note','sales_order_progress','sales_orders_state','reserved_stock')),
--          has_table_privilege('anon', 'public.delivery_notes', 'SELECT');
