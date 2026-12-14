-- LOCAL STAGING ONLY — phase205 guard test. Runs as an app user of the
-- Lumen demo company in one transaction and rolls everything back.
-- docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres -At < scripts/staging-test-phase205.sql | grep -E 'PASS|FAIL'
\set QUIET on
\pset tuples_only on
create or replace function pg_temp.t(label text, sql text, expect_ok boolean) returns text language plpgsql as $f$
declare msg text := 'ok';
begin
  begin
    execute 'set local role authenticated';
    execute sql;
    execute 'reset role';
  exception when others then msg := sqlerrm; execute 'reset role';
  end;
  return case when (msg = 'ok') = expect_ok then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 110);
end $f$;
begin;
select set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
select pg_temp.t('change confirmed invoice total', $$update invoices set total_amount=total_amount+1 where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('change confirmed invoice notes', $$update invoices set notes='x' where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('set confirmed invoice transaction flags', $$update invoices set transaction_flags='00000001' where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, true);
select pg_temp.t('void confirmed invoice directly', $$update invoices set status='void' where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('delete confirmed invoice', $$delete from invoices where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('change confirmed invoice line', $$update invoice_items set unit_price=unit_price+1 where invoice_id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('delete confirmed invoice lines', $$delete from invoice_items where invoice_id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('insert invoice as confirmed', $$insert into invoices select (jsonb_populate_record(null::invoices, to_jsonb(i) || jsonb_build_object('id',gen_random_uuid(),'invoice_number','INV-T205'))).* from invoices i where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, false);
select pg_temp.t('insert invoice as draft', $$insert into invoices select (jsonb_populate_record(null::invoices, to_jsonb(i) || jsonb_build_object('id','11111111-2050-4000-8000-000000000001','invoice_number','INV-T205','status','draft','journal_entry_id',null))).* from invoices i where id='0e88931b-693c-4079-84c9-39b081f31ade'$$, true);
select pg_temp.t('add line to draft', $$insert into invoice_items select (jsonb_populate_record(null::invoice_items, to_jsonb(x) || jsonb_build_object('id',gen_random_uuid(),'invoice_id','11111111-2050-4000-8000-000000000001'))).* from invoice_items x where invoice_id='0e88931b-693c-4079-84c9-39b081f31ade' limit 1$$, true);
select pg_temp.t('edit draft notes', $$update invoices set notes='draft note' where id='11111111-2050-4000-8000-000000000001'$$, true);
select pg_temp.t('mark draft confirmed directly', $$update invoices set status='confirmed' where id='11111111-2050-4000-8000-000000000001'$$, false);
select pg_temp.t('delete draft lines + draft', $$delete from invoice_items where invoice_id='11111111-2050-4000-8000-000000000001'; delete from invoices where id='11111111-2050-4000-8000-000000000001'$$, true);
select pg_temp.t('change confirmed payment amount', $$update payments set amount=amount+1 where id='4ec6ed06-f7d0-40ca-bee7-224fc837b3e4'$$, false);
select pg_temp.t('change confirmed payment allocation', $$update payment_allocations set amount_applied=amount_applied+1 where payment_id='4ec6ed06-f7d0-40ca-bee7-224fc837b3e4'$$, false);
select pg_temp.t('delete confirmed payment', $$delete from payments where id='4ec6ed06-f7d0-40ca-bee7-224fc837b3e4'$$, false);
select pg_temp.t('change confirmed bill', $$update vendor_bills set total_amount=1 where id='01e9841c-c090-4743-947e-67bc45073231'$$, false);
select pg_temp.t('change confirmed bill lines', $$update vendor_bill_items set quantity=quantity+1 where bill_id='01e9841c-c090-4743-947e-67bc45073231'$$, false);
select pg_temp.t('change confirmed expense', $$update expenses set total_amount=1 where id='629e2278-1375-4fa7-b9d9-6c37fe87a8e7'$$, false);
select pg_temp.t('re-save confirmed expense via RPC', $$select save_expense_with_items('629e2278-1375-4fa7-b9d9-6c37fe87a8e7', jsonb_build_object('expense_account_id', e.expense_account_id, 'paid_from_account_id', e.paid_from_account_id), '[]'::jsonb) from expenses e where id='629e2278-1375-4fa7-b9d9-6c37fe87a8e7'$$, false);
-- posting functions still work as the same user
select pg_temp.t('void unpaid invoice via void_invoice', $$select void_invoice('74d97116-7b4e-4d36-9fd4-3a9381faceed', 'phase205 test')$$, true);
select pg_temp.t('reopen expense via reopen_expense', $$select reopen_expense('629e2278-1375-4fa7-b9d9-6c37fe87a8e7')$$, true);
select pg_temp.t('edit reopened expense via RPC', $$select save_expense_with_items('629e2278-1375-4fa7-b9d9-6c37fe87a8e7', jsonb_build_object('expense_account_id', e.expense_account_id, 'paid_from_account_id', e.paid_from_account_id, 'description','edited'), coalesce((select jsonb_agg(to_jsonb(i) - 'id') from expense_items i where expense_id=e.id),'[]'::jsonb)) from expenses e where id='629e2278-1375-4fa7-b9d9-6c37fe87a8e7'$$, true);
select pg_temp.t('confirm expense again', $$select confirm_expense('629e2278-1375-4fa7-b9d9-6c37fe87a8e7')$$, true);
select pg_temp.t('reopen bill via edit_vendor_bill', $$select edit_vendor_bill('01e9841c-c090-4743-947e-67bc45073231')$$, true);
select pg_temp.t('edit reopened bill line', $$update vendor_bill_items set description=coalesce(description,'')||' e' where bill_id='01e9841c-c090-4743-947e-67bc45073231'$$, true);
select pg_temp.t('confirm bill again', $$select confirm_vendor_bill('01e9841c-c090-4743-947e-67bc45073231')$$, true);
select pg_temp.t('void payment via void_payment', $$select void_payment('4ec6ed06-f7d0-40ca-bee7-224fc837b3e4', 'phase205')$$, true);
select pg_temp.t('credit note: change posted', $$update credit_notes set notes='x' where id='43047941-8449-4afd-b03e-e2184ecf6139'$$, false);
select pg_temp.t('credit note: reopen', $$select reopen_credit_note('43047941-8449-4afd-b03e-e2184ecf6139')$$, true);
select pg_temp.t('credit note: edit draft line', $$update credit_note_items set description=coalesce(description,'')||' e' where credit_note_id='43047941-8449-4afd-b03e-e2184ecf6139'$$, true);
select pg_temp.t('credit note: confirm', $$select confirm_credit_note('43047941-8449-4afd-b03e-e2184ecf6139')$$, true);
select pg_temp.t('credit note: void', $$select void_credit_note('43047941-8449-4afd-b03e-e2184ecf6139', 'phase205')$$, true);
select pg_temp.t('debit note: change posted line', $$update debit_note_items set quantity=quantity+1 where debit_note_id='b9c74cdb-62e6-43c1-ac31-b3dd11d7c475'$$, false);
select pg_temp.t('debit note: reopen + confirm', $$select reopen_debit_note('b9c74cdb-62e6-43c1-ac31-b3dd11d7c475'); select confirm_debit_note('b9c74cdb-62e6-43c1-ac31-b3dd11d7c475')$$, true);
select pg_temp.t('bank transfer: change posted', $$update bank_transfers set amount=amount+1 where id='cfbf32b1-0df9-4caf-b7dd-c8d767eea290'$$, false);
select pg_temp.t('bank transfer: edit draft', $$update bank_transfers set notes='d' where id='b5a64964-ff3e-43e9-aab6-f617a008b358'$$, true);
select pg_temp.t('bank transfer: confirm draft', $$select confirm_bank_transfer('b5a64964-ff3e-43e9-aab6-f617a008b358')$$, true);
select pg_temp.t('bank transfer: reopen', $$select reopen_bank_transfer('b5a64964-ff3e-43e9-aab6-f617a008b358')$$, true);
select pg_temp.t('adjustment: draft + line + confirm', $$
  insert into inventory_adjustments(id, company_id, adjustment_number, warehouse_id, date, reason, status)
    values ('22222222-2050-4000-8000-000000000001','0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','ADJ-T205','d1758a7c-ec86-4ab2-bcc9-18fb5a9c16be',current_date,'stock_count','draft');
  insert into inventory_adjustment_items(adjustment_id, product_id, system_qty, actual_qty, difference)
    values ('22222222-2050-4000-8000-000000000001','8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1',44,43,-1);
  select confirm_inventory_adjustment('22222222-2050-4000-8000-000000000001')$$, true);
select pg_temp.t('adjustment: change posted line', $$update inventory_adjustment_items set actual_qty=1 where adjustment_id='22222222-2050-4000-8000-000000000001'$$, false);
select pg_temp.t('adjustment: delete posted', $$delete from inventory_adjustments where id='22222222-2050-4000-8000-000000000001'$$, false);
select pg_temp.t('adjustment: insert as confirmed', $$insert into inventory_adjustments(company_id, adjustment_number, warehouse_id, date, reason, status)
    values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','ADJ-T206','d1758a7c-ec86-4ab2-bcc9-18fb5a9c16be',current_date,'stock_count','confirmed')$$, false);
rollback;
