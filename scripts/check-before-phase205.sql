-- READ-ONLY check before phase205 (posted documents locked). Changes nothing:
-- the transaction is read only and is rolled back. No names or amounts.
--
-- Paste all of it into Supabase → SQL Editor → Run. Every row must say OK.
BEGIN TRANSACTION READ ONLY;

WITH fns(fn) AS (VALUES ('confirm_sales_return'), ('reopen_sales_return'), ('void_sales_return'),
                        ('confirm_purchase_return'), ('void_opening_balance')),
f AS (SELECT fns.fn, p.oid,
             (SELECT count(*) FROM regexp_matches(pg_get_functiondef(p.oid),
                'PERFORM public\._require_post\([^;]*\);', 'g')) AS checks,
             pg_get_functiondef(p.oid) LIKE '%stockbolt.doc_posting%' AS patched
        FROM fns LEFT JOIN pg_proc p ON p.proname = fns.fn AND p.pronamespace = 'public'::regnamespace),
t(tbl) AS (VALUES ('invoices'),('vendor_bills'),('payments'),('credit_notes'),('debit_notes'),('expenses'),
                  ('goods_receipts'),('stock_transfers'),('inventory_adjustments'),('bank_transfers'),
                  ('sales_returns'),('purchase_returns'),('stock_repacks'),('invoice_items'),('vendor_bill_items'),
                  ('payment_allocations'),('credit_note_items'),('debit_note_items'),('expense_items'),
                  ('goods_receipt_items'),('stock_transfer_items'),('inventory_adjustment_items'),
                  ('sales_return_items'),('purchase_return_items'),('stock_repack_items'))
SELECT 'function ' || fn AS item,
       CASE WHEN oid IS NULL THEN 'MISSING'
            WHEN patched THEN 'OK (already patched)'
            WHEN checks IN (1, 2) THEN 'OK'
            ELSE 'STOP: ' || checks || ' permission checks' END AS result
  FROM f
UNION ALL
SELECT 'tables present', CASE WHEN count(*) FILTER (WHERE to_regclass('public.' || tbl) IS NULL) = 0
                              THEN 'OK' ELSE 'MISSING: ' || string_agg(tbl, ', ') FILTER (WHERE to_regclass('public.' || tbl) IS NULL) END
  FROM t
UNION ALL
SELECT 'save_invoice_edit present (phase159)',
       CASE WHEN to_regproc('public.save_invoice_edit') IS NOT NULL THEN 'OK' ELSE 'STOP: apply phase159 first' END
UNION ALL
SELECT 'drafts that already carry a journal (left as they are)',
       'OK, ' || count(*) || ' found'
  FROM public.invoices i
 WHERE i.status = 'draft'
   AND EXISTS (SELECT 1 FROM public.journal_entries j
                WHERE j.source_id = i.id AND j.reversed_by_id IS NULL AND j.reversal_of_id IS NULL
                  AND j.source_type = 'sales_invoice')
UNION ALL
-- phase209 patches both journal functions after their first BEGIN line.
SELECT 'function ' || fn || ' (phase209)',
       CASE WHEN to_regproc('public.' || fn) IS NULL THEN 'MISSING'
            WHEN pg_get_functiondef(to_regproc('public.' || fn)) LIKE '%_manual_journal_rules%' THEN 'OK (already patched)'
            WHEN pg_get_functiondef(to_regproc('public.' || fn)) ~ E'\\r?\\nBEGIN\\r?\\n' THEN 'OK'
            ELSE 'STOP: no BEGIN line found' END
  FROM (VALUES ('post_journal_entry'), ('post_journal_entry__dp3')) v(fn)
UNION ALL
-- phase207 leaves old duplicates alone; this only counts them.
SELECT 'goods receipts already billed twice (left as they are)', 'OK, ' || count(*) || ' found'
  FROM (SELECT linked_grn_id FROM public.vendor_bills
         WHERE linked_grn_id IS NOT NULL AND status <> 'void'
         GROUP BY linked_grn_id HAVING count(*) > 1) d
UNION ALL
SELECT 'supplier bill numbers used twice (left as they are)', 'OK, ' || count(*) || ' found'
  FROM (SELECT supplier_id, lower(regexp_replace(supplier_bill_number, '\s', '', 'g'))
          FROM public.vendor_bills
         WHERE coalesce(supplier_bill_number, '') <> '' AND status <> 'void'
         GROUP BY 1, 2 HAVING count(*) > 1) d
UNION ALL
SELECT 'companies with a lock date (openings before it will be refused)', 'OK, ' || count(*) || ' found'
  FROM public.companies WHERE period_lock_date IS NOT NULL
UNION ALL
-- phase212 adds its check just before the idempotency lock in file_tax_return.
SELECT 'function file_tax_return (phase212)',
       CASE WHEN to_regproc('public.file_tax_return') IS NULL THEN 'MISSING'
            WHEN pg_get_functiondef(to_regproc('public.file_tax_return')) LIKE '%tax_return: the figures sent%' THEN 'OK (already patched)'
            WHEN pg_get_functiondef(to_regproc('public.file_tax_return')) LIKE '%-- Idempotency: lock the register row; reject a re-file of a filed period.%' THEN 'OK'
            ELSE 'STOP: idempotency line not found' END
UNION ALL
-- phase213 adds its block before the two control-account totals in verify_invariants.
SELECT 'function verify_invariants (phase213)',
       CASE WHEN to_regproc('public.verify_invariants') IS NULL THEN 'MISSING'
            WHEN pg_get_functiondef(to_regproc('public.verify_invariants')) LIKE '%phase213%' THEN 'OK (already patched)'
            WHEN pg_get_functiondef(to_regproc('public.verify_invariants')) ~ 'SELECT COALESCE\(SUM\(debit - credit\), 0\)\r?\n  INTO v_ar_tb'
             AND pg_get_functiondef(to_regproc('public.verify_invariants')) ~ 'SELECT COALESCE\(SUM\(credit - debit\), 0\)\r?\n  INTO v_ap_tb' THEN 'OK'
            ELSE 'STOP: control-account lines not found' END;

ROLLBACK;
