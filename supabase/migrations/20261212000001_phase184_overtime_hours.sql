-- ════════════════════════════════════════════════════════════════════════════
-- phase184 — overtime hours in payroll (country queue item 9, decided 2026-12-09)
--
-- Before: overtime was an amount HR typed into the payroll line.
-- Now:    HR may enter overtime HOURS by kind instead; StockBolt works out the
--         amount at the country's legal rate. A typed amount still works when
--         no hours are entered.
--
--   hourly wage = wage (basic by default) ÷ days per month (30) ÷ hours per day (8)
--   overtime    = hourly × (normal hours × normal rate
--                           + night/rest-day hours × rest rate
--                           + public-holiday hours × holiday rate)
--
-- Country defaults (editable in Payroll settings → hr_settings.overtime_params):
--   AE 125% / 150% / 150%   SA 150% / 150% / 150%   BH 125% / 150% / 150%
--   OM 125% / 150% / 150%   KW 125% / 150% / 200%   QA 125% / 150% / 150%
--   IN 200% / 200% / 200%   other 125% / 150% / 150%
--
-- One calculation: a BEFORE trigger on payroll_run_items sets `overtime` from
-- the hours on draft runs, so the builder, the run editor and any other writer
-- get the same figure. Lines with no hours are untouched (existing data, typed
-- amounts and confirmed runs never change).
-- Posting is unchanged: overtime is part of gross (Doc 3 P1, Dr 6100).
--
-- Additive + idempotent. Apply after phase183.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS ot_hours_normal  numeric(8,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ot_hours_rest    numeric(8,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ot_hours_holiday numeric(8,2) NOT NULL DEFAULT 0;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_run_items_ot_hours_check') THEN
    ALTER TABLE public.payroll_run_items ADD CONSTRAINT payroll_run_items_ot_hours_check
      CHECK (ot_hours_normal >= 0 AND ot_hours_rest >= 0 AND ot_hours_holiday >= 0
             AND ot_hours_normal + ot_hours_rest + ot_hours_holiday <= 744);
  END IF;
END $$;

ALTER TABLE public.hr_settings ADD COLUMN IF NOT EXISTS overtime_params jsonb;

-- Country defaults. Rates are multipliers of the hourly wage.
CREATE OR REPLACE FUNCTION public._overtime_default_params(p_country text)
 RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('wage_basis', 'basic', 'days_per_month', 30, 'hours_per_day', 8,
                            'rate_normal', r[1], 'rate_rest', r[2], 'rate_holiday', r[3])
    FROM (SELECT CASE p_country
                   WHEN 'SA' THEN ARRAY[1.5, 1.5, 1.5]
                   WHEN 'KW' THEN ARRAY[1.25, 1.5, 2.0]
                   WHEN 'IN' THEN ARRAY[2.0, 2.0, 2.0]
                   ELSE ARRAY[1.25, 1.5, 1.5] END AS r) x;
$function$;

-- Defaults overlaid with what the company saved (known keys only).
CREATE OR REPLACE FUNCTION public._overtime_params(p_company uuid)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT d || COALESCE((SELECT jsonb_object_agg(k, v) FROM jsonb_each(COALESCE(
                 (SELECT overtime_params FROM public.hr_settings WHERE company_id = p_company), '{}'::jsonb)) AS o(k, v)
               WHERE k IN (SELECT jsonb_object_keys(d)) AND jsonb_typeof(v) IN ('number', 'string')), '{}'::jsonb)
    FROM (SELECT public._overtime_default_params((SELECT country_code FROM public.companies WHERE id = p_company)) AS d) x;
$function$;

-- Hourly wage of an employee: monthly wage (by the basis, the same wage rule
-- as gratuity) ÷ days ÷ hours. Uses the employee's full monthly salary, so a
-- part month does not lower the hourly rate.
CREATE OR REPLACE FUNCTION public._overtime_hourly(p_company uuid, p_employee uuid)
 RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT round(public._gratuity_wage(p, e.basic_salary, e.housing_allowance,
                 COALESCE(e.basic_salary, 0) + COALESCE(e.housing_allowance, 0)
                 + COALESCE(e.transport_allowance, 0) + COALESCE(e.other_allowance, 0))
               / NULLIF(GREATEST((p->>'days_per_month')::numeric, 1) * GREATEST((p->>'hours_per_day')::numeric, 1), 0), 4)
    FROM public.employees e, LATERAL (SELECT public._overtime_params(p_company) AS p) x
   WHERE e.id = p_employee AND e.company_id = p_company;
$function$;

-- The one overtime calculation.
CREATE OR REPLACE FUNCTION public._overtime_amount(p_company uuid, p_employee uuid,
                                                   p_normal numeric, p_rest numeric, p_holiday numeric)
 RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT round(COALESCE(public._overtime_hourly(p_company, p_employee), 0)
               * (COALESCE(p_normal, 0)  * (p->>'rate_normal')::numeric
                + COALESCE(p_rest, 0)    * (p->>'rate_rest')::numeric
                + COALESCE(p_holiday, 0) * (p->>'rate_holiday')::numeric), 2)
    FROM (SELECT public._overtime_params(p_company) AS p) x;
$function$;

CREATE OR REPLACE FUNCTION public.tg_payroll_item_overtime()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF COALESCE(NEW.ot_hours_normal, 0) + COALESCE(NEW.ot_hours_rest, 0) + COALESCE(NEW.ot_hours_holiday, 0) > 0
     AND EXISTS (SELECT 1 FROM public.payroll_runs WHERE id = NEW.run_id AND status = 'draft') THEN
    NEW.overtime := public._overtime_amount(NEW.company_id, NEW.employee_id,
                                            NEW.ot_hours_normal, NEW.ot_hours_rest, NEW.ot_hours_holiday);
  END IF;
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS payroll_run_items_overtime ON public.payroll_run_items;
CREATE TRIGGER payroll_run_items_overtime BEFORE INSERT OR UPDATE ON public.payroll_run_items
  FOR EACH ROW EXECUTE FUNCTION public.tg_payroll_item_overtime();

-- Hourly wage and rates per line, for the run editor to show the amount as
-- hours are typed (the trigger above stays the figure that is saved).
CREATE OR REPLACE FUNCTION public.payroll_overtime_rates(p_run uuid)
 RETURNS TABLE(employee_id uuid, hourly numeric, rate_normal numeric, rate_rest numeric, rate_holiday numeric)
 LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT i.employee_id, public._overtime_hourly(r.company_id, i.employee_id),
         (p->>'rate_normal')::numeric, (p->>'rate_rest')::numeric, (p->>'rate_holiday')::numeric
    FROM public.payroll_runs r
    JOIN public.payroll_run_items i ON i.run_id = r.id
    CROSS JOIN LATERAL (SELECT public._overtime_params(r.company_id) AS p) x
   WHERE r.id = p_run;
$function$;

-- Company overtime settings with defaults filled in (for Payroll settings).
CREATE OR REPLACE FUNCTION public.overtime_settings()
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('params', public._overtime_params(c.id),
                            'defaults', public._overtime_default_params(c.country_code))
    FROM public.companies c WHERE c.id = public.current_user_company_id();
$function$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._overtime_default_params(text)', 'public._overtime_params(uuid)', 'public._overtime_hourly(uuid, uuid)',
    'public._overtime_amount(uuid, uuid, numeric, numeric, numeric)', 'public.payroll_overtime_rates(uuid)',
    'public.overtime_settings()', 'public.tg_payroll_item_overtime()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- The wage rule shared with gratuity is plain arithmetic (reads no data);
-- the overtime functions run as the signed-in user, so they need it too.
GRANT EXECUTE ON FUNCTION public._gratuity_wage(jsonb, numeric, numeric, numeric) TO authenticated;

-- build_payroll_run: keep the hours with the line (patched from the live
-- definition as of phase183).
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
  v_exit boolean; v_final boolean;        -- phase183 (H6)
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
  -- phase183: a line the builder never made (calc unset: the app's first flat
  -- copy) keeps only non-zero figures. Its loan 0 used to be kept as if typed,
  -- so loan instalments never filled in on runs created from the app.
  SELECT COALESCE(jsonb_object_agg(employee_id, jsonb_build_object(
                    'overtime', CASE WHEN calc IS NULL THEN NULLIF(overtime, 0) ELSE overtime END,
                    'bonus',    CASE WHEN calc IS NULL THEN NULLIF(bonus, 0) ELSE bonus END,
                    'loan',     CASE WHEN calc IS NULL THEN NULLIF(loan_repayment, 0) ELSE loan_repayment END,
                    'notes', notes,
                    -- phase184: overtime hours stay with the line.
                    'h_n', ot_hours_normal, 'h_r', ot_hours_rest, 'h_h', ot_hours_holiday)), '{}'::jsonb)
    INTO v_keep FROM public.payroll_run_items WHERE run_id = r.id;
  DELETE FROM public.payroll_run_items WHERE run_id = r.id;

  FOR e IN SELECT * FROM public.employees
            WHERE company_id = v_company AND include_in_payroll IS NOT FALSE
              AND (joining_date IS NULL OR joining_date <= pe)
            ORDER BY code NULLS LAST, name LOOP
    -- Last paid day for someone deactivated: the day they were deactivated.
    v_off := NULL;
    -- phase183 (H6): an exit's last working day is the last paid day, and the
    -- month it falls in is the final salary.
    SELECT x.last_working_day INTO v_off FROM public.employee_exits x
     WHERE x.employee_id = e.id AND x.status <> 'cancelled' ORDER BY x.created_at DESC LIMIT 1;
    v_exit := v_off IS NOT NULL;
    IF v_exit THEN
      IF v_off < ps THEN CONTINUE; END IF;
    ELSIF NOT e.is_active THEN
      SELECT max(created_at)::date INTO v_off FROM public.employee_events
       WHERE employee_id = e.id AND event_type = 'status' AND new_value = 'false'::jsonb;
      IF v_off IS NULL OR v_off < ps THEN CONTINUE; END IF;
    END IF;
    v_final := v_exit AND v_off <= pe;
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
                                          other_allowance, overtime, bonus, deductions, loan_repayment, notes, branch_id, calc,
                                          ot_hours_normal, ot_hours_rest, ot_hours_holiday)
    VALUES (v_company, r.id, e.id, round(v_basic, 2), round(v_house, 2), round(v_trans, 2), round(v_other, 2) + v_earn_comp,
            COALESCE((v_keep->e.id::text->>'overtime')::numeric, 0), COALESCE((v_keep->e.id::text->>'bonus')::numeric, 0),
            round(v_unpaid * v_daily, 2) + round(v_partial * v_daily, 2) + v_ded_comp + v_ls_amt,
            COALESCE((v_keep->e.id::text->>'loan')::numeric,
                     CASE WHEN v_final THEN public._loan_outstanding(e.id) ELSE public._loan_due(e.id, pe) END), v_keep->e.id::text->>'notes', e.branch_id,
            jsonb_build_object('basis', v_basis, 'unpaid_base', v_base, 'paid_from', v_start, 'paid_to', v_end,
                               'full_month', v_start = ps AND v_end = pe, 'daily_rate', round(v_daily, 4),
                               'unpaid_days', v_unpaid, 'unpaid_amount', round(v_unpaid * v_daily, 2),
                               'partly_paid_days', v_partial_days, 'partly_paid_amount', round(v_partial * v_daily, 2),
                               'leave', v_detail, 'component_earnings', v_earn_comp, 'component_deductions', v_ded_comp,
                               'leave_salary_days', v_ls_days, 'leave_salary_amount', v_ls_amt),
            COALESCE((v_keep->e.id::text->>'h_n')::numeric, 0), COALESCE((v_keep->e.id::text->>'h_r')::numeric, 0),
            COALESCE((v_keep->e.id::text->>'h_h')::numeric, 0))
    RETURNING id INTO v_item;
    FOR k IN SELECT jsonb_object_keys(v_comp) LOOP
      SELECT * INTO sc FROM public.salary_components WHERE id = k::uuid;
      INSERT INTO public.payroll_line_components (company_id, run_item_id, component_id, code, name, kind, amount)
      VALUES (v_company, v_item, sc.id, sc.code, sc.name, sc.kind, round((v_comp->>k)::numeric, 2));
    END LOOP;
    -- phase182: social insurance shares of this line (the one calculation).
    PERFORM public._si_item_contributions(v_item);
    -- phase183 (decision L1): the final salary recovers as much of the loan as
    -- it can; the rest comes off the gratuity at settlement.
    IF v_final THEN
      UPDATE public.payroll_run_items
         SET loan_repayment = GREATEST(0, LEAST(loan_repayment,
               basic_salary + housing_allowance + transport_allowance + other_allowance + overtime + bonus
               - deductions - COALESCE(social_employee, 0)))
       WHERE id = v_item;
    END IF;
    n := n + 1;
  END LOOP;
  UPDATE public.payroll_runs SET updated_at = now() WHERE id = r.id;
  RETURN jsonb_build_object('run_id', r.id, 'employees', n, 'basis', v_basis, 'unpaid_base', v_base);
END; $function$;

-- Check row: every value should be true.
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payroll_run_items'
     AND column_name IN ('ot_hours_normal', 'ot_hours_rest', 'ot_hours_holiday')) = 3 AS hours_columns,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hr_settings'
     AND column_name = 'overtime_params') AS settings_column,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'payroll_run_items_overtime') AS trigger_on,
  (SELECT prosrc ~ 'ot_hours_normal' FROM pg_proc WHERE proname = 'build_payroll_run') AS builder_keeps_hours,
  (SELECT prosrc ~ 'employee_exits' FROM pg_proc WHERE proname = 'build_payroll_run') AS builder_has_exit,
  NOT has_function_privilege('anon', 'public.payroll_overtime_rates(uuid)', 'EXECUTE') AS anon_out,
  public._overtime_default_params('KW')->>'rate_holiday' = '2.0' AS kw_holiday;

COMMIT;
