-- ═══════════════════════════════════════════════════════════════════════════
-- phase204 — Expenses: "Related to" a customer or supplier, and charge to customer
-- ═══════════════════════════════════════════════════════════════════════════
-- Approved 2026-12-14 (option C), Doc 2 updated in the same commit.
--
-- 1. expenses.related_contact_id — which customer or supplier a cost was for
--    ("fuel for the Al Noor delivery"). A TAG ONLY: no posting function reads
--    it, so it never changes a customer's or supplier's balance. A paid
--    expense stays Dr expense / Cr bank.
--
-- 2. invoice_items.source_expense_item_id — an expense line charged back to
--    the customer on an invoice. Whether a line is still to be charged is
--    DERIVED from this link (no live invoice line points at it), never stored
--    on the expense (Rule 1). The old billed_invoice_id / billed_invoice_item_id
--    columns on expense_items stay unused. The invoice posts as any sales
--    invoice does (Doc 3 A1): Dr 1200 / Cr 4100 + output tax.
--
--    ON DELETE RESTRICT: an expense line already on an invoice cannot be
--    deleted, so a charged expense cannot be re-saved (its lines are
--    replaced) until the invoice line is removed. That keeps a charge from
--    silently falling off an invoice and being charged twice.
--
--    A trigger checks each linked invoice line: the expense is confirmed, the
--    line is marked to charge, it belongs to the invoice's customer and
--    company, and no other live (not void) invoice already holds it.
--
-- 3. save_expense_with_items now stores project_id (the expense form has sent
--    it since phase104, but the function never wrote it, so expense project
--    tags were silently dropped) and related_contact_id. On update both are
--    changed only when the caller sends the key, so other callers keep the
--    value. Same body otherwise; still SECURITY INVOKER (RLS applies).
--
-- EXISTING DATA: both new columns start NULL. Nothing is posted, reversed or
-- recalculated. Existing expenses that were already tagged to a project in the
-- form were not saved with it and stay untagged.
--
-- SAFE TO APPLY: ADD COLUMN IF NOT EXISTS (nullable, no rewrite), indexes,
-- one trigger on invoice_items, one function replaced. Re-runnable.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS invoice_items_expense_charge_guard ON public.invoice_items;
--   DROP FUNCTION IF EXISTS public.tg_invoice_items_expense_charge_guard();
--   ALTER TABLE public.invoice_items DROP COLUMN IF EXISTS source_expense_item_id;
--   ALTER TABLE public.expenses DROP COLUMN IF EXISTS related_contact_id;
--   then re-run save_expense_with_items from phase14_14q.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. Related contact ─────────────────────────────────────────────────────
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS related_contact_id uuid
  REFERENCES public.contacts(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS expenses_related_contact_idx
  ON public.expenses (related_contact_id) WHERE related_contact_id IS NOT NULL;

-- ── 2. Charged expense line on an invoice ──────────────────────────────────
ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS source_expense_item_id uuid
  REFERENCES public.expense_items(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS invoice_items_source_expense_item_idx
  ON public.invoice_items (source_expense_item_id) WHERE source_expense_item_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.tg_invoice_items_expense_charge_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inv  record;
  v_line record;
  v_other text;
BEGIN
  IF NEW.source_expense_item_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT company_id, contact_id INTO v_inv FROM public.invoices WHERE id = NEW.invoice_id;

  SELECT ei.is_billable, ei.customer_id, e.company_id, e.status
    INTO v_line
    FROM public.expense_items ei
    JOIN public.expenses e ON e.id = ei.expense_id
   WHERE ei.id = NEW.source_expense_item_id;

  -- Definer reads: refuse anything outside the invoice's own company first.
  IF NOT FOUND OR v_inv.company_id IS NULL OR v_line.company_id <> v_inv.company_id THEN
    RAISE EXCEPTION 'expense_charge: expense line not found';
  END IF;
  IF v_line.status <> 'confirmed' THEN
    RAISE EXCEPTION 'expense_charge: the expense is not confirmed';
  END IF;
  IF NOT v_line.is_billable OR v_line.customer_id IS DISTINCT FROM v_inv.contact_id THEN
    RAISE EXCEPTION 'expense_charge: this expense line is not marked to charge to this customer';
  END IF;

  SELECT i.invoice_number INTO v_other
    FROM public.invoice_items ii
    JOIN public.invoices i ON i.id = ii.invoice_id
   WHERE ii.source_expense_item_id = NEW.source_expense_item_id
     AND ii.invoice_id <> NEW.invoice_id
     AND i.status <> 'void'
   LIMIT 1;
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'expense_charge: already charged on %', v_other;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_invoice_items_expense_charge_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS invoice_items_expense_charge_guard ON public.invoice_items;
CREATE TRIGGER invoice_items_expense_charge_guard
  BEFORE INSERT OR UPDATE OF source_expense_item_id, invoice_id ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.tg_invoice_items_expense_charge_guard();

-- ── 3. Save function: store project and related contact ────────────────────
CREATE OR REPLACE FUNCTION public.save_expense_with_items(p_id uuid, p_header jsonb, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id      UUID;
  v_company UUID;
  v_item    JSONB;
BEGIN
  IF p_header IS NULL OR jsonb_typeof(p_header) <> 'object' THEN
    RAISE EXCEPTION 'save_expense_with_items: p_header must be a JSON object';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'save_expense_with_items: p_items must be a JSON array';
  END IF;

  IF p_id IS NULL THEN
    IF (p_header->>'company_id') IS NULL THEN
      RAISE EXCEPTION 'save_expense_with_items: p_header.company_id is required for create';
    END IF;
    IF (p_header->>'expense_number') IS NULL THEN
      RAISE EXCEPTION 'save_expense_with_items: p_header.expense_number is required for create';
    END IF;
    v_company := (p_header->>'company_id')::UUID;

    INSERT INTO public.expenses (
      company_id, expense_number, date,
      expense_account_id, paid_from_account_id,
      amount, tax_amount, total_amount,
      supplier_id, reference, description, receipt_url,
      project_id, related_contact_id
    ) VALUES (
      v_company,
      p_header->>'expense_number',
      (p_header->>'date')::DATE,
      (p_header->>'expense_account_id')::UUID,
      (p_header->>'paid_from_account_id')::UUID,
      COALESCE((p_header->>'amount')::NUMERIC, 0),
      COALESCE((p_header->>'tax_amount')::NUMERIC, 0),
      COALESCE((p_header->>'total_amount')::NUMERIC, 0),
      NULLIF(p_header->>'supplier_id', '')::UUID,
      NULLIF(p_header->>'reference', ''),
      COALESCE(p_header->>'description', '(no description)'),
      NULLIF(p_header->>'receipt_url', ''),
      NULLIF(p_header->>'project_id', '')::UUID,
      NULLIF(p_header->>'related_contact_id', '')::UUID
    )
    RETURNING id INTO v_id;
  ELSE
    v_id := p_id;
    UPDATE public.expenses
       SET expense_account_id   = (p_header->>'expense_account_id')::UUID,
           paid_from_account_id = (p_header->>'paid_from_account_id')::UUID,
           amount               = COALESCE((p_header->>'amount')::NUMERIC, amount),
           tax_amount           = COALESCE((p_header->>'tax_amount')::NUMERIC, tax_amount),
           total_amount         = COALESCE((p_header->>'total_amount')::NUMERIC, total_amount),
           supplier_id          = NULLIF(p_header->>'supplier_id', '')::UUID,
           reference            = NULLIF(p_header->>'reference', ''),
           description          = COALESCE(NULLIF(p_header->>'description', ''), description),
           receipt_url          = NULLIF(p_header->>'receipt_url', ''),
           date                 = COALESCE((p_header->>'date')::DATE, date),
           project_id           = CASE WHEN p_header ? 'project_id'
                                       THEN NULLIF(p_header->>'project_id', '')::UUID
                                       ELSE project_id END,
           related_contact_id   = CASE WHEN p_header ? 'related_contact_id'
                                       THEN NULLIF(p_header->>'related_contact_id', '')::UUID
                                       ELSE related_contact_id END,
           updated_at           = NOW()
     WHERE id = v_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'save_expense_with_items: expense % not found', v_id;
    END IF;
  END IF;

  DELETE FROM public.expense_items WHERE expense_id = v_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.expense_items (
      expense_id, sort_order, expense_account_id, description,
      quantity, unit_amount, tax_rate, tax_amount,
      line_subtotal, line_total,
      is_billable, customer_id
    )
    VALUES (
      v_id,
      COALESCE((v_item->>'sort_order')::INT, 0),
      (v_item->>'expense_account_id')::UUID,
      NULLIF(v_item->>'description', ''),
      COALESCE((v_item->>'quantity')::NUMERIC, 1),
      COALESCE((v_item->>'unit_amount')::NUMERIC, 0),
      COALESCE((v_item->>'tax_rate')::NUMERIC, 0),
      COALESCE((v_item->>'tax_amount')::NUMERIC, 0),
      COALESCE((v_item->>'line_subtotal')::NUMERIC, 0),
      COALESCE((v_item->>'line_total')::NUMERIC, 0),
      COALESCE((v_item->>'is_billable')::BOOLEAN, false),
      NULLIF(v_item->>'customer_id', '')::UUID
    );
  END LOOP;

  RETURN v_id;
END;
$function$;

COMMIT;

-- Check (expect 1|1|1|1):
--   SELECT
--     (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='expenses' AND column_name='related_contact_id'),
--     (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='invoice_items' AND column_name='source_expense_item_id'),
--     (SELECT count(*) FROM pg_trigger WHERE tgname='invoice_items_expense_charge_guard'),
--     (SELECT count(*) FROM pg_proc WHERE proname='save_expense_with_items' AND prosrc LIKE '%related_contact_id%');
