-- phase217 credit-limit block. Runs on local staging or the throwaway stack,
-- as app users of the Lumen demo company; every case is rolled back.
\set QUIET on
\pset tuples_only on
create or replace function pg_temp.t(label text, sql text, expect_ok boolean) returns text language plpgsql as $f$
declare msg text := 'ok';
begin
  begin
    update companies set credit_limit_mode = 'block' where id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
    execute sql;
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  end;
  return case when (msg = 'ok') = expect_ok then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 170);
end $f$;
create or replace function pg_temp.be(p_role text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
  update profiles set role = p_role where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $f$;
-- limit = what is owed + p_room; a draft of 105 (no stock: a text line)
create or replace function pg_temp.setup(p_room numeric) returns void language plpgsql as $f$
declare v_c uuid := '15754098-3efe-4ef2-95c7-7e15d43a4102'; v_co uuid := '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
begin
  update contacts set credit_limit = public._customer_owes(v_co, v_c, null) + p_room where id = v_c;
  insert into invoices (id, company_id, invoice_number, contact_id, date, currency, subtotal, tax_amount, total_amount, status)
    values ('33333333-2170-4000-8000-000000000001', v_co, 'INV-T217', v_c, current_date, 'AED', 100, 5, 105, 'draft');
  insert into invoice_items (invoice_id, description, quantity, unit_price, tax_rate, tax_amount, line_subtotal, line_total, sort_order)
    values ('33333333-2170-4000-8000-000000000001', 'Service', 1, 100, 5, 5, 100, 105, 0);
end $f$;
\set conf 'select confirm_invoice(''33333333-2170-4000-8000-000000000001'');'
begin;
select pg_temp.t('sales user within the limit', $$select pg_temp.setup(105); select pg_temp.be('sales');$$ || :'conf', true);
select pg_temp.t('sales user 1 over the limit', $$select pg_temp.setup(104); select pg_temp.be('sales');$$ || :'conf', false);
select pg_temp.t('admin over the limit, and it is logged', $$select pg_temp.setup(0.01); select pg_temp.be('admin');$$ || :'conf' ||
  $$ do $d$ begin if not exists (select 1 from audit_logs where entity_id='33333333-2170-4000-8000-000000000001' and new_data ? 'credit_limit_override') then raise exception 'not logged'; end if; end $d$;$$, true);
select pg_temp.t('warn mode never refuses', $$select pg_temp.setup(0.01); update companies set credit_limit_mode='warn' where id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; select pg_temp.be('sales');$$ || :'conf', true);
select pg_temp.t('limit 0 means no limit', $$select pg_temp.setup(0); update contacts set credit_limit=0 where id='15754098-3efe-4ef2-95c7-7e15d43a4102'; select pg_temp.be('sales');$$ || :'conf', true);
select pg_temp.t('raising a confirmed invoice over the limit', $$select pg_temp.setup(105); select pg_temp.be('sales');$$ || :'conf' ||
  $$select save_invoice_edit('33333333-2170-4000-8000-000000000001', '{"subtotal":200,"tax_amount":10,"total_amount":210}', '[{"description":"Service","quantity":1,"unit_price":200,"tax_rate":5,"tax_amount":10,"line_subtotal":200,"line_total":210}]');$$, false);
select pg_temp.t('lowering a confirmed invoice', $$select pg_temp.setup(105); select pg_temp.be('sales');$$ || :'conf' ||
  $$select save_invoice_edit('33333333-2170-4000-8000-000000000001', '{"subtotal":50,"tax_amount":2.5,"total_amount":52.5}', '[{"description":"Service","quantity":1,"unit_price":50,"tax_rate":5,"tax_amount":2.5,"line_subtotal":50,"line_total":52.5}]');$$, true);
select pg_temp.t('sales user raises the limit', $$select pg_temp.setup(1); select pg_temp.be('sales'); update contacts set credit_limit = credit_limit + 999 where id='15754098-3efe-4ef2-95c7-7e15d43a4102';$$, false);
select pg_temp.t('sales user edits other contact details', $$select pg_temp.setup(1); select pg_temp.be('sales'); update contacts set notes = 'x', credit_limit = credit_limit where id='15754098-3efe-4ef2-95c7-7e15d43a4102';$$, true);
select pg_temp.t('admin raises the limit', $$select pg_temp.setup(1); select pg_temp.be('admin'); update contacts set credit_limit = credit_limit + 999 where id='15754098-3efe-4ef2-95c7-7e15d43a4102';$$, true);
select pg_temp.t('status for a sales user', $$select pg_temp.setup(104); select pg_temp.be('sales');
  do $d$ declare j jsonb := customer_credit_status('15754098-3efe-4ef2-95c7-7e15d43a4102'); begin
    if j->>'mode' <> 'block' or (j->>'can_override')::boolean or (j->>'credit_limit')::numeric - (j->>'owed')::numeric <> 104 then raise exception 'wrong %', j; end if; end $d$;$$, true);
select pg_temp.t('another company''s customer', $$select pg_temp.be('admin');
  do $d$ begin if customer_credit_status((select gen_random_uuid())) is not null then raise exception 'leak'; end if; end $d$;$$, true);
-- (asked, not called: a refused call crashes the local server, see the supautils note)
select case when has_function_privilege('anon','public.customer_credit_status(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public._customer_owes(uuid,uuid,uuid)','EXECUTE') then 'FAIL' else 'PASS' end || ' signed out / internal function closed';
rollback;
