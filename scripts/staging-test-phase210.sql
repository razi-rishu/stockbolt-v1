-- LOCAL STAGING ONLY — phase210 opening balances vs period lock. App user of
-- the Lumen demo company; rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase210.sql | grep -E 'PASS|FAIL'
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
  return case when (msg = 'ok') = expect_ok then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 120);
end $f$;
begin;
update companies set period_lock_date = '2026-06-30' where id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
select pg_temp.t('GL opening inside the locked period', $$select post_gl_opening_balance('95807e2d-607c-4f1f-a2de-5fee00947c0f','debit',10,'2026-06-01','t')$$, false);
select pg_temp.t('GL opening after the lock', $$select post_gl_opening_balance('95807e2d-607c-4f1f-a2de-5fee00947c0f','debit',10,'2026-07-01','t')$$, true);
select pg_temp.t('customer opening inside the locked period', $$select post_opening_balance('ar_owed','bc6718aa-1856-45c4-a9f2-7d3dcd6b4ac2','OB-T210','2026-06-01',null,10,'AED','t')$$, false);
select pg_temp.t('customer opening after the lock', $$select post_opening_balance('ar_owed','bc6718aa-1856-45c4-a9f2-7d3dcd6b4ac2','OB-T210','2026-07-01',null,10,'AED','t')$$, true);
select pg_temp.t('ordinary journal after the lock still fine', $$select post_journal_entry('{"source_type":"manual","date":"2026-07-01","lines":[{"account_code":"6400","debit":1},{"account_code":"1110","credit":1}]}'::jsonb)$$, true);
rollback;
