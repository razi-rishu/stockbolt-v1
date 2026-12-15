-- phase220 bank reconciliation balance. Runs on local staging or the throwaway
-- stack, as the Lumen demo company's admin; everything is rolled back.
\set QUIET on
\pset tuples_only on
begin;
do $$
declare
  v_co uuid := '0f0b1ef1-487f-4737-a7fc-153cab0d6e3d'; v_user uuid := '9337f402-b8c4-4ccd-96d2-9928d3c8b0a7';
  v_coa uuid; v_bank uuid := '33333333-2200-4000-8000-000000000001'; v_eq uuid;
  v_je uuid; v_l1 uuid; v_l2 uuid; v_r bank_reconciliations;
begin
  insert into chart_of_accounts (company_id, code, name, type, is_active) select v_co, '1119', 'T220 bank', type, true from chart_of_accounts where company_id = v_co and code = '1100' returning id into v_coa;
  select id into v_eq from chart_of_accounts where company_id = v_co and code = '3100';
  insert into bank_accounts (id, company_id, name, account_type, currency, coa_account_id) values (v_bank, v_co, 'T220 bank', 'bank', 'AED', v_coa);
  for i in 1..2 loop
    v_je := gen_random_uuid();
    insert into journal_entries (id, company_id, entry_number, date, description, source_type, currency, total_debit, total_credit)
      values (v_je, v_co, 'JE-T220-' || i, case i when 1 then date '2026-10-15' else date '2026-11-15' end, 'T220', 'manual', 'AED', 100 * i, 100 * i);
    insert into general_ledger (company_id, journal_entry_id, account_id, account_code, date, debit, credit)
      values (v_co, v_je, v_coa, '1119', case i when 1 then date '2026-10-15' else date '2026-11-15' end, 100 * i, 0) returning id into v_l2;
    insert into general_ledger (company_id, journal_entry_id, account_id, account_code, date, debit, credit)
      values (v_co, v_je, v_eq, '3100', case i when 1 then date '2026-10-15' else date '2026-11-15' end, 0, 100 * i);
    if i = 1 then v_l1 := v_l2; end if;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_r := save_bank_reconciliation(v_co, v_bank, '2026-10-31', 100, array[v_l1], null, true);
  raise notice '% first month balances', case when v_r.outstanding_amount = 0 then 'PASS' else 'FAIL' end;
  v_r := save_bank_reconciliation(v_co, v_bank, '2026-11-30', 300, array[v_l2], null, false);
  raise notice '% second month adds the first month (% / %)', case when v_r.reconciled_book_balance = 300 and v_r.outstanding_amount = 0 and v_r.line_count = 1 then 'PASS' else 'FAIL' end, v_r.reconciled_book_balance, v_r.outstanding_amount;
  v_r := save_bank_reconciliation(v_co, v_bank, '2026-11-30', 300, array[]::uuid[], null, false);
  raise notice '% unticking shows what is missing', case when v_r.outstanding_amount = 200 then 'PASS' else 'FAIL' end;
  raise notice '% nothing before the first month', case when bank_reconciled_before(v_bank, '2026-10-31') = 0 then 'PASS' else 'FAIL' end;
  raise notice '% not callable without signing in', case when has_function_privilege('anon', 'public.bank_reconciled_before(uuid, date)', 'EXECUTE') then 'FAIL' else 'PASS' end;
end $$;
rollback;
