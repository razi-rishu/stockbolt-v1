-- phase222 part numbers, brand SKU codes, duplicate parts. Runs on local
-- staging or the throwaway stack; every case is rolled back.
\set QUIET on
\pset tuples_only on
-- t: runs the statement as the company's user; `expect` starts the result.
create or replace function pg_temp.t(label text, sql text, expect text default 'ok', rules boolean default true) returns text language plpgsql as $f$
declare msg text;
begin
  begin
    perform pg_temp.setup(rules);
    perform set_config('request.jwt.claims', '{"sub":"9337f402-b8c4-4ccd-96d2-9928d3c8b0a7","role":"authenticated"}', true);
    execute 'set local role authenticated';
    execute sql;
    raise exception 'rollback-ok';
  exception when others then
    msg := case when sqlerrm = 'rollback-ok' then 'ok' else sqlerrm end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  end;
  return case when msg like expect || '%' then 'PASS ' else 'FAIL ' end || label || ' -> ' || left(msg, 170);
end $f$;
-- Brands: Bosch BOS, Denso DEN, NoCode. Items: A = Bosch 4D0411327E with two
-- cross-references; OLD = an item from before the rules (no brand, no number).
create or replace function pg_temp.setup(rules boolean) returns void language plpgsql as $f$
declare co uuid := '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
begin
  update profiles set role = 'admin' where id = '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  delete from inventory_settings where company_id = co;
  update company_configurations set enabled_modules = array_append(array_remove(enabled_modules, 'automotive_catalog'), 'automotive_catalog') where company_id = co;
  insert into products (id, company_id, sku, name, type) values ('22222222-2220-4000-8000-0000000000a0', co, 'T222-OLD', 'Old item', 'service');
  insert into brands (id, company_id, name, sku_code) values
    ('22222222-2220-4000-8000-0000000000b1', co, 'T222 Bosch', 'b-o s'), ('22222222-2220-4000-8000-0000000000b2', co, 'T222 Denso', 'DEN'),
    ('22222222-2220-4000-8000-0000000000b3', co, 'T222 NoCode', null);
  insert into products (id, company_id, sku, name, type, brand_id, oe_number, replacement_numbers, country_of_origin) values
    ('22222222-2220-4000-8000-0000000000a1', co, 'BOS4D0411327E', 'Control arm', 'goods', '22222222-2220-4000-8000-0000000000b1', '4D0411327E', array['4D0411327D','4D0 411 327 G'], 'Germany');
  if not rules then
    insert into inventory_settings (company_id, part_rules_enabled) values (co, false) on conflict (company_id) do update set part_rules_enabled = false;
  end if;
end $f$;
-- add(brand b1|b2|b3, number, sku, name, refs, flags)
create or replace function pg_temp.add(b text, n text, sku text, name text default 'New item', refs text[] default null, separate boolean default false, nonum boolean default false, origin text default null)
returns uuid language sql as $f$
  insert into products (company_id, sku, name, type, brand_id, oe_number, replacement_numbers, shared_number_ok, no_part_number, country_of_origin)
  values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', sku, name, 'goods', case when b is null then null else ('22222222-2220-4000-8000-0000000000' || b)::uuid end, n, refs, separate, nonum, origin) returning id $f$;
\set a1 '''22222222-2220-4000-8000-0000000000a1'''
begin;
select pg_temp.t('a new part saves', $$select pg_temp.add('b1', '9999', 'S1')$$);
select pg_temp.t('same number and brand', $$select pg_temp.add('b1', '4D0411327E', 'S1')$$, 'part_dup: Control arm (SKU BOS4D0411327E');
select pg_temp.t('typed in small letters', $$select pg_temp.add('b1', '4d0411327e', 'S1')$$, 'part_dup');
select pg_temp.t('typed with spaces', $$select pg_temp.add('b1', ' 4D0 411 327 E', 'S1')$$, 'part_dup');
select pg_temp.t('typed with dashes', $$select pg_temp.add('b1', '4D0-411-327-E', 'S1')$$, 'part_dup');
select pg_temp.t('main number is another item''s cross-reference', $$select pg_temp.add('b1', '4D0411327G', 'S1')$$, 'part_dup');
select pg_temp.t('cross-reference is another item''s main number', $$select pg_temp.add('b1', '9999', 'S1', refs => array['x1','4d0-411327e'])$$, 'part_dup');
select pg_temp.t('cross-reference is another item''s cross-reference', $$select pg_temp.add('b1', '9999', 'S1', refs => array['4D0411327D'])$$, 'part_dup');
select pg_temp.t('same number on another brand', $$select pg_temp.add('b2', '4D0411327E', 'DEN4D0411327E')$$);
select pg_temp.t('kept separate with another name', $$select pg_temp.add('b1', '4D0411327E', 'S1', 'Arm bush', separate => true)$$);
select pg_temp.t('kept separate with another make', $$select pg_temp.add('b1', '4D0411327E', 'S1', 'Control arm', separate => true, origin => 'China')$$);
select pg_temp.t('kept separate but identical', $$select pg_temp.add('b1', '4D0411327E', 'S1', 'control ARM ', separate => true, origin => 'germany')$$, 'part_same');
select pg_temp.t('kept separate still needs its own SKU', $$select pg_temp.add('b1', '4D0411327E', 'BOS4D0411327E', 'Arm bush', separate => true)$$, 'part_sku');
select pg_temp.t('SKU used, small letters and spaces', $$select pg_temp.add('b2', '1', ' bos4d0411327e ')$$, 'part_sku: SKU bos4d0411327e is already used by Control arm');
select pg_temp.t('SKU that differs by a dash', $$select pg_temp.add('b2', '1', 'BOS-4D0411327E')$$);
select pg_temp.t('empty SKU', $$select pg_temp.add('b2', '1', '  ')$$, 'part_sku');
select pg_temp.t('no brand', $$select pg_temp.add(null, '1', 'S1')$$, 'part_brand');
select pg_temp.t('brand without a code', $$select pg_temp.add('b3', '1', 'S1')$$, 'brand_code: T222 NoCode has no SKU code');
select pg_temp.t('no part number', $$select pg_temp.add('b1', ' - ', 'S1')$$, 'part_number');
select pg_temp.t('no part number, ticked', $$select pg_temp.add('b1', null, 'S1', nonum => true)$$);
select pg_temp.t('edit itself: same number in another form', $$update products set oe_number = '4D0 411 327 E' where id = $$ || quote_literal(:a1));
select pg_temp.t('edit: price only', $$update products set selling_price = 5, sku = sku, oe_number = oe_number, brand_id = brand_id where id = $$ || quote_literal(:a1));
select pg_temp.t('edit into a duplicate number', $$do $d$ declare i uuid := pg_temp.add('b1', '9999', 'S1'); begin update products set oe_number = '4D0411327E' where id = i; end $d$ $$, 'part_dup');
select pg_temp.t('edit into a duplicate by brand', $$do $d$ declare i uuid := pg_temp.add('b2', '4D0411327E', 'S1'); begin update products set brand_id = '22222222-2220-4000-8000-0000000000b1' where id = i; end $d$ $$, 'part_dup');
select pg_temp.t('edit into a used SKU', $$do $d$ declare i uuid := pg_temp.add('b2', '1', 'S1'); begin update products set sku = 'bos4D0411327E' where id = i; end $d$ $$, 'part_sku');
select pg_temp.t('old item: name changes', $$update products set name = 'x', sku = sku, oe_number = null, brand_id = null, type = 'service' where sku = 'T222-OLD'$$);
select pg_temp.t('old item: becomes goods', $$update products set type = 'goods' where sku = 'T222-OLD'$$, 'part_brand');
select pg_temp.t('brand code: capitals, used once', $$insert into brands (company_id, name, sku_code) values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', 'T222 x', 'bos')$$, 'duplicate key value violates unique constraint "brands_company_sku_code_key"');
select pg_temp.t('brand code changes: SKUs stay', $$do $d$ begin update brands set sku_code = 'BSH' where name = 'T222 Bosch'; if (select sku from products where id = '22222222-2220-4000-8000-0000000000a1') <> 'BOS4D0411327E' then raise 'sku changed'; end if; end $d$ $$);
select pg_temp.t('merge brands with the same number', $$do $d$ begin perform pg_temp.add('b2', '4D0411327E', 'S1'); perform merge_brands('22222222-2220-4000-8000-0000000000b1', '22222222-2220-4000-8000-0000000000b2'); end $d$ $$, 'part_dup');
select pg_temp.t('merge into a brand without a code takes the code', $$do $d$ begin perform merge_brands('22222222-2220-4000-8000-0000000000b3', '22222222-2220-4000-8000-0000000000b1'); if (select sku_code from brands where name = 'T222 NoCode') is distinct from 'BOS' then raise 'no code'; end if; end $d$ $$);
select pg_temp.t('the form sees the match', $$do $d$ declare r jsonb := check_part('S1', '22222222-2220-4000-8000-0000000000b1', array['4d0 411327-g'])->0; begin
  if not (r->>'by_number')::boolean or (r->>'by_sku')::boolean or (r->>'matched_main')::boolean or r->>'matched_number' <> '4D0 411 327 G' or r->>'oe_number' <> '4D0411327E' or r->>'country_of_origin' <> 'Germany' or (r->>'stock')::numeric <> 0 then raise 'got %', r; end if; end $d$ $$);
select pg_temp.t('the form leaves the item itself out', $$do $d$ begin if check_part('BOS4D0411327E', '22222222-2220-4000-8000-0000000000b1', array['4D0411327E'], '22222222-2220-4000-8000-0000000000a1') <> '[]' then raise 'found itself'; end if; end $d$ $$);
select pg_temp.t('rules on for the automotive setup', $$do $d$ begin if not my_part_rules() then raise 'off'; end if; end $d$ $$);
select pg_temp.t('rules off: anything goes', $$select pg_temp.add(null, '4D0411327E', 'bos4d0411327e')$$, 'ok', false);
rollback;
begin;
select pg_temp.setup(true);
update company_configurations set enabled_modules = array_remove(enabled_modules, 'automotive_catalog') where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
insert into inventory_settings (company_id, part_rules_enabled) values ('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d', true) on conflict (company_id) do update set part_rules_enabled = true;
select case when not _part_rules_on('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d') then 'PASS' else 'FAIL' end || ' another industry: off, whatever the switch says';
delete from company_configurations where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
select case when _part_rules_on('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d') then 'PASS' else 'FAIL' end || ' setup never finished: on when the company turns it on';
update inventory_settings set part_rules_enabled = null where company_id = '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d';
select case when not _part_rules_on('0f0b1ef1-487f-4737-a7fc-153cab0d6e3d') then 'PASS' else 'FAIL' end || ' setup never finished: off until then';
rollback;
