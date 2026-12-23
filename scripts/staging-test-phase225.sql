-- phase225 — the till: stock moves even when the item has no cost yet; a cash
-- or card sale with no customer goes to the walk-in customer; cash and card
-- sales count as paid.
-- Runs on local staging or the throwaway stack; every case is rolled back.
--   docker exec -i supabase_db_stockbolt_local psql -U postgres -d postgres < scripts/staging-test-phase225.sql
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
  return case when msg like expect || '%' then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 220);
end $f$;
create or replace function pg_temp.be(p_role text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
  update profiles set role = p_role where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $f$;

-- T = a fresh stocked item; W2 = a second warehouse; an open till in Main.
create or replace function pg_temp.setup() returns void language plpgsql as $f$
declare co uuid := '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; w1 uuid := 'd1758a7c-ec86-4ab2-bcc9-18fb5a9c16be';
begin
  update companies set allow_negative_stock = true, period_lock_date = null where id = co;
  insert into warehouses (id, company_id, code, name) values ('22222222-2250-4000-8000-000000000002', co, 'T225', 'T225 second');
  insert into products (id, company_id, sku, name, type) values ('22222222-2250-4000-8000-0000000000a1', co, 'T225', 'T225 item', 'goods');
  insert into pos_sessions (id, company_id, session_number, user_id, warehouse_id, opened_at, opening_cash, status)
    values ('22222222-2250-4000-8000-0000000000c1', co, 'POS-T225', '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7', w1, now(), 0, 'open');
  -- Checks that already fail on this database are not this test's business.
  perform set_config('t.bad_before', coalesce((select string_agg(i->>'name', ',') from jsonb_array_elements(public.verify_invariants(co, current_date)) i where not (i->>'pass')::boolean), ''), true);
end $f$;

-- Count stock in: an adjustment of +qty at unit_cost in a warehouse.
create or replace function pg_temp.stock_in(w uuid, qty numeric, cost numeric) returns void language plpgsql as $f$
declare a uuid := gen_random_uuid();
begin
  insert into inventory_adjustments (id, company_id, adjustment_number, warehouse_id, date, reason, status)
    values (a, '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', 'ADJ-' || left(a::text, 8), w, current_date, 'found', 'draft');
  insert into inventory_adjustment_items (adjustment_id, product_id, system_qty, actual_qty, difference, unit_cost)
    values (a, '22222222-2250-4000-8000-0000000000a1', 0, qty, qty, cost);
  perform confirm_inventory_adjustment(a);
end $f$;

-- Buy: a supplier bill of qty at unit_cost into Main.
create or replace function pg_temp.buy(qty numeric, cost numeric) returns void language plpgsql as $f$
declare b uuid := gen_random_uuid();
begin
  insert into vendor_bills (id, company_id, bill_number, supplier_id, date, currency, subtotal, tax_amount, total_amount, status)
    values (b, '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', 'BILL-' || left(b::text, 8), 'd29ea2f1-758a-420a-b67c-4a7a397b6a00', current_date, 'AED', qty * cost, 0, qty * cost, 'draft');
  insert into vendor_bill_items (bill_id, product_id, quantity, unit_cost, tax_rate, tax_amount, line_subtotal, line_total, warehouse_id)
    values (b, '22222222-2250-4000-8000-0000000000a1', qty, cost, 0, 0, qty * cost, qty * cost, 'd1758a7c-ec86-4ab2-bcc9-18fb5a9c16be');
  perform confirm_vendor_bill(b);
end $f$;

create or replace function pg_temp.pos(qty numeric) returns uuid language sql as $f$
  select (confirm_pos_sale('22222222-2250-4000-8000-0000000000c1',
    jsonb_build_array(jsonb_build_object('product_id', '22222222-2250-4000-8000-0000000000a1', 'quantity', qty, 'unit_price', 50, 'tax_rate', 0)),
    'credit', 'a93fb81d-f1e5-404f-aabd-6db29d08e9e4')->>'invoice_id')::uuid $f$;

-- Any till sale: method cash / card / credit, customer may be null.
create or replace function pg_temp.sale(qty numeric, method text, cust uuid) returns uuid language sql as $f$
  select (confirm_pos_sale('22222222-2250-4000-8000-0000000000c1',
    jsonb_build_array(jsonb_build_object('product_id', '22222222-2250-4000-8000-0000000000a1', 'quantity', qty, 'unit_price', 50, 'tax_rate', 0)),
    method, cust)->>'invoice_id')::uuid $f$;
create or replace function pg_temp.walkins() returns text language sql as $f$
  select 'walk-ins ' || (select count(*) from contacts where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and is_walk_in)
    || ' | their sales ' || (select count(*) from invoices i join contacts c on c.id = i.contact_id where c.is_walk_in and i.company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d') $f$;

-- What the books say about item T: stock per warehouse, waiting costs, cost of sales, inventory account, invariants.
create or replace function pg_temp.state() returns text language sql as $f$
  select concat_ws(' | ',
    'main ' || coalesce((select sum(direction * quantity)::numeric(12,3)::text from stock_ledger where product_id = '22222222-2250-4000-8000-0000000000a1' and warehouse_id = 'd1758a7c-ec86-4ab2-bcc9-18fb5a9c16be'), '0'),
    'w2 '   || coalesce((select sum(direction * quantity)::numeric(12,3)::text from stock_ledger where product_id = '22222222-2250-4000-8000-0000000000a1' and warehouse_id = '22222222-2250-4000-8000-000000000002'), '0'),
    'waiting ' || (select count(*) from deferred_cogs_queue where product_id = '22222222-2250-4000-8000-0000000000a1' and status = 'pending'),
    'cogs ' || coalesce((select sum(debit - credit)::numeric(12,2)::text from general_ledger g join journal_entries j on j.id = g.journal_entry_id
              where g.company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and g.account_code = '5100' and j.created_at = now()), '0'),
    'bad ' || coalesce((select string_agg(i->>'name', ',') from jsonb_array_elements(public.verify_invariants('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', current_date)) i where not (i->>'pass')::boolean
              and (i->>'name') <> all (string_to_array(current_setting('t.bad_before'), ','))), '-')) $f$;

\set w1 '''d1758a7c-ec86-4ab2-bcc9-18fb5a9c16be'''
\set w2 '''22222222-2250-4000-8000-000000000002'''
begin;
-- Bug 2: stock counted in at no cost; the till sells 2 -> 8 left, 2 waiting for a cost.
select pg_temp.t('POS, stock without a cost: the stock goes down',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 0); select pg_temp.pos(2);
    do $x$ begin raise exception '%', pg_temp.state(); end $x$;$$,
  'main 8.000 | w2 0 | waiting 1 | cogs 0 | bad -');
-- Bug 2, sell before buying: -2, then a bill of 5 @ 10 -> 3 left, cost of sales 20, nothing waiting.
select pg_temp.t('POS, sold before bought: the bill settles the cost',
  $$select pg_temp.pos(2); select pg_temp.buy(5, 10);
    do $x$ begin raise exception '%', pg_temp.state(); end $x$;$$,
  'main 3.000 | w2 0 | waiting 0 | cogs 20.00 | bad -');
-- Bug 1: Main 10 @ 10, second 10 @ 20 -> company-wide average 15; the till sells 10 from Main -> cost 150.
select pg_temp.t('POS, two warehouses: company-wide average',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10); select pg_temp.stock_in($$ || :'w2' || $$, 10, 20); select pg_temp.pos(10);
    do $x$ begin raise exception '%', pg_temp.state(); end $x$;$$,
  'main 0.000 | w2 10.000 | waiting 0 | cogs 150.00 | bad -');
-- Unchanged: an ordinary sale with a cost.
select pg_temp.t('POS, ordinary sale: unchanged',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10); select pg_temp.pos(4);
    do $x$ begin raise exception '%', pg_temp.state(); end $x$;$$,
  'main 6.000 | w2 0 | waiting 0 | cogs 40.00 | bad -');
-- Walk-in: two cash/card sales with no customer save, both on one walk-in customer, and every check holds (B1 too).
select pg_temp.t('Walk-in cash and card sales save, paid',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10); select pg_temp.sale(1, 'cash', null); select pg_temp.sale(1, 'card', null);
    do $x$ begin raise exception '% | %', pg_temp.walkins(), pg_temp.state(); end $x$;$$,
  'walk-ins 1 | their sales 2 | main 8.000 | w2 0 | waiting 0 | cogs 20.00 | bad -');
-- A cash sale to a named customer is paid too: nothing owed, every check holds.
select pg_temp.t('Named customer, cash: counts as paid',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10); select pg_temp.sale(2, 'cash', 'a93fb81d-f1e5-404f-aabd-6db29d08e9e4');
    do $x$ begin raise exception '%', pg_temp.state(); end $x$;$$,
  'main 8.000 | w2 0 | waiting 0 | cogs 20.00 | bad -');
-- A receipt can't be applied to a sale paid at the till.
select pg_temp.t('Receipt on a till cash sale is refused',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10);
    insert into payments (id, company_id, payment_number, type, contact_id, date, amount, currency, classification)
      values ('22222222-2250-4000-8000-0000000000d1', '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', 'RCPT-T225', 'inbound', 'a93fb81d-f1e5-404f-aabd-6db29d08e9e4', current_date, 50, 'AED', 'against_invoice');
    insert into payment_allocations (company_id, payment_id, doc_type, doc_id, amount_applied)
      values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', '22222222-2250-4000-8000-0000000000d1', 'invoice', pg_temp.sale(1, 'cash', 'a93fb81d-f1e5-404f-aabd-6db29d08e9e4'), 50);
    set constraints all immediate;$$,
  'settle: INV-');
-- Credit needs a named customer; the walk-in one is refused.
select pg_temp.t('Credit to the walk-in customer is refused',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10); select pg_temp.sale(1, 'cash', null);
    select pg_temp.sale(1, 'credit', (select id from contacts where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d' and is_walk_in));$$,
  'confirm_pos_sale: A sale on credit needs a named customer');
-- Unchanged: a credit sale is owed until paid.
select pg_temp.t('Credit sale: still owed',
  $$select pg_temp.stock_in($$ || :'w1' || $$, 10, 10); select pg_temp.sale(1, 'credit', 'a93fb81d-f1e5-404f-aabd-6db29d08e9e4');
    do $x$ begin raise exception 'open %', (select count(*) from invoices i where i.contact_id = 'a93fb81d-f1e5-404f-aabd-6db29d08e9e4' and i.sale_channel = 'pos_credit' and i.status = 'confirmed'); end $x$;$$,
  'open 1');
rollback;
