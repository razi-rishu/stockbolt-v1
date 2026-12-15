-- phase218 voids: goods receipt, transfer, adjustment, supplier bill. Runs on
-- local staging or the throwaway stack; every case is rolled back.
\set QUIET on
\pset tuples_only on
create or replace function pg_temp.t(label text, sql text, expect text) returns text language plpgsql as $f$
declare msg text := 'ok';
begin
  begin
    perform pg_temp.setup();
    perform pg_temp.be('admin');
    execute sql;
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  end;
  return case when msg like expect || '%' then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 190);
end $f$;
create or replace function pg_temp.be(p_role text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
  update profiles set role = p_role where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $f$;
-- Everything the books and the stock say, as one value.
create or replace function pg_temp.books() returns jsonb language sql as $f$
  select jsonb_build_object(
    'gl', (select jsonb_object_agg(account_code, n) from (select account_code, sum(debit - credit) n from general_ledger
            where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' group by 1 having sum(debit - credit) <> 0) a),
    'stock', (select jsonb_object_agg(k, jsonb_build_array(q, v)) from (select product_id || ':' || warehouse_id k, sum(direction*quantity) q, sum(direction*total_cost) v
            from stock_ledger where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' group by 1 having sum(direction*quantity) <> 0 or sum(direction*total_cost) <> 0) s),
    'last', (select jsonb_object_agg(k, q) from (select distinct on (product_id, warehouse_id) product_id || ':' || warehouse_id k, jsonb_build_array(running_qty, running_avg_cost) q
            from stock_ledger where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' order by product_id, warehouse_id, seq desc) l where (q->>0)::numeric <> 0),
    'bad', (select jsonb_agg(i->>'name') from jsonb_array_elements(case jsonb_typeof(public.verify_invariants('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d')) when 'array'
            then public.verify_invariants('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d') else '[]' end) i where not (i->>'pass')::boolean)) $f$;
create or replace function pg_temp.same() returns void language plpgsql as $f$
declare a jsonb := current_setting('t.books')::jsonb; b jsonb := pg_temp.books();
begin if a is distinct from b then raise exception 'books differ: %', (select string_agg(k || ' ' || coalesce((a->x.k2->>k),'-') || ' > ' || coalesce((b->x.k2->>k),'-'), '; ') from (values ('gl'),('stock'),('last')) x(k2), lateral (select jsonb_object_keys(coalesce(a->x.k2,'{}') || coalesce(b->x.k2,'{}')) k) y where a->x.k2->k is distinct from b->x.k2->k) || coalesce(b->>'bad',''); end if; end $f$;
create or replace function pg_temp.mark() returns void language sql as $f$ select set_config('t.books', pg_temp.books()::text, true) $f$;

-- Drafts ready to confirm. P1 = a fresh product; W2 = a second warehouse.
create or replace function pg_temp.setup() returns void language plpgsql as $f$
declare co uuid := '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; w1 uuid := 'd1758a7c-ec86-4ab2-bcc9-18fb5a9c16be'; sup uuid := 'd29ea2f1-758a-420a-b67c-4a7a397b6a00'; p record;
begin
  update companies set allow_negative_stock = false, period_lock_date = null where id = co;
  insert into warehouses (id, company_id, code, name) values ('22222222-2180-4000-8000-000000000002', co, 'T218', 'T218 second');
  insert into products (id, company_id, sku, name, type) select '22222222-2180-4000-8000-0000000000a1', co, 'T218', 'T218 item', type from products where company_id = co and sku = 'LT-KBD-03';
  insert into purchase_orders (id, company_id, po_number, supplier_id, date, currency, subtotal, total_amount, status)
    values ('22222222-2180-4000-8000-0000000000c1', co, 'PO-T218', sup, current_date, 'AED', 1000, 1000, 'sent');
  insert into goods_receipts (id, company_id, grn_number, purchase_order_id, supplier_id, warehouse_id, date, status)
    values ('22222222-2180-4000-8000-0000000000d1', co, 'GRN-T218', '22222222-2180-4000-8000-0000000000c1', sup, w1, current_date, 'draft');
  insert into goods_receipt_items (grn_id, product_id, qty_received, unit_cost, total_cost) values ('22222222-2180-4000-8000-0000000000d1', '22222222-2180-4000-8000-0000000000a1', 3, 333.33, 1000);
  insert into vendor_bills (id, company_id, bill_number, supplier_id, date, currency, subtotal, tax_amount, total_amount, status)
    values ('22222222-2180-4000-8000-0000000000b1', co, 'BILL-T218', sup, current_date, 'AED', 700, 35, 735, 'draft');
  insert into vendor_bill_items (bill_id, product_id, quantity, unit_cost, tax_rate, tax_amount, line_subtotal, line_total, warehouse_id)
    values ('22222222-2180-4000-8000-0000000000b1', '22222222-2180-4000-8000-0000000000a1', 7, 100, 5, 35, 700, 735, w1);
  insert into vendor_bills (id, company_id, bill_number, supplier_id, date, currency, subtotal, tax_amount, total_amount, status, linked_grn_id)
    values ('22222222-2180-4000-8000-0000000000b2', co, 'BILL-T218G', sup, current_date, 'AED', 1010, 50.5, 1060.5, 'draft', null);
  insert into vendor_bill_items (bill_id, product_id, quantity, unit_cost, tax_rate, tax_amount, line_subtotal, line_total, warehouse_id)
    values ('22222222-2180-4000-8000-0000000000b2', '22222222-2180-4000-8000-0000000000a1', 3, 336.67, 5, 50.5, 1010, 1060.5, w1);
  insert into stock_transfers (id, company_id, transfer_number, from_warehouse_id, to_warehouse_id, date, status)
    values ('22222222-2180-4000-8000-0000000000e1', co, 'TR-T218', w1, '22222222-2180-4000-8000-000000000002', current_date, 'draft');
  insert into stock_transfer_items (transfer_id, product_id, quantity) values ('22222222-2180-4000-8000-0000000000e1', '22222222-2180-4000-8000-0000000000a1', 2);
  insert into inventory_adjustments (id, company_id, adjustment_number, warehouse_id, date, reason, status)
    values ('22222222-2180-4000-8000-0000000000f1', co, 'ADJ-T218', w1, current_date, 'stock_count', 'draft');
  insert into inventory_adjustment_items (adjustment_id, product_id, system_qty, actual_qty, difference) values
    ('22222222-2180-4000-8000-0000000000f1', '22222222-2180-4000-8000-0000000000a1', 3, 2, -1);
  for p in select id from products where company_id = co and sku in ('LT-KBD-03') loop
    insert into inventory_adjustment_items (adjustment_id, product_id, system_qty, actual_qty, difference, unit_cost) values ('22222222-2180-4000-8000-0000000000f1', p.id, 0, 4, 4, 12.5);
  end loop;
end $f$;
\set grn  '''22222222-2180-4000-8000-0000000000d1'''
\set bill '''22222222-2180-4000-8000-0000000000b1'''
\set billg '''22222222-2180-4000-8000-0000000000b2'''
\set tr   '''22222222-2180-4000-8000-0000000000e1'''
\set adj  '''22222222-2180-4000-8000-0000000000f1'''
begin;
select pg_temp.t('goods receipt: everything back, order open again', $$select pg_temp.mark(); select confirm_grn($$ || :'grn' || $$); select void_goods_receipt($$ || :'grn' || $$, 'wrong goods'); select pg_temp.same();
  do $d$ begin if (select status||'|'||void_reason||'|'||(voided_by is not null) from goods_receipts where id='22222222-2180-4000-8000-0000000000d1') <> 'void|wrong goods|true' then raise exception 'receipt'; end if;
  if (select status from purchase_orders where id='22222222-2180-4000-8000-0000000000c1') <> 'sent' then raise exception 'order'; end if; end $d$;$$, 'ok');
select pg_temp.t('supplier bill: everything back', $$select pg_temp.mark(); select confirm_vendor_bill($$ || :'bill' || $$); select void_vendor_bill($$ || :'bill' || $$); select pg_temp.same();$$, 'ok');
select pg_temp.t('transfer: everything back', $$select confirm_grn($$ || :'grn' || $$); select pg_temp.mark(); select confirm_stock_transfer($$ || :'tr' || $$); select void_stock_transfer($$ || :'tr' || $$); select pg_temp.same();$$, 'ok');
select pg_temp.t('adjustment up and down: everything back', $$select confirm_grn($$ || :'grn' || $$); select pg_temp.mark(); select confirm_inventory_adjustment($$ || :'adj' || $$); select void_inventory_adjustment($$ || :'adj' || $$); select pg_temp.same();$$, 'ok');
\set link 'reset role; update vendor_bills set linked_grn_id=''22222222-2180-4000-8000-0000000000d1'' where id=''22222222-2180-4000-8000-0000000000b2''; set local role authenticated;'
select pg_temp.t('receipt already on a bill', $$select confirm_grn($$ || :'grn' || $$); $$ || :'link' || $$ select void_goods_receipt($$ || :'grn' || $$);$$, 'settle: GRN-T218 is billed on BILL-T218G');
select pg_temp.t('bill of a receipt: receipt can be billed again, then voided', $$select pg_temp.mark(); select confirm_grn($$ || :'grn' || $$); $$ || :'link' || $$ select confirm_vendor_bill($$ || :'billg' || $$);
  do $d$ begin if (select status from goods_receipts where id='22222222-2180-4000-8000-0000000000d1') <> 'billed' then raise exception 'not billed'; end if; end $d$;
  select void_vendor_bill($$ || :'billg' || $$);
  do $d$ begin if (select status from goods_receipts where id='22222222-2180-4000-8000-0000000000d1') <> 'received' then raise exception 'still billed'; end if; end $d$;
  select void_goods_receipt($$ || :'grn' || $$); select pg_temp.same();$$, 'ok');
select pg_temp.t('reopened bill deleted: receipt can be billed again', $$select confirm_grn($$ || :'grn' || $$); $$ || :'link' || $$ select confirm_vendor_bill($$ || :'billg' || $$); select edit_vendor_bill($$ || :'billg' || $$); delete from vendor_bills where id=$$ || :'billg' || $$;
  do $d$ begin if (select status from goods_receipts where id='22222222-2180-4000-8000-0000000000d1') <> 'received' then raise exception 'still billed'; end if; end $d$;$$, 'ok');
select pg_temp.t('goods already moved on', $$select confirm_grn($$ || :'grn' || $$); select confirm_stock_transfer($$ || :'tr' || $$); select void_goods_receipt($$ || :'grn' || $$);$$, 'stock_gone: only 1 of the 3 T218 item');
select pg_temp.t('goods gone, backorders allowed', $$select confirm_grn($$ || :'grn' || $$); select confirm_stock_transfer($$ || :'tr' || $$); reset role; update companies set allow_negative_stock=true where id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; set local role authenticated; select void_goods_receipt($$ || :'grn' || $$);$$, 'ok');
select pg_temp.t('void twice', $$select confirm_vendor_bill($$ || :'bill' || $$); select void_vendor_bill($$ || :'bill' || $$); select void_vendor_bill($$ || :'bill' || $$);$$, 'posted_doc:');
select pg_temp.t('draft is not voided', $$select void_stock_transfer($$ || :'tr' || $$);$$, 'posted_doc:');
select pg_temp.t('locked period', $$select confirm_vendor_bill($$ || :'bill' || $$); reset role; update companies set period_lock_date=current_date where id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; set local role authenticated; select void_vendor_bill($$ || :'bill' || $$);$$, 'period_lock:');
select pg_temp.t('bill with a payment', $$select confirm_vendor_bill($$ || :'bill' || $$); reset role;
  insert into payments (id, company_id, payment_number, type, contact_id, date, amount, currency, status, classification) values ('22222222-2180-4000-8000-000000000071','0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','PV-T218','outbound','d29ea2f1-758a-420a-b67c-4a7a397b6a00',current_date,100,'AED','confirmed','against_invoice');
  insert into payment_allocations (company_id, payment_id, doc_type, doc_id, amount_applied) values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','22222222-2180-4000-8000-000000000071','vendor_bill',$$ || :'bill' || $$,100);
  set local role authenticated; select void_vendor_bill($$ || :'bill' || $$);$$, 'settle: BILL-T218 has');
select pg_temp.t('another company', $$select void_vendor_bill(gen_random_uuid());$$, 'void_vendor_bill: bill not found');
select pg_temp.t('sold before it was bought: the cost waits again', $$reset role; update companies set allow_negative_stock=true where id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
  insert into invoices (id, company_id, invoice_number, contact_id, date, currency, subtotal, tax_amount, total_amount, status) values ('22222222-2180-4000-8000-000000000081','0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','INV-T218','15754098-3efe-4ef2-95c7-7e15d43a4102',current_date,'AED',200,10,210,'draft');
  insert into invoice_items (invoice_id, product_id, description, quantity, unit_price, tax_rate, tax_amount, line_subtotal, line_total, sort_order) values ('22222222-2180-4000-8000-000000000081','22222222-2180-4000-8000-0000000000a1','x',1,200,5,10,200,210,0);
  set local role authenticated; select confirm_invoice('22222222-2180-4000-8000-000000000081'); select pg_temp.mark();
  select confirm_vendor_bill($$ || :'bill' || $$);
  do $d$ begin if (select status from deferred_cogs_queue where sale_invoice_id='22222222-2180-4000-8000-000000000081') <> 'flushed' then raise exception 'not flushed'; end if; end $d$;
  select void_vendor_bill($$ || :'bill' || $$);
  do $d$ begin if (select status from deferred_cogs_queue where sale_invoice_id='22222222-2180-4000-8000-000000000081') <> 'pending' then raise exception 'not pending'; end if; end $d$;
  select pg_temp.same();$$, 'ok');
select pg_temp.t('sold before bought, then the bill price is corrected: stock value = ledger', $$reset role; update companies set allow_negative_stock=true where id='0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
  insert into invoices (id, company_id, invoice_number, contact_id, date, currency, subtotal, tax_amount, total_amount, status) values ('22222222-2180-4000-8000-000000000081','0f0b1ef1-487f-4737-a7fc-153cab0d6e3d','INV-T218','15754098-3efe-4ef2-95c7-7e15d43a4102',current_date,'AED',200,10,210,'draft');
  insert into invoice_items (invoice_id, product_id, description, quantity, unit_price, tax_rate, tax_amount, line_subtotal, line_total, sort_order) values ('22222222-2180-4000-8000-000000000081','22222222-2180-4000-8000-0000000000a1','x',1,200,5,10,200,210,0);
  set local role authenticated; select confirm_invoice('22222222-2180-4000-8000-000000000081'); select confirm_vendor_bill($$ || :'bill' || $$); select edit_vendor_bill($$ || :'bill' || $$);
  update vendor_bill_items set unit_cost=80, line_subtotal=560, tax_amount=28, line_total=588 where bill_id=$$ || :'bill' || $$; update vendor_bills set subtotal=560, tax_amount=28, total_amount=588 where id=$$ || :'bill' || $$;
  select confirm_vendor_bill($$ || :'bill' || $$);
  do $d$ declare v numeric; begin
    select sum(direction*total_cost) into v from stock_ledger where product_id='22222222-2180-4000-8000-0000000000a1';
    if v <> 480 then raise exception 'stock value %', v; end if;
    if pg_temp.books()->>'bad' is not null then raise exception 'invariant %', pg_temp.books()->>'bad'; end if; end $d$;$$, 'ok');
select case when bool_or(has_function_privilege('anon', oid, 'EXECUTE')) then 'FAIL' else 'PASS' end || ' signed-out visitors can''t void' from pg_proc
  where proname in ('void_goods_receipt','void_stock_transfer','void_inventory_adjustment','void_vendor_bill') and pronamespace='public'::regnamespace;
select case when bool_or(has_function_privilege('authenticated', oid, 'EXECUTE')) then 'FAIL' else 'PASS' end || ' internal helpers closed' from pg_proc
  where proname in ('_void_postings','_void_check') and pronamespace='public'::regnamespace;
rollback;
