-- ════════════════════════════════════════════════════════════════════════════
-- phase182 — Social insurance / pension contributions in payroll (C1)
-- ════════════════════════════════════════════════════════════════════════════
-- Decided by Rashid 2026-12-09 (Doc 3 P6 / P7):
--   * one liability 2370 "Social Insurance Payable" for every fund
--   * employer share is a cost on a new 6110 "Employer Social Insurance"
--   * the fund is paid with a "Pay social insurance" action:
--       Dr 2370 / Cr bank, source_type social_insurance_payment (voidable)
--   * schemes for all 7 countries install switched off, marked "check before
--     use", rates editable per company.
--
-- Payroll confirm (P1) gains, when contributions exist:
--   Dr 6110 Employer Social Insurance   [employer share]
--       Cr 2370 Social Insurance Payable  [employee share + employer share]
--   and the employee share comes off net pay (Cr 2350 is smaller by it).
--
-- One calculation (_si_item_contributions) used by the builder and again at
-- confirm, so a draft edit can never post a stale figure. Runs and companies
-- without schemes post exactly as before.
--
-- Additive + idempotent. Functions rebuilt from the live definitions
-- (pg_get_functiondef, local staging = prod for these bodies).
-- Undo: additive objects need nothing; the three replaced functions
-- (build_payroll_run, confirm_payroll_run, void_payroll_run) go back by
-- redeploying their phase179/phase180 bodies from pg_get_functiondef.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT CREATE ON SCHEMA public TO ledger_writer;   -- for ALTER OWNER; revoked below

-- ── 1. Accounts ────────────────────────────────────────────────────────────
INSERT INTO public.chart_of_accounts (company_id, code, name, name_ar, type, sub_type, is_system, is_active)
SELECT c.id, v.code, v.name, v.name_ar, v.type, v.sub_type, true, true
  FROM public.companies c
 CROSS JOIN (VALUES
   ('2370', 'Social Insurance Payable',   'التأمينات الاجتماعية المستحقة', 'liability', 'current'),
   ('6110', 'Employer Social Insurance',  'حصة صاحب العمل في التأمينات',  'expense',   'indirect')
 ) AS v(code, name, name_ar, type, sub_type)
 WHERE NOT EXISTS (SELECT 1 FROM public.chart_of_accounts a WHERE a.company_id = c.id AND a.code = v.code);

-- ── 2. Source type ─────────────────────────────────────────────────────────
-- Rebuilt from the live constraint, plus social_insurance_payment.
ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type = ANY (ARRAY[
  'sales_invoice', 'pos_cash_sale', 'pos_card_sale', 'inventory_cogs', 'customer_receipt', 'customer_advance',
  'advance_application', 'advance_refund', 'sales_credit_note', 'sales_return', 'vendor_bill', 'goods_receipt',
  'vendor_payment', 'vendor_advance', 'vendor_debit_note', 'stock_transfer', 'stock_repack', 'inventory_adjustment',
  'opening_balance', 'opening_gl', 'opening_bank', 'bank_transfer', 'direct_receipt', 'expense', 'pdc_creation',
  'pdc_bank_post', 'pdc_clear', 'pdc_bounce', 'manual', 'year_end_close', 'customer_refund', 'vendor_refund',
  'customer_credit_refund', 'vendor_credit_refund', 'depreciation', 'depreciation_reversal', 'asset_disposal',
  'amortization', 'amortization_reversal', 'tds_deduction', 'tds_reversal', 'sales_return_writeoff',
  'sales_return_fee', 'credit_note_writeoff', 'credit_note_fee', 'payroll_run', 'gratuity_settlement',
  'leave_salary', 'employee_loan',
  'social_insurance_payment'   -- phase182
]::text[]));

-- ── 3. Tables ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.social_schemes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  code               text NOT NULL CHECK (code ~ '^[a-z0-9_]{2,30}$'),
  name               text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  name_ar            text,
  country_code       text,
  employee_pct       numeric(6,3) NOT NULL DEFAULT 0 CHECK (employee_pct BETWEEN 0 AND 100),
  employer_pct       numeric(6,3) NOT NULL DEFAULT 0 CHECK (employer_pct BETWEEN 0 AND 100),
  employer_pct_after numeric(6,3) CHECK (employer_pct_after IS NULL OR employer_pct_after BETWEEN 0 AND 100),
  after_years        numeric(5,2) CHECK (after_years IS NULL OR after_years > 0),
  wage_base          text NOT NULL DEFAULT 'gross' CHECK (wage_base IN ('basic', 'basic_housing', 'gross')),
  wage_cap           numeric(15,2) CHECK (wage_cap IS NULL OR wage_cap > 0),   -- contributions stop above this monthly wage
  max_wage           numeric(15,2) CHECK (max_wage IS NULL OR max_wage > 0),   -- not covered above this monthly wage (India ESI)
  is_active          boolean NOT NULL DEFAULT false,
  needs_verification boolean NOT NULL DEFAULT true,
  source_note        text CHECK (source_note IS NULL OR length(source_note) <= 600),
  sort_order         int NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);

-- Which schemes an employee belongs to (codes of social_schemes).
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS social_schemes text[] NOT NULL DEFAULT '{}';

-- Per run line: the employee and employer shares (sum of the rows below).
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS social_employee numeric(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS social_employer numeric(15,2) NOT NULL DEFAULT 0;
ALTER TABLE public.payroll_runs
  ADD COLUMN IF NOT EXISTS total_social_employee numeric(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_social_employer numeric(15,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.payroll_social_contributions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  run_id          uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  run_item_id     uuid NOT NULL REFERENCES public.payroll_run_items(id) ON DELETE CASCADE,
  employee_id     uuid NOT NULL REFERENCES public.employees(id),
  scheme_code     text NOT NULL,
  scheme_name     text NOT NULL,
  wage            numeric(15,2) NOT NULL,
  employee_pct    numeric(6,3) NOT NULL,
  employer_pct    numeric(6,3) NOT NULL,
  employee_amount numeric(15,2) NOT NULL CHECK (employee_amount >= 0),
  employer_amount numeric(15,2) NOT NULL CHECK (employer_amount >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_item_id, scheme_code)
);
CREATE INDEX IF NOT EXISTS payroll_social_contributions_run_idx ON public.payroll_social_contributions (run_id);
CREATE INDEX IF NOT EXISTS payroll_social_contributions_company_idx ON public.payroll_social_contributions (company_id, scheme_code);
CREATE INDEX IF NOT EXISTS payroll_social_contributions_employee_idx ON public.payroll_social_contributions (employee_id);

CREATE TABLE IF NOT EXISTS public.social_insurance_payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number           text NOT NULL,
  scheme_code      text NOT NULL,
  date             date NOT NULL,
  amount           numeric(15,2) NOT NULL CHECK (amount > 0),
  bank_account_id  uuid NOT NULL REFERENCES public.bank_accounts(id),
  reference        text CHECK (reference IS NULL OR length(reference) <= 120),
  status           text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'void')),
  journal_entry_id uuid REFERENCES public.journal_entries(id),
  void_reason      text,
  created_by       uuid DEFAULT auth.uid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS social_insurance_payments_company_idx ON public.social_insurance_payments (company_id, scheme_code);
CREATE INDEX IF NOT EXISTS social_insurance_payments_bank_idx ON public.social_insurance_payments (bank_account_id);
CREATE INDEX IF NOT EXISTS social_insurance_payments_je_idx ON public.social_insurance_payments (journal_entry_id);

-- RLS: payroll users read; schemes editable by payroll.write; contributions and
-- payments written only by the functions below.
DO $rls$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['social_schemes', 'payroll_social_contributions', 'social_insurance_payments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS hr_read ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS hr_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS hr_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS hr_delete ON public.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON public.%I FOR ALL USING (company_id = public.current_user_company_id()) WITH CHECK (company_id = public.current_user_company_id())', t);
    EXECUTE format('CREATE POLICY hr_read ON public.%I AS RESTRICTIVE FOR SELECT USING (public.has_perm(''payroll.read''))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    IF t = 'social_schemes' THEN
      EXECUTE format('CREATE POLICY hr_insert ON public.%I AS RESTRICTIVE FOR INSERT WITH CHECK (public.has_perm(''payroll.write''))', t);
      EXECUTE format('CREATE POLICY hr_update ON public.%I AS RESTRICTIVE FOR UPDATE USING (public.has_perm(''payroll.write'')) WITH CHECK (public.has_perm(''payroll.write''))', t);
      EXECUTE format('CREATE POLICY hr_delete ON public.%I AS RESTRICTIVE FOR DELETE USING (public.has_perm(''payroll.write''))', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    ELSE
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    END IF;
  END LOOP;
END
$rls$;

-- ── 4. The one calculation ─────────────────────────────────────────────────
-- Works out one run line's contributions from its own figures and the
-- employee's schemes, replaces its rows, and sets the line's two totals.
-- Wage bases: basic; basic + housing; gross = basic + all fixed allowances
-- (overtime and bonus are not in the base). A part month uses the line's
-- part-month figures. max_wage = not covered above it; wage_cap = the base
-- stops there. employer_pct_after applies from after_years of service.
CREATE OR REPLACE FUNCTION public._si_item_contributions(p_item uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  i public.payroll_run_items%ROWTYPE; r public.payroll_runs%ROWTYPE; e public.employees%ROWTYPE;
  s public.social_schemes%ROWTYPE; v_fixed numeric; v_wage numeric; v_er numeric; v_ee_amt numeric; v_er_amt numeric;
BEGIN
  SELECT * INTO i FROM public.payroll_run_items WHERE id = p_item;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = i.run_id;
  SELECT * INTO e FROM public.employees WHERE id = i.employee_id;
  DELETE FROM public.payroll_social_contributions WHERE run_item_id = p_item;
  v_fixed := i.basic_salary + i.housing_allowance + i.transport_allowance + i.other_allowance;
  FOR s IN SELECT * FROM public.social_schemes
            WHERE company_id = i.company_id AND is_active AND code = ANY (COALESCE(e.social_schemes, '{}'))
            ORDER BY sort_order, code LOOP
    IF s.max_wage IS NOT NULL AND v_fixed > s.max_wage THEN CONTINUE; END IF;
    v_wage := CASE s.wage_base WHEN 'basic' THEN i.basic_salary
                               WHEN 'basic_housing' THEN i.basic_salary + i.housing_allowance
                               ELSE v_fixed END;
    IF s.wage_cap IS NOT NULL THEN v_wage := LEAST(v_wage, s.wage_cap); END IF;
    v_er := CASE WHEN s.employer_pct_after IS NOT NULL AND s.after_years IS NOT NULL AND e.joining_date IS NOT NULL
                  AND e.joining_date <= (r.date - make_interval(months => round(s.after_years * 12)::int))::date
                 THEN s.employer_pct_after ELSE s.employer_pct END;
    v_ee_amt := round(v_wage * s.employee_pct / 100, 2);
    v_er_amt := round(v_wage * v_er / 100, 2);
    IF v_ee_amt = 0 AND v_er_amt = 0 THEN CONTINUE; END IF;
    INSERT INTO public.payroll_social_contributions
      (company_id, run_id, run_item_id, employee_id, scheme_code, scheme_name, wage, employee_pct, employer_pct, employee_amount, employer_amount)
    VALUES (i.company_id, i.run_id, i.id, i.employee_id, s.code, s.name, round(v_wage, 2), s.employee_pct, v_er, v_ee_amt, v_er_amt);
  END LOOP;
  UPDATE public.payroll_run_items x SET
    social_employee = COALESCE((SELECT sum(employee_amount) FROM public.payroll_social_contributions WHERE run_item_id = p_item), 0),
    social_employer = COALESCE((SELECT sum(employer_amount) FROM public.payroll_social_contributions WHERE run_item_id = p_item), 0)
   WHERE x.id = p_item;
END; $fn$;
REVOKE ALL ON FUNCTION public._si_item_contributions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._si_item_contributions(uuid) TO service_role;

-- ── 5. Payroll functions (live bodies + phase182) ─────────────────────────
CREATE OR REPLACE FUNCTION public.build_payroll_run(p_run_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public._leave_guard();
  r public.payroll_runs%ROWTYPE;
  ps date; pe date; v_basis text; v_base text;
  v_keep jsonb; e record; s record; nxt date; a date; b date; v_start date; v_end date; v_off date;
  frac numeric; v_total_frac numeric; v_total_days numeric; v_basic numeric; v_house numeric; v_trans numeric; v_other numeric;
  v_comp jsonb; c jsonb; sc public.salary_components%ROWTYPE; amt numeric; k text;
  cur public.employee_salary%ROWTYPE; v_daily numeric; v_days_base numeric;
  lr record; lp public.leave_policies%ROWTYPE; v_unpaid numeric; v_partial numeric; v_partial_days numeric;
  d date; w numeric; cum numeric; band jsonb; lim numeric; pct numeric; ly date;
  v_ded_comp numeric; v_earn_comp numeric; v_item uuid; n int := 0; v_detail jsonb;
  v_ls_days numeric; v_ls_amt numeric;   -- phase179 (QC-1)
BEGIN
  IF NOT public.has_perm('payroll.write') THEN RAISE EXCEPTION 'Only payroll users can build a payroll run.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll run not found.' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'draft' THEN RAISE EXCEPTION 'Only a draft run can be recalculated (this one is %).', r.status; END IF;
  ps := make_date(r.period_year, r.period_month, 1);
  pe := (ps + interval '1 month')::date - 1;
  SELECT COALESCE(pay_day_basis, 'thirty'), COALESCE(unpaid_base, 'gross') INTO v_basis, v_base
    FROM public.hr_settings WHERE company_id = v_company;
  v_basis := COALESCE(v_basis, 'thirty'); v_base := COALESCE(v_base, 'gross');

  -- Keep what HR typed: overtime, bonus, loan repayment, notes.
  SELECT COALESCE(jsonb_object_agg(employee_id, jsonb_build_object('overtime', overtime, 'bonus', bonus,
                                    'loan', loan_repayment, 'notes', notes)), '{}'::jsonb)
    INTO v_keep FROM public.payroll_run_items WHERE run_id = r.id;
  DELETE FROM public.payroll_run_items WHERE run_id = r.id;

  FOR e IN SELECT * FROM public.employees
            WHERE company_id = v_company AND include_in_payroll IS NOT FALSE
              AND (joining_date IS NULL OR joining_date <= pe)
            ORDER BY code NULLS LAST, name LOOP
    -- Last paid day for someone deactivated: the day they were deactivated.
    v_off := NULL;
    IF NOT e.is_active THEN
      SELECT max(created_at)::date INTO v_off FROM public.employee_events
       WHERE employee_id = e.id AND event_type = 'status' AND new_value = 'false'::jsonb;
      IF v_off IS NULL OR v_off < ps THEN CONTINUE; END IF;
    END IF;
    v_start := GREATEST(ps, COALESCE(e.joining_date, ps));
    v_end := LEAST(pe, COALESCE(v_off, pe));
    IF v_start > v_end THEN CONTINUE; END IF;

    -- Share of the month paid, worked out once for the whole paid stretch, then
    -- split between salary rows by their days (so a raise on the 11th of a
    -- 31-day month still adds up to one month under the ÷30 rule).
    v_total_frac := public._pay_fraction(v_company, e.branch_id, v_basis, ps, pe, v_start, v_end);
    v_total_days := CASE WHEN v_basis = 'working' THEN public._pay_working_days(v_company, e.branch_id, v_start, v_end)
                         ELSE (v_end - v_start + 1) END;
    -- Salary segments: each history row covers its days of the month.
    v_basic := 0; v_house := 0; v_trans := 0; v_other := 0; v_comp := '{}'::jsonb;
    FOR s IN SELECT * FROM public.employee_salary
              WHERE employee_id = e.id AND effective_from <= v_end
              ORDER BY effective_from LOOP
      SELECT min(effective_from) - 1 INTO nxt FROM public.employee_salary
       WHERE employee_id = e.id AND effective_from > s.effective_from;
      a := GREATEST(v_start, s.effective_from);
      b := LEAST(v_end, COALESCE(nxt, v_end));
      IF a > b THEN CONTINUE; END IF;
      frac := CASE WHEN v_total_days = 0 THEN 0
                   ELSE v_total_frac * (CASE WHEN v_basis = 'working' THEN public._pay_working_days(v_company, e.branch_id, a, b)
                                             ELSE (b - a + 1) END) / v_total_days END;
      v_basic := v_basic + s.basic_salary * frac;
      v_house := v_house + s.housing_allowance * frac;
      v_trans := v_trans + s.transport_allowance * frac;
      v_other := v_other + s.other_allowance * frac;
      FOR c IN SELECT value FROM jsonb_array_elements(s.components) LOOP
        SELECT * INTO sc FROM public.salary_components WHERE id = (c->>'component_id')::uuid AND company_id = v_company AND is_active;
        IF sc.id IS NULL THEN CONTINUE; END IF;
        amt := CASE sc.calc WHEN 'percent_basic' THEN s.basic_salary * (c->>'amount')::numeric / 100 ELSE (c->>'amount')::numeric END;
        amt := amt * CASE WHEN sc.prorate THEN frac ELSE 1 END;
        k := sc.id::text;
        v_comp := jsonb_set(v_comp, ARRAY[k], to_jsonb(COALESCE((v_comp->>k)::numeric, 0) + amt));
        sc := NULL;
      END LOOP;
    END LOOP;

    -- Daily rate for unpaid days: salary in force at the end of the period.
    -- phase179: one shared function (also used to price leave salary).
    v_daily := public._payroll_daily_rate(v_company, e.id, v_end);

    -- Approved leave inside the paid days.
    v_unpaid := 0; v_partial := 0; v_partial_days := 0; v_detail := '[]'::jsonb;
    FOR lr IN SELECT q.*, t.pay_kind, t.name AS type_name FROM public.leave_requests q JOIN public.leave_types t ON t.id = q.leave_type_id
               WHERE q.employee_id = e.id AND q.status = 'approved' AND t.pay_kind IN ('unpaid', 'partly_paid')
                 AND q.date_from <= v_end AND q.date_to >= v_start
               ORDER BY q.date_from LOOP
      IF lr.pay_kind = 'unpaid' THEN
        w := public.leave_count_days(e.id, lr.leave_type_id, GREATEST(lr.date_from, v_start), LEAST(lr.date_to, v_end),
                                     CASE WHEN lr.date_from = lr.date_to THEN lr.half_day ELSE 'none' END);
        v_unpaid := v_unpaid + w;
        v_detail := v_detail || jsonb_build_object('type', lr.type_name, 'request_id', lr.id, 'days', w, 'pay_pct', 0);
      ELSE
        -- Partly paid: walk the leave year so the bands count days already taken.
        lp := public._leave_policy(e.id, lr.leave_type_id);
        IF lp.pay_bands IS NULL THEN CONTINUE; END IF;
        ly := public._leave_year_start(v_company, GREATEST(lr.date_from, v_start));
        cum := 0;
        FOR d IN SELECT generate_series(ly, LEAST(lr.date_to, v_end), interval '1 day')::date LOOP
          -- Days of earlier approved requests of this type count toward the bands too.
          SELECT COALESCE(sum(CASE WHEN q2.half_day <> 'none' THEN 0.5 ELSE 1 END), 0) INTO w
            FROM public.leave_requests q2
           WHERE q2.employee_id = e.id AND q2.leave_type_id = lr.leave_type_id AND q2.status = 'approved'
             AND d BETWEEN q2.date_from AND q2.date_to;
          IF w = 0 THEN CONTINUE; END IF;
          IF public.leave_count_days(e.id, lr.leave_type_id, d, d, 'none') = 0 THEN CONTINUE; END IF;
          w := LEAST(w, 1);
          cum := cum + w;
          IF d < GREATEST(lr.date_from, v_start) THEN CONTINUE; END IF;
          -- Band of this day: first band whose running limit covers cum; beyond all bands, unpaid.
          pct := 0; lim := 0;
          FOR band IN SELECT value FROM jsonb_array_elements(lp.pay_bands) LOOP
            lim := lim + (band->>'days')::numeric;
            IF cum <= lim THEN pct := (band->>'pay_pct')::numeric; EXIT; END IF;
          END LOOP;
          IF pct < 100 THEN
            v_partial := v_partial + w * (1 - pct / 100);
            v_partial_days := v_partial_days + w;
          END IF;
        END LOOP;
        v_detail := v_detail || jsonb_build_object('type', lr.type_name, 'request_id', lr.id, 'banded', true);
      END IF;
    END LOOP;

    -- phase179 (QC-1): leave salary already paid in advance for leave inside
    -- these days is taken off this month, so the same days are not paid twice.
    SELECT x.days, x.amount INTO v_ls_days, v_ls_amt FROM public._leave_salary_advance_in(e.id, v_start, v_end) x;

    -- Components: earnings into other allowance, deductions into deductions.
    v_earn_comp := 0; v_ded_comp := 0;
    FOR k IN SELECT jsonb_object_keys(v_comp) LOOP
      SELECT * INTO sc FROM public.salary_components WHERE id = k::uuid;
      IF sc.kind = 'earning' THEN v_earn_comp := v_earn_comp + round((v_comp->>k)::numeric, 2);
      ELSE v_ded_comp := v_ded_comp + round((v_comp->>k)::numeric, 2); END IF;
    END LOOP;

    INSERT INTO public.payroll_run_items (company_id, run_id, employee_id, basic_salary, housing_allowance, transport_allowance,
                                          other_allowance, overtime, bonus, deductions, loan_repayment, notes, branch_id, calc)
    VALUES (v_company, r.id, e.id, round(v_basic, 2), round(v_house, 2), round(v_trans, 2), round(v_other, 2) + v_earn_comp,
            COALESCE((v_keep->e.id::text->>'overtime')::numeric, 0), COALESCE((v_keep->e.id::text->>'bonus')::numeric, 0),
            round(v_unpaid * v_daily, 2) + round(v_partial * v_daily, 2) + v_ded_comp + v_ls_amt,
            COALESCE((v_keep->e.id::text->>'loan')::numeric, public._loan_due(e.id, pe)), v_keep->e.id::text->>'notes', e.branch_id,
            jsonb_build_object('basis', v_basis, 'unpaid_base', v_base, 'paid_from', v_start, 'paid_to', v_end,
                               'full_month', v_start = ps AND v_end = pe, 'daily_rate', round(v_daily, 4),
                               'unpaid_days', v_unpaid, 'unpaid_amount', round(v_unpaid * v_daily, 2),
                               'partly_paid_days', v_partial_days, 'partly_paid_amount', round(v_partial * v_daily, 2),
                               'leave', v_detail, 'component_earnings', v_earn_comp, 'component_deductions', v_ded_comp,
                               'leave_salary_days', v_ls_days, 'leave_salary_amount', v_ls_amt))
    RETURNING id INTO v_item;
    FOR k IN SELECT jsonb_object_keys(v_comp) LOOP
      SELECT * INTO sc FROM public.salary_components WHERE id = k::uuid;
      INSERT INTO public.payroll_line_components (company_id, run_item_id, component_id, code, name, kind, amount)
      VALUES (v_company, v_item, sc.id, sc.code, sc.name, sc.kind, round((v_comp->>k)::numeric, 2));
    END LOOP;
    -- phase182: social insurance shares of this line (the one calculation).
    PERFORM public._si_item_contributions(v_item);
    n := n + 1;
  END LOOP;
  UPDATE public.payroll_runs SET updated_at = now() WHERE id = r.id;
  RETURN jsonb_build_object('run_id', r.id, 'employees', n, 'basis', v_basis, 'unpaid_base', v_base);
END; $function$;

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
  v_si_ee      NUMERIC(15,2) := 0;  -- phase182: employee share (off net pay)
  v_si_er      NUMERIC(15,2) := 0;  -- phase182: employer share (cost 6110)
  v_si_id      UUID;  v_si_cost_id UUID;  v_it UUID;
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

  -- phase182: social insurance worked out again from the final line figures
  -- (the same calculation the builder used), so a draft edit never posts a
  -- stale amount.
  FOR v_it IN SELECT id FROM public.payroll_run_items WHERE run_id = p_run_id LOOP
    PERFORM public._si_item_contributions(v_it);
  END LOOP;
  SELECT COALESCE(SUM(employee_amount), 0), COALESCE(SUM(employer_amount), 0) INTO v_si_ee, v_si_er
    FROM public.payroll_social_contributions WHERE run_id = p_run_id;

  v_expense := v_gross - v_ded;
  v_net     := v_expense - v_loan - v_si_ee;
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
  IF v_si_ee + v_si_er > 0 THEN
    SELECT id INTO v_si_id      FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '2370';
    SELECT id INTO v_si_cost_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '6110';
    IF v_si_id IS NULL OR v_si_cost_id IS NULL THEN
      RAISE EXCEPTION 'Accounts 2370 Social Insurance Payable / 6110 Employer Social Insurance missing — install the social insurance schemes in Payroll settings';
    END IF;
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
    'payroll_run', p_run_id, v_expense + v_grat + v_si_er, v_expense + v_grat + v_si_er, v_user_id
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

  -- phase182 (Doc 3 P1/P6): Dr 6110 employer share; Cr 2370 both shares
  IF v_si_er > 0 THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES
      (v_company_id, v_je_id, v_si_cost_id, '6110', v_run.date, v_si_er, 0, v_label || ' — employer social insurance', 'payroll_run', p_run_id);
  END IF;
  IF v_si_ee + v_si_er > 0 THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES
      (v_company_id, v_je_id, v_si_id, '2370', v_run.date, 0, v_si_ee + v_si_er, v_label || ' — social insurance', 'payroll_run', p_run_id);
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
    total_social_employee = v_si_ee, total_social_employer = v_si_er,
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
                            'total_gross', v_gross, 'total_net', v_net, 'total_gratuity', v_grat,
                            'total_social_employee', v_si_ee, 'total_social_employer', v_si_er);
END;
$function$;
ALTER FUNCTION public.confirm_payroll_run(uuid) OWNER TO ledger_writer;

CREATE OR REPLACE FUNCTION public.void_payroll_run(p_run_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_run     public.payroll_runs%ROWTYPE;
  v_pay_rev jsonb;
  v_acc_rev jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.auth_require('payroll.write');
  IF COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reason is required to void a payroll run.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_run FROM public.payroll_runs
   WHERE id = p_run_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll run not found.' USING ERRCODE = 'P0001'; END IF;
  IF v_run.status NOT IN ('confirmed', 'paid') THEN
    RAISE EXCEPTION 'Only a confirmed or paid run can be voided (status: %).', v_run.status USING ERRCODE = 'P0001';
  END IF;

  -- phase182: social insurance this run put into 2370 that has since been
  -- paid to the fund cannot be taken back here; void that payment first.
  IF COALESCE(v_run.total_social_employee, 0) + COALESCE(v_run.total_social_employer, 0) > 0
     AND (SELECT COALESCE(sum(credit - debit), 0) FROM public.gl_active
           WHERE company_id = v_company AND account_code = '2370')
         < COALESCE(v_run.total_social_employee, 0) + COALESCE(v_run.total_social_employer, 0) - 0.005 THEN
    RAISE EXCEPTION 'Social insurance from this run has already been paid to the fund. Void that payment first.' USING ERRCODE = 'P0001';
  END IF;

  -- Payment first, then the accrual: each at its own voucher date.
  IF v_run.payment_journal_entry_id IS NOT NULL THEN
    v_pay_rev := public.reverse_journal_entry(v_run.payment_journal_entry_id,
                   'Void ' || v_run.run_number || ' — salary payment: ' || btrim(p_reason));
  END IF;
  IF v_run.journal_entry_id IS NOT NULL THEN
    v_acc_rev := public.reverse_journal_entry(v_run.journal_entry_id,
                   'Void ' || v_run.run_number || ': ' || btrim(p_reason));
  END IF;

  UPDATE public.payroll_runs
     SET status = 'void',
         notes = concat_ws(E'\n', NULLIF(notes, ''), 'Voided: ' || btrim(p_reason)),
         updated_at = now()
   WHERE id = v_run.id;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, old_data, new_data)
    VALUES (v_company, auth.uid(), 'void', 'payroll_run', v_run.id,
            jsonb_build_object('status', v_run.status, 'net', v_run.total_net),
            jsonb_build_object('reason', btrim(p_reason), 'phase', 'phase131'));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('run_id', v_run.id, 'status', 'void',
                            'payment_reversal', v_pay_rev->>'journal_entry_id',
                            'accrual_reversal', v_acc_rev->>'journal_entry_id');
END;
$function$;
ALTER FUNCTION public.void_payroll_run(uuid, text) OWNER TO ledger_writer;

-- ── 6. Schemes per country ─────────────────────────────────────────────────
-- Installs the company's country schemes switched off and marked "check
-- before use" (rates change; each has its source). Running it again adds
-- nothing. Also makes sure accounts 2370 and 6110 exist.
CREATE OR REPLACE FUNCTION public.install_social_schemes()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id(); v_country text; v_added int := 0; n int;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_perm('payroll.write') THEN RAISE EXCEPTION 'Only payroll users can install schemes.' USING ERRCODE = '42501'; END IF;
  SELECT upper(country_code) INTO v_country FROM public.companies WHERE id = v_company;

  INSERT INTO public.chart_of_accounts (company_id, code, name, name_ar, type, sub_type, is_system, is_active)
  SELECT v_company, v.code, v.name, v.name_ar, v.type, v.sub_type, true, true
    FROM (VALUES ('2370', 'Social Insurance Payable', 'التأمينات الاجتماعية المستحقة', 'liability', 'current'),
                 ('6110', 'Employer Social Insurance', 'حصة صاحب العمل في التأمينات', 'expense', 'indirect')) v(code, name, name_ar, type, sub_type)
   WHERE NOT EXISTS (SELECT 1 FROM public.chart_of_accounts a WHERE a.company_id = v_company AND a.code = v.code);

  INSERT INTO public.social_schemes (company_id, code, name, name_ar, country_code, employee_pct, employer_pct,
                                     employer_pct_after, after_years, wage_base, wage_cap, max_wage, source_note, sort_order)
  SELECT v_company, s.code, s.name, s.name_ar, s.cc, s.ee, s.er, s.er_after, s.after_y, s.base, s.cap, s.maxw, s.src, s.ord
    FROM (VALUES
      ('SA', 'gosi_saudi', 'GOSI — Saudi employees', 'التأمينات الاجتماعية — السعوديون', 9.75, 11.75, NULL::numeric, NULL::numeric, 'basic_housing', 45000::numeric, NULL::numeric, 10,
       'GOSI: pension 9% + 9%, SANED 0.75% + 0.75%, occupational hazards 2% (employer). Base basic + housing, max SAR 45,000. Saudis who joined from 3 Jul 2024: pension rises 0.5% a year to 11% from 2025 — edit the rates. Checked 2026-12-09.'),
      ('SA', 'gosi_hazards', 'GOSI — occupational hazards (non-Saudi)', 'التأمينات — الأخطار المهنية (غير السعوديين)', 0, 2, NULL, NULL, 'basic_housing', 45000, NULL, 20,
       'GOSI occupational hazards 2% paid by the employer for non-Saudi employees. Base basic + housing, max SAR 45,000. Checked 2026-12-09.'),
      ('BH', 'sio_bahraini', 'SIO — Bahraini employees', 'هيئة التأمين الاجتماعي — البحرينيون', 7, 12, NULL, NULL, 'gross', 4000, NULL, 10,
       'SIO for Bahrainis: about 7% employee and 12% employer (pension, unemployment, hazards). Base basic + fixed allowances, max BHD 4,000. Verify current rates. Checked 2026-12-09.'),
      ('BH', 'sio_expat', 'SIO — expatriate employees', 'هيئة التأمين الاجتماعي — الأجانب', 1, 3, NULL, NULL, 'gross', 4000, NULL, 20,
       'SIO for expatriates: unemployment 1% employee + 1% employer, hazards 3% employer (verify the split). Max BHD 4,000. Checked 2026-12-09.'),
      ('BH', 'sio_expat_eos', 'SIO — expatriate end of service', 'هيئة التأمين الاجتماعي — مكافأة نهاية الخدمة للأجانب', 0, 4.2, 8.4, 3, 'gross', NULL, NULL, 30,
       'Since 1 Mar 2024 expatriate end-of-service is paid monthly to SIO: 4.2% for the first 3 years of service, 8.4% after. SIO pays the employee on exit. Service before Mar 2024 stays with the employer. Checked 2026-12-09.'),
      ('OM', 'spf_omani', 'Social Protection Fund — Omani employees', 'صندوق الحماية الاجتماعية — العمانيون', 7, 11.5, NULL, NULL, 'gross', 3000, NULL, 10,
       'Social Protection Law 2023: Omanis about 7% employee and 11.5% employer (verify each branch: old age, disability, sickness, job security). Max OMR 3,000 (verify). Checked 2026-12-09.'),
      ('OM', 'spf_expat', 'Social Protection Fund — expatriates (injury)', 'صندوق الحماية الاجتماعية — الأجانب', 0, 1, NULL, NULL, 'gross', NULL, NULL, 20,
       'Work injury and occupational disease cover for expatriates: 1% employer (verify start date). Checked 2026-12-09.'),
      ('KW', 'pifss_kuwaiti', 'PIFSS — Kuwaiti employees', 'التأمينات الاجتماعية — الكويتيون', 10.5, 11.5, NULL, NULL, 'gross', 2750, NULL, 10,
       'PIFSS for Kuwaitis: about 10.5% employee and 11.5% employer (basic + supplementary). Max KWD 2,750 (verify). Checked 2026-12-09.'),
      ('QA', 'grsia_qatari', 'GRSIA — Qatari employees', 'الهيئة العامة للتقاعد — القطريون', 7, 14, NULL, NULL, 'gross', NULL, NULL, 10,
       'Social Insurance Law No. 1 of 2022: 7% employee and 14% employer for Qataris (verify). Checked 2026-12-09.'),
      ('AE', 'gpssa_emirati', 'GPSSA — UAE nationals', 'الهيئة العامة للمعاشات — المواطنون', 5, 12.5, NULL, NULL, 'gross', 70000, NULL, 10,
       'GPSSA for UAE nationals in the private sector: 5% employee, 12.5% employer (the government adds 2.5%). Base the contribution salary, max AED 70,000 (verify). Abu Dhabi nationals follow ADPF. Checked 2026-12-09.'),
      ('IN', 'pf', 'Provident Fund (EPF)', 'صندوق الادخار', 12, 13, NULL, NULL, 'basic', 15000, NULL, 10,
       'EPF: 12% employee; employer 12% (3.67% EPF + 8.33% EPS) + 0.5% EDLI + 0.5% admin = 13%. Base basic (+DA), capped at INR 15,000 unless the company pays on full wages. Checked 2026-12-09.'),
      ('IN', 'esi', 'Employees'' State Insurance (ESI)', 'التأمين الصحي للموظفين', 0.75, 3.25, NULL, NULL, 'gross', NULL, 21000, 20,
       'ESI: 0.75% employee, 3.25% employer, for employees earning up to INR 21,000 a month. Checked 2026-12-09.')
    ) AS s(cc, code, name, name_ar, ee, er, er_after, after_y, base, cap, maxw, ord, src)
   WHERE s.cc = v_country
  ON CONFLICT (company_id, code) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; v_added := n;
  IF NOT EXISTS (SELECT 1 FROM public.social_schemes WHERE company_id = v_company) THEN
    RAISE EXCEPTION 'No social insurance schemes are prepared for your country yet. Add your own scheme instead.';
  END IF;
  RETURN jsonb_build_object('added', v_added, 'country', v_country);
END; $fn$;
REVOKE ALL ON FUNCTION public.install_social_schemes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.install_social_schemes() TO authenticated, service_role;

-- ── 7. What is owed to each fund (derived, never stored) ──────────────────
-- Contributions of confirmed / paid runs minus posted payments, per scheme.
CREATE OR REPLACE FUNCTION public.social_insurance_owed()
RETURNS TABLE (scheme_code text, scheme_name text, employee_share numeric, employer_share numeric, paid numeric, owed numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public', 'pg_temp' AS $fn$
  WITH c AS (
    SELECT x.scheme_code, max(x.scheme_name) AS scheme_name, sum(x.employee_amount) AS ee, sum(x.employer_amount) AS er
      FROM public.payroll_social_contributions x JOIN public.payroll_runs r ON r.id = x.run_id
     WHERE r.status IN ('confirmed', 'paid') AND x.company_id = public.current_user_company_id()
     GROUP BY x.scheme_code
  ), p AS (
    SELECT y.scheme_code, sum(y.amount) AS paid FROM public.social_insurance_payments y
     WHERE y.status = 'posted' AND y.company_id = public.current_user_company_id() GROUP BY y.scheme_code
  )
  SELECT COALESCE(c.scheme_code, p.scheme_code),
         COALESCE(c.scheme_name, s.name, p.scheme_code),
         COALESCE(c.ee, 0), COALESCE(c.er, 0), COALESCE(p.paid, 0),
         COALESCE(c.ee, 0) + COALESCE(c.er, 0) - COALESCE(p.paid, 0)
    FROM c FULL JOIN p ON p.scheme_code = c.scheme_code
    LEFT JOIN public.social_schemes s ON s.company_id = public.current_user_company_id() AND s.code = COALESCE(c.scheme_code, p.scheme_code)
   ORDER BY 1;
$fn$;
REVOKE ALL ON FUNCTION public.social_insurance_owed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.social_insurance_owed() TO authenticated, ledger_writer, service_role;

-- ── 8. Paying a fund (Doc 3 P7) ────────────────────────────────────────────
--   Dr 2370 Social Insurance Payable / Cr bank — one fund per payment, up to
--   what that fund is owed. Void reverses it at its own date.
CREATE OR REPLACE FUNCTION public.pay_social_insurance(p_scheme text, p_amount numeric, p_bank_account_id uuid,
                                                       p_date date DEFAULT NULL, p_reference text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_user uuid := auth.uid(); v_company uuid; v_date date := COALESCE(p_date, CURRENT_DATE);
  v_owed numeric; v_name text; v_si uuid; v_bank uuid; v_bank_code text; v_balance numeric;
  v_seq bigint; v_entry text; v_num bigint; v_number text; v_je uuid; v_id uuid; v_label text;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']);
  v_company := public.current_user_company_id();
  IF v_user IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN RAISE EXCEPTION 'Amount must be positive.'; END IF;
  -- One payment per fund at a time.
  PERFORM pg_advisory_xact_lock(hashtext('si_pay:' || v_company::text));
  SELECT o.owed, o.scheme_name INTO v_owed, v_name FROM public.social_insurance_owed() o WHERE o.scheme_code = p_scheme;
  IF v_owed IS NULL OR v_owed <= 0 THEN RAISE EXCEPTION 'Nothing is owed to this fund.'; END IF;
  IF p_amount > v_owed + 0.005 THEN RAISE EXCEPTION 'The amount is more than this fund is owed (%).', round(v_owed, 2); END IF;
  SELECT id INTO v_si FROM public.chart_of_accounts WHERE company_id = v_company AND code = '2370';
  IF v_si IS NULL THEN RAISE EXCEPTION 'Account 2370 Social Insurance Payable missing'; END IF;
  SELECT COALESCE(sum(credit - debit), 0) INTO v_balance FROM public.gl_active WHERE company_id = v_company AND account_code = '2370';
  IF p_amount > v_balance + 0.005 THEN RAISE EXCEPTION 'Account 2370 holds only % — check the books before paying.', round(v_balance, 2); END IF;
  SELECT ba.coa_account_id, a.code INTO v_bank, v_bank_code
    FROM public.bank_accounts ba JOIN public.chart_of_accounts a ON a.id = ba.coa_account_id
   WHERE ba.id = p_bank_account_id AND ba.company_id = v_company;
  IF v_bank IS NULL THEN RAISE EXCEPTION 'Bank or cash account not found'; END IF;

  INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES (v_company, 'SIP', 1, 'SIP-{NUMBER}', 4, false)
  ON CONFLICT (company_id, prefix) DO UPDATE SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
  RETURNING current_value INTO v_num;
  v_number := 'SIP-' || lpad(v_num::text, 4, '0');
  INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES (v_company, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::text;
  v_label := 'Social insurance paid — ' || v_name || ' (' || v_number || ')';

  INSERT INTO public.social_insurance_payments (company_id, number, scheme_code, date, amount, bank_account_id, reference, created_by)
  VALUES (v_company, v_number, p_scheme, v_date, round(p_amount, 2), p_bank_account_id, NULLIF(btrim(p_reference), ''), v_user)
  RETURNING id INTO v_id;
  INSERT INTO public.journal_entries (company_id, entry_number, date, description, source_type, source_id, total_debit, total_credit, created_by)
  VALUES (v_company, v_entry, v_date, v_label, 'social_insurance_payment', v_id, round(p_amount, 2), round(p_amount, 2), v_user)
  RETURNING id INTO v_je;
  INSERT INTO public.general_ledger (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES (v_company, v_je, v_si, '2370', v_date, round(p_amount, 2), 0, v_label, 'social_insurance_payment', v_id),
         (v_company, v_je, v_bank, v_bank_code, v_date, 0, round(p_amount, 2), v_label, 'social_insurance_payment', v_id);
  UPDATE public.social_insurance_payments SET journal_entry_id = v_je WHERE id = v_id;
  RETURN jsonb_build_object('id', v_id, 'number', v_number, 'je_id', v_je, 'entry_number', v_entry);
END; $fn$;

CREATE OR REPLACE FUNCTION public.void_social_insurance_payment(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid; r public.social_insurance_payments%ROWTYPE; v_rev jsonb;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']);
  v_company := public.current_user_company_id();
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NULLIF(btrim(p_reason), '') IS NULL THEN RAISE EXCEPTION 'Please give a reason.'; END IF;
  SELECT * INTO r FROM public.social_insurance_payments WHERE id = p_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'posted' OR r.journal_entry_id IS NULL THEN RAISE EXCEPTION 'Only a posted payment can be voided.'; END IF;
  -- Reversal at the voucher date; reverse_journal_entry enforces the period lock.
  v_rev := public.reverse_journal_entry(r.journal_entry_id, 'Social insurance payment voided: ' || btrim(p_reason));
  UPDATE public.social_insurance_payments SET status = 'void', void_reason = btrim(p_reason), updated_at = now() WHERE id = r.id;
  RETURN jsonb_build_object('id', r.id, 'reversal', v_rev);
END; $fn$;

ALTER FUNCTION public.pay_social_insurance(text, numeric, uuid, date, text) OWNER TO ledger_writer;
ALTER FUNCTION public.void_social_insurance_payment(uuid, text) OWNER TO ledger_writer;
REVOKE ALL ON FUNCTION public.pay_social_insurance(text, numeric, uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_social_insurance_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_social_insurance(text, numeric, uuid, date, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.void_social_insurance_payment(uuid, text) TO authenticated, service_role;

-- ── 9. What ledger_writer (owner of the posting functions) may touch ──────
GRANT EXECUTE ON FUNCTION public._si_item_contributions(uuid) TO ledger_writer;
GRANT SELECT ON public.payroll_social_contributions TO ledger_writer;
GRANT SELECT ON public.social_schemes TO ledger_writer;
GRANT SELECT, INSERT, UPDATE ON public.social_insurance_payments TO ledger_writer;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check (all true).
SELECT (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'
         AND tablename IN ('social_schemes', 'payroll_social_contributions', 'social_insurance_payments')) = 3 AS tables,
       (SELECT prosrc ~ '_si_item_contributions' FROM pg_proc WHERE proname = 'confirm_payroll_run') AS confirm_patched,
       (SELECT prosrc ~ '_si_item_contributions' FROM pg_proc WHERE proname = 'build_payroll_run') AS build_patched,
       (SELECT prosrc ~ '2370' FROM pg_proc WHERE proname = 'void_payroll_run') AS void_patched,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'confirm_payroll_run') = 'ledger_writer' AS confirm_owner,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'pay_social_insurance') = 'ledger_writer' AS pay_owner,
       pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'journal_entries_source_type_check')) ~ 'social_insurance_payment' AS source_type,
       NOT has_function_privilege('anon', 'public.pay_social_insurance(text, numeric, uuid, date, text)', 'execute') AS anon_blocked,
       NOT has_function_privilege('authenticated', 'public._si_item_contributions(uuid)', 'execute') AS calc_private,
       NOT has_table_privilege('authenticated', 'public.payroll_social_contributions', 'insert') AS contributions_read_only,
       NOT has_schema_privilege('ledger_writer', 'public', 'create') AS lw_no_create,
       NOT EXISTS (SELECT 1 FROM public.companies c WHERE NOT EXISTS
         (SELECT 1 FROM public.chart_of_accounts a WHERE a.company_id = c.id AND a.code = '2370')) AS accounts;
