-- LOCAL STAGING ONLY — phase208 total = lines on confirm. App user of the Lumen
-- demo company; rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase208.sql | grep -E 'PASS|FAIL'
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
-- a draft copy of INV-1007 (with its lines) whose header total is <total>
create or replace function pg_temp.draft(total text) returns text language sql as $f$
  select format($q$
    insert into invoices select (jsonb_populate_record(null::invoices, to_jsonb(i) || jsonb_build_object(
      'id','44444444-2080-4000-8000-000000000001','invoice_number','INV-T208','status','draft',
      'journal_entry_id',null,'total_amount',%s))).* from invoices i where id='74d97116-7b4e-4d36-9fd4-3a9381faceed';
    insert into invoice_items select (jsonb_populate_record(null::invoice_items, to_jsonb(x) || jsonb_build_object(
      'id',gen_random_uuid(),'invoice_id','44444444-2080-4000-8000-000000000001'))).* from invoice_items x
      where invoice_id='74d97116-7b4e-4d36-9fd4-3a9381faceed';$q$, total)
$f$;
begin;
select pg_temp.t('confirm with a wrong header total', pg_temp.draft('1') || $$select confirm_invoice('44444444-2080-4000-8000-000000000001')$$, false);
select pg_temp.t('confirm with the right total', pg_temp.draft('(select total_amount from invoices where id=''74d97116-7b4e-4d36-9fd4-3a9381faceed'')') || $$select confirm_invoice('44444444-2080-4000-8000-000000000001')$$, true);
select pg_temp.t('within 0.05 rounding', pg_temp.draft('(select total_amount + 0.04 from invoices where id=''74d97116-7b4e-4d36-9fd4-3a9381faceed'')') || $$select confirm_invoice('44444444-2080-4000-8000-000000000001')$$, true);
rollback;
