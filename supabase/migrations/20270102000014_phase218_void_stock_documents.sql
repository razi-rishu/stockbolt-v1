-- ============================================================================
-- phase218 — Void for goods receipts, stock transfers, stock adjustments and
-- supplier bills (audit INV-04, PUR-06; plan 6.3)
-- ============================================================================
--
-- WHY
--   These four could only be undone by an opposite document, or (bills) by
--   reopening and deleting, which loses the number and the trail.
--
-- WHAT — Doc 3 F2, the way void_stock_repack (phase157) already does it:
--   live journal entries are mirrored and the stock rows reversed on the
--   document's own date at the original values; status → void, with who, when
--   and why. No new posting pattern.
--     void_goods_receipt        not while a bill (even a draft) uses it;
--                               its purchase order opens again
--     void_stock_transfer
--     void_inventory_adjustment
--     void_vendor_bill          not with payments (phase206), posted TDS,
--                               confirmed returns / debit notes; asset bills are
--                               voided from the asset purchase (phase137).
--                               Its goods receipt can be billed again, and
--                               costs it had settled for earlier sales go back
--                               to waiting
--   Refused when the goods are no longer in that warehouse, unless the company
--   allows backorders (same rule as a repack), and in a locked period.
--   The existing approval, posted-document and settlement guards still apply.
--
--   tg_bill_released: when a bill is voided or its draft deleted, its goods
--   receipt goes from 'billed' back to 'received', and the supplier e-invoice it
--   was recorded from returns to the inbox. (A deleted draft used to leave the
--   receipt 'billed' for ever.)
--
--   tg_deferred_cogs_unflush: goods sold before they were bought get their cost
--   when the bill arrives (Doc 3, deferred COGS), written on the sale's stock
--   row as well (phase64). Reopening a bill took the journal back but left the
--   cost on that row, so a changed price made stock value and ledger differ.
--   Now the cost comes off again whenever a sale goes back to waiting: for a
--   void and for a reopened bill.
--
--   confirm_vendor_bill (and its 3-decimal twin): after a reopened bill the cost
--   for those waiting sales averaged the cancelled receipt with the new one
--   (bought at 100, corrected to 80, cost posted 90). One condition added: rows
--   already taken back don't count. Patched from the live function body; stops
--   with a message if the body is not the one expected. Past postings stay.
--
-- ADDS void_reason, voided_at, voided_by to goods_receipts, stock_transfers,
--   inventory_adjustments. SAFE TO RE-RUN. Posts nothing by itself.
--
-- ROLLBACK
--   DROP FUNCTION IF EXISTS public.void_goods_receipt(uuid, text), public.void_stock_transfer(uuid, text),
--     public.void_inventory_adjustment(uuid, text), public.void_vendor_bill(uuid, text);
--   DROP FUNCTION IF EXISTS public._void_check(date), public._void_postings(uuid, text, uuid, text[], text);
--   DROP TRIGGER IF EXISTS bill_released ON public.vendor_bills;
--   DROP FUNCTION IF EXISTS public.tg_bill_released();
--   DROP TRIGGER IF EXISTS deferred_cogs_unflush ON public.deferred_cogs_queue;
--   DROP FUNCTION IF EXISTS public.tg_deferred_cogs_unflush();
--   (confirm_vendor_bill: keep; to undo, remove the two lines marked phase218)
--   (leave the columns: voided documents keep their reason)
--   DELETE FROM public.applied_migrations WHERE version = '20270102000014';
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledger_writer') THEN
    RAISE EXCEPTION 'phase218 stopped: role ledger_writer not found (phase119). Nothing was changed.';
  END IF;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['goods_receipts', 'stock_transfers', 'inventory_adjustments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS void_reason text', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS voided_at timestamptz', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (voided_by) WHERE voided_by IS NOT NULL', t || '_voided_by_idx', t);
  END LOOP;
END $$;

-- Internal: mirror the live journals and stock rows of one document.
-- Runs with the caller's rights: only the void functions below may use it.
CREATE OR REPLACE FUNCTION public._void_postings(
  p_company uuid, p_doc_type text, p_doc_id uuid, p_sources text[], p_text text)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_lock  date;
  v_allow boolean;
  v_gone  record;
  v_sl    public.stock_ledger%ROWTYPE;
  v_je    public.journal_entries%ROWTYPE;
  v_seq   bigint;
  v_rev   uuid;
BEGIN
  SELECT period_lock_date, COALESCE(allow_negative_stock, false) INTO v_lock, v_allow
    FROM public.companies WHERE id = p_company;

  -- What this document brought in must still be there to take out again.
  IF NOT v_allow THEN
    SELECT p.name, w.name AS warehouse, x.qty, h.qty AS have INTO v_gone
      FROM (SELECT sl.product_id, sl.warehouse_id, SUM(sl.direction * sl.quantity) AS qty
              FROM public.stock_ledger sl
             WHERE sl.company_id = p_company AND sl.related_doc_type = p_doc_type AND sl.related_doc_id = p_doc_id
             GROUP BY 1, 2 HAVING SUM(sl.direction * sl.quantity) > 0) x
      CROSS JOIN LATERAL (SELECT COALESCE(SUM(s.direction * s.quantity), 0) AS qty FROM public.stock_ledger s
                           WHERE s.company_id = p_company AND s.product_id = x.product_id AND s.warehouse_id = x.warehouse_id) h
      JOIN public.products p ON p.id = x.product_id
      JOIN public.warehouses w ON w.id = x.warehouse_id
     WHERE h.qty < x.qty
     ORDER BY p.name LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'stock_gone: only % of the % % are left in %. They were sold or moved, so this can''t be voided.',
        trim_scale(v_gone.have), trim_scale(v_gone.qty), v_gone.name, v_gone.warehouse USING ERRCODE = 'P0001';
    END IF;
  END IF;

  FOR v_sl IN
    SELECT sl.* FROM public.stock_ledger sl
     WHERE sl.company_id = p_company AND sl.related_doc_type = p_doc_type AND sl.related_doc_id = p_doc_id
       AND sl.reversal_of_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.stock_ledger r WHERE r.reversal_of_id = sl.id)
     ORDER BY sl.seq DESC
  LOOP
    -- running_qty and running_avg_cost are set by stock_ledger_recompute_valuation.
    INSERT INTO public.stock_ledger
      (company_id, product_id, warehouse_id, date, type, direction, quantity, unit_cost, total_cost,
       running_qty, running_avg_cost, related_doc_type, related_doc_id, reversal_of_id)
    VALUES
      (p_company, v_sl.product_id, v_sl.warehouse_id, v_sl.date, 'void', -v_sl.direction, v_sl.quantity, v_sl.unit_cost, v_sl.total_cost,
       0, v_sl.running_avg_cost, p_doc_type, p_doc_id, v_sl.id);
  END LOOP;

  FOR v_je IN
    SELECT * FROM public.journal_entries
     WHERE company_id = p_company AND source_id = p_doc_id AND source_type = ANY (p_sources)
       AND reversed_by_id IS NULL AND reversal_of_id IS NULL
  LOOP
    IF v_lock IS NOT NULL AND v_je.date <= v_lock THEN
      RAISE EXCEPTION 'period_lock: % is dated %, in a locked period (locked to %).', v_je.entry_number, v_je.date, v_lock USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
    VALUES (p_company, 'JE', 1001, 'JE-{NUMBER}', 0, false)
    ON CONFLICT (company_id, prefix) DO UPDATE SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
    RETURNING current_value INTO v_seq;
    INSERT INTO public.journal_entries
      (company_id, entry_number, date, description, source_type, source_id, currency, exchange_rate, total_debit, total_credit, reversal_of_id, created_by)
    VALUES
      (p_company, 'JE-' || v_seq, v_je.date, p_text, v_je.source_type, p_doc_id, v_je.currency, v_je.exchange_rate,
       v_je.total_credit, v_je.total_debit, v_je.id, auth.uid())
    RETURNING id INTO v_rev;
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, contact_id, project_id,
       related_doc_type, related_doc_id, reversal_of_id)
    SELECT p_company, v_rev, g.account_id, g.account_code, g.date, g.credit, g.debit, p_text, g.contact_id, g.project_id,
           g.related_doc_type, g.related_doc_id, g.id
      FROM public.general_ledger g WHERE g.journal_entry_id = v_je.id;
    UPDATE public.journal_entries SET reversed_by_id = v_rev WHERE id = v_je.id;
  END LOOP;
END;
$$;

-- Internal: the checks every void starts with.
CREATE OR REPLACE FUNCTION public._void_check(p_date date)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_lock date;
BEGIN
  SELECT period_lock_date INTO v_lock FROM public.companies WHERE id = public.current_user_company_id();
  IF v_lock IS NOT NULL AND p_date <= v_lock THEN
    RAISE EXCEPTION 'period_lock: this document is dated %, in a locked period (locked to %).', p_date, v_lock USING ERRCODE = 'P0001';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.void_goods_receipt(p_grn_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_doc     public.goods_receipts%ROWTYPE;
  v_bill    text;
BEGIN
  PERFORM public._require_post(ARRAY['purchasing.write', 'inventory.write']);
  SELECT * INTO v_doc FROM public.goods_receipts WHERE id = p_grn_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'void_goods_receipt: goods receipt not found'; END IF;
  SELECT bill_number INTO v_bill FROM public.vendor_bills
   WHERE company_id = v_company AND linked_grn_id = p_grn_id AND status <> 'void' LIMIT 1;
  IF v_bill IS NOT NULL THEN
    RAISE EXCEPTION 'settle: % is billed on %. Void that bill first, or delete it if it is a draft.', v_doc.grn_number, v_bill USING ERRCODE = 'P0001';
  END IF;
  IF v_doc.status NOT IN ('received', 'billed') THEN
    RAISE EXCEPTION 'posted_doc: only a received goods receipt can be voided (this one is %).', v_doc.status USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._void_check(v_doc.date);

  PERFORM public._void_postings(v_company, 'goods_receipt', p_grn_id, ARRAY['goods_receipt'], 'Void – ' || v_doc.grn_number);
  UPDATE public.goods_receipts SET status = 'void', void_reason = NULLIF(btrim(p_reason), ''), voided_at = now(), voided_by = auth.uid()
   WHERE id = p_grn_id;

  -- The order waits for its goods again, unless another receipt covers it.
  IF v_doc.purchase_order_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.goods_receipts WHERE company_id = v_company AND purchase_order_id = v_doc.purchase_order_id
          AND status IN ('received', 'billed')) THEN
    UPDATE public.purchase_orders SET status = 'sent'
     WHERE id = v_doc.purchase_order_id AND company_id = v_company AND status IN ('received', 'partially_received');
  END IF;

  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'void', 'goods_receipt', p_grn_id, jsonb_build_object('grn_number', v_doc.grn_number, 'reason', p_reason));
  RETURN jsonb_build_object('grn_id', p_grn_id, 'grn_number', v_doc.grn_number);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_stock_transfer(p_transfer_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_doc     public.stock_transfers%ROWTYPE;
BEGIN
  PERFORM public._require_post(ARRAY['inventory.write']);
  SELECT * INTO v_doc FROM public.stock_transfers WHERE id = p_transfer_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'void_stock_transfer: transfer not found'; END IF;
  IF v_doc.status <> 'completed' THEN
    RAISE EXCEPTION 'posted_doc: only a completed transfer can be voided (this one is %).', v_doc.status USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._void_check(v_doc.date);

  PERFORM public._void_postings(v_company, 'stock_transfer', p_transfer_id, ARRAY['stock_transfer'], 'Void – ' || v_doc.transfer_number);
  UPDATE public.stock_transfers SET status = 'void', void_reason = NULLIF(btrim(p_reason), ''), voided_at = now(), voided_by = auth.uid()
   WHERE id = p_transfer_id;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'void', 'stock_transfer', p_transfer_id, jsonb_build_object('transfer_number', v_doc.transfer_number, 'reason', p_reason));
  RETURN jsonb_build_object('transfer_id', p_transfer_id, 'transfer_number', v_doc.transfer_number);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_inventory_adjustment(p_adjustment_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_doc     public.inventory_adjustments%ROWTYPE;
BEGIN
  PERFORM public._require_post(ARRAY['inventory.write']);
  SELECT * INTO v_doc FROM public.inventory_adjustments WHERE id = p_adjustment_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'void_inventory_adjustment: adjustment not found'; END IF;
  IF v_doc.status <> 'confirmed' THEN
    RAISE EXCEPTION 'posted_doc: only a confirmed adjustment can be voided (this one is %).', v_doc.status USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._void_check(v_doc.date);

  PERFORM public._void_postings(v_company, 'inventory_adjustment', p_adjustment_id, ARRAY['inventory_adjustment'], 'Void – ' || v_doc.adjustment_number);
  UPDATE public.inventory_adjustments SET status = 'void', void_reason = NULLIF(btrim(p_reason), ''), voided_at = now(), voided_by = auth.uid()
   WHERE id = p_adjustment_id;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'void', 'inventory_adjustment', p_adjustment_id, jsonb_build_object('adjustment_number', v_doc.adjustment_number, 'reason', p_reason));
  RETURN jsonb_build_object('adjustment_id', p_adjustment_id, 'adjustment_number', v_doc.adjustment_number);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_vendor_bill(p_bill_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company  uuid := public.current_user_company_id();
  v_doc      public.vendor_bills%ROWTYPE;
  v_returns  text;
  v_requeued int := 0;
BEGIN
  PERFORM public._require_post(ARRAY['purchasing.write']);
  SELECT * INTO v_doc FROM public.vendor_bills WHERE id = p_bill_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'void_vendor_bill: bill not found'; END IF;
  IF v_doc.status <> 'confirmed' THEN
    RAISE EXCEPTION 'posted_doc: only a confirmed bill can be voided (this one is %).', v_doc.status USING ERRCODE = 'P0001';
  END IF;
  IF v_doc.is_opening THEN
    RAISE EXCEPTION 'posted_doc: % is an opening balance. Void it in Settings, Opening balances.', v_doc.bill_number USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._void_check(v_doc.date);

  IF EXISTS (SELECT 1 FROM public.tds_deductions WHERE company_id = v_company AND vendor_bill_id = p_bill_id AND status = 'posted') THEN
    RAISE EXCEPTION 'settle: % has TDS deducted. Reverse the TDS deduction first.', v_doc.bill_number USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(n, ', ') INTO v_returns FROM (
    SELECT debit_note_number AS n FROM public.debit_notes
     WHERE company_id = v_company AND linked_bill_id = p_bill_id AND status = 'confirmed'
    UNION ALL
    SELECT return_number FROM public.purchase_returns
     WHERE company_id = v_company AND bill_id = p_bill_id AND status = 'confirmed') r;
  IF v_returns IS NOT NULL THEN
    RAISE EXCEPTION 'settle: goods of % were returned on %. Void that first.', v_doc.bill_number, v_returns USING ERRCODE = 'P0001';
  END IF;

  -- Sales made before this purchase wait for their cost again (as edit_vendor_bill).
  UPDATE public.deferred_cogs_queue
     SET status = 'pending', flushed_at = NULL, flushed_journal_entry_id = NULL, flush_unit_cost = NULL, updated_at = NOW()
   WHERE company_id = v_company
     AND flushed_journal_entry_id IN (SELECT id FROM public.journal_entries
            WHERE company_id = v_company AND source_id = p_bill_id AND source_type = 'inventory_cogs');
  GET DIAGNOSTICS v_requeued = ROW_COUNT;

  PERFORM public._void_postings(v_company, 'vendor_bill', p_bill_id, ARRAY['vendor_bill', 'inventory_cogs'], 'Void – ' || v_doc.bill_number);

  -- settled_doc_guard refuses this while payments are applied.
  UPDATE public.vendor_bills SET status = 'void', void_reason = NULLIF(btrim(p_reason), ''), voided_at = now(), voided_by = auth.uid()
   WHERE id = p_bill_id;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'void', 'vendor_bill', p_bill_id,
          jsonb_build_object('bill_number', v_doc.bill_number, 'reason', p_reason, 'cogs_requeued', v_requeued));
  RETURN jsonb_build_object('bill_id', p_bill_id, 'bill_number', v_doc.bill_number, 'cogs_requeued', v_requeued);
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_deferred_cogs_unflush()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_q   record;
  v_co  uuid;
BEGIN
  FOR v_q IN
    SELECT o.* FROM old_rows o JOIN new_rows n ON n.id = o.id
     WHERE o.status = 'flushed' AND n.status = 'pending' AND COALESCE(o.flush_unit_cost, 0) <> 0
  LOOP
    -- The same row the flush wrote to; one line per queue row.
    UPDATE public.stock_ledger SET unit_cost = 0, total_cost = 0
     WHERE id = (SELECT sl.id FROM public.stock_ledger sl
                  WHERE sl.company_id = v_q.company_id AND sl.product_id = v_q.product_id
                    AND sl.related_doc_type = 'invoice' AND sl.related_doc_id = v_q.sale_invoice_id
                    AND sl.warehouse_id IS NOT DISTINCT FROM v_q.warehouse_id
                    AND sl.direction = -1 AND sl.unit_cost = v_q.flush_unit_cost
                    AND sl.reversal_of_id IS NULL
                    AND NOT EXISTS (SELECT 1 FROM public.stock_ledger r WHERE r.reversal_of_id = sl.id)
                  ORDER BY (sl.quantity = v_q.quantity) DESC, sl.seq LIMIT 1);
    v_co := v_q.company_id;
  END LOOP;
  IF v_co IS NOT NULL THEN PERFORM public.recompute_stock_valuation(v_co); END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS deferred_cogs_unflush ON public.deferred_cogs_queue;
CREATE TRIGGER deferred_cogs_unflush AFTER UPDATE ON public.deferred_cogs_queue
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.tg_deferred_cogs_unflush();

CREATE OR REPLACE FUNCTION public.tg_bill_released()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (NEW.status = 'void' AND OLD.status <> 'void') THEN RETURN NULL; END IF;
  IF OLD.linked_grn_id IS NOT NULL THEN
    UPDATE public.goods_receipts g SET status = 'received'
     WHERE g.id = OLD.linked_grn_id AND g.status = 'billed'
       AND NOT EXISTS (SELECT 1 FROM public.vendor_bills b WHERE b.linked_grn_id = g.id AND b.status <> 'void' AND b.id <> OLD.id);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    UPDATE public.einvoice_inbound_documents SET status = 'received', vendor_bill_id = NULL, handled_at = NULL, handled_by = NULL
     WHERE vendor_bill_id = OLD.id AND status = 'recorded';
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS bill_released ON public.vendor_bills;
CREATE TRIGGER bill_released AFTER UPDATE OF status OR DELETE ON public.vendor_bills
  FOR EACH ROW EXECUTE FUNCTION public.tg_bill_released();

DO $$
DECLARE
  f text; d text; n text;
  pat constant text := '(AND sl\.related_doc_id\s+= p_bill_id\s+AND sl\.direction\s+= 1\s+AND sl\.reversal_of_id IS NULL);';
BEGIN
  FOREACH f IN ARRAY ARRAY['confirm_vendor_bill', 'confirm_vendor_bill__dp3'] LOOP
    d := pg_get_functiondef(to_regprocedure('public.' || f || '(uuid)'));
    IF d IS NULL THEN RAISE EXCEPTION 'phase218 stopped: % not found. Nothing was changed.', f; END IF;
    CONTINUE WHEN d LIKE '%phase218%';
    IF (SELECT count(*) FROM regexp_matches(d, pat, 'g')) <> 1 THEN
      RAISE EXCEPTION 'phase218 stopped: % is not the version expected. Nothing was changed.', f;
    END IF;
    n := regexp_replace(d, pat, E'\\1\n        -- phase218 - a reopened bill: its cancelled receipt rows do not count\n        AND NOT EXISTS (SELECT 1 FROM public.stock_ledger r WHERE r.reversal_of_id = sl.id);');
    EXECUTE n;
  END LOOP;
END $$;

-- Ownership as every posting function (phase119).
GRANT CREATE ON SCHEMA public TO ledger_writer;
ALTER FUNCTION public.void_goods_receipt(uuid, text) OWNER TO ledger_writer;
ALTER FUNCTION public.void_stock_transfer(uuid, text) OWNER TO ledger_writer;
ALTER FUNCTION public.void_inventory_adjustment(uuid, text) OWNER TO ledger_writer;
ALTER FUNCTION public.void_vendor_bill(uuid, text) OWNER TO ledger_writer;
REVOKE CREATE ON SCHEMA public FROM ledger_writer;

REVOKE ALL ON FUNCTION public._void_postings(uuid, text, uuid, text[], text), public._void_check(date), public.tg_bill_released(), public.tg_deferred_cogs_unflush()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._void_postings(uuid, text, uuid, text[], text), public._void_check(date) TO ledger_writer;
REVOKE ALL ON FUNCTION public.void_goods_receipt(uuid, text), public.void_stock_transfer(uuid, text),
  public.void_inventory_adjustment(uuid, text), public.void_vendor_bill(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_goods_receipt(uuid, text), public.void_stock_transfer(uuid, text),
  public.void_inventory_adjustment(uuid, text), public.void_vendor_bill(uuid, text) TO authenticated, service_role;

SELECT public.record_migration('20270102000014', 'phase218_void_stock_documents');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect 4 | 0 | f):
--   SELECT (SELECT count(*) FROM pg_proc WHERE proname IN ('void_goods_receipt','void_stock_transfer','void_inventory_adjustment','void_vendor_bill')
--             AND prosecdef AND pg_get_userbyid(proowner) = 'ledger_writer'),
--          (SELECT count(*) FROM pg_proc p WHERE proname IN ('void_goods_receipt','void_stock_transfer','void_inventory_adjustment','void_vendor_bill')
--             AND has_function_privilege('anon', p.oid, 'EXECUTE')),
--          has_schema_privilege('ledger_writer', 'public', 'CREATE');
