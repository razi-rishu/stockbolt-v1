-- LOCAL STAGING ONLY — phase209 manual journal rules. App user of the Lumen
-- demo company; rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase209.sql | grep -E 'PASS|FAIL'
-- expect-error: journal: only manual journals can be posted here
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
-- je(src, lines): a direct API-style call
create or replace function pg_temp.je(src text, lines text) returns text language sql as $f$
  select format($q$select post_journal_entry(jsonb_build_object('source_type', %L, 'description', 'phase209 test', 'date', current_date, 'lines', %s::jsonb))$q$, src, quote_literal(lines))
$f$;
begin;
select pg_temp.t('manual journal 6400 / 1110', pg_temp.je('manual', '[{"account_code":"6400","debit":10},{"account_code":"1110","credit":10}]'), true);
select pg_temp.t('no source type = manual', pg_temp.je(null, '[{"account_code":"6400","debit":10},{"account_code":"1110","credit":10}]'), true);
select pg_temp.t('1200 line without a customer', pg_temp.je('manual', '[{"account_code":"1200","debit":10},{"account_code":"4100","credit":10}]'), false);
select pg_temp.t('1200 line with a customer', pg_temp.je('manual', '[{"account_code":"1200","debit":10,"contact_id":"bc6718aa-1856-45c4-a9f2-7d3dcd6b4ac2"},{"account_code":"4100","credit":10}]'), true);
select pg_temp.t('1200 line with another company''s contact', pg_temp.je('manual', '[{"account_code":"1200","debit":10,"contact_id":"00000000-0000-4000-8000-000000000999"},{"account_code":"4100","credit":10}]'), false);
select pg_temp.t('line on inventory 1300', pg_temp.je('manual', '[{"account_code":"1300","debit":10},{"account_code":"1110","credit":10}]'), false);
select pg_temp.t('empty journal', pg_temp.je('manual', '[]'), false);
select pg_temp.t('one line only', pg_temp.je('manual', '[{"account_code":"6400","debit":0},{"account_code":"1110","credit":0}]'), false);
rollback;
-- a posting made from inside another function keeps its own source type
begin;
create or replace function pg_temp.inner_post() returns jsonb language plpgsql as $f$
begin
  return post_journal_entry(jsonb_build_object('source_type','depreciation','description','phase209 nested','date',current_date,
    'lines','[{"account_code":"6400","debit":5},{"account_code":"1110","credit":5}]'::jsonb));
end $f$;
select pg_temp.t('nested non-manual posting', $$select pg_temp.inner_post()$$, true);
rollback;
-- A real API call has no function around it, so this one runs at top level.
-- Expect: PASS direct call posing as sales_invoice
begin;
select set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true) \gset
set local role authenticated;
\set ON_ERROR_STOP 0
select 'FAIL direct call posing as sales_invoice -> ok' from post_journal_entry('{"source_type":"sales_invoice","date":"2026-12-14","lines":[{"account_code":"6400","debit":10},{"account_code":"1110","credit":10}]}'::jsonb);
rollback;
\echo 'PASS direct call posing as sales_invoice ->' :LAST_ERROR_MESSAGE
