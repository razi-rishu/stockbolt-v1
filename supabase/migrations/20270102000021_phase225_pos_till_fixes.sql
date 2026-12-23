-- ═══════════════════════════════════════════════════════════════════════════
-- phase225 — the till (POS): stock, walk-in customers, cash and card sales paid
-- ═══════════════════════════════════════════════════════════════════════════
-- Proven on local staging (scripts/staging-test-phase225.sql), 2026-12-23:
--   1. STOCK. 10 counted in at no cost, the till sells 2: stock stayed 10
--      (should be 8). Sold before any purchase, then a bill of 5: stock showed
--      5 (should be 3) and stock value no longer matched account 1300 (E1).
--      confirm_pos_sale queued the waiting cost but wrote the stock row only
--      when there was a cost; confirm_invoice always writes it. Now the same.
--   2. WALK-IN. The till lets a cash or card sale go without a customer, but
--      every invoice needs one (contact_id NOT NULL), so the sale failed.
--      Document 1 says the customer defaults to "Walk-in customer"; that
--      contact never existed. The till now makes it once per company
--      (contacts.is_walk_in) and uses it.
--   3. PAID AT THE TILL. A cash or card till sale debits cash / card and never
--      touches receivables (Document 3 A2/A3), but every "what is owed" check
--      counted it as unpaid: AR aging (invariant B1) failed and a receipt
--      could be applied to it a second time. Now it counts as paid, and a
--      receipt can't be applied to it. Credit sales on the till are unchanged.
--
-- WHAT CHANGES
--   contacts.is_walk_in      new, NOT NULL DEFAULT false; one per company.
--   confirm_pos_sale, confirm_pos_sale__dp3 (3-decimal twin): items 1 and 2.
--   tg_payment_allocations_ceiling: refuses a receipt on a cash/card till sale.
--   verify_invariants (B1), find_ar_mismatches: leave cash/card till sales out.
--   Everything else in these functions is the live text.
-- WHAT DOES NOT the cost used (phase154, company-wide), the journals, the
--   waiting-cost queue, voids, every row already written. No data changes.
--   Production had no till sale on 2026-12-23 (checked), so nothing to repair.
--
-- PRE-CHECK: the file compares the five live functions with the versions it
-- was built from and STOPS, changing nothing, if one differs. Re-running is safe.
-- UNDO: scripts/undo-phase225-pos-till.sql puts back the exact live texts.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

DO $guard$
DECLARE r record; v_def text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('confirm_pos_sale', '029fc17a6ae1b3aabb121d03b87025b6'),
    ('confirm_pos_sale__dp3', 'e9352f3c8729fb91d85ecd5081eb9b40'),
    ('tg_payment_allocations_ceiling', '3591e8ba131901c0dd6016d2ad07d68e'),
    ('verify_invariants', '5f24c6e425840184970d6e771bc59e28'),
    ('find_ar_mismatches', 'a9bebec6ac5ce3e049ec241915a8cc66')
  ) AS v(fn, md5_expected)
  LOOP
    SELECT replace(pg_get_functiondef(p.oid), chr(13), '') INTO v_def
      FROM pg_proc p WHERE p.proname = r.fn AND p.pronamespace = 'public'::regnamespace;
    IF v_def IS NULL THEN
      RAISE EXCEPTION 'phase225 stopped: function % not found. Nothing was changed.', r.fn;
    END IF;
    -- already phase225 (a re-run) or exactly the version this was built from
    IF v_def !~ 'phase225' AND md5(v_def) <> r.md5_expected THEN
      RAISE EXCEPTION 'phase225 stopped: % differs from the expected version (md5 %). Nothing was changed. Send this message back.', r.fn, md5(v_def);
    END IF;
  END LOOP;
END
$guard$;

-- The walk-in customer: one per company, made by the till when first needed.
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS is_walk_in boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS contacts_one_walk_in ON public.contacts (company_id) WHERE is_walk_in;
COMMENT ON COLUMN public.contacts.is_walk_in IS
  'phase225: the company''s walk-in customer, used by the till for a cash or card sale with no customer picked.';

CREATE OR REPLACE FUNCTION public.confirm_pos_sale(p_session_id uuid, p_items jsonb, p_payment_method text, p_customer_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id       UUID := auth.uid();
  v_company_id    UUID;
  v_currency      TEXT;
  v_session       public.pos_sessions%ROWTYPE;
  v_lock_date     DATE;
  v_today         DATE := CURRENT_DATE;

  v_subtotal      NUMERIC(15,2) := 0;
  v_discount      NUMERIC(15,2) := 0;
  v_tax_total     NUMERIC(15,2) := 0;
  v_grand_total   NUMERIC(15,2) := 0;

  v_elem          JSONB;
  v_product_id    UUID;
  v_product_type  TEXT;          -- Phase 36
  v_item_qty      NUMERIC(15,3);
  v_item_price    NUMERIC(15,2);
  v_item_disc_pct NUMERIC(7,2);
  v_item_disc_amt NUMERIC(15,2);
  v_item_tax_rate NUMERIC(7,2);
  v_item_sub      NUMERIC(15,2);
  v_item_tax      NUMERIC(15,2);
  v_item_total    NUMERIC(15,2);
  v_item_id       UUID;
  v_sort          INT := 0;

  v_seq           BIGINT;
  v_inv_number    TEXT;
  v_inv_id        UUID;
  v_je_id         UUID;
  v_cogs_je_id    UUID;
  v_entry         TEXT;
  v_cogs_entry    TEXT;

  v_debit_id      UUID;
  v_debit_code    TEXT;
  v_sales_id      UUID;
  v_vat_id        UUID;
  v_cogs_id       UUID;
  v_inv_acc_id    UUID;

  v_current_mac   NUMERIC(15,2);
  v_prev_running  NUMERIC(15,3);
  v_total_cogs    NUMERIC(15,2) := 0;
  v_issue         RECORD;   -- phase154
  v_unit_id       UUID;     -- phase155
  v_base_qty      NUMERIC;  -- phase155
  v_round_off_acc UUID;
  v_round_step NUMERIC(6,2) := 0;
  v_round_off NUMERIC(15,2) := 0;
BEGIN
  -- dp3 dispatch (begin) — KWD/BHD/OMR books: 3-decimal twin (phase186)
  IF public._money_dp() = 3 THEN
    PERFORM public._require_post(ARRAY['sales.write']);
    RETURN public.confirm_pos_sale__dp3(p_session_id, p_items, p_payment_method, p_customer_id, p_notes);
  END IF;
  -- dp3 dispatch (end)
  PERFORM public._require_post(ARRAY['sales.write']); -- phase158
  SELECT company_id INTO v_company_id FROM public.profiles WHERE id = v_user_id;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'confirm_pos_sale: no company for user %', v_user_id;
  END IF;

  SELECT base_currency INTO v_currency FROM public.companies WHERE id = v_company_id;

  SELECT * INTO v_session
  FROM public.pos_sessions
  WHERE id = p_session_id AND company_id = v_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'confirm_pos_sale: session % not found', p_session_id;
  END IF;
  IF v_session.status <> 'open' THEN
    RAISE EXCEPTION 'confirm_pos_sale: session % is not open', p_session_id;
  END IF;

  SELECT period_lock_date INTO v_lock_date FROM public.companies WHERE id = v_company_id;
  IF v_lock_date IS NOT NULL AND v_today <= v_lock_date THEN
    RAISE EXCEPTION 'confirm_pos_sale: today is in locked period (lock=%)', v_lock_date;
  END IF;

  CASE p_payment_method
    WHEN 'cash'   THEN v_debit_code := '1100';
    WHEN 'card'   THEN v_debit_code := '1110';
    WHEN 'credit' THEN
      v_debit_code := '1200';
      IF p_customer_id IS NULL THEN
        RAISE EXCEPTION 'confirm_pos_sale: customer_id required for credit sale';
      END IF;
    ELSE
      RAISE EXCEPTION 'confirm_pos_sale: unknown payment method %', p_payment_method;
  END CASE;

  -- phase225 — a cash or card sale with no customer picked goes to the
  -- company's walk-in customer (Document 1, POS). An invoice always needs a
  -- customer, so before this every such sale failed.
  IF p_payment_method = 'credit' AND EXISTS (SELECT 1 FROM public.contacts
       WHERE id = p_customer_id AND company_id = v_company_id AND is_walk_in) THEN
    RAISE EXCEPTION 'confirm_pos_sale: A sale on credit needs a named customer. Choose the customer, not the walk-in customer.';
  END IF;
  IF p_customer_id IS NULL THEN
    SELECT id INTO p_customer_id FROM public.contacts
     WHERE company_id = v_company_id AND is_walk_in LIMIT 1;
    IF p_customer_id IS NULL THEN
      INSERT INTO public.contacts (company_id, name, name_ar, type, currency, buyer_type, is_walk_in)
      VALUES (v_company_id, 'Walk-in customer', 'عميل نقدي', 'customer', v_currency, 'unregistered', true)
      ON CONFLICT (company_id) WHERE is_walk_in DO NOTHING
      RETURNING id INTO p_customer_id;
      IF p_customer_id IS NULL THEN   -- another till made it at the same moment
        SELECT id INTO p_customer_id FROM public.contacts
         WHERE company_id = v_company_id AND is_walk_in LIMIT 1;
      END IF;
    END IF;
  END IF;

  SELECT id INTO v_debit_id    FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = v_debit_code AND is_active LIMIT 1;
  SELECT id INTO v_sales_id    FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '4100'       AND is_active LIMIT 1;
  SELECT id INTO v_cogs_id     FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '5100'       AND is_active LIMIT 1;
  SELECT id INTO v_inv_acc_id  FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '1300'       AND is_active LIMIT 1;
  SELECT id INTO v_vat_id      FROM public.chart_of_accounts WHERE company_id = v_company_id AND code LIKE '22%'     AND is_active ORDER BY code LIMIT 1;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_qty      := (v_elem->>'quantity')::NUMERIC;
    v_item_price    := (v_elem->>'unit_price')::NUMERIC;
    v_item_disc_pct := COALESCE((v_elem->>'discount_percent')::NUMERIC, 0);
    v_item_tax_rate := COALESCE((v_elem->>'tax_rate')::NUMERIC, 0);
    v_item_sub      := ROUND(v_item_qty * v_item_price, 2);
    v_item_disc_amt := ROUND(v_item_sub * v_item_disc_pct / 100, 2);
    v_item_tax      := ROUND((v_item_sub - v_item_disc_amt) * v_item_tax_rate / 100, 2);
    v_item_total    := (v_item_sub - v_item_disc_amt) + v_item_tax;
    v_subtotal      := v_subtotal + v_item_sub;
    v_discount      := v_discount + v_item_disc_amt;
    v_tax_total     := v_tax_total + v_item_tax;
    v_grand_total   := v_grand_total + v_item_total;
  END LOOP;

  INSERT INTO public.document_sequences
    (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES
    (v_company_id, 'INV', 1000, 'INV-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1,
        updated_at    = NOW()
  RETURNING current_value INTO v_seq;
  v_inv_number := 'INV-' || v_seq::TEXT;

  -- Phase 46 — round the grand total per company setting.
  SELECT COALESCE(rounding_step, 0) INTO v_round_step FROM public.companies WHERE id = v_company_id;
  IF v_round_step > 0 THEN
    v_round_off   := ROUND(ROUND(v_grand_total / v_round_step) * v_round_step - v_grand_total, 2);
    v_grand_total := ROUND(v_grand_total + v_round_off, 2);
  END IF;

  INSERT INTO public.invoices (
    company_id, invoice_number, contact_id, warehouse_id,
    date, due_date, currency, exchange_rate,
    subtotal, discount_amount, tax_amount, total_amount, round_off_amount,
    status, sale_channel, pos_session_id, notes
  ) VALUES (
    v_company_id, v_inv_number, p_customer_id, v_session.warehouse_id,
    v_today, v_today, v_currency, 1.0,
    v_subtotal, v_discount, v_tax_total, v_grand_total, v_round_off,
    'confirmed',
    CASE p_payment_method
      WHEN 'cash'  THEN 'pos_cash'
      WHEN 'card'  THEN 'pos_card'
      ELSE              'pos_credit'
    END,
    p_session_id, p_notes
  ) RETURNING id INTO v_inv_id;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_id    := (v_elem->>'product_id')::UUID;
    v_item_qty      := (v_elem->>'quantity')::NUMERIC;
    v_item_price    := (v_elem->>'unit_price')::NUMERIC;
    v_item_disc_pct := COALESCE((v_elem->>'discount_percent')::NUMERIC, 0);
    v_item_tax_rate := COALESCE((v_elem->>'tax_rate')::NUMERIC, 0);
    v_item_sub      := ROUND(v_item_qty * v_item_price, 2);
    v_item_disc_amt := ROUND(v_item_sub * v_item_disc_pct / 100, 2);
    v_item_tax      := ROUND((v_item_sub - v_item_disc_amt) * v_item_tax_rate / 100, 2);
    v_item_total    := (v_item_sub - v_item_disc_amt) + v_item_tax;
    v_sort          := v_sort + 1;

    -- Phase 36 — services carry no cost, no stock, no COGS.
    v_product_type := NULL;
    IF v_product_id IS NOT NULL THEN
      SELECT type INTO v_product_type FROM public.products WHERE id = v_product_id;
    END IF;

    SELECT COALESCE(running_avg_cost, 0)::NUMERIC(15,2)
    INTO v_current_mac
    FROM public.stock_ledger
    WHERE company_id = v_company_id AND product_id = v_product_id
    ORDER BY seq DESC LIMIT 1;
    v_current_mac := COALESCE(v_current_mac, 0);
    IF v_product_type = 'service' THEN v_current_mac := 0; END IF;   -- Phase 36

    -- phase155 — stock and cost move the base quantity; the line keeps what was
    -- sold. The line trigger checks the pack again and refuses a wrong one.
    v_unit_id  := NULLIF(v_elem->>'product_unit_id', '')::UUID;
    v_base_qty := v_item_qty;
    IF v_unit_id IS NOT NULL THEN
      SELECT v_item_qty * u.factor INTO v_base_qty FROM public.product_units u
       WHERE u.id = v_unit_id AND u.company_id = v_company_id AND u.product_id = v_product_id;
      IF v_base_qty IS NULL THEN RAISE EXCEPTION 'pack_invalid: this pack does not belong to the product.'; END IF;
    END IF;

    -- phase154 — the exact cost of these goods, company-wide (a service,
    -- or a line without a product, has no stock and so no cost).
    SELECT * INTO v_issue FROM public._stock_issue_cost(v_company_id, v_product_id, v_base_qty, v_current_mac);
    v_current_mac := v_issue.unit_cost;

    INSERT INTO public.invoice_items (
      invoice_id, product_id, description,
      quantity, unit_price,
      discount_percent, discount_amount,
      tax_rate, tax_amount,
      line_subtotal, line_total,
      cost_at_sale, cost_total, sort_order, product_unit_id
    ) VALUES (
      v_inv_id, v_product_id,
      COALESCE(v_elem->>'description', ''),
      v_item_qty, v_item_price,
      v_item_disc_pct, v_item_disc_amt,
      v_item_tax_rate, v_item_tax,
      v_item_sub - v_item_disc_amt, v_item_total,
      v_current_mac, CASE WHEN v_issue.has_cost THEN v_issue.total_cost END, v_sort, v_unit_id
    ) RETURNING id INTO v_item_id;

    -- Phase 36 — services: revenue only. No stock row, no COGS, no deferred queue.
    IF v_product_type IS DISTINCT FROM 'service' THEN
      -- phase225 — the stock goes down whether or not the goods have a cost
      -- yet, as in confirm_invoice. Before, a sale with no cost wrote no stock
      -- row: the waiting cost was queued but the quantity never left.
      SELECT COALESCE(running_qty, 0)::NUMERIC(15,3)
      INTO v_prev_running
      FROM public.stock_ledger
      WHERE company_id = v_company_id
        AND product_id = v_product_id
        AND warehouse_id = v_session.warehouse_id
      ORDER BY seq DESC LIMIT 1;
      v_prev_running := COALESCE(v_prev_running, 0);

      INSERT INTO public.stock_ledger (
        company_id, product_id, warehouse_id, date,
        type, direction, quantity, unit_cost, total_cost,
        running_qty, running_avg_cost,
        related_doc_type, related_doc_id
      ) VALUES (
        v_company_id, v_product_id, v_session.warehouse_id, v_today,
        'sale', -1, v_base_qty, v_current_mac, v_issue.total_cost,
        v_prev_running - v_base_qty, v_current_mac,
        'invoice', v_inv_id
      );

      IF v_issue.has_cost THEN
        v_total_cogs := v_total_cogs + v_issue.total_cost;
      ELSE
        INSERT INTO public.deferred_cogs_queue
          (company_id, product_id, invoice_item_id, sale_invoice_id,
           sale_date, warehouse_id, quantity, status)
        VALUES
          (v_company_id, v_product_id, v_item_id, v_inv_id,
           v_today, v_session.warehouse_id, v_base_qty, 'pending');
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.document_sequences
    (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES
    (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1,
        updated_at    = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::TEXT;

  INSERT INTO public.journal_entries (
    company_id, entry_number, date, description,
    source_type, source_id, currency, exchange_rate,
    total_debit, total_credit, created_by
  ) VALUES (
    v_company_id, v_entry, v_today,
    CASE p_payment_method
      WHEN 'cash'  THEN 'POS Cash '
      WHEN 'card'  THEN 'POS Card '
      ELSE              'POS Credit '
    END || v_inv_number,
    CASE p_payment_method
      WHEN 'cash'  THEN 'pos_cash_sale'
      WHEN 'card'  THEN 'pos_card_sale'
      ELSE              'sales_invoice'
    END,
    v_inv_id, v_currency, 1.0,
    v_grand_total + GREATEST(-v_round_off, 0), v_grand_total + GREATEST(-v_round_off, 0), v_user_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO public.general_ledger (
    company_id, journal_entry_id, account_id, account_code, date,
    debit, credit, description, contact_id, related_doc_type, related_doc_id
  ) VALUES (
    v_company_id, v_je_id, v_debit_id, v_debit_code, v_today,
    v_grand_total, 0,
    v_inv_number, p_customer_id, 'invoice', v_inv_id
  );

  INSERT INTO public.general_ledger (
    company_id, journal_entry_id, account_id, account_code, date,
    debit, credit, description, contact_id, related_doc_type, related_doc_id
  ) VALUES (
    v_company_id, v_je_id, v_sales_id, '4100', v_today,
    0, v_subtotal - v_discount,
    v_inv_number, p_customer_id, 'invoice', v_inv_id
  );

  -- phase122 (Doc 3 Part K): an Indian company posts CGST + SGST (same
  -- state, or unknown) or IGST (other state / export), each line coded with
  -- its own account. Every other country keeps the branch below unchanged.
  IF v_tax_total > 0 AND (SELECT country_code FROM public.companies WHERE id = v_company_id) = 'IN' THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit,
       description, contact_id, related_doc_type, related_doc_id)
    SELECT v_company_id, v_je_id, g.account_id, g.account_code, v_today, 0, g.amount,
           'GST ' || v_inv_number, p_customer_id, 'invoice', v_inv_id
      FROM public._gst_split(v_company_id, (SELECT place_of_supply_code FROM public.contacts WHERE id = p_customer_id), false, v_tax_total, 'output') g;
  ELSIF v_tax_total > 0 AND v_vat_id IS NOT NULL THEN
    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, contact_id, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_je_id, v_vat_id, '2200', v_today,
      0, v_tax_total,
      'VAT ' || v_inv_number, p_customer_id, 'invoice', v_inv_id
    );
  END IF;

  -- Phase 46 — round-off difference (Cr 5900 when rounded up, Dr when down).
  IF v_round_off <> 0 THEN
    v_round_off_acc := public.ensure_round_off_account(v_company_id);
    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, contact_id, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_je_id, v_round_off_acc, '5900', v_today,
      GREATEST(-v_round_off, 0), GREATEST(v_round_off, 0),
      'Round Off ' || v_inv_number, p_customer_id, 'invoice', v_inv_id
    );
  END IF;

  IF v_total_cogs > 0 THEN
    INSERT INTO public.document_sequences
      (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
    VALUES
      (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
    ON CONFLICT (company_id, prefix) DO UPDATE
      SET current_value = public.document_sequences.current_value + 1,
          updated_at    = NOW()
    RETURNING current_value INTO v_seq;
    v_cogs_entry := 'JE-' || v_seq::TEXT;

    INSERT INTO public.journal_entries (
      company_id, entry_number, date, description,
      source_type, source_id, currency, exchange_rate,
      total_debit, total_credit, created_by
    ) VALUES (
      v_company_id, v_cogs_entry, v_today,
      'COGS – ' || v_inv_number,
      'inventory_cogs', v_inv_id, v_currency, 1.0,
      v_total_cogs, v_total_cogs, v_user_id
    ) RETURNING id INTO v_cogs_je_id;

    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_cogs_je_id, v_cogs_id, '5100', v_today,
      v_total_cogs, 0, 'COGS ' || v_inv_number, 'invoice', v_inv_id
    );

    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_cogs_je_id, v_inv_acc_id, '1300', v_today,
      0, v_total_cogs, 'COGS ' || v_inv_number, 'invoice', v_inv_id
    );
  END IF;

  UPDATE public.pos_sessions SET
    total_sales_amount = COALESCE(total_sales_amount, 0) + v_grand_total,
    total_sales_count  = COALESCE(total_sales_count, 0) + 1,
    updated_at         = NOW()
  WHERE id = p_session_id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company_id, v_user_id, 'confirm', 'pos_sale', v_inv_id,
      jsonb_build_object('invoice_number', v_inv_number, 'payment_method', p_payment_method,
                         'total', v_grand_total, 'session', p_session_id, 'phase', '36'));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object(
    'invoice_id',     v_inv_id,
    'invoice_number', v_inv_number,
    'total_amount',   v_grand_total
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_pos_sale__dp3(p_session_id uuid, p_items jsonb, p_payment_method text, p_customer_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id       UUID := auth.uid();
  v_company_id    UUID;
  v_currency      TEXT;
  v_session       public.pos_sessions%ROWTYPE;
  v_lock_date     DATE;
  v_today         DATE := CURRENT_DATE;

  v_subtotal      numeric(18,3) := 0;
  v_discount      numeric(18,3) := 0;
  v_tax_total     numeric(18,3) := 0;
  v_grand_total   numeric(18,3) := 0;

  v_elem          JSONB;
  v_product_id    UUID;
  v_product_type  TEXT;          -- Phase 36
  v_item_qty      NUMERIC(15,3);
  v_item_price    numeric(18,3);
  v_item_disc_pct NUMERIC(7,2);
  v_item_disc_amt numeric(18,3);
  v_item_tax_rate NUMERIC(7,2);
  v_item_sub      numeric(18,3);
  v_item_tax      numeric(18,3);
  v_item_total    numeric(18,3);
  v_item_id       UUID;
  v_sort          INT := 0;

  v_seq           BIGINT;
  v_inv_number    TEXT;
  v_inv_id        UUID;
  v_je_id         UUID;
  v_cogs_je_id    UUID;
  v_entry         TEXT;
  v_cogs_entry    TEXT;

  v_debit_id      UUID;
  v_debit_code    TEXT;
  v_sales_id      UUID;
  v_vat_id        UUID;
  v_cogs_id       UUID;
  v_inv_acc_id    UUID;

  v_current_mac   numeric(18,3);
  v_prev_running  NUMERIC(15,3);
  v_total_cogs    numeric(18,3) := 0;
  v_issue         RECORD;   -- phase154
  v_unit_id       UUID;     -- phase155
  v_base_qty      NUMERIC;  -- phase155
  v_round_off_acc UUID;
  v_round_step numeric(7,3) := 0;
  v_round_off numeric(18,3) := 0;
BEGIN
  IF public._money_dp() <> 3 THEN
    RAISE EXCEPTION '3-decimal posting is only for KWD, BHD or OMR books.' USING ERRCODE = '42501';
  END IF;
  PERFORM public._require_post(ARRAY['sales.write']); -- phase158
  SELECT company_id INTO v_company_id FROM public.profiles WHERE id = v_user_id;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'confirm_pos_sale: no company for user %', v_user_id;
  END IF;

  SELECT base_currency INTO v_currency FROM public.companies WHERE id = v_company_id;

  SELECT * INTO v_session
  FROM public.pos_sessions
  WHERE id = p_session_id AND company_id = v_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'confirm_pos_sale: session % not found', p_session_id;
  END IF;
  IF v_session.status <> 'open' THEN
    RAISE EXCEPTION 'confirm_pos_sale: session % is not open', p_session_id;
  END IF;

  SELECT period_lock_date INTO v_lock_date FROM public.companies WHERE id = v_company_id;
  IF v_lock_date IS NOT NULL AND v_today <= v_lock_date THEN
    RAISE EXCEPTION 'confirm_pos_sale: today is in locked period (lock=%)', v_lock_date;
  END IF;

  CASE p_payment_method
    WHEN 'cash'   THEN v_debit_code := '1100';
    WHEN 'card'   THEN v_debit_code := '1110';
    WHEN 'credit' THEN
      v_debit_code := '1200';
      IF p_customer_id IS NULL THEN
        RAISE EXCEPTION 'confirm_pos_sale: customer_id required for credit sale';
      END IF;
    ELSE
      RAISE EXCEPTION 'confirm_pos_sale: unknown payment method %', p_payment_method;
  END CASE;

  -- phase225 — a cash or card sale with no customer picked goes to the
  -- company's walk-in customer (Document 1, POS). An invoice always needs a
  -- customer, so before this every such sale failed.
  IF p_payment_method = 'credit' AND EXISTS (SELECT 1 FROM public.contacts
       WHERE id = p_customer_id AND company_id = v_company_id AND is_walk_in) THEN
    RAISE EXCEPTION 'confirm_pos_sale: A sale on credit needs a named customer. Choose the customer, not the walk-in customer.';
  END IF;
  IF p_customer_id IS NULL THEN
    SELECT id INTO p_customer_id FROM public.contacts
     WHERE company_id = v_company_id AND is_walk_in LIMIT 1;
    IF p_customer_id IS NULL THEN
      INSERT INTO public.contacts (company_id, name, name_ar, type, currency, buyer_type, is_walk_in)
      VALUES (v_company_id, 'Walk-in customer', 'عميل نقدي', 'customer', v_currency, 'unregistered', true)
      ON CONFLICT (company_id) WHERE is_walk_in DO NOTHING
      RETURNING id INTO p_customer_id;
      IF p_customer_id IS NULL THEN   -- another till made it at the same moment
        SELECT id INTO p_customer_id FROM public.contacts
         WHERE company_id = v_company_id AND is_walk_in LIMIT 1;
      END IF;
    END IF;
  END IF;

  SELECT id INTO v_debit_id    FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = v_debit_code AND is_active LIMIT 1;
  SELECT id INTO v_sales_id    FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '4100'       AND is_active LIMIT 1;
  SELECT id INTO v_cogs_id     FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '5100'       AND is_active LIMIT 1;
  SELECT id INTO v_inv_acc_id  FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '1300'       AND is_active LIMIT 1;
  SELECT id INTO v_vat_id      FROM public.chart_of_accounts WHERE company_id = v_company_id AND code LIKE '22%'     AND is_active ORDER BY code LIMIT 1;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_qty      := (v_elem->>'quantity')::NUMERIC;
    v_item_price    := (v_elem->>'unit_price')::NUMERIC;
    v_item_disc_pct := COALESCE((v_elem->>'discount_percent')::NUMERIC, 0);
    v_item_tax_rate := COALESCE((v_elem->>'tax_rate')::NUMERIC, 0);
    v_item_sub      := ROUND(v_item_qty * v_item_price, 3);
    v_item_disc_amt := ROUND(v_item_sub * v_item_disc_pct / 100, 3);
    v_item_tax      := ROUND((v_item_sub - v_item_disc_amt) * v_item_tax_rate / 100, 3);
    v_item_total    := (v_item_sub - v_item_disc_amt) + v_item_tax;
    v_subtotal      := v_subtotal + v_item_sub;
    v_discount      := v_discount + v_item_disc_amt;
    v_tax_total     := v_tax_total + v_item_tax;
    v_grand_total   := v_grand_total + v_item_total;
  END LOOP;

  INSERT INTO public.document_sequences
    (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES
    (v_company_id, 'INV', 1000, 'INV-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1,
        updated_at    = NOW()
  RETURNING current_value INTO v_seq;
  v_inv_number := 'INV-' || v_seq::TEXT;

  -- Phase 46 — round the grand total per company setting.
  SELECT COALESCE(rounding_step, 0) INTO v_round_step FROM public.companies WHERE id = v_company_id;
  IF v_round_step > 0 THEN
    v_round_off   := ROUND(ROUND(v_grand_total / v_round_step) * v_round_step - v_grand_total, 3);
    v_grand_total := ROUND(v_grand_total + v_round_off, 3);
  END IF;

  INSERT INTO public.invoices (
    company_id, invoice_number, contact_id, warehouse_id,
    date, due_date, currency, exchange_rate,
    subtotal, discount_amount, tax_amount, total_amount, round_off_amount,
    status, sale_channel, pos_session_id, notes
  ) VALUES (
    v_company_id, v_inv_number, p_customer_id, v_session.warehouse_id,
    v_today, v_today, v_currency, 1.0,
    v_subtotal, v_discount, v_tax_total, v_grand_total, v_round_off,
    'confirmed',
    CASE p_payment_method
      WHEN 'cash'  THEN 'pos_cash'
      WHEN 'card'  THEN 'pos_card'
      ELSE              'pos_credit'
    END,
    p_session_id, p_notes
  ) RETURNING id INTO v_inv_id;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_id    := (v_elem->>'product_id')::UUID;
    v_item_qty      := (v_elem->>'quantity')::NUMERIC;
    v_item_price    := (v_elem->>'unit_price')::NUMERIC;
    v_item_disc_pct := COALESCE((v_elem->>'discount_percent')::NUMERIC, 0);
    v_item_tax_rate := COALESCE((v_elem->>'tax_rate')::NUMERIC, 0);
    v_item_sub      := ROUND(v_item_qty * v_item_price, 3);
    v_item_disc_amt := ROUND(v_item_sub * v_item_disc_pct / 100, 3);
    v_item_tax      := ROUND((v_item_sub - v_item_disc_amt) * v_item_tax_rate / 100, 3);
    v_item_total    := (v_item_sub - v_item_disc_amt) + v_item_tax;
    v_sort          := v_sort + 1;

    -- Phase 36 — services carry no cost, no stock, no COGS.
    v_product_type := NULL;
    IF v_product_id IS NOT NULL THEN
      SELECT type INTO v_product_type FROM public.products WHERE id = v_product_id;
    END IF;

    SELECT COALESCE(running_avg_cost, 0)::numeric(18,3)
    INTO v_current_mac
    FROM public.stock_ledger
    WHERE company_id = v_company_id AND product_id = v_product_id
    ORDER BY seq DESC LIMIT 1;
    v_current_mac := COALESCE(v_current_mac, 0);
    IF v_product_type = 'service' THEN v_current_mac := 0; END IF;   -- Phase 36

    -- phase155 — stock and cost move the base quantity; the line keeps what was
    -- sold. The line trigger checks the pack again and refuses a wrong one.
    v_unit_id  := NULLIF(v_elem->>'product_unit_id', '')::UUID;
    v_base_qty := v_item_qty;
    IF v_unit_id IS NOT NULL THEN
      SELECT v_item_qty * u.factor INTO v_base_qty FROM public.product_units u
       WHERE u.id = v_unit_id AND u.company_id = v_company_id AND u.product_id = v_product_id;
      IF v_base_qty IS NULL THEN RAISE EXCEPTION 'pack_invalid: this pack does not belong to the product.'; END IF;
    END IF;

    -- phase154 — the exact cost of these goods, company-wide (a service,
    -- or a line without a product, has no stock and so no cost).
    SELECT * INTO v_issue FROM public._stock_issue_cost(v_company_id, v_product_id, v_base_qty, v_current_mac);
    v_current_mac := v_issue.unit_cost;

    INSERT INTO public.invoice_items (
      invoice_id, product_id, description,
      quantity, unit_price,
      discount_percent, discount_amount,
      tax_rate, tax_amount,
      line_subtotal, line_total,
      cost_at_sale, cost_total, sort_order, product_unit_id
    ) VALUES (
      v_inv_id, v_product_id,
      COALESCE(v_elem->>'description', ''),
      v_item_qty, v_item_price,
      v_item_disc_pct, v_item_disc_amt,
      v_item_tax_rate, v_item_tax,
      v_item_sub - v_item_disc_amt, v_item_total,
      v_current_mac, CASE WHEN v_issue.has_cost THEN v_issue.total_cost END, v_sort, v_unit_id
    ) RETURNING id INTO v_item_id;

    -- Phase 36 — services: revenue only. No stock row, no COGS, no deferred queue.
    IF v_product_type IS DISTINCT FROM 'service' THEN
      -- phase225 — the stock goes down whether or not the goods have a cost
      -- yet, as in confirm_invoice. Before, a sale with no cost wrote no stock
      -- row: the waiting cost was queued but the quantity never left.
      SELECT COALESCE(running_qty, 0)::NUMERIC(15,3)
      INTO v_prev_running
      FROM public.stock_ledger
      WHERE company_id = v_company_id
        AND product_id = v_product_id
        AND warehouse_id = v_session.warehouse_id
      ORDER BY seq DESC LIMIT 1;
      v_prev_running := COALESCE(v_prev_running, 0);

      INSERT INTO public.stock_ledger (
        company_id, product_id, warehouse_id, date,
        type, direction, quantity, unit_cost, total_cost,
        running_qty, running_avg_cost,
        related_doc_type, related_doc_id
      ) VALUES (
        v_company_id, v_product_id, v_session.warehouse_id, v_today,
        'sale', -1, v_base_qty, v_current_mac, v_issue.total_cost,
        v_prev_running - v_base_qty, v_current_mac,
        'invoice', v_inv_id
      );

      IF v_issue.has_cost THEN
        v_total_cogs := v_total_cogs + v_issue.total_cost;
      ELSE
        INSERT INTO public.deferred_cogs_queue
          (company_id, product_id, invoice_item_id, sale_invoice_id,
           sale_date, warehouse_id, quantity, status)
        VALUES
          (v_company_id, v_product_id, v_item_id, v_inv_id,
           v_today, v_session.warehouse_id, v_base_qty, 'pending');
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.document_sequences
    (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES
    (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1,
        updated_at    = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::TEXT;

  INSERT INTO public.journal_entries (
    company_id, entry_number, date, description,
    source_type, source_id, currency, exchange_rate,
    total_debit, total_credit, created_by
  ) VALUES (
    v_company_id, v_entry, v_today,
    CASE p_payment_method
      WHEN 'cash'  THEN 'POS Cash '
      WHEN 'card'  THEN 'POS Card '
      ELSE              'POS Credit '
    END || v_inv_number,
    CASE p_payment_method
      WHEN 'cash'  THEN 'pos_cash_sale'
      WHEN 'card'  THEN 'pos_card_sale'
      ELSE              'sales_invoice'
    END,
    v_inv_id, v_currency, 1.0,
    v_grand_total + GREATEST(-v_round_off, 0), v_grand_total + GREATEST(-v_round_off, 0), v_user_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO public.general_ledger (
    company_id, journal_entry_id, account_id, account_code, date,
    debit, credit, description, contact_id, related_doc_type, related_doc_id
  ) VALUES (
    v_company_id, v_je_id, v_debit_id, v_debit_code, v_today,
    v_grand_total, 0,
    v_inv_number, p_customer_id, 'invoice', v_inv_id
  );

  INSERT INTO public.general_ledger (
    company_id, journal_entry_id, account_id, account_code, date,
    debit, credit, description, contact_id, related_doc_type, related_doc_id
  ) VALUES (
    v_company_id, v_je_id, v_sales_id, '4100', v_today,
    0, v_subtotal - v_discount,
    v_inv_number, p_customer_id, 'invoice', v_inv_id
  );

  -- phase122 (Doc 3 Part K): an Indian company posts CGST + SGST (same
  -- state, or unknown) or IGST (other state / export), each line coded with
  -- its own account. Every other country keeps the branch below unchanged.
  IF v_tax_total > 0 AND (SELECT country_code FROM public.companies WHERE id = v_company_id) = 'IN' THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit,
       description, contact_id, related_doc_type, related_doc_id)
    SELECT v_company_id, v_je_id, g.account_id, g.account_code, v_today, 0, g.amount,
           'GST ' || v_inv_number, p_customer_id, 'invoice', v_inv_id
      FROM public._gst_split(v_company_id, (SELECT place_of_supply_code FROM public.contacts WHERE id = p_customer_id), false, v_tax_total, 'output') g;
  ELSIF v_tax_total > 0 AND v_vat_id IS NOT NULL THEN
    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, contact_id, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_je_id, v_vat_id, '2200', v_today,
      0, v_tax_total,
      'VAT ' || v_inv_number, p_customer_id, 'invoice', v_inv_id
    );
  END IF;

  -- Phase 46 — round-off difference (Cr 5900 when rounded up, Dr when down).
  IF v_round_off <> 0 THEN
    v_round_off_acc := public.ensure_round_off_account(v_company_id);
    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, contact_id, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_je_id, v_round_off_acc, '5900', v_today,
      GREATEST(-v_round_off, 0), GREATEST(v_round_off, 0),
      'Round Off ' || v_inv_number, p_customer_id, 'invoice', v_inv_id
    );
  END IF;

  IF v_total_cogs > 0 THEN
    INSERT INTO public.document_sequences
      (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
    VALUES
      (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
    ON CONFLICT (company_id, prefix) DO UPDATE
      SET current_value = public.document_sequences.current_value + 1,
          updated_at    = NOW()
    RETURNING current_value INTO v_seq;
    v_cogs_entry := 'JE-' || v_seq::TEXT;

    INSERT INTO public.journal_entries (
      company_id, entry_number, date, description,
      source_type, source_id, currency, exchange_rate,
      total_debit, total_credit, created_by
    ) VALUES (
      v_company_id, v_cogs_entry, v_today,
      'COGS – ' || v_inv_number,
      'inventory_cogs', v_inv_id, v_currency, 1.0,
      v_total_cogs, v_total_cogs, v_user_id
    ) RETURNING id INTO v_cogs_je_id;

    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_cogs_je_id, v_cogs_id, '5100', v_today,
      v_total_cogs, 0, 'COGS ' || v_inv_number, 'invoice', v_inv_id
    );

    INSERT INTO public.general_ledger (
      company_id, journal_entry_id, account_id, account_code, date,
      debit, credit, description, related_doc_type, related_doc_id
    ) VALUES (
      v_company_id, v_cogs_je_id, v_inv_acc_id, '1300', v_today,
      0, v_total_cogs, 'COGS ' || v_inv_number, 'invoice', v_inv_id
    );
  END IF;

  UPDATE public.pos_sessions SET
    total_sales_amount = COALESCE(total_sales_amount, 0) + v_grand_total,
    total_sales_count  = COALESCE(total_sales_count, 0) + 1,
    updated_at         = NOW()
  WHERE id = p_session_id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company_id, v_user_id, 'confirm', 'pos_sale', v_inv_id,
      jsonb_build_object('invoice_number', v_inv_number, 'payment_method', p_payment_method,
                         'total', v_grand_total, 'session', p_session_id, 'phase', '36'));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object(
    'invoice_id',     v_inv_id,
    'invoice_number', v_inv_number,
    'total_amount',   v_grand_total
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.tg_payment_allocations_ceiling()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_total   numeric;
  v_status  text;
  v_company uuid;
  v_number  text;
  v_settled numeric;
BEGIN
  IF NEW.doc_type = 'invoice' THEN
    SELECT total_amount, status, company_id, invoice_number
      INTO v_total, v_status, v_company, v_number FROM public.invoices WHERE id = NEW.doc_id;
  ELSIF NEW.doc_type = 'vendor_bill' THEN
    SELECT total_amount, status, company_id, bill_number
      INTO v_total, v_status, v_company, v_number FROM public.vendor_bills WHERE id = NEW.doc_id;
  ELSIF NEW.doc_type = 'credit_note' THEN
    SELECT total_amount, status, company_id, credit_note_number
      INTO v_total, v_status, v_company, v_number FROM public.credit_notes WHERE id = NEW.doc_id;
  ELSIF NEW.doc_type = 'debit_note' THEN
    SELECT total_amount, status, company_id, debit_note_number
      INTO v_total, v_status, v_company, v_number FROM public.debit_notes WHERE id = NEW.doc_id;
  ELSE
    RETURN NULL;   -- other kinds are not settled documents
  END IF;

  -- Deferred: the line may have been removed again later in the same
  -- transaction (a draft re-saving its lines). Judge what is there now.
  IF NOT EXISTS (SELECT 1 FROM public.payment_allocations WHERE id = NEW.id) THEN
    RETURN NULL;
  END IF;

  IF v_company IS NULL OR v_company <> NEW.company_id THEN
    RAISE EXCEPTION 'settle: the document this payment is applied to was not found.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_status = 'void' THEN
    RAISE EXCEPTION 'settle: % is void; a payment can''t be applied to it.', v_number
      USING ERRCODE = 'P0001';
  END IF;

  -- phase225 — a cash or card sale at the till was paid there (Document 3
  -- A2/A3: it never touched receivables), so nothing more can be applied to it.
  IF NEW.doc_type = 'invoice' AND EXISTS (SELECT 1 FROM public.invoices
       WHERE id = NEW.doc_id AND sale_channel IN ('pos_cash', 'pos_card')) THEN
    RAISE EXCEPTION 'settle: % was paid at the till. A payment can''t be applied to it.', v_number
      USING ERRCODE = 'P0001';
  END IF;

  v_settled := public._doc_settled(NEW.doc_type, NEW.doc_id);
  IF v_settled > v_total + 0.005 THEN
    RAISE EXCEPTION 'settle: % is for %, but % would be settled on it. Lower the amount applied.',
      v_number, trim_scale(v_total), trim_scale(v_settled) USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.verify_invariants(p_company_id uuid, p_as_of_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tol         NUMERIC := 0.01;
  v_stock_tol   NUMERIC := 0.01;
  v_tb_debit    NUMERIC := 0;
  v_tb_credit   NUMERIC := 0;
  v_assets      NUMERIC := 0;
  v_liab        NUMERIC := 0;
  v_equity      NUMERIC := 0;
  v_income      NUMERIC := 0;
  v_expense     NUMERIC := 0;
  v_bs_rhs      NUMERIC := 0;
  v_ar_aging    NUMERIC := 0;
  v_ar_tb       NUMERIC := 0;
  v_ap_aging    NUMERIC := 0;
  v_ap_tb       NUMERIC := 0;
  v_stock_val   NUMERIC := 0;
  v_inv_tb      NUMERIC := 0;
  v_cust_adv_ok BOOLEAN := TRUE;
  v_vend_adv_ok BOOLEAN := TRUE;
  v_grn_accrual NUMERIC := 0;
  v_grn_tb      NUMERIC := 0;
  v_cash_tb     NUMERIC := 0;
  v_bad_je_cnt  INTEGER := 0;
  v_unattributed INTEGER := 0;   -- Phase 70 (S6)
BEGIN
  -- 1. Trial Balance
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
  INTO v_tb_debit, v_tb_credit
  FROM general_ledger
  WHERE company_id = p_company_id AND date <= p_as_of_date;

  -- 2. Balance Sheet
  SELECT
    COALESCE(SUM(CASE WHEN coa.type = 'asset'     THEN gl.debit - gl.credit ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN coa.type = 'liability' THEN gl.credit - gl.debit ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN coa.type = 'equity'    THEN gl.credit - gl.debit ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN coa.type = 'income'    THEN gl.credit - gl.debit ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN coa.type = 'expense'   THEN gl.debit - gl.credit ELSE 0 END), 0)
  INTO v_assets, v_liab, v_equity, v_income, v_expense
  FROM general_ledger gl
  JOIN chart_of_accounts coa ON coa.id = gl.account_id
  WHERE gl.company_id = p_company_id AND gl.date <= p_as_of_date;
  v_bs_rhs := v_liab + v_equity + v_income - v_expense;

  -- 3. AR Aging = AR (1200) — open invoices, less any credit note still owed
  SELECT COALESCE(SUM(
    i.total_amount
    - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0)) FROM payment_allocations pa
                 WHERE pa.doc_id = i.id AND pa.doc_type = 'invoice'), 0)
  ), 0)
  INTO v_ar_aging
  FROM invoices i
  WHERE i.company_id = p_company_id
    AND i.status = 'confirmed'
    AND i.sale_channel NOT IN ('pos_cash', 'pos_card')   -- phase225: paid at the till
    AND i.date <= p_as_of_date;

  -- Phase 94 - a credit note only stands against the receivable while it is
  -- UNSETTLED. Once it has been refunded in cash the refund debits 1200
  -- straight back (source_type 'customer_credit_refund'), so the credit is
  -- already gone from the control account; subtracting the note's full value
  -- here counts it a second time and drives the aging negative. Applying the
  -- note to another document has the same effect. Both are netted off, and
  -- both are dated, so an as-of date BEFORE the settlement still sees the
  -- note as outstanding.
  v_ar_aging := v_ar_aging - COALESCE((
    SELECT SUM(
      cn.total_amount
      - COALESCE((SELECT SUM(p.amount) FROM payments p
                   WHERE p.source_doc_type = 'credit_note'
                     AND p.source_doc_id   = cn.id
                     AND p.status           = 'confirmed'
                     AND p.date            <= p_as_of_date), 0)
      - COALESCE((SELECT SUM(pa.amount_applied)
                    FROM payment_allocations pa
                    JOIN payments p2 ON p2.id = pa.payment_id
                   WHERE pa.doc_type = 'credit_note'
                     AND pa.doc_id   = cn.id
                     AND p2.status   = 'confirmed'
                     AND p2.date    <= p_as_of_date), 0)
    )
    FROM credit_notes cn
    WHERE cn.company_id = p_company_id
      AND cn.status = 'confirmed'
      AND cn.date <= p_as_of_date
  ), 0);

  -- phase213 — standalone cheques received are paid on account (RPT-06).
  v_ar_aging := v_ar_aging - COALESCE((
    SELECT SUM(g.credit - g.debit)
      FROM general_ledger g
      JOIN journal_entries je ON je.id = g.journal_entry_id
      JOIN pdc_cheques c ON c.id = je.source_id
     WHERE g.company_id = p_company_id AND g.account_code = '1200' AND g.date <= p_as_of_date
       AND je.source_type LIKE 'pdc\_%' AND c.linked_payment_id IS NULL), 0);

  SELECT COALESCE(SUM(debit - credit), 0)
  INTO v_ar_tb
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code = '1200' AND date <= p_as_of_date;

  -- 4. AP Aging
  SELECT COALESCE(SUM(
    b.total_amount
    - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0)) FROM payment_allocations pa
                 WHERE pa.doc_id = b.id AND pa.doc_type = 'vendor_bill'), 0)
  ), 0)
  INTO v_ap_aging
  FROM vendor_bills b
  WHERE b.company_id = p_company_id AND b.status = 'confirmed' AND b.date <= p_as_of_date;

  -- Phase 94 - the vendor-side mirror. This one had not fired yet only
  -- because no debit note exists in any company; the arithmetic was just as
  -- wrong as the AR side, waiting for the first refunded debit note.
  v_ap_aging := v_ap_aging - COALESCE((
    SELECT SUM(
      dn.total_amount
      - COALESCE((SELECT SUM(p.amount) FROM payments p
                   WHERE p.source_doc_type = 'debit_note'
                     AND p.source_doc_id   = dn.id
                     AND p.status           = 'confirmed'
                     AND p.date            <= p_as_of_date), 0)
      - COALESCE((SELECT SUM(pa.amount_applied)
                    FROM payment_allocations pa
                    JOIN payments p2 ON p2.id = pa.payment_id
                   WHERE pa.doc_type = 'debit_note'
                     AND pa.doc_id   = dn.id
                     AND p2.status   = 'confirmed'
                     AND p2.date    <= p_as_of_date), 0)
    )
    FROM debit_notes dn
    WHERE dn.company_id = p_company_id
      AND dn.status = 'confirmed'
      AND dn.date <= p_as_of_date
  ), 0);

  -- Phase 114 - a posted TDS deduction settles part of its bill (Dr 2100),
  -- exactly like a payment. A reversed one is excluded: its reversal posts
  -- Cr 2100 at the same voucher date, so the bill is owed in full again.
  v_ap_aging := v_ap_aging - COALESCE((
    SELECT SUM(d.amount)
      FROM tds_deductions d
      JOIN vendor_bills b ON b.id = d.vendor_bill_id
     WHERE d.company_id     = p_company_id
       AND d.status         = 'posted'
       AND d.deduction_date <= p_as_of_date
       AND b.status         = 'confirmed'
       AND b.date           <= p_as_of_date
  ), 0);

  -- phase213 — standalone cheques issued are paid on account (RPT-06).
  v_ap_aging := v_ap_aging - COALESCE((
    SELECT SUM(g.debit - g.credit)
      FROM general_ledger g
      JOIN journal_entries je ON je.id = g.journal_entry_id
      JOIN pdc_cheques c ON c.id = je.source_id
     WHERE g.company_id = p_company_id AND g.account_code = '2100' AND g.date <= p_as_of_date
       AND je.source_type LIKE 'pdc\_%' AND c.linked_payment_id IS NULL), 0);

  SELECT COALESCE(SUM(credit - debit), 0)
  INTO v_ap_tb
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code = '2100' AND date <= p_as_of_date;

  -- 5. Stock Valuation
  -- phase154 — quantity per warehouse × the product's latest company-wide
  -- average (Document 3). One warehouse: the same row as before.
  SELECT COALESCE(SUM(latest.running_qty * avg.running_avg_cost), 0)
  INTO v_stock_val
  FROM (
    SELECT DISTINCT ON (product_id, warehouse_id) product_id, running_qty
    FROM stock_ledger
    WHERE company_id = p_company_id AND date <= p_as_of_date
    ORDER BY product_id, warehouse_id, seq DESC
  ) latest
  JOIN (
    SELECT DISTINCT ON (product_id) product_id, running_avg_cost
    FROM stock_ledger
    WHERE company_id = p_company_id AND date <= p_as_of_date
    ORDER BY product_id, seq DESC
  ) avg USING (product_id);

  SELECT COALESCE(SUM(debit - credit), 0)
  INTO v_inv_tb
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code = '1300' AND date <= p_as_of_date;

  -- E1 tolerance: 0.01% of inventory value, min 1.00 — absorbs 2-dp running_avg_cost
  -- rounding across large quantities while still catching material drift.
  v_stock_tol := GREATEST(1.00, 0.0001 * ABS(v_inv_tb));

  -- 6. Customer Advances
  SELECT (COALESCE(SUM(credit - debit), 0) >= -v_tol)
  INTO v_cust_adv_ok
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code = '2400' AND date <= p_as_of_date;

  -- 7. Vendor Advances
  SELECT (COALESCE(SUM(debit - credit), 0) >= -v_tol)
  INTO v_vend_adv_ok
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code = '1400' AND date <= p_as_of_date;

  -- 7b. Control-account attribution (Phase 70 / S6)
  -- 1200, 2100, 2400 and 1400 are per-party accounts: each is the control
  -- total for a sub-ledger kept per customer or supplier. A line on one of
  -- them with no contact moves the control account while nobody's
  -- sub-ledger moves, so the two disagree from then on.
  --
  -- Nothing else catches this. The entry still balances, the trial balance
  -- still nets to zero, and B1/B2 compare TOTALS which both shift together.
  -- Only attribution coverage exposes it.
  SELECT COUNT(*)
  INTO v_unattributed
  FROM general_ledger
  WHERE company_id    = p_company_id
    AND date         <= p_as_of_date
    AND account_code IN ('1200', '2100', '2400', '1400')
    AND contact_id IS NULL;

  -- 8. GRN Accrual
  SELECT COALESCE(SUM(
    (SELECT COALESCE(SUM(gri.total_cost), 0)
       FROM goods_receipt_items gri
       WHERE gri.grn_id = gr.id)
  ), 0)
  INTO v_grn_accrual
  FROM goods_receipts gr
  WHERE gr.company_id = p_company_id
    AND gr.status IN ('received', 'billed', 'confirmed')
    AND gr.date <= p_as_of_date
    AND NOT EXISTS (
      SELECT 1 FROM vendor_bills vb
      WHERE vb.linked_grn_id = gr.id AND vb.status = 'confirmed'
    );

  SELECT COALESCE(SUM(credit - debit), 0)
  INTO v_grn_tb
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code = '2150' AND date <= p_as_of_date;

  -- 9. Cash
  SELECT COALESCE(SUM(debit - credit), 0)
  INTO v_cash_tb
  FROM general_ledger
  WHERE company_id = p_company_id AND account_code LIKE '11%' AND date <= p_as_of_date;

  -- 10. JE_BAL
  SELECT COUNT(*) INTO v_bad_je_cnt
  FROM journal_entries je
  WHERE je.company_id = p_company_id AND je.date <= p_as_of_date
    AND EXISTS (
      SELECT 1 FROM general_ledger gl
      WHERE gl.journal_entry_id = je.id
      GROUP BY gl.journal_entry_id
      HAVING ABS(COALESCE(SUM(gl.debit),  0) - je.total_debit)  > v_tol
          OR ABS(COALESCE(SUM(gl.credit), 0) - je.total_credit) > v_tol
          OR ABS(COALESCE(SUM(gl.debit),  0) - COALESCE(SUM(gl.credit), 0)) > v_tol
    );

  RETURN jsonb_build_array(
    jsonb_build_object('name','Trial Balance balances','invariant','A1',
      'pass', ABS(v_tb_debit - v_tb_credit) <= v_tol,
      'debit', v_tb_debit, 'credit', v_tb_credit, 'difference', ABS(v_tb_debit - v_tb_credit)),
    jsonb_build_object('name','Balance Sheet balances (Assets = L + E + Income − Expense)','invariant','A4',
      'pass', ABS(v_assets - v_bs_rhs) <= v_tol,
      'assets', v_assets, 'rhs', v_bs_rhs, 'difference', ABS(v_assets - v_bs_rhs)),
    jsonb_build_object('name','AR Aging = AR Account (1200)','invariant','B1',
      'pass', ABS(v_ar_aging - v_ar_tb) <= v_tol,
      'ar_aging', v_ar_aging, 'ar_tb', v_ar_tb, 'difference', ABS(v_ar_aging - v_ar_tb)),
    jsonb_build_object('name','AP Aging = AP Account (2100)','invariant','B2',
      'pass', ABS(v_ap_aging - v_ap_tb) <= v_tol,
      'ap_aging', v_ap_aging, 'ap_tb', v_ap_tb, 'difference', ABS(v_ap_aging - v_ap_tb)),
    jsonb_build_object('name','Stock Valuation = Inventory Account (1300)','invariant','E1',
      'pass', ABS(v_stock_val - v_inv_tb) <= v_stock_tol,
      'stock_val', v_stock_val, 'inv_tb', v_inv_tb, 'difference', ABS(v_stock_val - v_inv_tb),
      'tolerance', v_stock_tol),
    jsonb_build_object('name','Customer Advances (2400) never debit','invariant','ADV_CUST',
      'pass', COALESCE(v_cust_adv_ok, TRUE)),
    jsonb_build_object('name','Vendor Advances (1400) never credit','invariant','ADV_VEND',
      'pass', COALESCE(v_vend_adv_ok, TRUE)),
    jsonb_build_object('name','GRN Accrual = Unbilled GRNs (2150)','invariant','D4',
      'pass', ABS(v_grn_accrual - v_grn_tb) <= v_tol,
      'grn_accrual', v_grn_accrual, 'grn_tb', v_grn_tb, 'difference', ABS(v_grn_accrual - v_grn_tb)),
    jsonb_build_object('name','Cash balance ≥ 0 (informational)','invariant','G2',
      'pass', v_cash_tb >= -v_tol, 'cash_tb', v_cash_tb),
    jsonb_build_object('name','All journal entries internally balanced','invariant','JE_BAL',
      'pass', v_bad_je_cnt = 0, 'bad_je_count', v_bad_je_cnt, 'difference', v_bad_je_cnt),
    jsonb_build_object('name','Control accounts name a party (1200/2100/2400/1400)','invariant','B3',
      'pass', v_unattributed = 0,
      'unattributed_lines', v_unattributed, 'difference', v_unattributed)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.find_ar_mismatches(p_company_id uuid, p_as_of_date date DEFAULT CURRENT_DATE)
 RETURNS TABLE(contact_id uuid, contact_name text, gl_balance numeric, aging_balance numeric, difference numeric)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tol NUMERIC := 0.01;
BEGIN
  RETURN QUERY
  WITH
    gl_per_contact AS (
      SELECT gl.contact_id AS cid, SUM(gl.debit - gl.credit) AS gl_bal
      FROM general_ledger gl
      WHERE gl.company_id = p_company_id
        AND gl.account_code = '1200'
        AND gl.date <= p_as_of_date
      GROUP BY gl.contact_id
    ),
    -- Open invoices: total less cash applied AND discount given (phase 12.23).
    inv_per_contact AS (
      SELECT i.contact_id AS cid,
             SUM(i.total_amount
                 - COALESCE((SELECT SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))
                               FROM payment_allocations pa
                              WHERE pa.doc_id = i.id AND pa.doc_type = 'invoice'), 0)) AS inv_open
      FROM invoices i
      WHERE i.company_id = p_company_id
        AND i.status = 'confirmed'
        AND i.sale_channel NOT IN ('pos_cash', 'pos_card')   -- phase225: paid at the till
        AND i.date <= p_as_of_date
      GROUP BY i.contact_id
    ),
    -- Credit notes still standing against the receivable: less any refund
    -- and any application to another document (phase 94 rule).
    cn_per_contact AS (
      SELECT cn.contact_id AS cid,
             SUM(cn.total_amount
                 - COALESCE((SELECT SUM(p.amount) FROM payments p
                              WHERE p.source_doc_type = 'credit_note'
                                AND p.source_doc_id   = cn.id
                                AND p.status          = 'confirmed'
                                AND p.date           <= p_as_of_date), 0)
                 - COALESCE((SELECT SUM(pa.amount_applied)
                               FROM payment_allocations pa
                               JOIN payments p2 ON p2.id = pa.payment_id
                              WHERE pa.doc_type = 'credit_note'
                                AND pa.doc_id   = cn.id
                                AND p2.status   = 'confirmed'
                                AND p2.date    <= p_as_of_date), 0)) AS cn_open
      FROM credit_notes cn
      WHERE cn.company_id = p_company_id
        AND cn.status = 'confirmed'
        AND cn.date <= p_as_of_date
      GROUP BY cn.contact_id
    ),
    -- phase213 — standalone cheques received: paid on account (RPT-06).
    chq_per_contact AS (
      SELECT g.contact_id AS cid, SUM(g.credit - g.debit) AS chq
      FROM general_ledger g
      JOIN journal_entries je ON je.id = g.journal_entry_id
      JOIN pdc_cheques c ON c.id = je.source_id
      WHERE g.company_id = p_company_id
        AND g.account_code = '1200'
        AND g.date <= p_as_of_date
        AND je.source_type LIKE 'pdc\_%'
        AND c.linked_payment_id IS NULL
      GROUP BY g.contact_id
    ),
    ids AS (
      SELECT cid FROM gl_per_contact
      UNION SELECT cid FROM inv_per_contact
      UNION SELECT cid FROM cn_per_contact
      UNION SELECT cid FROM chq_per_contact
    ),
    combined AS (
      SELECT ids.cid,
             COALESCE(g.gl_bal, 0) AS gl_balance,
             COALESCE(a.inv_open, 0) - COALESCE(c.cn_open, 0) - COALESCE(q.chq, 0) AS aging_balance
      FROM ids
      LEFT JOIN gl_per_contact  g ON g.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN inv_per_contact a ON a.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN cn_per_contact  c ON c.cid IS NOT DISTINCT FROM ids.cid
      LEFT JOIN chq_per_contact q ON q.cid IS NOT DISTINCT FROM ids.cid
    )
  SELECT cb.cid,
         COALESCE(con.name, '—'),
         cb.gl_balance,
         cb.aging_balance,
         cb.gl_balance - cb.aging_balance
  FROM combined cb
  LEFT JOIN contacts con ON con.id = cb.cid
  WHERE ABS(cb.gl_balance - cb.aging_balance) > v_tol
  ORDER BY ABS(cb.gl_balance - cb.aging_balance) DESC;
END;
$function$;

-- CREATE OR REPLACE keeps each function's owner (ledger_writer for the till,
-- phase119) and its grants.

SELECT public.record_migration('20270102000021', 'phase225_pos_till_fixes');

COMMIT;
