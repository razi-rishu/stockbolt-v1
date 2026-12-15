-- LOCAL STAGING ONLY — phase212 tax return figures must match the books.
-- Lumen (AE) Q4 2026: output 36.13, input 48 in the ledger. Rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase212.sql | grep -E 'PASS|FAIL'
\set QUIET on
\pset tuples_only on
create or replace function pg_temp.t(label text, sql text, expect_ok boolean) returns text language plpgsql as $f$
declare msg text := 'ok';
begin
  begin
    perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
    execute 'set local role authenticated';
    execute sql;
    execute 'reset role';
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end; execute 'reset role';
  end;
  return case when (msg = 'ok') = expect_ok then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 160);
end $f$;
begin;
select pg_temp.t('file with the books'' figures', $$select file_tax_return('AE_VAT','quarterly','2026-07-01','2026-09-30',
  (select coalesce(sum(credit-debit),0) from general_ledger where company_id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and account_code='2200' and date between '2026-07-01' and '2026-09-30'),
  (select coalesce(sum(debit-credit),0) from general_ledger where company_id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and account_code='1500' and date between '2026-07-01' and '2026-09-30'),
  (select coalesce(sum(credit-debit) filter (where account_code='2200'),0) - coalesce(sum(debit-credit) filter (where account_code='1500'),0) from general_ledger where company_id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and date between '2026-07-01' and '2026-09-30'),
  '{}'::jsonb, '{}'::jsonb, null)$$, true);
select pg_temp.t('file with a made-up output tax', $$select file_tax_return('AE_VAT','quarterly','2026-07-01','2026-09-30', 999, 0, 999, '{}'::jsonb, '{}'::jsonb, null)$$, false);
select pg_temp.t('file as India GST for a UAE company', $$select file_tax_return('IN_GST','quarterly','2026-07-01','2026-09-30', 0, 0, 0, '{}'::jsonb, '{}'::jsonb, null)$$, false);
rollback;
