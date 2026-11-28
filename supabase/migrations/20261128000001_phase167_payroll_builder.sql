-- ═══════════════════════════════════════════════════════════════════════════
-- phase167 — Payroll upgrade part 1 (HRMS H3.1–H3.3, H3.7 data).
-- ═══════════════════════════════════════════════════════════════════════════
-- Decisions accepted 2026-11-28 (docs/hrms-audit/04_H3_PAYROLL_DESIGN.md):
--   P1 one day's pay = monthly ÷ 30 (default), ÷ calendar days, or ÷ working days
--   P2 unpaid leave deducted from the full package (default) or basic only
--   P3 partly-paid leave (sick) deducted from the policy pay bands, per leave year
--   P6 branch payroll cost from the branch kept on each run line
-- 1. hr_settings: pay_day_basis, unpaid_base, gratuity_rule (used by phase168).
-- 2. salary_components: company earnings / deductions (fixed or % of basic).
-- 3. employee_salary: salary history with an effective date. Every change to
--    the salary on the employee record writes a row (trigger), so all existing
--    screens keep working; set_employee_salary() records a change from a date.
--    The employee record always shows the salary in force today.
-- 4. payroll_run_items gains branch_id and calc (how each figure was made);
--    payroll_line_components holds the component lines for the payslip.
-- 5. build_payroll_run(run): rebuilds a DRAFT run's lines from the salary in
--    force each day of the month (raises and part months prorated), approved
--    unpaid and partly-paid leave, and the components. HR's overtime, bonus,
--    loan repayment and notes on a line are kept.
-- Nothing here posts to the books. confirm / pay / void are unchanged and post
-- Doc 3 P1 / P2 from the line totals exactly as before. Confirmed runs are
-- never rebuilt. Additive. SAFE TO RE-RUN.
-- UNDO: DROP FUNCTION build_payroll_run(uuid), set_employee_salary(...),
--       _pay_fraction(...), _pay_working_days(...); DROP TRIGGER
--       employees_y_salary_history; DROP TABLE payroll_line_components,
--       employee_salary, salary_components; new columns may stay.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. Settings ────────────────────────────────────────────────────────────
ALTER TABLE public.hr_settings
  ADD COLUMN IF NOT EXISTS pay_day_basis text NOT NULL DEFAULT 'thirty',
  ADD COLUMN IF NOT EXISTS unpaid_base   text NOT NULL DEFAULT 'gross',
  ADD COLUMN IF NOT EXISTS gratuity_rule text;              -- NULL = by country (AE uae, others none)
DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_settings_pay_basis_check') THEN
    ALTER TABLE public.hr_settings ADD CONSTRAINT hr_settings_pay_basis_check CHECK (pay_day_basis IN ('thirty', 'calendar', 'working'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_settings_unpaid_base_check') THEN
    ALTER TABLE public.hr_settings ADD CONSTRAINT hr_settings_unpaid_base_check CHECK (unpaid_base IN ('gross', 'basic'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_settings_gratuity_rule_check') THEN
    ALTER TABLE public.hr_settings ADD CONSTRAINT hr_settings_gratuity_rule_check CHECK (gratuity_rule IS NULL OR gratuity_rule IN ('uae', 'india', 'none'));
  END IF;
END
$c$;

-- ── 2. Components ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.salary_components (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  code       text NOT NULL CHECK (code ~ '^[a-z0-9_]{2,30}$'),
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  name_ar    text,
  kind       text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  calc       text NOT NULL DEFAULT 'fixed' CHECK (calc IN ('fixed', 'percent_basic')),
  prorate    boolean NOT NULL DEFAULT true,     -- part months pay a share
  is_active  boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);

-- ── 3. Salary history ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.employee_salary (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id         uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  effective_from      date NOT NULL,
  basic_salary        numeric(15,2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
  housing_allowance   numeric(15,2) NOT NULL DEFAULT 0 CHECK (housing_allowance >= 0),
  transport_allowance numeric(15,2) NOT NULL DEFAULT 0 CHECK (transport_allowance >= 0),
  other_allowance     numeric(15,2) NOT NULL DEFAULT 0 CHECK (other_allowance >= 0),
  components          jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(components) = 'array'),  -- [{"component_id":…, "amount":…}]
  note                text CHECK (note IS NULL OR length(note) <= 500),
  by_user             uuid DEFAULT auth.uid(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, effective_from)
);
CREATE INDEX IF NOT EXISTS employee_salary_company_idx ON public.employee_salary (company_id);

-- ── 4. Run lines: branch, how they were made, component lines ──────────────
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS calc      jsonb;
CREATE INDEX IF NOT EXISTS payroll_run_items_branch_idx ON public.payroll_run_items (branch_id);

CREATE TABLE IF NOT EXISTS public.payroll_line_components (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  run_item_id  uuid NOT NULL REFERENCES public.payroll_run_items(id) ON DELETE CASCADE,
  component_id uuid REFERENCES public.salary_components(id) ON DELETE SET NULL,
  code         text NOT NULL,
  name         text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  amount       numeric(15,2) NOT NULL CHECK (amount >= 0),
  detail       jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payroll_line_components_item_idx ON public.payroll_line_components (run_item_id);
CREATE INDEX IF NOT EXISTS payroll_line_components_company_idx ON public.payroll_line_components (company_id);

-- RLS: payroll users read; components configurable by payroll.write; salary
-- history and line components written only by the functions below.
DO $rls$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['salary_components', 'employee_salary', 'payroll_line_components'] LOOP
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
    IF t = 'salary_components' THEN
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

-- Salary on the employee record changed by any path → a history row from today
-- (or the joining date for a new employee). set_employee_salary sets a flag so
-- its own sync to the employee record does not write a second row.
CREATE OR REPLACE FUNCTION public.tg_employee_salary_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_from date; v_comp jsonb;
BEGIN
  IF COALESCE(current_setting('stockbolt.salary_sync', true), '') = NEW.id::text THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.basic_salary, NEW.housing_allowance, NEW.transport_allowance, NEW.other_allowance)
       IS NOT DISTINCT FROM (OLD.basic_salary, OLD.housing_allowance, OLD.transport_allowance, OLD.other_allowance) THEN
    RETURN NEW;
  END IF;
  v_from := CASE WHEN TG_OP = 'INSERT' THEN COALESCE(NEW.joining_date, CURRENT_DATE) ELSE CURRENT_DATE END;
  SELECT components INTO v_comp FROM public.employee_salary
   WHERE employee_id = NEW.id AND effective_from <= v_from ORDER BY effective_from DESC LIMIT 1;
  INSERT INTO public.employee_salary (company_id, employee_id, effective_from, basic_salary, housing_allowance,
                                      transport_allowance, other_allowance, components, note)
  VALUES (NEW.company_id, NEW.id, v_from, NEW.basic_salary, NEW.housing_allowance, NEW.transport_allowance,
          NEW.other_allowance, COALESCE(v_comp, '[]'::jsonb), CASE WHEN TG_OP = 'INSERT' THEN 'starting salary' ELSE 'changed on the employee record' END)
  ON CONFLICT (employee_id, effective_from) DO UPDATE
     SET basic_salary = EXCLUDED.basic_salary, housing_allowance = EXCLUDED.housing_allowance,
         transport_allowance = EXCLUDED.transport_allowance, other_allowance = EXCLUDED.other_allowance;
  RETURN NEW;
END; $fn$;
REVOKE ALL ON FUNCTION public.tg_employee_salary_history() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS employees_y_salary_history ON public.employees;
CREATE TRIGGER employees_y_salary_history
  AFTER INSERT OR UPDATE OF basic_salary, housing_allowance, transport_allowance, other_allowance ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.tg_employee_salary_history();

-- Today's salary of every existing employee becomes the first history row.
INSERT INTO public.employee_salary (company_id, employee_id, effective_from, basic_salary, housing_allowance,
                                    transport_allowance, other_allowance, note, by_user)
SELECT e.company_id, e.id, COALESCE(e.joining_date, e.created_at::date), e.basic_salary, e.housing_allowance,
       e.transport_allowance, e.other_allowance, 'salary when history began (phase167)', NULL
  FROM public.employees e
 WHERE NOT EXISTS (SELECT 1 FROM public.employee_salary s WHERE s.employee_id = e.id);

-- Record a salary from a date (a raise, a correction, components). Same date replaces.
CREATE OR REPLACE FUNCTION public.set_employee_salary(p_employee uuid, p_from date, p_basic numeric, p_housing numeric,
  p_transport numeric, p_other numeric, p_components jsonb DEFAULT '[]'::jsonb, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_company uuid := public._leave_guard(); v_id uuid; c jsonb; e public.employees%ROWTYPE;
BEGIN
  IF NOT public.has_perm('payroll.write') THEN RAISE EXCEPTION 'Only payroll users can change salaries.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
  IF p_from IS NULL THEN RAISE EXCEPTION 'Choose the date the salary applies from.'; END IF;
  IF LEAST(COALESCE(p_basic, -1), COALESCE(p_housing, -1), COALESCE(p_transport, -1), COALESCE(p_other, -1)) < 0 THEN
    RAISE EXCEPTION 'Amounts cannot be negative.';
  END IF;
  -- A salary may not reach back into a month whose payroll is already confirmed.
  IF EXISTS (SELECT 1 FROM public.payroll_runs r JOIN public.payroll_run_items i ON i.run_id = r.id
              WHERE i.employee_id = p_employee AND r.status IN ('confirmed', 'paid')
                AND make_date(r.period_year, r.period_month, 1) + interval '1 month' - interval '1 day' >= p_from) THEN
    RAISE EXCEPTION 'Payroll for that month is already confirmed. Choose a date after the last confirmed month, or void that run first.';
  END IF;
  IF jsonb_typeof(COALESCE(p_components, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Components must be a list.'; END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(COALESCE(p_components, '[]'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.salary_components sc WHERE sc.id = (c->>'component_id')::uuid AND sc.company_id = v_company)
       OR COALESCE((c->>'amount')::numeric, -1) < 0 THEN
      RAISE EXCEPTION 'A component is not one of this company''s, or its amount is negative.';
    END IF;
  END LOOP;
  INSERT INTO public.employee_salary (company_id, employee_id, effective_from, basic_salary, housing_allowance,
                                      transport_allowance, other_allowance, components, note)
  VALUES (v_company, p_employee, p_from, p_basic, p_housing, p_transport, p_other, COALESCE(p_components, '[]'::jsonb), NULLIF(btrim(p_note), ''))
  ON CONFLICT (employee_id, effective_from) DO UPDATE
     SET basic_salary = EXCLUDED.basic_salary, housing_allowance = EXCLUDED.housing_allowance,
         transport_allowance = EXCLUDED.transport_allowance, other_allowance = EXCLUDED.other_allowance,
         components = EXCLUDED.components, note = EXCLUDED.note, by_user = auth.uid(), created_at = now()
  RETURNING id INTO v_id;
  -- Keep the employee record on the salary in force today (history event + audit fire as usual).
  PERFORM set_config('stockbolt.salary_sync', p_employee::text, true);
  UPDATE public.employees e2 SET basic_salary = s.basic_salary, housing_allowance = s.housing_allowance,
         transport_allowance = s.transport_allowance, other_allowance = s.other_allowance, updated_at = now()
    FROM (SELECT * FROM public.employee_salary WHERE employee_id = p_employee AND effective_from <= CURRENT_DATE
           ORDER BY effective_from DESC LIMIT 1) s
   WHERE e2.id = p_employee;
  PERFORM set_config('stockbolt.salary_sync', '', true);
  RETURN v_id;
END; $fn$;

-- ── 5. Run builder ─────────────────────────────────────────────────────────
-- Working days (weekend + holidays of the branch excluded) between two dates.
CREATE OR REPLACE FUNCTION public._pay_working_days(p_company uuid, p_branch uuid, p_from date, p_to date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT count(*)::numeric FROM generate_series(p_from, p_to, interval '1 day') g(d)
   WHERE NOT (extract(dow FROM g.d)::smallint = ANY (public._leave_weekend(p_company)))
     AND NOT EXISTS (SELECT 1 FROM public.holidays h WHERE h.company_id = p_company AND h.date = g.d::date
                      AND (h.branch_id IS NULL OR h.branch_id = p_branch));
$fn$;

-- Share of a month's pay for days a..b of the month ps..pe.
--   thirty   : min(calendar days, 30) / 30 — a full month is always 1
--   calendar : days / days in the month
--   working  : working days / working days in the month
CREATE OR REPLACE FUNCTION public._pay_fraction(p_company uuid, p_branch uuid, p_basis text, ps date, pe date, a date, b date)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE w numeric;
BEGIN
  IF b < a THEN RETURN 0; END IF;
  IF a <= ps AND b >= pe THEN RETURN 1; END IF;
  IF p_basis = 'calendar' THEN RETURN (b - a + 1)::numeric / (pe - ps + 1); END IF;
  IF p_basis = 'working' THEN
    w := public._pay_working_days(p_company, p_branch, ps, pe);
    RETURN CASE WHEN w = 0 THEN 0 ELSE public._pay_working_days(p_company, p_branch, a, b) / w END;
  END IF;
  RETURN LEAST(b - a + 1, 30)::numeric / 30;
END; $fn$;

CREATE OR REPLACE FUNCTION public.build_payroll_run(p_run_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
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
    SELECT * INTO cur FROM public.employee_salary WHERE employee_id = e.id AND effective_from <= v_end
     ORDER BY effective_from DESC LIMIT 1;
    v_days_base := CASE v_basis WHEN 'calendar' THEN (pe - ps + 1)
                                WHEN 'working' THEN GREATEST(public._pay_working_days(v_company, e.branch_id, ps, pe), 1)
                                ELSE 30 END;
    v_daily := CASE WHEN v_base = 'basic' THEN COALESCE(cur.basic_salary, e.basic_salary)
                    ELSE COALESCE(cur.basic_salary + cur.housing_allowance + cur.transport_allowance + cur.other_allowance,
                                  e.basic_salary + e.housing_allowance + e.transport_allowance + e.other_allowance) END / v_days_base;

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
            round(v_unpaid * v_daily, 2) + round(v_partial * v_daily, 2) + v_ded_comp,
            COALESCE((v_keep->e.id::text->>'loan')::numeric, 0), v_keep->e.id::text->>'notes', e.branch_id,
            jsonb_build_object('basis', v_basis, 'unpaid_base', v_base, 'paid_from', v_start, 'paid_to', v_end,
                               'full_month', v_start = ps AND v_end = pe, 'daily_rate', round(v_daily, 4),
                               'unpaid_days', v_unpaid, 'unpaid_amount', round(v_unpaid * v_daily, 2),
                               'partly_paid_days', v_partial_days, 'partly_paid_amount', round(v_partial * v_daily, 2),
                               'leave', v_detail, 'component_earnings', v_earn_comp, 'component_deductions', v_ded_comp))
    RETURNING id INTO v_item;
    FOR k IN SELECT jsonb_object_keys(v_comp) LOOP
      SELECT * INTO sc FROM public.salary_components WHERE id = k::uuid;
      INSERT INTO public.payroll_line_components (company_id, run_item_id, component_id, code, name, kind, amount)
      VALUES (v_company, v_item, sc.id, sc.code, sc.name, sc.kind, round((v_comp->>k)::numeric, 2));
    END LOOP;
    n := n + 1;
  END LOOP;
  UPDATE public.payroll_runs SET updated_at = now() WHERE id = r.id;
  RETURN jsonb_build_object('run_id', r.id, 'employees', n, 'basis', v_basis, 'unpaid_base', v_base);
END; $fn$;

DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['_pay_working_days(uuid, uuid, date, date)', '_pay_fraction(uuid, uuid, text, date, date, date, date)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['build_payroll_run(uuid)', 'set_employee_salary(uuid, date, numeric, numeric, numeric, numeric, jsonb, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END
$g$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: tables = 3, history_rows_missing = 0, anon_build = false.
SELECT (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('salary_components', 'employee_salary', 'payroll_line_components')) AS tables,
       (SELECT count(*) FROM public.employees e WHERE NOT EXISTS (SELECT 1 FROM public.employee_salary s WHERE s.employee_id = e.id)) AS history_rows_missing,
       has_function_privilege('anon', 'public.build_payroll_run(uuid)', 'execute') AS anon_build;
