-- ═══════════════════════════════════════════════════════════════════════════
-- phase180 — End of service by country, editable rule, settlement choices
-- (country audit 2026-12 task B2; Rashid 2026-12-08)
--
-- 1. Rules for Saudi Arabia and Qatar, next to the UAE and India:
--      saudi — half a month (15/30) of the wage per year for the first 5
--              years, a full month after; no minimum; on resignation nothing
--              under 2 years, 1/3 for 2–5, 2/3 for 5–10, full from 10.
--      qatar — 3 weeks (21/30) of basic per year, after 1 year of service.
--    A company with no rule chosen follows its country: AE → uae,
--    SA → saudi, QA → qatar, everyone else → none (India stays "none"
--    unless chosen, exactly as before).
--    Kuwait, Oman and Bahrain come later with 3-decimal money (B1).
--
-- 2. The rule's figures are editable per company (hr_settings.gratuity_params,
--    over the country defaults), because the law changes. One shared
--    calculation (_gratuity_accrual / _gratuity_due) reads them for the
--    monthly accrual, the employee list and the settlement.
--
-- 3. The amount each confirmed payroll run set aside for each employee is
--    kept (payroll_gratuity_accruals), so the provision per employee is exact
--    even if the rule's figures are changed later.
--
-- 4. Final settlement: the reason for leaving (kept on the employee) changes
--    the suggested amount; the person settling may still pay a different
--    amount with a reason (phase179). New choice: release the difference
--    between the provision and the amount paid to 6100 (Doc 3 P4).
--    Default when not asked (older apps): no release, exactly as before.
--
-- UAE and India figures are unchanged (proven on staging before/after).
-- SAFE TO RE-RUN. Confirmed runs and settlements are not changed.
-- UNDO (forward only): redeploy the phase179 bodies of confirm_payroll_run,
-- settle_gratuity (7 args), _gratuity_due (3 args), gratuity_entitlement
-- (2 args) and _gratuity_rule. The new table and columns can stay.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT CREATE ON SCHEMA public TO ledger_writer;   -- for ALTER OWNER; revoked below

-- ── Settings and employee columns ──────────────────────────────────────────
ALTER TABLE public.hr_settings DROP CONSTRAINT IF EXISTS hr_settings_gratuity_rule_check;
ALTER TABLE public.hr_settings ADD CONSTRAINT hr_settings_gratuity_rule_check
  CHECK (gratuity_rule IS NULL OR gratuity_rule = ANY (ARRAY['uae', 'india', 'saudi', 'qatar', 'none']));
ALTER TABLE public.hr_settings ADD COLUMN IF NOT EXISTS gratuity_params jsonb;
ALTER TABLE public.hr_settings DROP CONSTRAINT IF EXISTS hr_settings_gratuity_params_check;
ALTER TABLE public.hr_settings ADD CONSTRAINT hr_settings_gratuity_params_check
  CHECK (gratuity_params IS NULL OR jsonb_typeof(gratuity_params) = 'object');

ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS leaving_reason text;
ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_leaving_reason_check;
ALTER TABLE public.employees ADD CONSTRAINT employees_leaving_reason_check
  CHECK (leaving_reason IS NULL OR leaving_reason = ANY (ARRAY['resignation', 'termination', 'contract_end', 'retirement', 'death', 'other']));

-- ── Gratuity set aside per employee per run ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.payroll_gratuity_accruals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  run_id      uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  amount      numeric(15,2) NOT NULL CHECK (amount >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, employee_id)
);
CREATE INDEX IF NOT EXISTS payroll_gratuity_accruals_company_idx  ON public.payroll_gratuity_accruals (company_id);
CREATE INDEX IF NOT EXISTS payroll_gratuity_accruals_employee_idx ON public.payroll_gratuity_accruals (employee_id);
ALTER TABLE public.payroll_gratuity_accruals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON public.payroll_gratuity_accruals;
CREATE POLICY tenant_isolation ON public.payroll_gratuity_accruals FOR ALL
  USING (company_id = public.current_user_company_id()) WITH CHECK (company_id = public.current_user_company_id());
DROP POLICY IF EXISTS rbac_r_sel_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
CREATE POLICY rbac_r_sel_payroll_gratuity_accruals ON public.payroll_gratuity_accruals FOR SELECT
  USING (public.has_perm('payroll.read'));
DROP POLICY IF EXISTS rbac_w_ins_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
CREATE POLICY rbac_w_ins_payroll_gratuity_accruals ON public.payroll_gratuity_accruals FOR INSERT
  WITH CHECK (public.has_perm('payroll.write'));
DROP POLICY IF EXISTS rbac_w_upd_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
CREATE POLICY rbac_w_upd_payroll_gratuity_accruals ON public.payroll_gratuity_accruals FOR UPDATE
  USING (public.has_perm('payroll.write')) WITH CHECK (public.has_perm('payroll.write'));
-- Written only by confirm_payroll_run (owner ledger_writer); users read.
REVOKE ALL ON public.payroll_gratuity_accruals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payroll_gratuity_accruals TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.payroll_gratuity_accruals TO ledger_writer;
GRANT ALL ON public.payroll_gratuity_accruals TO service_role;
DROP TRIGGER IF EXISTS set_updated_at ON public.payroll_gratuity_accruals;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.payroll_gratuity_accruals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── The rule and its figures ───────────────────────────────────────────────
-- Country default when the company has not chosen a rule.
CREATE OR REPLACE FUNCTION public._gratuity_rule(p_company uuid)
RETURNS text LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT COALESCE((SELECT gratuity_rule FROM public.hr_settings WHERE company_id = p_company),
                  CASE (SELECT country_code FROM public.companies WHERE id = p_company)
                    WHEN 'AE' THEN 'uae' WHEN 'SA' THEN 'saudi' WHEN 'QA' THEN 'qatar' ELSE 'none' END);
$fn$;

-- The law's figures for each rule. NULL for "none".
--   days_first / first_years / days_after: days of wage per year of service
--   month_days: the days in a month's wage (30, India 26)
--   min_years (contract_min_years for contract staff): service before any gratuity
--   cap_months (× wage) / cap_amount: the most that can be paid
--   wage_basis: basic | basic_housing | gross (basic + fixed allowances)
--   exclude_unpaid: unpaid leave days are not service
--   part_year: prorata | over_half (a part year over 6 months counts as a year)
--   resignation: [{under: years, share: 0..1}] — share paid on resignation
CREATE OR REPLACE FUNCTION public._gratuity_default_params(p_rule text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT CASE p_rule
    WHEN 'uae' THEN '{"days_first":21,"first_years":5,"days_after":30,"month_days":30,"min_years":1,"contract_min_years":null,
                      "cap_months":24,"cap_amount":null,"wage_basis":"basic","exclude_unpaid":true,"part_year":"prorata","resignation":null}'::jsonb
    WHEN 'india' THEN '{"days_first":15,"first_years":0,"days_after":15,"month_days":26,"min_years":5,"contract_min_years":1,
                      "cap_months":null,"cap_amount":2000000,"wage_basis":"basic","exclude_unpaid":false,"part_year":"over_half","resignation":null}'::jsonb
    WHEN 'saudi' THEN '{"days_first":15,"first_years":5,"days_after":30,"month_days":30,"min_years":0,"contract_min_years":null,
                      "cap_months":null,"cap_amount":null,"wage_basis":"gross","exclude_unpaid":false,"part_year":"prorata",
                      "resignation":[{"under":2,"share":0},{"under":5,"share":0.3333333333},{"under":10,"share":0.6666666667}]}'::jsonb
    WHEN 'qatar' THEN '{"days_first":21,"first_years":0,"days_after":21,"month_days":30,"min_years":1,"contract_min_years":null,
                      "cap_months":null,"cap_amount":null,"wage_basis":"basic","exclude_unpaid":false,"part_year":"prorata","resignation":null}'::jsonb
    ELSE NULL END;
$fn$;

-- The company's figures: the rule's defaults with the company's own changes
-- (known keys only). NULL when the rule is "none".
CREATE OR REPLACE FUNCTION public._gratuity_params(p_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT d || COALESCE((SELECT jsonb_object_agg(k, v) FROM jsonb_each(COALESCE(
                 (SELECT gratuity_params FROM public.hr_settings WHERE company_id = p_company), '{}'::jsonb)) AS o(k, v)
               WHERE k IN (SELECT jsonb_object_keys(d))), '{}'::jsonb)
    FROM (SELECT public._gratuity_default_params(public._gratuity_rule(p_company)) AS d) x
   WHERE d IS NOT NULL;
$fn$;

CREATE OR REPLACE FUNCTION public._gratuity_wage(p jsonb, p_basic numeric, p_housing numeric, p_gross numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT GREATEST(CASE p->>'wage_basis' WHEN 'gross' THEN COALESCE(p_gross, 0)
                                        WHEN 'basic_housing' THEN COALESCE(p_basic, 0) + COALESCE(p_housing, 0)
                                        ELSE COALESCE(p_basic, 0) END, 0);
$fn$;

-- One month's accrual (Doc 3 P1). Same figures as phase179 for uae / india.
CREATE OR REPLACE FUNCTION public._gratuity_accrual(p jsonb, p_basic numeric, p_housing numeric, p_gross numeric,
                                                   p_joining date, p_on date)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT CASE
    WHEN p IS NULL OR p_joining IS NULL OR public._gratuity_wage(p, p_basic, p_housing, p_gross) <= 0
      OR COALESCE((p->>'month_days')::numeric, 0) <= 0 THEN 0
    ELSE ROUND(public._gratuity_wage(p, p_basic, p_housing, p_gross)
               * CASE WHEN COALESCE((p->>'first_years')::numeric, 0) > 0
                       AND (EXTRACT(YEAR FROM AGE(p_on, p_joining)) * 12 + EXTRACT(MONTH FROM AGE(p_on, p_joining)))
                           < (p->>'first_years')::numeric * 12
                      THEN COALESCE((p->>'days_first')::numeric, 0) ELSE COALESCE((p->>'days_after')::numeric, 0) END
               / (p->>'month_days')::numeric / 12.0, 2)
  END::numeric;
$fn$;

-- The gratuity due on a date, optionally for a reason for leaving.
DROP FUNCTION IF EXISTS public.gratuity_entitlement(uuid, date);
DROP FUNCTION IF EXISTS public._gratuity_due(uuid, uuid, date);
CREATE OR REPLACE FUNCTION public._gratuity_due(p_company uuid, p_employee uuid, p_as_of date, p_leaving_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  e public.employees%ROWTYPE; p jsonb; v_rule text; s record;
  v_basic numeric; v_housing numeric; v_gross numeric; v_wage numeric;
  v_days numeric := 0; v_unpaid numeric := 0; v_years numeric; v_counted numeric := 0;
  v_contract boolean; v_min numeric; v_cap numeric; v_amt numeric := 0; v_elig boolean := false;
  v_first numeric; v_share numeric := 1; b jsonb; v_reason text := p_leaving_reason;
  v_accrued numeric; v_settled numeric;
BEGIN
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND company_id = p_company;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_rule := public._gratuity_rule(p_company);
  p := public._gratuity_params(p_company);
  SELECT basic_salary, housing_allowance, transport_allowance, other_allowance INTO s FROM public.employee_salary
   WHERE employee_id = e.id AND effective_from <= p_as_of ORDER BY effective_from DESC LIMIT 1;
  IF FOUND THEN
    v_basic := COALESCE(s.basic_salary, 0); v_housing := COALESCE(s.housing_allowance, 0);
    v_gross := v_basic + v_housing + COALESCE(s.transport_allowance, 0) + COALESCE(s.other_allowance, 0);
  ELSE
    v_basic := COALESCE(e.basic_salary, 0); v_housing := COALESCE(e.housing_allowance, 0);
    v_gross := v_basic + v_housing + COALESCE(e.transport_allowance, 0) + COALESCE(e.other_allowance, 0);
  END IF;
  v_wage := public._gratuity_wage(p, v_basic, v_housing, v_gross);
  IF e.joining_date IS NOT NULL AND p_as_of >= e.joining_date THEN v_days := p_as_of - e.joining_date + 1; END IF;

  IF p IS NOT NULL AND COALESCE((p->>'exclude_unpaid')::boolean, false) AND v_days > 0 THEN
    -- e.g. UAE Decree-Law 33/2021 Art. 51: unpaid leave days are not service.
    SELECT COALESCE(sum(public.leave_count_days(e.id, q.leave_type_id, GREATEST(q.date_from, e.joining_date),
             LEAST(q.date_to, p_as_of), CASE WHEN q.date_from = q.date_to THEN q.half_day ELSE 'none' END)), 0)
      INTO v_unpaid
      FROM public.leave_requests q JOIN public.leave_types t ON t.id = q.leave_type_id
     WHERE q.employee_id = e.id AND q.status = 'approved' AND t.pay_kind = 'unpaid'
       AND q.date_from <= p_as_of AND q.date_to >= e.joining_date;
  END IF;
  v_years := GREATEST(v_days - v_unpaid, 0) / 365.0;

  IF p IS NOT NULL THEN
    v_contract := e.employment_type = 'contract' AND p->>'contract_min_years' IS NOT NULL;
    v_min := COALESCE(CASE WHEN v_contract THEN (p->>'contract_min_years')::numeric ELSE (p->>'min_years')::numeric END, 0);
    v_counted := CASE WHEN p->>'part_year' = 'over_half' AND NOT v_contract
                      THEN floor(v_years) + CASE WHEN v_years - floor(v_years) > 0.5 THEN 1 ELSE 0 END
                      ELSE v_years END;
    v_first := COALESCE((p->>'first_years')::numeric, 0);
    v_cap := LEAST(CASE WHEN p->>'cap_months' IS NOT NULL THEN v_wage * (p->>'cap_months')::numeric END,
                   (p->>'cap_amount')::numeric);
    v_elig := v_years >= v_min;
    IF COALESCE((p->>'month_days')::numeric, 0) > 0 THEN
      v_amt := (LEAST(v_counted, v_first) * COALESCE((p->>'days_first')::numeric, 0)
                + GREATEST(v_counted - v_first, 0) * COALESCE((p->>'days_after')::numeric, 0))
               * v_wage / (p->>'month_days')::numeric;
    END IF;
    IF v_cap IS NOT NULL THEN v_amt := LEAST(v_amt, v_cap); END IF;
    -- A resignation pays the share for the years served (e.g. Saudi Art. 85).
    IF v_reason = 'resignation' AND jsonb_typeof(p->'resignation') = 'array' THEN
      FOR b IN SELECT x FROM jsonb_array_elements(p->'resignation') x ORDER BY (x->>'under')::numeric LOOP
        IF v_years < (b->>'under')::numeric THEN v_share := (b->>'share')::numeric; EXIT; END IF;
      END LOOP;
      v_amt := v_amt * v_share;
    END IF;
  END IF;
  IF NOT v_elig THEN v_amt := 0; END IF;

  -- Set aside by confirmed payroll: the amount each run kept (phase180), or
  -- for runs confirmed before that, the monthly formula they used.
  SELECT COALESCE((SELECT sum(a.amount) FROM public.payroll_gratuity_accruals a
                      JOIN public.payroll_runs r ON r.id = a.run_id
                     WHERE a.employee_id = e.id AND r.status IN ('confirmed', 'paid')), 0)
       + COALESCE((SELECT sum(public._gratuity_month_accrual(v_rule, i.basic_salary, e.joining_date, r.date))
                     FROM public.payroll_run_items i JOIN public.payroll_runs r ON r.id = i.run_id
                    WHERE i.employee_id = e.id AND r.status IN ('confirmed', 'paid')
                      AND NOT EXISTS (SELECT 1 FROM public.payroll_gratuity_accruals a
                                       WHERE a.run_id = r.id AND a.employee_id = e.id)), 0)
    INTO v_accrued;
  -- Taken out of the provision by earlier settlements (net of any release).
  SELECT COALESCE(sum(g.debit - g.credit), 0) INTO v_settled
    FROM public.gl_active g JOIN public.journal_entries j ON j.id = g.journal_entry_id
   WHERE j.company_id = p_company AND j.source_type = 'gratuity_settlement' AND j.source_id = e.id AND g.account_code = '2360';

  RETURN jsonb_build_object('rule', v_rule, 'as_of', p_as_of, 'joining_date', e.joining_date,
    'service_days', v_days, 'unpaid_days', v_unpaid, 'years', round(v_years, 4), 'counted_years', round(v_counted, 4),
    'min_years', v_min, 'eligible', v_elig, 'basic', v_basic, 'wage', v_wage, 'wage_basis', p->>'wage_basis',
    'cap', v_cap, 'leaving_reason', v_reason, 'share', round(v_share, 4), 'amount', round(v_amt, 2),
    'accrued', v_accrued, 'settled', v_settled, 'provision', GREATEST(v_accrued - v_settled, 0), 'params', p);
END; $fn$;

CREATE OR REPLACE FUNCTION public.gratuity_entitlement(p_employee uuid, p_as_of date DEFAULT CURRENT_DATE, p_leaving_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id(); v jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see gratuity.' USING ERRCODE = '42501'; END IF;
  v := public._gratuity_due(v_company, p_employee, COALESCE(p_as_of, CURRENT_DATE), p_leaving_reason);
  IF v IS NULL THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN v;
END; $fn$;

-- A rule's standard figures, for Payroll settings (the company's own changes
-- are in hr_settings.gratuity_params). NULL rule = the company's rule.
CREATE OR REPLACE FUNCTION public.gratuity_rule_defaults(p_rule text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id();
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see gratuity.' USING ERRCODE = '42501'; END IF;
  RETURN public._gratuity_default_params(COALESCE(p_rule, public._gratuity_rule(v_company)));
END; $fn$;

-- ── Payroll confirm: accrual by the company's figures, kept per employee ──
CREATE OR REPLACE FUNCTION public.confirm_payroll_run(p_run_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id    UUID := auth.uid();
  v_run        public.payroll_runs%ROWTYPE;
  v_company_id UUID;
  v_gross      NUMERIC(15,2) := 0;
  v_ded        NUMERIC(15,2) := 0;
  v_loan       NUMERIC(15,2) := 0;
  v_net        NUMERIC(15,2) := 0;
  v_expense    NUMERIC(15,2) := 0;
  v_grat       NUMERIC(15,2) := 0;
  v_grat_params JSONB;  -- phase180
  v_sal_exp_id UUID;  v_sal_pay_id UUID;  v_emp_adv_id UUID;  v_grat_id UUID;
  v_seq        BIGINT;
  v_entry      TEXT;
  v_je_id      UUID;
  v_label      TEXT;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']); -- phase158
  SELECT * INTO v_run FROM public.payroll_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll run not found'; END IF;
  IF v_run.status <> 'draft' THEN RAISE EXCEPTION 'Only draft runs can be confirmed (status: %)', v_run.status; END IF;
  v_company_id := v_run.company_id;

  SELECT
    COALESCE(SUM(basic_salary + housing_allowance + transport_allowance + other_allowance + overtime + bonus), 0),
    COALESCE(SUM(deductions), 0),
    COALESCE(SUM(loan_repayment), 0)
  INTO v_gross, v_ded, v_loan
  FROM public.payroll_run_items WHERE run_id = p_run_id;

  IF v_gross <= 0 THEN RAISE EXCEPTION 'Payroll run has no earnings to post'; END IF;
  v_expense := v_gross - v_ded;
  v_net     := v_expense - v_loan;
  IF v_net < 0 THEN RAISE EXCEPTION 'Net pay is negative — check deductions / loan recoveries'; END IF;

  -- phase168 (decision P5) / phase180: accrual by the company gratuity rule and
  -- its figures (country default when not chosen). One shared function, also
  -- used by the gratuity due. The amount per employee is kept below.
  -- Every employee of the run gets a row (zero included): a run with rows
  -- is one whose provision per employee is known exactly.
  v_grat_params := public._gratuity_params(v_company_id);
  INSERT INTO public.payroll_gratuity_accruals (company_id, run_id, employee_id, amount)
  SELECT v_company_id, p_run_id, i.employee_id,
         SUM(public._gratuity_accrual(v_grat_params, i.basic_salary, i.housing_allowance,
             i.basic_salary + i.housing_allowance + i.transport_allowance + i.other_allowance, e.joining_date, v_run.date))
    FROM public.payroll_run_items i
    JOIN public.employees e ON e.id = i.employee_id
   WHERE i.run_id = p_run_id
   GROUP BY i.employee_id
  ON CONFLICT (run_id, employee_id) DO UPDATE SET amount = EXCLUDED.amount;
  SELECT COALESCE(SUM(amount), 0) INTO v_grat FROM public.payroll_gratuity_accruals WHERE run_id = p_run_id;

  SELECT id INTO v_sal_exp_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '6100';
  SELECT id INTO v_sal_pay_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '2350';
  SELECT id INTO v_emp_adv_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '1450';
  SELECT id INTO v_grat_id    FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '2360';
  IF v_sal_exp_id IS NULL OR v_sal_pay_id IS NULL THEN
    RAISE EXCEPTION 'Payroll accounts (6100 / 2350) missing — run the payroll migration CoA step';
  END IF;
  IF v_grat > 0 AND v_grat_id IS NULL THEN
    RAISE EXCEPTION 'Account 2360 Gratuity Accrual missing — run the payroll migration CoA step';
  END IF;

  INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::TEXT;
  v_label := 'Payroll ' || v_run.run_number || ' — ' ||
             TO_CHAR(MAKE_DATE(v_run.period_year, v_run.period_month, 1), 'FMMonth YYYY');

  INSERT INTO public.journal_entries (
    company_id, entry_number, date, description,
    source_type, source_id, total_debit, total_credit, created_by
  ) VALUES (
    v_company_id, v_entry, v_run.date, v_label,
    'payroll_run', p_run_id, v_expense + v_grat, v_expense + v_grat, v_user_id
  ) RETURNING id INTO v_je_id;

  -- Dr 6100 — salaries (gross − deductions)
  INSERT INTO public.general_ledger
    (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES
    (v_company_id, v_je_id, v_sal_exp_id, '6100', v_run.date, v_expense, 0, v_label, 'payroll_run', p_run_id);

  -- Dr 6100 / Cr 2360 — gratuity accrual
  IF v_grat > 0 THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES
      (v_company_id, v_je_id, v_sal_exp_id, '6100', v_run.date, v_grat, 0, v_label || ' — gratuity accrual (EOSB)', 'payroll_run', p_run_id),
      (v_company_id, v_je_id, v_grat_id,    '2360', v_run.date, 0, v_grat, v_label || ' — gratuity accrual (EOSB)', 'payroll_run', p_run_id);
  END IF;

  -- Cr 1450 — loan recoveries
  IF v_loan > 0 THEN
    IF v_emp_adv_id IS NULL THEN RAISE EXCEPTION 'Account 1450 Employee Advances missing'; END IF;
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES
      (v_company_id, v_je_id, v_emp_adv_id, '1450', v_run.date, 0, v_loan, v_label || ' — loan recovery', 'payroll_run', p_run_id);
  END IF;

  -- Cr 2350 — net pay
  INSERT INTO public.general_ledger
    (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES
    (v_company_id, v_je_id, v_sal_pay_id, '2350', v_run.date, 0, v_net, v_label, 'payroll_run', p_run_id);

  UPDATE public.payroll_runs SET
    status = 'confirmed', journal_entry_id = v_je_id,
    total_gross = v_gross, total_deductions = v_ded,
    total_loan_repayment = v_loan, total_net = v_net,
    total_gratuity = v_grat,
    updated_at = NOW()
  WHERE id = p_run_id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company_id, v_user_id, 'confirm', 'payroll_run', p_run_id,
      jsonb_build_object('run_number', v_run.run_number, 'je', v_entry,
                         'gross', v_gross, 'net', v_net, 'gratuity', v_grat, 'phase', 'payroll-p2'));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('run_id', p_run_id, 'je_id', v_je_id, 'entry_number', v_entry,
                            'total_gross', v_gross, 'total_net', v_net, 'total_gratuity', v_grat);
END;
$function$;

-- ── Provision per employee for runs confirmed before phase180 ────────────
-- Filled once. Each run's gratuity as actually posted (total_gratuity) is
-- split across its employees in proportion to the monthly formula (or to
-- basic salary when the formula gives nothing), so the amounts always add
-- up to what the books hold. Only this new table is written.
WITH f AS (
  SELECT r.company_id, r.id AS run_id, COALESCE(r.total_gratuity, 0) AS posted, i.employee_id,
         SUM(public._gratuity_month_accrual(public._gratuity_rule(r.company_id), i.basic_salary, e.joining_date, r.date)) AS w1,
         SUM(GREATEST(i.basic_salary, 0)) AS w2
    FROM public.payroll_runs r
    JOIN public.payroll_run_items i ON i.run_id = r.id
    JOIN public.employees e ON e.id = i.employee_id
   WHERE r.status IN ('confirmed', 'paid')
     AND NOT EXISTS (SELECT 1 FROM public.payroll_gratuity_accruals a WHERE a.run_id = r.id)
   GROUP BY r.company_id, r.id, r.total_gratuity, i.employee_id
), w AS (
  SELECT f.*, CASE WHEN SUM(w1) OVER (PARTITION BY run_id) > 0 THEN w1 ELSE w2 END AS wt FROM f
), s AS (
  SELECT w.*, SUM(wt) OVER (PARTITION BY run_id) AS wsum,
         ROW_NUMBER() OVER (PARTITION BY run_id ORDER BY wt DESC, employee_id) AS rn FROM w
), a AS (
  SELECT s.*, CASE WHEN posted = 0 OR wsum = 0 THEN 0 ELSE TRUNC(posted * wt / wsum, 2) END AS share FROM s
)
INSERT INTO public.payroll_gratuity_accruals (company_id, run_id, employee_id, amount)
SELECT company_id, run_id, employee_id,
       -- shares are cut down to cents; the remainder (never negative) goes to the
       -- largest line, so the run adds up exactly
       share + CASE WHEN rn = 1 THEN posted - SUM(share) OVER (PARTITION BY run_id) ELSE 0 END
  FROM a
 WHERE posted = 0 OR wsum > 0
ON CONFLICT (run_id, employee_id) DO NOTHING;

-- ── Final settlement: reason for leaving + release choice (Doc 3 P4) ──────
DROP FUNCTION IF EXISTS public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text);
CREATE OR REPLACE FUNCTION public.settle_gratuity(p_employee_id uuid, p_amount numeric, p_bank_account_id uuid,
  p_date date DEFAULT NULL::date, p_deactivate boolean DEFAULT true, p_loan_ack boolean DEFAULT false,
  p_reason text DEFAULT NULL::text, p_leaving_reason text DEFAULT NULL::text, p_release boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id    UUID := auth.uid();
  v_company_id UUID;
  v_emp        public.employees%ROWTYPE;
  v_date       DATE := COALESCE(p_date, CURRENT_DATE);
  v_grat_id    UUID;  v_bank_coa UUID;  v_bank_code TEXT;  v_exp_id UUID;
  v_seq        BIGINT; v_entry TEXT; v_je_id UUID; v_label TEXT;
  v_owed       NUMERIC := 0;
  v_due        JSONB;    -- phase179
  v_reason     TEXT := NULLIF(btrim(p_reason), '');
  v_leaving    TEXT := NULLIF(btrim(p_leaving_reason), '');   -- phase180
  v_diff       NUMERIC := 0;   -- phase180: provision − amount paid, released when asked
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']); -- phase158
  SELECT company_id INTO v_company_id FROM public.profiles WHERE id = v_user_id;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'settle_gratuity: no company for user'; END IF;
  IF p_amount <= 0 THEN RAISE EXCEPTION 'Settlement amount must be positive'; END IF;
  IF v_leaving IS NOT NULL AND v_leaving <> ALL (ARRAY['resignation', 'termination', 'contract_end', 'retirement', 'death', 'other']) THEN
    RAISE EXCEPTION 'Unknown reason for leaving: %', v_leaving USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND company_id = v_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found'; END IF;

  -- phase171 (LOAN-01): an outstanding loan must be acknowledged, never silently left behind.
  v_owed := public.employee_loan_balance(p_employee_id);
  IF v_owed > 0 AND NOT COALESCE(p_loan_ack, false) THEN
    RAISE EXCEPTION 'This employee still owes % on loans or advances. Confirm that you have dealt with it before settling.',
      trim(to_char(v_owed, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;

  -- phase179 (QC-3/QC-4): the amount owed comes from the company rule on the
  -- settlement date (phase180: and the reason for leaving). Paying a different
  -- amount, or settling twice, needs a reason. Nothing else is blocked.
  v_due := public._gratuity_due(v_company_id, p_employee_id, v_date, v_leaving);
  IF COALESCE((v_due->>'settled')::numeric, 0) > 0 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Gratuity of % was already settled for this employee. To pay more, give a reason.',
      trim(to_char((v_due->>'settled')::numeric, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;
  IF abs(p_amount - COALESCE((v_due->>'amount')::numeric, 0)) > 0.005 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'The gratuity due on % is %. To pay a different amount, give a reason.',
      to_char(v_date, 'YYYY-MM-DD'), trim(to_char(COALESCE((v_due->>'amount')::numeric, 0), 'FM999999999990.00'))
      USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_grat_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '2360';
  IF v_grat_id IS NULL THEN RAISE EXCEPTION 'Account 2360 Gratuity Accrual missing'; END IF;
  SELECT ba.coa_account_id, a.code INTO v_bank_coa, v_bank_code
  FROM public.bank_accounts ba JOIN public.chart_of_accounts a ON a.id = ba.coa_account_id
  WHERE ba.id = p_bank_account_id AND ba.company_id = v_company_id;
  IF v_bank_coa IS NULL THEN RAISE EXCEPTION 'Bank account not found'; END IF;

  -- phase180 (Doc 3 P4): release the difference between the employee's
  -- provision and the amount paid, so the provision ends at zero.
  IF COALESCE(p_release, false) THEN
    v_diff := round(COALESCE((v_due->>'provision')::numeric, 0) - p_amount, 2);
    IF v_diff <> 0 THEN
      SELECT id INTO v_exp_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '6100';
      IF v_exp_id IS NULL THEN RAISE EXCEPTION 'Account 6100 Salaries missing'; END IF;
    END IF;
  END IF;

  INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::TEXT;
  v_label := 'Gratuity settlement — ' || v_emp.name;

  INSERT INTO public.journal_entries (
    company_id, entry_number, date, description, source_type, source_id,
    total_debit, total_credit, created_by
  ) VALUES (
    v_company_id, v_entry, v_date, v_label, 'gratuity_settlement', p_employee_id,
    p_amount + abs(v_diff), p_amount + abs(v_diff), v_user_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO public.general_ledger
    (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES
    (v_company_id, v_je_id, v_grat_id, '2360', v_date, p_amount, 0, v_label, 'gratuity_settlement', p_employee_id),
    (v_company_id, v_je_id, v_bank_coa, v_bank_code, v_date, 0, p_amount, v_label, 'gratuity_settlement', p_employee_id);

  IF v_diff > 0 THEN
    -- Paid less than set aside: Dr 2360 / Cr 6100.
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES
      (v_company_id, v_je_id, v_grat_id, '2360', v_date, v_diff, 0, v_label || ' — unused provision released', 'gratuity_settlement', p_employee_id),
      (v_company_id, v_je_id, v_exp_id, '6100', v_date, 0, v_diff, v_label || ' — unused provision released', 'gratuity_settlement', p_employee_id);
  ELSIF v_diff < 0 THEN
    -- Paid more than set aside: Dr 6100 / Cr 2360.
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES
      (v_company_id, v_je_id, v_exp_id, '6100', v_date, -v_diff, 0, v_label || ' — paid above provision', 'gratuity_settlement', p_employee_id),
      (v_company_id, v_je_id, v_grat_id, '2360', v_date, 0, -v_diff, v_label || ' — paid above provision', 'gratuity_settlement', p_employee_id);
  END IF;

  IF p_deactivate OR v_leaving IS NOT NULL THEN
    UPDATE public.employees
       SET is_active = CASE WHEN p_deactivate THEN false ELSE is_active END,
           leaving_reason = COALESCE(v_leaving, leaving_reason), updated_at = NOW()
     WHERE id = p_employee_id;
  END IF;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company_id, v_user_id, 'gratuity_settlement', 'employee', p_employee_id,
      jsonb_build_object('name', v_emp.name, 'amount', p_amount, 'je', v_entry, 'deactivated', p_deactivate,
                         'loan_outstanding', v_owed, 'due', v_due->'amount', 'reason', v_reason,
                         'leaving_reason', v_leaving, 'provision', v_due->'provision',
                         'released', CASE WHEN COALESCE(p_release, false) THEN v_diff END));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('je_id', v_je_id, 'entry_number', v_entry, 'amount', p_amount, 'loan_outstanding', v_owed,
                            'released', v_diff);
END;
$function$;
ALTER FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean) OWNER TO ledger_writer;
REVOKE ALL ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean) TO authenticated, service_role;

-- ── Grants ────────────────────────────────────────────────────────────────
DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public._gratuity_rule(uuid)', 'public._gratuity_default_params(text)', 'public._gratuity_params(uuid)',
                           'public._gratuity_wage(jsonb, numeric, numeric, numeric)',
                           'public._gratuity_accrual(jsonb, numeric, numeric, numeric, date, date)',
                           'public._gratuity_due(uuid, uuid, date, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ledger_writer, service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.gratuity_entitlement(uuid, date, text)', 'public.gratuity_rule_defaults(text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $g$;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check (all true).
SELECT (SELECT pronargs FROM pg_proc WHERE proname = 'settle_gratuity') = 9 AS settle_args,
       (SELECT count(*) FROM pg_proc WHERE proname = 'settle_gratuity') = 1 AS settle_single,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'settle_gratuity') = 'ledger_writer' AS settle_owner,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'confirm_payroll_run') = 'ledger_writer' AS confirm_owner,
       (SELECT prosrc ~ 'payroll_gratuity_accruals' FROM pg_proc WHERE proname = 'confirm_payroll_run') AS confirm_patched,
       NOT has_function_privilege('anon', 'public.gratuity_entitlement(uuid, date, text)', 'execute') AS anon_blocked,
       NOT has_function_privilege('authenticated', 'public._gratuity_due(uuid, uuid, date, text)', 'execute') AS helper_private,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.payroll_gratuity_accruals'::regclass) AS accruals_rls,
       NOT has_table_privilege('authenticated', 'public.payroll_gratuity_accruals', 'insert') AS accruals_read_only,
       NOT has_schema_privilege('ledger_writer', 'public', 'create') AS lw_no_create,
       -- every confirmed run's kept amounts add up to the gratuity it posted
       NOT EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.status IN ('confirmed', 'paid')
                      AND COALESCE(r.total_gratuity, 0) <> COALESCE((SELECT sum(amount) FROM public.payroll_gratuity_accruals a WHERE a.run_id = r.id), 0))
         AS runs_match;
