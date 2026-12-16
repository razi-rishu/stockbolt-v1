-- phase223 exit: company property, sign-offs, warnings, UAE gratuity. Runs on
-- local staging or the throwaway stack; every case is rolled back.
\set QUIET on
\pset tuples_only on
-- t: runs the statement as the company's user; `expect` starts the result.
-- A statement that returns text reports it by raising 'r:<text>'.
create or replace function pg_temp.t(label text, body text, expect text default 'ok', perms text default 'admin') returns text language plpgsql as $f$
declare msg text;
begin
  begin
    perform pg_temp.setup();
    if perms <> 'admin' then update profiles set role = 'hr' where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7'; end if;
    perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
    execute 'set local role authenticated';
    execute 'do $do$ declare x uuid := ''22333333-2230-4000-8000-0000000000e1''; s jsonb; begin ' || body || ' end $do$';
    execute 'reset role'; set constraints all immediate;
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  end;
  return case when msg like expect || '%' then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 170);
end $f$;
-- Leaver: basic 10,000 (total 15,000), joined 7 years (2,555 days) before the
-- last day, not in payroll, owes 4,000, holds a laptop. Colleague: active.
create or replace function pg_temp.setup() returns void language plpgsql as $f$
declare co uuid := '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; l uuid := '22333333-2230-4000-8000-000000000001'; d date := current_date - 1;
begin
  update profiles set role = 'admin' where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  update companies set country_code = 'AE' where id = co;
  delete from hr_settings where company_id = co;
  insert into employees (id, company_id, name, joining_date, basic_salary, housing_allowance, include_in_payroll) values
    (l, co, 'T223 Leaver', d - 2554, 10000, 5000, false), ('22333333-2230-4000-8000-000000000002', co, 'T223 Colleague', d - 400, 5000, 0, false);
  insert into employee_loans (company_id, employee_id, date, amount, balance, monthly_installment, status, kind) values (co, l, d - 100, 4000, 0, 500, 'active', 'loan');
  insert into employee_exits (id, company_id, employee_id, exit_type, notice_date, last_working_day) values ('22333333-2230-4000-8000-0000000000e1', co, l, 'termination', d - 30, d);
  insert into employee_assets (id, company_id, employee_id, kind, name, serial_no, issued_on) values ('22333333-2230-4000-8000-0000000000a1', co, l, 'laptop', 'T223 Laptop', 'SN1', d - 300);
end $f$;
create or replace function pg_temp.bank() returns uuid language sql security definer as $f$ select id from bank_accounts where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and account_type = 'bank' limit 1 $f$;
create or replace function pg_temp.codes(x uuid) returns text language sql as $f$
  select string_agg(w->>'code', ',' order by w->>'code') from jsonb_array_elements(public.exit_workspace(x)->'warnings') w $f$;
-- gratuity for `days` of service up to the last day, with a reason for leaving
create or replace function pg_temp.grat(days int, why text default 'termination', basic numeric default 10000) returns text language plpgsql security definer as $f$
declare l uuid := '22333333-2230-4000-8000-000000000001'; d date := current_date - 1;
begin
  update employees set joining_date = d - days + 1, basic_salary = basic where id = l;
  return (public._gratuity_due('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', l, d, why)->>'amount')::numeric(15,2)::text;
end $f$;
begin;
-- UAE gratuity (Decree-Law 33/2021 Art. 51): 21 days a year for 5 years, then 30, basic / 30.
select pg_temp.t('gratuity: under 1 year pays nothing', $$raise exception 'r:%', pg_temp.grat(364);$$, 'r:0.00');
select pg_temp.t('gratuity: exactly 1 year', $$raise exception 'r:%', pg_temp.grat(365);$$, 'r:7000.00');
select pg_temp.t('gratuity: 5 years', $$raise exception 'r:%', pg_temp.grat(1825);$$, 'r:35000.00');
select pg_temp.t('gratuity: 7 years', $$raise exception 'r:%', pg_temp.grat(2555);$$, 'r:55000.00');
select pg_temp.t('gratuity: part of a year counts', $$raise exception 'r:%', pg_temp.grat(1004);$$, 'r:19254.79');
select pg_temp.t('gratuity: capped at two years'' pay', $$raise exception 'r:%', pg_temp.grat(10950);$$, 'r:240000.00');
select pg_temp.t('gratuity: resigning pays the same in the UAE', $$raise exception 'r:%', pg_temp.grat(1004, 'resignation');$$, 'r:19254.79');
-- Warnings
select pg_temp.t('every warning shows', $$raise exception 'r:%', pg_temp.codes(x);$$, 'r:assets_out,clearance_pending,documents_pending,loan_owed');
select pg_temp.t('loan warning has the amount', $$raise exception 'r:%', (select w->>'amount' from jsonb_array_elements(exit_workspace(x)->'warnings') w where w->>'code' = 'loan_owed');$$, 'r:4000');
select pg_temp.t('HR without payroll sees no money warning', $$raise exception 'r:%', pg_temp.codes(x);$$, 'r:assets_out,clearance_pending,documents_pending', 'hr');
select pg_temp.t('HR without payroll cannot open the settlement', $$perform exit_settlement_sheet(x);$$, 'Only payroll users', 'hr');
select pg_temp.t('HR without payroll cannot settle', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_accept => true);$$, 'Only payroll users', 'hr');
select pg_temp.t('13 UAE items: 6 sign-offs and 7 documents', $$raise exception 'r:%', jsonb_array_length(exit_workspace(x)->'items');$$, 'r:13');
select pg_temp.t('UAE pay-by date is 14 days on', $$raise exception 'r:%', (exit_workspace(x)->>'pay_by')::date - current_date;$$, 'r:13');
-- Sign-offs
select pg_temp.t('sign-off keeps state, note and name', $$perform set_exit_item(x, 'finance', 'not_needed', 'no petty cash'); select i into s from jsonb_array_elements(exit_workspace(x)->'items') i where i->>'key' = 'finance'; raise exception 'r:% % %', s->>'state', s->>'note', s->>'by_name' is not null;$$, 'r:not_needed no petty cash t');
select pg_temp.t('an old app''s tick still counts', $$perform set_exit_check(x, 'handover', true); select i into s from jsonb_array_elements(exit_workspace(x)->'items') i where i->>'key' = 'handover'; raise exception 'r:%', s->>'state';$$, 'r:done');
select pg_temp.t('unknown item refused', $$perform set_exit_item(x, 'pf_esi', 'done');$$, 'Unknown checklist item');
select pg_temp.t('unknown state refused', $$perform set_exit_item(x, 'finance', 'maybe');$$, 'Unknown checklist state');
-- Property
select pg_temp.t('returned clears the warning', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'returned'); raise exception 'r:%', pg_temp.codes(x);$$, 'r:clearance_pending,documents_pending,loan_owed');
select pg_temp.t('lost with a charge warns until payroll deducts it', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'lost', null, 'taxi', 1500); raise exception 'r:%', pg_temp.codes(x);$$, 'r:asset_charge,clearance_pending,documents_pending,loan_owed');
select pg_temp.t('lost before the notice still warns', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'lost', (select notice_date - 1 from employee_exits where id = x), 'taxi', 1500); raise exception 'r:%', pg_temp.codes(x);$$, 'r:asset_charge,clearance_pending,documents_pending,loan_owed');
select pg_temp.t('handed over moves it to the colleague', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'handed_over', p_to_employee => '22333333-2230-4000-8000-000000000002'); raise exception 'r:%', (select name || ' ' || status from employee_assets where employee_id = '22333333-2230-4000-8000-000000000002');$$, 'r:T223 Laptop issued');
select pg_temp.t('undo a hand-over takes it back', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'handed_over', p_to_employee => '22333333-2230-4000-8000-000000000002'); perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'issued'); raise exception 'r:%', (select count(*) || ' ' || min(status) from employee_assets where name = 'T223 Laptop');$$, 'r:1 issued');
select pg_temp.t('hand-over needs a colleague', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'handed_over');$$, 'Choose the colleague');
select pg_temp.t('a closed item must be undone first', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'returned'); perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'lost');$$, 'This item is already closed');
select pg_temp.t('negative charge refused', $$perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'lost', p_charge => -5);$$, 'Amounts cannot be negative');
select pg_temp.t('HR can give an item', $$perform save_employee_asset(null, '22333333-2230-4000-8000-000000000002', 'phone', 'T223 Phone');$$, 'ok', 'hr');
select pg_temp.t('direct writes refused', $$insert into employee_assets (company_id, employee_id, kind, name) values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', '22333333-2230-4000-8000-000000000002', 'phone', 'x');$$, 'permission denied');
-- Settlement
select pg_temp.t('not accepted: stops on the warnings', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_accept => false);$$, 'There are warnings on this exit');
select pg_temp.t('accepted: settles and keeps the warnings', $$s := settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_accept => true); raise exception 'r:% % % %', (s->>'gratuity')::numeric::int, (s->>'loan_offset')::numeric::int, (s->>'loan_left')::numeric::int, jsonb_array_length(s->'warnings');$$, 'r:55000 4000 0 3');
select pg_temp.t('part of the loan deducted, the rest stays owed', $$s := settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_loan_deduct => 1000, p_accept => true); raise exception 'r:% % %', (s->>'loan_offset')::numeric::int, (s->>'loan_left')::numeric::int, (select (w->>'amount')::numeric::int from jsonb_array_elements(s->'warnings') w where w->>'code' = 'loan_owed');$$, 'r:1000 3000 3000');
select pg_temp.t('no loan deducted', $$s := settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_loan_deduct => 0, p_accept => true); raise exception 'r:%', (s->>'loan_left')::numeric::int;$$, 'r:4000');
select pg_temp.t('the entry balances and splits bank and loan', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_loan_deduct => 1000, p_accept => true); raise exception 'r:%', (select string_agg(g.account_code || ':' || (g.debit - g.credit)::int, ' ' order by g.debit - g.credit desc) from general_ledger g join journal_entries j on j.id = g.journal_entry_id where j.source_type = 'gratuity_settlement' and j.source_id = '22333333-2230-4000-8000-000000000001' and g.account_code in ('2360', '1450'));$$, 'r:2360:55000 1450:-1000');
select pg_temp.t('more than the loan refused', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_loan_deduct => 4001, p_accept => true);$$, 'The loan deduction cannot be more');
select pg_temp.t('another amount still needs a reason', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 50000, p_accept => true);$$, 'The gratuity due on');
select pg_temp.t('an old app settles as before', $$s := settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000); raise exception 'r:%', (s->>'loan_offset')::numeric::int;$$, 'r:4000');
select pg_temp.t('an old app still has to confirm a loan left over', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 0);$$, 'This employee still owes');
select pg_temp.t('stop: payment before the last day', $$perform settle_exit(x, pg_temp.bank(), current_date - 5, 0, 0, 55000, p_accept => true);$$, 'Settle on or after the last working day');
select pg_temp.t('documents can be finished after settling', $$perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_accept => true); perform set_exit_item(x, 'visa_cancel', 'done'); perform set_employee_asset_status('22333333-2230-4000-8000-0000000000a1', 'returned'); raise exception 'r:%', pg_temp.codes(x);$$, 'r:clearance_pending,documents_pending');
-- The stop for an employee paid through payroll, and other countries' lists.
create or replace function pg_temp.in_payroll() returns void language sql security definer as $f$ update employees set include_in_payroll = true where id = '22333333-2230-4000-8000-000000000001' $f$;
create or replace function pg_temp.docs(c text) returns text language sql security definer as $f$ select string_agg(key, ',' order by ord) from public._exit_items(c) where grp = 'documents' $f$;
create or replace function pg_temp.pay_days(c text, why text) returns text language sql security definer as $f$ select coalesce(public._exit_pay_days(c, why)::text, 'none') $f$;
select pg_temp.t('stop: final payroll not confirmed, even when accepted', $$perform pg_temp.in_payroll(); perform settle_exit(x, pg_temp.bank(), current_date, 0, 0, 55000, p_accept => true);$$, 'Confirm the payroll run for');
select pg_temp.t('India has its own documents', $$raise exception 'r:%', pg_temp.docs('IN');$$, 'r:settlement_signed,service_certificate,pf_esi,health_insurance,tax_form');
select pg_temp.t('no pay-by date where no figure is known', $$raise exception 'r:% % %', pg_temp.pay_days('KW', 'termination'), pg_temp.pay_days('SA', 'termination'), pg_temp.pay_days('SA', 'resignation');$$, 'r:none 7 14');
-- Another company
select pg_temp.t('another company''s exit is not found', $$perform exit_workspace('00000000-0000-4000-8000-000000000000');$$, 'Exit not found');
rollback;
select case when not has_function_privilege('anon', 'public.exit_workspace(uuid)', 'execute') and not has_function_privilege('authenticated', 'public._exit_warnings(uuid, boolean)', 'execute')
       then 'PASS ' else 'FAIL ' end || 'anon and direct calls to the helpers refused';
