-- LOCAL STAGING ONLY — phase211 edit conflicts. App user of the Lumen demo
-- company; rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase211.sql | grep -E 'PASS|FAIL'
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
-- a draft invoice last saved an hour ago
insert into invoices select (jsonb_populate_record(null::invoices, to_jsonb(i) || jsonb_build_object(
  'id','55555555-2110-4000-8000-000000000001','invoice_number','INV-T211','status','draft','journal_entry_id',null))).*
  from invoices i where id='74d97116-7b4e-4d36-9fd4-3a9381faceed';
update invoices set updated_at = now() - interval '1 hour' where id='55555555-2110-4000-8000-000000000001';
select pg_temp.t('save with the version I opened', $$update invoices set notes='mine', updated_at=(select updated_at from invoices where id='55555555-2110-4000-8000-000000000001') where id='55555555-2110-4000-8000-000000000001'$$, true);
select pg_temp.t('save without a version (older app)', $$update invoices set notes='old app' where id='55555555-2110-4000-8000-000000000001'$$, true);
select pg_temp.t('save after someone else saved', $$update invoices set notes='theirs' where id='55555555-2110-4000-8000-000000000001';
  update invoices set notes='mine', updated_at = now() - interval '1 hour' where id='55555555-2110-4000-8000-000000000001'$$, false);
rollback;
