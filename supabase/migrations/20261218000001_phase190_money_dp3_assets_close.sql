-- ════════════════════════════════════════════════════════════════════════════
-- phase190 — 3-decimal money, stage B4: fixed assets, amortization, year-end
-- close, bank reconciliation, project profitability (country queue item 1)
--
-- Same rule as B1–B3: amounts round to the company's decimals —
-- public._money_dp(company) = 3 for KWD/BHD/OMR, else 2. For every other
-- company nothing changes: the same roundings to 2 happen in the same places.
--
--   _amortization_installment / _fixed_asset_monthly_charge are IMMUTABLE, so
--   they cannot look up the company: each gets an overload with a last
--   p_dp argument. The old signatures stay as they are (the screens' preview
--   in src/lib mirrors them). run_amortization / run_depreciation call the new
--   ones with public._money_dp(v_company).
--   dispose_fixed_asset rounds the proceeds to the company's decimals on the
--   way in. Before, 3-decimal proceeds in a 2-decimal company could leave a
--   loss entry 0.01 out of balance (refused by journal_entries_check).
--   Working variables typed numeric(15,2) become numeric (close_fiscal_year,
--   save_bank_reconciliation, asset purchase / partial disposal): they held
--   2-decimal values only, which plain numeric keeps exactly.
--   get_project_profitability casts to numeric(18,3) instead of (15,2):
--   same values for 2-decimal books, shown with a trailing 0.
--
-- Edits are exact-text patches of the LIVE definitions (public._dp3_patch from
-- phase188): each raises if the live text is not what was reviewed, and is
-- skipped if already applied. Idempotent. Apply after phase189.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── IMMUTABLE helpers: overloads with the number of decimals ───────────────
CREATE OR REPLACE FUNCTION public._amortization_installment(p_total numeric, p_periods integer, p_index integer, p_dp integer)
 RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public'
AS $function$
DECLARE
  v_n    int     := GREATEST(1, p_periods);
  v_tot  numeric := round(p_total, p_dp);
  v_base numeric := round(v_tot / v_n, p_dp);
BEGIN
  IF p_index < 1 OR p_index > v_n THEN RETURN 0; END IF;
  IF p_index < v_n THEN RETURN v_base; END IF;
  RETURN round(v_tot - v_base * (v_n - 1), p_dp);
END;
$function$;

CREATE OR REPLACE FUNCTION public._fixed_asset_monthly_charge(p_cost numeric, p_salvage numeric, p_life_months integer, p_method text, p_wdv_rate numeric, p_in_service date, p_accumulated numeric, p_period_end date, p_dp integer)
 RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public'
AS $function$
DECLARE
  v_base      numeric := p_cost - p_salvage;
  v_remaining numeric := round(v_base - p_accumulated, p_dp);
  v_mstart    date    := date_trunc('month', p_period_end)::date;
  v_dim       int     := extract(day FROM (date_trunc('month', p_period_end) + interval '1 month - 1 day'))::int;
  v_eff_start date;
  v_prorata   numeric;
  v_charge    numeric;
BEGIN
  IF p_in_service > p_period_end THEN RETURN 0; END IF;
  IF v_remaining <= 0 THEN RETURN 0; END IF;
  v_eff_start := GREATEST(p_in_service, v_mstart);
  v_prorata   := ((p_period_end - v_eff_start) + 1)::numeric / v_dim;
  IF p_method = 'straight_line' THEN
    v_charge := (v_base / NULLIF(p_life_months, 0)) * v_prorata;
  ELSE
    v_charge := (p_cost - p_accumulated) * (p_wdv_rate / 100 / 12) * v_prorata;
  END IF;
  RETURN round(LEAST(v_charge, v_remaining), p_dp);
END;
$function$;

-- same grants as the 3-/8-argument originals (no PUBLIC, no anon)
REVOKE ALL ON FUNCTION public._amortization_installment(numeric, integer, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._fixed_asset_monthly_charge(numeric, numeric, integer, text, numeric, date, numeric, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._amortization_installment(numeric, integer, integer, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._fixed_asset_monthly_charge(numeric, numeric, integer, text, numeric, date, numeric, date, integer) TO authenticated, service_role;

-- ── Depreciation ────────────────────────────────────────────────────────────
SELECT public._dp3_patch('public.run_depreciation(date)',
  'v_asset.accumulated_depreciation, v_period);',
  'v_asset.accumulated_depreciation, v_period, public._money_dp(v_company));', 1);
SELECT public._dp3_patch('public.run_depreciation(date)',
  '(v_asset.accumulated_depreciation + v_charge), 2),',
  '(v_asset.accumulated_depreciation + v_charge), public._money_dp(v_company)),', 1);

-- ── Amortization ────────────────────────────────────────────────────────────
SELECT public._dp3_patch('public.run_amortization(date)',
  '_amortization_installment(v_s.total_amount, v_s.periods, v_i)',
  '_amortization_installment(v_s.total_amount, v_s.periods, v_i, public._money_dp(v_company))', 1);
SELECT public._dp3_patch('public.run_amortization(date)',
  '(v_s.amortized_amount + v_amount), 2),',
  '(v_s.amortized_amount + v_amount), public._money_dp(v_company)),', 1);
SELECT public._dp3_patch('public.run_amortization(date)',
  'round(v_s.amortized_amount + v_amount, 2);',
  'round(v_s.amortized_amount + v_amount, public._money_dp(v_company));', 1);
SELECT public._dp3_patch('public.reverse_last_amortization(uuid)',
  'round(amortized_amount - v_e.amount, 2)',
  'round(amortized_amount - v_e.amount, public._money_dp(v_company))', 1);
SELECT public._dp3_patch('public.cancel_amortization_schedule(uuid,text)',
  'round(v_s.total_amount - v_s.amortized_amount, 2)',
  'round(v_s.total_amount - v_s.amortized_amount, public._money_dp(v_company))', 1);

-- ── Asset disposal and purchase ─────────────────────────────────────────────
SELECT public._dp3_patch('public.dispose_fixed_asset(uuid,date,numeric,text)',
  'v_proceeds numeric := COALESCE(p_proceeds, 0);',
  'v_proceeds numeric := round(COALESCE(p_proceeds, 0), public._money_dp(public.current_user_company_id()));', 1);
SELECT public._dp3_patch('public.dispose_fixed_asset(uuid,date,numeric,text)',
  ', 2);', ', public._money_dp(v_company));', 2);
SELECT public._dp3_patch('public.dispose_fixed_asset_partial(uuid,numeric,date,numeric,text)',
  'numeric(15,2);', 'numeric;', 3);
SELECT public._dp3_patch('public.dispose_fixed_asset_partial(uuid,numeric,date,numeric,text)',
  ', 2)', ', public._money_dp(v_a.company_id))', 3);
SELECT public._dp3_patch('public.post_fixed_asset_purchase(uuid)',
  'v_cost     numeric(15,2);', 'v_cost     numeric;', 1);
SELECT public._dp3_patch('public.post_fixed_asset_purchase(uuid)',
  'ROUND(v_line.cost, 2)', 'ROUND(v_line.cost, public._money_dp(v_p.company_id))', 1);

-- ── Year-end close, bank reconciliation, projects ──────────────────────────
SELECT public._dp3_patch('public.close_fiscal_year(integer)', 'numeric(15,2)', 'numeric', 5);
SELECT public._dp3_patch('public.save_bank_reconciliation(uuid,uuid,date,numeric,uuid[],text,boolean)',
  'NUMERIC(15,2)', 'numeric', 1);
SELECT public._dp3_patch('public.get_project_profitability(uuid,date,date)',
  '::numeric(15,2) AS', '::numeric(18,3) AS', 3);

-- Check row: every value should be true.
SELECT
  public._amortization_installment(100, 3, 3, 3) = 33.334 AND public._amortization_installment(100, 3, 3) = 33.34 AS installment_by_dp,
  public._fixed_asset_monthly_charge(1000, 0, 7, 'straight_line', 0, DATE '2026-01-01', 0, DATE '2026-01-31', 3) = 142.857 AS charge_by_dp,
  position('public._money_dp(v_company)' IN pg_get_functiondef('public.run_depreciation(date)'::regprocedure)) > 0 AS depreciation_patched,
  position('public._money_dp(v_company)' IN pg_get_functiondef('public.run_amortization(date)'::regprocedure)) > 0 AS amortization_patched,
  position('round(COALESCE(p_proceeds, 0)' IN pg_get_functiondef('public.dispose_fixed_asset(uuid,date,numeric,text)'::regprocedure)) > 0 AS proceeds_rounded,
  position('numeric(15,2)' IN pg_get_functiondef('public.close_fiscal_year(integer)'::regprocedure)) = 0 AS close_widened,
  NOT has_function_privilege('anon', 'public._fixed_asset_monthly_charge(numeric,numeric,integer,text,numeric,date,numeric,date,integer)', 'EXECUTE') AS anon_out,
  NOT EXISTS (SELECT 1 FROM public._dp3_stale()) AS twins_fresh;

COMMIT;
