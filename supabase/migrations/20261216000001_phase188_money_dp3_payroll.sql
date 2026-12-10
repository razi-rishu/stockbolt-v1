-- ════════════════════════════════════════════════════════════════════════════
-- phase188 — posting in 3 decimals for KWD / BHD / OMR, part B3
--             (payroll, social insurance, gratuity, leave salary, exit)
--             — country queue item 1, stage B
--
-- Payroll rounds DAYS as well as money (leave days, balances, day rates), and
-- several helpers are one-line SQL functions, so the phase186 twin generator
-- (which rewrites every round(x, 2)) does not fit. Instead each money rounding
-- is edited in place, by exact text on the LIVE definition, to
--     round(x, public._money_dp(<company>))
-- which is round(x, 2) for every 2-decimal company — same result. Every
-- pattern must occur exactly the expected number of times or the migration
-- stops (a live function that drifted is never patched blind). Day roundings
-- are left alone.
--
--   build_payroll_run        11 money roundings          -> _money_dp()
--   _si_item_contributions    3                          -> _money_dp(i.company_id)
--   pay_social_insurance      7 + 2 tolerances 0.005     -> _money_dp()
--   settle_gratuity           2 + 4 tolerances           -> _money_dp()
--   exit_settlement_sheet     leave amount (not days)    -> _money_dp()
--   settle_exit               leave amount 2, gratuity 3, 1 tolerance -> _money_dp()
--   _gratuity_due             amount                     -> _money_dp(p_company)
--   _leave_salary_advance_in  2 (SQL)                    -> employee's company
--   _overtime_amount          1 (SQL)                    -> _money_dp(p_company)
--   confirm_payroll_run       8 NUMERIC(15,2) totals -> numeric(18,3); passes
--                             money_dp into the gratuity rule
--   _gratuity_accrual         (IMMUTABLE) rounds to p->>'money_dp', default 2
-- Tolerance 0.005 becomes (0.5 / 10 ^ dp): 0.005 at 2 decimals, 0.0005 at 3.
-- _gratuity_month_accrual is UAE/India only (always 2 decimals): unchanged.
-- Error-message number formats stay 2-decimal (stage C).
--
-- Idempotent: a pattern already replaced is skipped. Apply after phase187.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Replace p_old by p_new in a function's live definition; p_old must occur
-- exactly p_count times (or 0 times with p_new already present = done).
CREATE OR REPLACE FUNCTION public._dp3_patch(p_fn regprocedure, p_old text, p_new text, p_count int)
 RETURNS text LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_def text := pg_get_functiondef(p_fn); v_n int;
BEGIN
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
  IF v_n = 0 AND position(p_new IN v_def) > 0 THEN RETURN p_fn || ': already done'; END IF;
  IF v_n <> p_count THEN
    RAISE EXCEPTION '_dp3_patch: % has % x "%", expected % — the live function changed; review phase188', p_fn, v_n, p_old, p_count;
  END IF;
  EXECUTE replace(v_def, p_old, p_new);
  RETURN p_fn || ': ' || v_n || ' replaced';
END; $function$;
REVOKE ALL ON FUNCTION public._dp3_patch(regprocedure, text, text, int) FROM PUBLIC, anon, authenticated;

SELECT public._dp3_patch('public.build_payroll_run(uuid)', ', 2)', ', public._money_dp())', 11);
SELECT public._dp3_patch('public._si_item_contributions(uuid)', ', 2)', ', public._money_dp(i.company_id))', 3);
SELECT public._dp3_patch('public.pay_social_insurance(text,numeric,uuid,date,text)', ', 2)', ', public._money_dp())', 7);
SELECT public._dp3_patch('public.pay_social_insurance(text,numeric,uuid,date,text)', ' + 0.005', ' + (0.5 / 10 ^ public._money_dp())', 2);
SELECT public._dp3_patch('public.settle_gratuity(uuid,numeric,uuid,date,boolean,boolean,text,text,boolean,numeric,date,uuid)',
                         ', 2)', ', public._money_dp())', 2);
SELECT public._dp3_patch('public.settle_gratuity(uuid,numeric,uuid,date,boolean,boolean,text,text,boolean,numeric,date,uuid)',
                         ' 0.005', ' (0.5 / 10 ^ public._money_dp())', 4);
SELECT public._dp3_patch('public.exit_settlement_sheet(uuid)', 'round(v_days * v_rate, 2)', 'round(v_days * v_rate, public._money_dp())', 1);
SELECT public._dp3_patch('public.settle_exit(uuid,uuid,date,numeric,numeric,numeric,text,boolean,boolean)',
                         'round(p_leave_amount, 2)', 'round(p_leave_amount, public._money_dp())', 2);
SELECT public._dp3_patch('public.settle_exit(uuid,uuid,date,numeric,numeric,numeric,text,boolean,boolean)',
                         'round(p_gratuity, 2)', 'round(p_gratuity, public._money_dp())', 3);
SELECT public._dp3_patch('public.settle_exit(uuid,uuid,date,numeric,numeric,numeric,text,boolean,boolean)',
                         'v_owed > 0.005', 'v_owed > (0.5 / 10 ^ public._money_dp())', 1);
SELECT public._dp3_patch('public._gratuity_due(uuid,uuid,date,text)', 'round(v_amt, 2)', 'round(v_amt, public._money_dp(p_company))', 1);
SELECT public._dp3_patch('public._leave_salary_advance_in(uuid,date,date)', ', 2)',
                         ', public._money_dp((SELECT e.company_id FROM public.employees e WHERE e.id = p_employee)))', 2);
SELECT public._dp3_patch('public._overtime_amount(uuid,uuid,numeric,numeric,numeric)', ', 2)', ', public._money_dp(p_company))', 1);
SELECT public._dp3_patch('public.confirm_payroll_run(uuid)', 'NUMERIC(15,2)', 'numeric(18,3)', 8);
SELECT public._dp3_patch('public.confirm_payroll_run(uuid)', 'public._gratuity_accrual(v_grat_params,',
                         'public._gratuity_accrual(v_grat_params || jsonb_build_object(''money_dp'', public._money_dp(v_company_id)),', 1);
SELECT public._dp3_patch('public._gratuity_accrual(jsonb,numeric,numeric,numeric,date,date)', ', 2)',
                         ', COALESCE((p->>''money_dp'')::int, 2))', 1);

-- Check row: every value should be true.
SELECT
  (SELECT prosrc !~ ',\s*2\s*\)' FROM pg_proc WHERE oid = 'public.build_payroll_run(uuid)'::regprocedure) AS build_done,
  (SELECT prosrc ~ 'round\(v_days, 2\)' AND prosrc ~ 'v_rate, public\._money_dp\(\)' FROM pg_proc
    WHERE oid = 'public.exit_settlement_sheet(uuid)'::regprocedure) AS days_kept_money_done,
  (SELECT prosrc ~ 'round\(p_leave_days, 2\)' FROM pg_proc
    WHERE oid = 'public.settle_exit(uuid,uuid,date,numeric,numeric,numeric,text,boolean,boolean)'::regprocedure) AS exit_days_kept,
  (SELECT prosrc !~* 'numeric\(15,2\)' FROM pg_proc WHERE oid = 'public.confirm_payroll_run(uuid)'::regprocedure) AS payroll_totals_3dp,
  (SELECT provolatile = 'i' FROM pg_proc WHERE oid = 'public._gratuity_accrual(jsonb,numeric,numeric,numeric,date,date)'::regprocedure) AS accrual_still_immutable,
  NOT EXISTS (SELECT 1 FROM public._dp3_stale()) AS no_stale_twins;

COMMIT;
