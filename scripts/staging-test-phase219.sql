-- phase219 sales orders, delivery notes, reserved stock. Runs on local staging
-- or the throwaway stack, as app users of the Lumen demo company; all rolled back.
\set QUIET on
\pset tuples_only on
create or replace function pg_temp.be(p_role text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
  update profiles set role = p_role where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $f$;
-- header and a 10 + 4 line order (P1, P2) with a service line
create or replace function pg_temp.hdr() returns jsonb language sql as $f$
  select '{"contact_id":"15754098-3efe-4ef2-95c7-7e15d43a4102","warehouse_id":"d1758a7c-ec86-4ab2-bcc9-18fb5a9c16be","currency":"AED","subtotal":1400,"tax_amount":70,"total_amount":1470}'::jsonb || jsonb_build_object('date', current_date) $f$;
create or replace function pg_temp.line(p text, q numeric) returns jsonb language sql as $f$
  select jsonb_build_object('product_id', p, 'description', 'x', 'quantity', q, 'unit_price', 100, 'tax_rate', 5, 'tax_amount', q*5, 'line_subtotal', q*100, 'line_total', q*105) $f$;
create or replace function pg_temp.lines(a numeric, b numeric) returns jsonb language sql as $f$
  select jsonb_build_array(pg_temp.line('8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1', a), pg_temp.line('b488e93d-3d5a-45b9-a4ab-040dc8c5ac84', b)) $f$;
create or replace function pg_temp.t(label text, sql text, expect text) returns text language plpgsql as $f$
declare msg text; o uuid;
begin
  begin
    perform pg_temp.be('admin');
    o := save_sales_order(null, pg_temp.hdr(), pg_temp.lines(10, 4));
    update sales_orders set status = 'confirmed' where id = o;
    perform set_config('t.o', o::text, true);
    execute sql;
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  end;
  return case when msg like expect || '%' then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 220);
end $f$;
create or replace function pg_temp.o() returns uuid language sql as $f$ select current_setting('t.o')::uuid $f$;
create or replace function pg_temp.deliver(a numeric, go boolean default true) returns uuid language plpgsql as $f$
declare n uuid;
begin
  n := save_delivery_note(null, jsonb_build_object('sales_order_id', pg_temp.o(), 'date', current_date, 'received_by', 'Ali'), jsonb_build_array(jsonb_build_object('product_id', '8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1', 'quantity', a)));
  if go then update delivery_notes set status = 'delivered' where id = n; end if;
  return n;
end $f$;
-- an invoice made from the order (a text line carries no stock, so P1 is booked by hand)
create or replace function pg_temp.invoice(a numeric, st text) returns uuid language plpgsql as $f$
declare i uuid := gen_random_uuid();
begin
  execute 'reset role';
  insert into invoices (id, company_id, invoice_number, contact_id, date, currency, subtotal, tax_amount, total_amount, status, source_order_id)
    values (i, '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', 'INV-' || left(i::text, 8), '15754098-3efe-4ef2-95c7-7e15d43a4102', current_date, 'AED', a*100, a*5, a*105, st, pg_temp.o());
  insert into invoice_items (invoice_id, product_id, quantity, unit_price, tax_rate, tax_amount, line_subtotal, line_total, sort_order) values (i, '8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1', a, 100, 5, a*5, a*100, a*105, 0);
  execute 'set local role authenticated';
  return i;
end $f$;
create or replace function pg_temp.want(what text, got text, expected text) returns void language plpgsql as $f$
begin if got is distinct from expected then raise exception '% is % not %', what, got, expected; end if; end $f$;
\set p1 '8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1'
begin;
select pg_temp.t('confirmed order reserves, posts nothing', $$
  select pg_temp.want('reserved', reserved_stock()->'8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1'->>'total', '10.000');
  select pg_temp.want('warehouse', reserved_stock()->'8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1'->'by_warehouse'->>'d1758a7c-ec86-4ab2-bcc9-18fb5a9c16be', '10.000');
  select pg_temp.want('state', (sales_orders_state()->pg_temp.o()::text)::text, '{"invoiced": "none", "delivered": "none"}');
  reset role; select pg_temp.want('ledger rows', (select count(*) from stock_ledger where related_doc_id = pg_temp.o())::text || (select count(*) from journal_entries where source_id = pg_temp.o()), '00');$$, 'ok');
select pg_temp.t('delivered part: still reserved, state part', $$ select pg_temp.deliver(6);
  select pg_temp.want('reserved', reserved_stock()->'8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1'->>'total', '10.000');
  select pg_temp.want('state', sales_orders_state()->pg_temp.o()::text->>'delivered', 'part');$$, 'ok');
select pg_temp.t('two deliveries can''t go over the order', $$ select pg_temp.deliver(6); select pg_temp.deliver(5);$$, 'sales_order: 5 of');
select pg_temp.t('a void delivery frees its quantity', $$ select pg_temp.deliver(6); update delivery_notes set status='void', void_reason='x'; select pg_temp.deliver(10);$$, 'ok');
select pg_temp.t('delivering something not ordered', $$ select save_delivery_note(null, jsonb_build_object('sales_order_id', pg_temp.o(), 'date', current_date), '[{"product_id":"40a5e8fa-326a-42de-be95-a9c35d05f764","quantity":1}]');
  update delivery_notes set status='delivered';$$, 'sales_order: 1 of');
select pg_temp.t('invoiced part: reserved falls, draft invoice does not count', $$ select pg_temp.invoice(3, 'confirmed'); select pg_temp.invoice(2, 'draft');
  select pg_temp.want('reserved', reserved_stock()->'8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1'->>'total', '7.000');
  select pg_temp.want('on draft', (select on_draft_invoice from sales_order_progress(pg_temp.o()) where product_id='8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1')::text, '2.000');
  select pg_temp.want('state', sales_orders_state()->pg_temp.o()::text->>'invoiced', 'part');$$, 'ok');
select pg_temp.t('invoiced more than ordered: reserved never negative', $$ select pg_temp.invoice(12, 'confirmed'); select pg_temp.want('reserved', reserved_stock()->'8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1'->>'total', null);$$, 'ok');
select pg_temp.t('closing lets the rest go', $$ select pg_temp.deliver(1); update sales_orders set status='closed' where id=pg_temp.o(); select pg_temp.want('reserved', reserved_stock()::text, '{}');$$, 'ok');
select pg_temp.t('closed: no more deliveries', $$ update sales_orders set status='closed' where id=pg_temp.o(); select pg_temp.deliver(1);$$, 'sales_order: confirm');
select pg_temp.t('closed: lines frozen', $$ update sales_orders set status='closed' where id=pg_temp.o(); delete from sales_order_items where order_id=pg_temp.o();$$, 'sales_order: this order is closed');
select pg_temp.t('lines can''t go under what was delivered', $$ select pg_temp.deliver(6); select save_sales_order(pg_temp.o(), pg_temp.hdr(), pg_temp.lines(5, 4));$$, 'sales_order: 6 of');
select pg_temp.t('lines can change down to what was delivered', $$ select pg_temp.deliver(6); select save_sales_order(pg_temp.o(), pg_temp.hdr(), pg_temp.lines(6, 1));$$, 'ok');
select pg_temp.t('void an order that has a delivery', $$ select pg_temp.deliver(1, false); update sales_orders set status='void' where id=pg_temp.o();$$, 'sales_order: SO-');
select pg_temp.t('void an untouched order', $$ update sales_orders set status='void', void_reason='cancelled' where id=pg_temp.o(); select pg_temp.want('who', (select voided_by from sales_orders where id=pg_temp.o())::text, '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7');
  reset role; select pg_temp.want('log', (select new_data->>'reason' from audit_logs where entity_type='sales_order' and entity_id=pg_temp.o() and new_data->>'status'='void'), 'cancelled');$$, 'ok');
select pg_temp.t('delete a confirmed order', $$ delete from sales_orders where id=pg_temp.o();$$, 'sales_order: only a draft');
select pg_temp.t('delivered note is frozen', $$ select pg_temp.deliver(1); update delivery_note_items set quantity=2;$$, 'sales_order: this delivery note is delivered');
select pg_temp.t('store keeper delivers, can''t change the order', $$ reset role; insert into role_permissions (company_id, role, permission) select '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', 't219_store', unnest(array['inventory.read','inventory.write','sales.read']);
  select pg_temp.be('t219_store'); select pg_temp.deliver(1); update sales_orders set status='closed' where id=pg_temp.o(); select pg_temp.want('order', (select status from sales_orders where id=pg_temp.o()), 'confirmed');$$, 'ok');
select pg_temp.t('viewer can''t deliver', $$ select pg_temp.be('viewer'); select pg_temp.deliver(1);$$, 'new row violates row-level security');
select pg_temp.t('someone else saved meanwhile', $$ select save_sales_order(pg_temp.o(), pg_temp.hdr() || '{"updated_at":"2020-01-01T00:00:00Z"}', pg_temp.lines(10, 4));$$, 'edit_conflict');
-- another company sees nothing
select pg_temp.t('another company', $$ reset role; select set_config('request.jwt.claims', '', true); insert into companies (id, name, country_code, currency, base_currency) values ('33333333-2190-4000-8000-00000000c0c0', 'T219 other', 'AE', 'AED', 'AED');
  update profiles set company_id='33333333-2190-4000-8000-00000000c0c0' where id='9337f402-b8c4-4ccd-96d2-9928d3c8b0a7'; select set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true); set local role authenticated;
  select pg_temp.want('rows', (select count(*) from sales_orders where id=pg_temp.o())::text || (select count(*) from sales_order_progress(pg_temp.o())) || (reserved_stock() ? '8da5e23a-fd5d-4dfa-a1ed-78aeb8b373e1')::text || (sales_orders_state() ? pg_temp.o()::text)::text, '00falsefalse');$$, 'ok');
select case when bool_or(has_function_privilege('anon', oid, 'EXECUTE')) or has_function_privilege('authenticated','public._sales_order_qty(uuid)','EXECUTE')
  or has_table_privilege('anon','public.delivery_notes','SELECT') or has_table_privilege('anon','public.sales_orders','SELECT') then 'FAIL' else 'PASS' end || ' signed-out visitors see nothing'
  from pg_proc where proname in ('save_sales_order','save_delivery_note','sales_order_progress','sales_orders_state','reserved_stock') and pronamespace='public'::regnamespace;
rollback;
