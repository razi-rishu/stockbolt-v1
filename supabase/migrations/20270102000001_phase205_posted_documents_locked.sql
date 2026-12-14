-- ============================================================================
-- phase205 — posted documents are locked (audit SEC-02, plan "1C")
-- ============================================================================
--
-- WHY
--   Posting rights were added in phase158, but the document tables themselves
--   still let any user with a module's write right change or delete a
--   CONFIRMED invoice, bill, payment, note, expense, receipt, transfer or
--   adjustment straight through the table API, or insert one that is already
--   "confirmed" without posting it. The books (general_ledger) could not be
--   touched, but the document could then disagree with its journal.
--   (docs/erp-real-world-audit/06 SEC-02, 16 Step 3.)
--
-- WHAT
--   One trigger function, tg_posted_doc_guard, on every posted document table
--   and its line table. For app users only (current_user authenticated/anon):
--     header  INSERT  must be draft
--             UPDATE  a non-draft document cannot change, except the columns
--                     named in the trigger arguments (invoices.transaction_flags:
--                     phase172 saves them apart because they never touch the
--                     books); a draft's status cannot be changed directly
--             DELETE  drafts only
--     lines   INSERT / UPDATE / DELETE only while the parent is a draft
--   Everything else passes unchanged:
--     * posting functions (SECURITY DEFINER, owner ledger_writer / postgres),
--       approvals, refunds, the allocation-status trigger;
--     * service_role (public API, e-invoice functions), reset / delete company;
--     * the five posting functions that still run as the caller
--       (confirm/reopen/void_sales_return, confirm_purchase_return,
--       void_opening_balance) set the transaction-local flag
--       stockbolt.doc_posting right after their permission check. Clients
--       cannot set a server setting, and the flag ends with the transaction.
--   No existing row, amount or posting rule changes. Doc 3 unchanged.
--
-- APP
--   Every editor already reopens a posted document (reverse + back to draft)
--   before saving, and invoice edits use save_invoice_edit (phase159, app
--   1.0.28+). Apps older than 1.0.28 can no longer edit a confirmed invoice.
--
-- SAFE TO RE-RUN. Patches the five functions from their LIVE definition and
-- stops if the permission-check line is not found (once, or twice with the
-- 3-decimal hand-over).
--
-- ROLLBACK
--   DO $$ DECLARE r record; BEGIN
--     FOR r IN SELECT tgname, tgrelid::regclass t FROM pg_trigger
--              WHERE tgname = 'posted_doc_guard' LOOP
--       EXECUTE format('DROP TRIGGER %I ON %s', r.tgname, r.t);
--     END LOOP; END $$;
--   DROP FUNCTION IF EXISTS public.tg_posted_doc_guard();
--   (The flag line in the five functions is harmless without the trigger.)
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.tg_posted_doc_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  -- TG_ARGV: header → ('header', '<col,col>' allowed on posted rows)
  --          line   → ('line', '<parent table>', '<parent id column>')
  v_kind    text := TG_ARGV[0];
  v_allowed text[];
  v_parent  text;
  v_col     text;
  v_ids     uuid[];
  v_id      uuid;
  v_status  text;
BEGIN
  -- Posting functions, owners and service code pass.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF COALESCE(current_setting('stockbolt.doc_posting', true), '') = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_kind = 'header' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION 'posted_doc: a new document must be saved as a draft and confirmed with Confirm.'
          USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
      IF OLD.status <> 'draft' THEN
        RAISE EXCEPTION 'posted_doc: a % document cannot be deleted. Void it instead.', OLD.status
          USING ERRCODE = 'P0001';
      END IF;
      RETURN OLD;
    END IF;

    -- UPDATE
    IF OLD.status = 'draft' THEN
      IF NEW.status IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION 'posted_doc: use Confirm to post a draft.' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END IF;
    v_allowed := COALESCE(string_to_array(NULLIF(TG_ARGV[1], ''), ','), '{}'::text[])
                 || ARRAY['updated_at'];
    IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
      RAISE EXCEPTION 'posted_doc: a % document cannot be changed. Reopen or void it instead.', OLD.status
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Lines follow their document.
  v_parent := TG_ARGV[1];
  v_col    := TG_ARGV[2];
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_ids := v_ids || (to_jsonb(OLD) ->> v_col)::uuid;
  END IF;
  IF TG_OP IN ('UPDATE', 'INSERT') THEN
    v_ids := v_ids || (to_jsonb(NEW) ->> v_col)::uuid;
  END IF;
  FOREACH v_id IN ARRAY v_ids LOOP
    CONTINUE WHEN v_id IS NULL;
    EXECUTE format('SELECT status FROM public.%I WHERE id = $1', v_parent)
      INTO v_status USING v_id;
    -- Not found: the parent is being deleted in the same statement (its own
    -- delete was already checked) or is not visible to this user (RLS).
    IF v_status IS NOT NULL AND v_status <> 'draft' THEN
      RAISE EXCEPTION 'posted_doc: the lines of a % document cannot be changed. Reopen or void it instead.', v_status
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_posted_doc_guard() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- table,                       kind,     arg1,                    arg2
      ('invoices',                    'header', 'transaction_flags',     NULL),
      ('vendor_bills',                'header', '',                      NULL),
      ('payments',                    'header', '',                      NULL),
      ('credit_notes',                'header', '',                      NULL),
      ('debit_notes',                 'header', '',                      NULL),
      ('expenses',                    'header', '',                      NULL),
      ('goods_receipts',              'header', '',                      NULL),
      ('stock_transfers',             'header', '',                      NULL),
      ('inventory_adjustments',       'header', '',                      NULL),
      ('bank_transfers',              'header', '',                      NULL),
      ('sales_returns',               'header', '',                      NULL),
      ('purchase_returns',            'header', '',                      NULL),
      ('stock_repacks',               'header', '',                      NULL),
      ('invoice_items',               'line',   'invoices',              'invoice_id'),
      ('vendor_bill_items',           'line',   'vendor_bills',          'bill_id'),
      ('payment_allocations',         'line',   'payments',              'payment_id'),
      ('credit_note_items',           'line',   'credit_notes',          'credit_note_id'),
      ('debit_note_items',            'line',   'debit_notes',           'debit_note_id'),
      ('expense_items',               'line',   'expenses',              'expense_id'),
      ('goods_receipt_items',         'line',   'goods_receipts',        'grn_id'),
      ('stock_transfer_items',        'line',   'stock_transfers',       'transfer_id'),
      ('inventory_adjustment_items',  'line',   'inventory_adjustments', 'adjustment_id'),
      ('sales_return_items',          'line',   'sales_returns',         'sales_return_id'),
      ('purchase_return_items',       'line',   'purchase_returns',      'purchase_return_id'),
      ('stock_repack_items',          'line',   'stock_repacks',         'repack_id')
    ) AS v(tbl, kind, a1, a2)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN
      RAISE NOTICE 'phase205: table % not found, skipped', r.tbl;
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS posted_doc_guard ON public.%I', r.tbl);
    IF r.kind = 'header' THEN
      EXECUTE format(
        'CREATE TRIGGER posted_doc_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
           FOR EACH ROW EXECUTE FUNCTION public.tg_posted_doc_guard(%L, %L)',
        r.tbl, 'header', r.a1);
    ELSE
      EXECUTE format(
        'CREATE TRIGGER posted_doc_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
           FOR EACH ROW EXECUTE FUNCTION public.tg_posted_doc_guard(%L, %L, %L)',
        r.tbl, 'line', r.a1, r.a2);
    END IF;
  END LOOP;
END $$;

-- The five posting functions that run as the caller set the flag right after
-- their permission check. Patched from the live definition.
DO $$
DECLARE
  r      record;
  v_def  text;
  v_new  text;
  v_hits int;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('confirm_sales_return', 'reopen_sales_return', 'void_sales_return',
                         'confirm_purchase_return', 'void_opening_balance')
  LOOP
    v_def := pg_get_functiondef(r.oid);
    CONTINUE WHEN position('stockbolt.doc_posting' IN v_def) > 0;   -- already done
    SELECT count(*) INTO v_hits
      FROM regexp_matches(v_def, 'PERFORM public\._require_post\([^;]*\);', 'g');
    -- One line, or two where the function first hands KWD/BHD/OMR books to
    -- its 3-decimal twin (phase186); the flag is set before that hand-over.
    IF v_hits NOT IN (1, 2) THEN
      RAISE EXCEPTION 'phase205: % has % permission-check lines, expected 1 or 2 — not patched', r.proname, v_hits;
    END IF;
    v_new := regexp_replace(v_def,
      '(PERFORM public\._require_post\([^;]*\);)',
      E'\\1\n  PERFORM set_config(''stockbolt.doc_posting'', ''on'', true); -- phase205', 'g');
    EXECUTE v_new;
  END LOOP;
END $$;

COMMIT;

-- CHECK (expect 25 | 5 | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'posted_doc_guard'),
--          (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
--             AND proname IN ('confirm_sales_return','reopen_sales_return','void_sales_return',
--                             'confirm_purchase_return','void_opening_balance')
--             AND prosrc LIKE '%stockbolt.doc_posting%'),
--          has_function_privilege('authenticated', 'public.tg_posted_doc_guard()', 'EXECUTE');
