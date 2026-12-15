-- ============================================================================
-- Restore drill (plan 5.5). READ-ONLY: one SELECT, changes nothing.
-- Run it on production, then on the restored copy, and compare the two.
-- "fingerprint" covers every row's amounts, so equal = same books.
-- Anything entered between the backup and the query makes them differ: set the
-- cut-off below to a time BEFORE the backup was taken, the same in both runs.
-- ============================================================================
WITH cut AS (SELECT timestamptz '2026-12-15 00:00:00+00' AS at)
SELECT what, row_count, amount, fingerprint FROM (
  SELECT 1 AS n, 'companies' AS what, count(*) AS row_count, NULL::numeric AS amount,
         md5(string_agg(id::text, ',' ORDER BY id)) AS fingerprint
    FROM public.companies, cut WHERE created_at < cut.at
  UNION ALL
  SELECT 2, 'users with a login', count(*), NULL, md5(string_agg(id::text, ',' ORDER BY id))
    FROM auth.users, cut WHERE created_at < cut.at
  UNION ALL
  SELECT 3, 'ledger debits', count(*), sum(debit), md5(string_agg(id::text || debit || credit, ',' ORDER BY id))
    FROM public.general_ledger, cut WHERE created_at < cut.at
  UNION ALL
  SELECT 4, 'ledger credits', count(*), sum(credit), NULL
    FROM public.general_ledger, cut WHERE created_at < cut.at
  UNION ALL
  SELECT 5, 'stock ledger', count(*), NULL, md5(string_agg(id::text, ',' ORDER BY id))
    FROM public.stock_ledger, cut WHERE created_at < cut.at
  UNION ALL
  SELECT 6, 'invoices', count(*), sum(total_amount), md5(string_agg(id::text, ',' ORDER BY id))
    FROM public.invoices, cut WHERE created_at < cut.at
  UNION ALL
  SELECT 7, 'tables in the app', count(*), NULL, md5(string_agg(tablename::text, ',' ORDER BY tablename))
    FROM pg_tables WHERE schemaname = 'public'
  UNION ALL
  SELECT 8, 'functions', count(*), NULL, NULL
    FROM pg_proc WHERE pronamespace = 'public'::regnamespace
  UNION ALL
  SELECT 9, 'access rules', count(*), NULL, NULL FROM pg_policies WHERE schemaname = 'public'
) t ORDER BY n;
