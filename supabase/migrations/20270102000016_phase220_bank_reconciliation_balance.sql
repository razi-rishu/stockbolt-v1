-- ============================================================================
-- phase220 — bank reconciliation: start from what is already reconciled (6.2)
-- ============================================================================
--
-- WHY
--   A bank statement's closing balance covers everything since the account was
--   opened. save_bank_reconciliation compared it with the lines ticked in THIS
--   reconciliation only, so the second month could never balance: the first
--   month's lines were left out.
--
-- WHAT
--   bank_reconciled_before(account, date): what earlier reconciliations of that
--   account add up to, read from the ledger. The screen shows it as "brought
--   forward", and save_bank_reconciliation adds it to the ticked lines.
--
--   Reconciliations already saved are not touched. An open one gets the right
--   figures the next time it is saved. Nothing here posts to the ledger.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   Re-run save_bank_reconciliation from 20261115000008 (or the copy pg_get_functiondef gave before
--   this migration), then:
--   DROP FUNCTION IF EXISTS public.bank_reconciled_before(uuid, date);
--   DELETE FROM public.applied_migrations WHERE version = '20270102000016';
-- ============================================================================

BEGIN;

-- Runs as the caller, so RLS decides what they may read.
CREATE OR REPLACE FUNCTION public.bank_reconciled_before(p_bank_account_id uuid, p_date date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT COALESCE(SUM(gl.debit - gl.credit), 0)
    FROM public.bank_reconciliations r
    JOIN public.general_ledger gl ON gl.reconciliation_id = r.id
   WHERE r.bank_account_id = p_bank_account_id AND r.statement_end_date < p_date;
$$;
REVOKE ALL ON FUNCTION public.bank_reconciled_before(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_reconciled_before(uuid, date) TO authenticated, service_role;

DO $$
DECLARE
  v_src text := replace(pg_get_functiondef('public.save_bank_reconciliation(uuid, uuid, date, numeric, uuid[], text, boolean)'::regprocedure), chr(13), '');
  v_new text;
BEGIN
  IF v_src NOT LIKE '%bank_reconciled_before%' THEN
    -- \s+ and not a fixed text: pasting from Windows adds carriage returns here.
    v_new := regexp_replace(v_src,
      '(UPDATE\s+public\.bank_reconciliations\s+SET\s+statement_closing_balance\s*=\s*p_statement_closing_balance\s*,)',
      E'-- phase220: the statement''s balance includes everything reconciled earlier.\n'
      || E'  v_book_bal := v_book_bal + public.bank_reconciled_before(p_bank_account_id, p_statement_end_date);\n\n  \\1');
    IF v_new = v_src THEN RAISE EXCEPTION 'phase220: save_bank_reconciliation is not the version this migration knows'; END IF;
    EXECUTE v_new;
  END IF;
END $$;

SELECT public.record_migration('20270102000016', 'phase220_bank_reconciliation_balance');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect t | f):
--   SELECT pg_get_functiondef('public.save_bank_reconciliation(uuid, uuid, date, numeric, uuid[], text, boolean)'::regprocedure) LIKE '%bank_reconciled_before%',
--          has_function_privilege('anon', 'public.bank_reconciled_before(uuid, date)', 'EXECUTE');
