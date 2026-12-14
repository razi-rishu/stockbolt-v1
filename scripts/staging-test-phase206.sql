-- LOCAL STAGING ONLY — phase206 settlement guards. Runs as an app user of the
-- Lumen demo company; every case is its own transaction and is rolled back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase206.sql | grep -E 'PASS|FAIL'
\set QUIET on
\pset tuples_only on
-- t(): run SQL as the app user inside a subtransaction, then force the
-- deferred allocation check with SET CONSTRAINTS ALL IMMEDIATE.
create or replace function pg_temp.t(label text, sql text, expect_ok boolean) returns text language plpgsql as $f$
declare msg text := 'ok';
begin
  begin
    perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
    execute 'set local role authenticated';
    execute sql;
    execute 'set constraints all immediate';
    execute 'set constraints all deferred';
    execute 'reset role';
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end;
    execute 'reset role';
  end;
  return case when (msg = 'ok') = expect_ok then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 130);
end $f$;
-- a draft receipt cloned from REC-1001 (id fixed), customer of INV-1007
create or replace function pg_temp.newrec(amount numeric) returns text language sql as $f$
  select format($q$insert into payments select (jsonb_populate_record(null::payments, to_jsonb(p) || jsonb_build_object(
      'id','33333333-2060-4000-8000-000000000001','payment_number','REC-T206','status','draft',
      'amount',%s,'contact_id','15754098-3efe-4ef2-95c7-7e15d43a4102','journal_entry_id',null,
      'classification','against_invoice'))).* from payments p where id='953f27da-c7ea-4244-bc07-340ce3a6250c';$q$, amount)
$f$;
begin;
select pg_temp.t('pay invoice in full', pg_temp.newrec(4450) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','74d97116-7b4e-4d36-9fd4-3a9381faceed',4450);
  select confirm_payment('33333333-2060-4000-8000-000000000001');$$, true);
select pg_temp.t('apply more than owed', pg_temp.newrec(5000) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','74d97116-7b4e-4d36-9fd4-3a9381faceed',4450.01);$$, false);
select pg_temp.t('amount + discount more than owed', pg_temp.newrec(4400) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied,discount_amount) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','74d97116-7b4e-4d36-9fd4-3a9381faceed',4400,60);$$, false);
select pg_temp.t('amount + discount exactly owed', pg_temp.newrec(4400) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied,discount_amount) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','74d97116-7b4e-4d36-9fd4-3a9381faceed',4400,50);$$, true);
select pg_temp.t('second receipt on a paid invoice', pg_temp.newrec(10) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','4436aadb-eec5-4171-95e1-08366faedbd2',10);$$, false);
select pg_temp.t('two lines that together over-settle', pg_temp.newrec(5000) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','74d97116-7b4e-4d36-9fd4-3a9381faceed',3000),
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','74d97116-7b4e-4d36-9fd4-3a9381faceed',2000);$$, false);
select pg_temp.t('apply to another company''s invoice', pg_temp.newrec(10) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','d0000000-0000-4000-8000-0000000b0001',10);$$, false);
select pg_temp.t('void a paid invoice', $$select void_invoice('4436aadb-eec5-4171-95e1-08366faedbd2','t')$$, false);
select pg_temp.t('void its receipt, then the invoice', $$select void_payment((select payment_id from payment_allocations where doc_id='4436aadb-eec5-4171-95e1-08366faedbd2' limit 1),'t');
  select void_invoice('4436aadb-eec5-4171-95e1-08366faedbd2','t')$$, true);
select pg_temp.t('void an unpaid invoice', $$select void_invoice('ad65b02f-9931-4c28-9b79-69f4f701c758','t')$$, true);
select pg_temp.t('apply to a void invoice', $$select void_invoice('ad65b02f-9931-4c28-9b79-69f4f701c758','t');$$ || pg_temp.newrec(10) || $$
  insert into payment_allocations(company_id,payment_id,doc_type,doc_id,amount_applied) values
   ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','33333333-2060-4000-8000-000000000001','invoice','ad65b02f-9931-4c28-9b79-69f4f701c758',10);$$, false);
rollback;
-- as the database owner: lowering a paid total is refused for everyone
begin;
do $$ begin
  begin
    update invoices set total_amount = 100 where id='4436aadb-eec5-4171-95e1-08366faedbd2';
    raise notice 'FAIL lower a paid invoice total -> ok';
  exception when others then raise notice 'PASS lower a paid invoice total -> %', left(sqlerrm,130);
  end;
end $$;
rollback;
