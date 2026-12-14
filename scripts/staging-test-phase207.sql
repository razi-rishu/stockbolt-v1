-- LOCAL STAGING ONLY — phase207 duplicate-bill checks. Rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase207.sql | grep -E 'PASS|FAIL'
\set QUIET on
\pset tuples_only on
create or replace function pg_temp.t(label text, sql text, expect_ok boolean) returns text language plpgsql as $f$
declare msg text := 'ok';
begin
  begin execute sql; raise exception 'rollback-ok';
  exception when others then msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end; end;
  return case when (msg = 'ok') = expect_ok then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 120);
end $f$;
-- clone(): a new draft bill copied from <src> with the given changes
create or replace function pg_temp.clone(src uuid, patch jsonb) returns text language sql as $f$
  select format($q$insert into vendor_bills select (jsonb_populate_record(null::vendor_bills, to_jsonb(b) || jsonb_build_object(
    'id', gen_random_uuid(), 'bill_number', 'BILL-T207', 'status', 'draft', 'journal_entry_id', null) || %L::jsonb)).*
    from vendor_bills b where id = %L$q$, patch::text, src)
$f$;
begin;
select pg_temp.t('same supplier bill number again', pg_temp.clone('01e9841c-c090-4743-947e-67bc45073231', '{"linked_grn_id":null}'), false);
select pg_temp.t('same number, other case and spaces', pg_temp.clone('01e9841c-c090-4743-947e-67bc45073231', '{"linked_grn_id":null,"supplier_bill_number":"  po-inv-2207 "}'), false);
select pg_temp.t('new supplier bill number', pg_temp.clone('01e9841c-c090-4743-947e-67bc45073231', '{"linked_grn_id":null,"supplier_bill_number":"PO-INV-9999"}'), true);
select pg_temp.t('same number, other supplier', pg_temp.clone('01e9841c-c090-4743-947e-67bc45073231', '{"linked_grn_id":null,"supplier_id":"9359c880-8fcf-4eaf-9a49-5f656f59fb58"}'), true);
select pg_temp.t('blank supplier number twice', pg_temp.clone('01e9841c-c090-4743-947e-67bc45073231', '{"linked_grn_id":null,"supplier_bill_number":""}'), true);
select pg_temp.t('same number as a void bill', $$update vendor_bills set status='void' where id='01e9841c-c090-4743-947e-67bc45073231';$$ || pg_temp.clone('01e9841c-c090-4743-947e-67bc45073231', '{"linked_grn_id":null,"status":"draft"}'), true);
select pg_temp.t('bill a goods receipt that is billed', pg_temp.clone('1136df0d-70c4-423e-abdf-99482210ef1c', '{"supplier_bill_number":"NEW-1"}'), false);
select pg_temp.t('change an old duplicate''s notes', $$update vendor_bills set notes = coalesce(notes,'') || ' n' where id='1136df0d-70c4-423e-abdf-99482210ef1c'$$, true);
select pg_temp.t('reopen an old duplicate to draft', $$update vendor_bills set status='draft' where id='1136df0d-70c4-423e-abdf-99482210ef1c'$$, true);
rollback;
