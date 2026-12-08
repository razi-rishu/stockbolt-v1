-- ═══════════════════════════════════════════════════════════════════════════
-- phase179 — HR money fixes, group A (QC-1 … QC-4 + India fixed-term gratuity)
-- ═══════════════════════════════════════════════════════════════════════════
-- No new accounting rule. Every posting is one Doc 3 already has:
--   leave salary  Dr 6100 / Cr bank   (P3)   payroll  Dr 6100 / Cr 2350 (P1)
--   settlement    Dr 2360 / Cr bank   (P2)
--
-- One calculation each (Rashid, 2026-12-08: "never duplicate anything"):
--   _payroll_daily_rate      the daily rate payroll uses; now also prices
--                            leave salary paid in advance.
--   _leave_salary_advance_in leave salary paid in advance for leave inside a
--                            date range; payroll takes its share off.
--   _gratuity_rule /         the company's end-of-service rule and its monthly
--   _gratuity_month_accrual  accrual — payroll confirm and the settlement both
--                            use them (confirm's figures are unchanged).
--   _gratuity_due            what is owed on a date, by the company rule.
--
-- QC-1  Leave salary paid for an approved leave was paid again by the payroll
--       of that month. leave_salary_payments.leave_request_id links an advance
--       to its leave; build_payroll_run takes the advance's share for the
--       month off the employee's pay (shown as "leave salary paid in
--       advance"). Total salary cost (6100) stays one month's salary.
--       Guards: an advance cannot be paid once the payroll covering its dates
--       is confirmed, voided once that payroll deducted it, or its leave
--       cancelled while it stands; a draft run built before an advance was
--       paid must be recalculated before it can be confirmed.
-- QC-2  An advance carries the leave request's own days, so the leave balance
--       is charged once (by the leave), never again as encashment.
-- QC-3  Gratuity due follows the company rule: UAE — nothing under 1 year,
--       21/30 days of basic, unpaid leave not counted as service, cap 2
--       years' basic; India — after 5 years (contract staff after 1 year,
--       labour codes 21 Nov 2025), 15/26 of basic per year (part year over 6
--       months counts), cap ₹20 lakh; none — 0. As of the settlement date.
-- QC-4  settle_gratuity refuses an amount different from the gratuity due, or
--       a second settlement, unless a reason is given (kept in the audit log).
--
-- settle_gratuity gains a 7th parameter (default NULL): the 6-argument
-- function is dropped and recreated with the same owner (ledger_writer),
-- security and grants. Older apps still work; an amount that differs from
-- the due is refused with a clear message.
--
-- SAFE TO RE-RUN. Existing confirmed payroll runs, leave salaries and
-- settlements are not changed.
-- UNDO (forward only): redeploy the prior bodies of build_payroll_run,
-- confirm_payroll_run and settle_gratuity (6 args) from pg_get_functiondef
-- copies taken before applying; drop the new triggers. The new column can stay.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT CREATE ON SCHEMA public TO ledger_writer;   -- for ALTER OWNER; revoked below

-- ── Link an advance to its leave ───────────────────────────────────────────
ALTER TABLE public.leave_salary_payments
  ADD COLUMN IF NOT EXISTS leave_request_id uuid REFERENCES public.leave_requests(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS leave_salary_payments_leave_request_idx
  ON public.leave_salary_payments (leave_request_id) WHERE leave_request_id IS NOT NULL;
-- One live advance per leave.
CREATE UNIQUE INDEX IF NOT EXISTS leave_salary_payments_one_advance
  ON public.leave_salary_payments (leave_request_id) WHERE leave_request_id IS NOT NULL AND status <> 'void';

-- ── Shared: payroll daily rate (moved out of build_payroll_run unchanged) ──
CREATE OR REPLACE FUNCTION public._payroll_daily_rate(p_company uuid, p_employee uuid, p_on date)
RETURNS numeric LANGUAGE plpgsql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_basis text; v_base text; ps date; pe date; v_days numeric;
        e public.employees%ROWTYPE; cur public.employee_salary%ROWTYPE;
BEGIN
  SELECT COALESCE(pay_day_basis, 'thirty'), COALESCE(unpaid_base, 'gross') INTO v_basis, v_base
    FROM public.hr_settings WHERE company_id = p_company;
  v_basis := COALESCE(v_basis, 'thirty'); v_base := COALESCE(v_base, 'gross');
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND company_id = p_company;
  IF NOT FOUND THEN RETURN NULL; END IF;
  ps := date_trunc('month', p_on)::date;
  pe := (ps + interval '1 month')::date - 1;
  SELECT * INTO cur FROM public.employee_salary WHERE employee_id = p_employee AND effective_from <= p_on
   ORDER BY effective_from DESC LIMIT 1;
  v_days := CASE v_basis WHEN 'calendar' THEN (pe - ps + 1)
                         WHEN 'working' THEN GREATEST(public._pay_working_days(p_company, e.branch_id, ps, pe), 1)
                         ELSE 30 END;
  RETURN CASE WHEN v_base = 'basic' THEN COALESCE(cur.basic_salary, e.basic_salary)
              ELSE COALESCE(cur.basic_salary + cur.housing_allowance + cur.transport_allowance + cur.other_allowance,
                            e.basic_salary + e.housing_allowance + e.transport_allowance + e.other_allowance) END / v_days;
END; $fn$;

-- What the screen uses to price leave salary in advance.
CREATE OR REPLACE FUNCTION public.payroll_daily_rate(p_employee uuid, p_on date DEFAULT CURRENT_DATE)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id();
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see salary rates.' USING ERRCODE = '42501'; END IF;
  RETURN round(public._payroll_daily_rate(v_company, p_employee, p_on), 4);
END; $fn$;

-- ── Shared: leave salary paid in advance for leave inside a date range ────
-- An advance covering several months is split by calendar days; the shares
-- are rounded cumulatively so they always add up to the amount paid.
CREATE OR REPLACE FUNCTION public._leave_salary_advance_in(p_employee uuid, p_from date, p_to date)
RETURNS TABLE (days numeric, amount numeric) LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  WITH a AS (
    SELECT ls.amount AS amt, ls.leave_from AS f, (ls.leave_to - ls.leave_from + 1)::numeric AS span,
           GREATEST(ls.leave_from, p_from) AS a0, LEAST(ls.leave_to, p_to) AS b0,
           q.leave_type_id, CASE WHEN q.date_from = q.date_to THEN q.half_day ELSE 'none' END AS half
      FROM public.leave_salary_payments ls
      JOIN public.leave_requests q ON q.id = ls.leave_request_id
     WHERE ls.employee_id = p_employee AND ls.status = 'paid' AND ls.leave_request_id IS NOT NULL
       AND ls.leave_from <= p_to AND ls.leave_to >= p_from)
  SELECT COALESCE(sum(public.leave_count_days(p_employee, leave_type_id, a0, b0, half)), 0)::numeric,
         COALESCE(sum(round(amt * ((b0 - f + 1) / span), 2) - round(amt * ((a0 - f) / span), 2)), 0)::numeric
    FROM a;
$fn$;

-- ── Shared: end-of-service rule and monthly accrual (from confirm, unchanged) ──
CREATE OR REPLACE FUNCTION public._gratuity_rule(p_company uuid)
RETURNS text LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT COALESCE((SELECT gratuity_rule FROM public.hr_settings WHERE company_id = p_company),
                  CASE (SELECT country_code FROM public.companies WHERE id = p_company) WHEN 'AE' THEN 'uae' ELSE 'none' END);
$fn$;

CREATE OR REPLACE FUNCTION public._gratuity_month_accrual(p_rule text, p_basic numeric, p_joining date, p_on date)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT CASE
    WHEN p_joining IS NULL OR COALESCE(p_basic, 0) <= 0 THEN 0
    -- UAE: 21 days/year of basic for the first 5 years of service, 30 after.
    WHEN p_rule = 'uae' THEN
      CASE WHEN (EXTRACT(YEAR FROM AGE(p_on, p_joining)) * 12 + EXTRACT(MONTH FROM AGE(p_on, p_joining))) >= 60
           THEN ROUND(p_basic * 30.0 / 30.0 / 12.0, 2)
           ELSE ROUND(p_basic * 21.0 / 30.0 / 12.0, 2) END
    -- India, Payment of Gratuity Act: 15/26 of monthly wages per year of service.
    WHEN p_rule = 'india' THEN ROUND(p_basic * 15.0 / 26.0 / 12.0, 2)
    ELSE 0 END::numeric;
$fn$;

-- ── Shared: gratuity due on a date (QC-3) ──────────────────────────────────
CREATE OR REPLACE FUNCTION public._gratuity_due(p_company uuid, p_employee uuid, p_as_of date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  e public.employees%ROWTYPE; v_rule text; v_basic numeric; v_days numeric := 0; v_unpaid numeric := 0;
  v_years numeric; v_counted numeric := 0; v_min numeric; v_cap numeric; v_amt numeric := 0; v_elig boolean := false;
  v_accrued numeric; v_settled numeric;
BEGIN
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND company_id = p_company;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_rule := public._gratuity_rule(p_company);
  SELECT basic_salary INTO v_basic FROM public.employee_salary
   WHERE employee_id = e.id AND effective_from <= p_as_of ORDER BY effective_from DESC LIMIT 1;
  v_basic := COALESCE(v_basic, e.basic_salary, 0);
  IF e.joining_date IS NOT NULL AND p_as_of >= e.joining_date THEN v_days := p_as_of - e.joining_date + 1; END IF;

  IF v_rule = 'uae' AND v_days > 0 THEN
    -- Decree-Law 33/2021 Art. 51: days of unpaid leave are not service.
    -- Counted the way payroll deducted them.
    SELECT COALESCE(sum(public.leave_count_days(e.id, q.leave_type_id, GREATEST(q.date_from, e.joining_date),
             LEAST(q.date_to, p_as_of), CASE WHEN q.date_from = q.date_to THEN q.half_day ELSE 'none' END)), 0)
      INTO v_unpaid
      FROM public.leave_requests q JOIN public.leave_types t ON t.id = q.leave_type_id
     WHERE q.employee_id = e.id AND q.status = 'approved' AND t.pay_kind = 'unpaid'
       AND q.date_from <= p_as_of AND q.date_to >= e.joining_date;
  END IF;
  v_years := GREATEST(v_days - v_unpaid, 0) / 365.0;

  IF v_rule = 'uae' THEN
    v_min := 1; v_cap := v_basic * 24;
    v_elig := v_years >= v_min;
    v_counted := v_years;
    v_amt := LEAST((LEAST(v_years, 5) * 21 + GREATEST(v_years - 5, 0) * 30) * v_basic / 30, v_cap);
  ELSIF v_rule = 'india' THEN
    -- Contract (fixed-term) staff qualify after 1 year and are paid pro rata
    -- (Code on Social Security, in force 21 Nov 2025); others after 5 years,
    -- each completed year plus a part year over 6 months.
    v_cap := 2000000;
    IF e.employment_type = 'contract' THEN
      v_min := 1; v_counted := v_years;
    ELSE
      v_min := 5; v_counted := floor(v_years) + CASE WHEN v_years - floor(v_years) > 0.5 THEN 1 ELSE 0 END;
    END IF;
    v_elig := v_years >= v_min;
    v_amt := LEAST(v_basic * 15 / 26 * v_counted, v_cap);
  END IF;
  IF NOT v_elig THEN v_amt := 0; END IF;

  -- Set aside so far by confirmed payroll (same monthly formula) and paid out.
  SELECT COALESCE(sum(public._gratuity_month_accrual(v_rule, i.basic_salary, e.joining_date, r.date)), 0) INTO v_accrued
    FROM public.payroll_run_items i JOIN public.payroll_runs r ON r.id = i.run_id
   WHERE i.employee_id = e.id AND r.status IN ('confirmed', 'paid');
  SELECT COALESCE(sum(g.debit), 0) INTO v_settled
    FROM public.gl_active g JOIN public.journal_entries j ON j.id = g.journal_entry_id
   WHERE j.company_id = p_company AND j.source_type = 'gratuity_settlement' AND j.source_id = e.id AND g.account_code = '2360';

  RETURN jsonb_build_object('rule', v_rule, 'as_of', p_as_of, 'joining_date', e.joining_date,
    'service_days', v_days, 'unpaid_days', v_unpaid, 'years', round(v_years, 4), 'counted_years', round(v_counted, 4),
    'min_years', v_min, 'eligible', v_elig, 'basic', v_basic, 'cap', v_cap, 'amount', round(v_amt, 2),
    'accrued', v_accrued, 'settled', v_settled);
END; $fn$;

CREATE OR REPLACE FUNCTION public.gratuity_entitlement(p_employee uuid, p_as_of date DEFAULT CURRENT_DATE)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id(); v jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see gratuity.' USING ERRCODE = '42501'; END IF;
  v := public._gratuity_due(v_company, p_employee, COALESCE(p_as_of, CURRENT_DATE));
  IF v IS NULL THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN v;
END; $fn$;

-- The employee list: every active employee's gratuity due on one date.
CREATE OR REPLACE FUNCTION public.gratuity_estimates(p_as_of date DEFAULT CURRENT_DATE)
RETURNS TABLE (employee_id uuid, amount numeric, eligible boolean, years numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id();
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see gratuity.' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT e.id, (d->>'amount')::numeric, (d->>'eligible')::boolean, (d->>'years')::numeric
      FROM public.employees e, LATERAL public._gratuity_due(v_company, e.id, COALESCE(p_as_of, CURRENT_DATE)) d
     WHERE e.company_id = v_company AND e.is_active;
END; $fn$;

-- ── QC-1 guards: advance ↔ its leave ↔ payroll ───────────────────────────
CREATE OR REPLACE FUNCTION public.tg_leave_salary_advance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE q record; v_month text;
BEGIN
  IF NEW.leave_request_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW.leave_request_id IS DISTINCT FROM OLD.leave_request_id THEN
    SELECT r.*, t.pay_kind INTO q FROM public.leave_requests r JOIN public.leave_types t ON t.id = r.leave_type_id
     WHERE r.id = NEW.leave_request_id;
    IF NOT FOUND OR q.company_id <> NEW.company_id OR q.employee_id <> NEW.employee_id THEN
      RAISE EXCEPTION 'That leave was not found for this employee.' USING ERRCODE = 'P0002';
    END IF;
    IF q.status <> 'approved' THEN RAISE EXCEPTION 'Leave salary in advance can only be paid for approved leave.' USING ERRCODE = 'P0001'; END IF;
    IF q.pay_kind <> 'paid' THEN RAISE EXCEPTION 'Leave salary in advance is only for paid leave.' USING ERRCODE = 'P0001'; END IF;
    -- QC-2: the advance carries the leave's own days and dates.
    NEW.leave_from := q.date_from; NEW.leave_to := q.date_to; NEW.days := q.days;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'paid' THEN
      SELECT to_char(make_date(r.period_year, r.period_month, 1), 'FMMonth YYYY') INTO v_month
        FROM public.payroll_runs r JOIN public.payroll_run_items i ON i.run_id = r.id
       WHERE r.company_id = NEW.company_id AND i.employee_id = NEW.employee_id AND r.status IN ('confirmed', 'paid')
         AND make_date(r.period_year, r.period_month, 1) <= NEW.leave_to
         AND (make_date(r.period_year, r.period_month, 1) + interval '1 month')::date - 1 >= NEW.leave_from
       ORDER BY r.period_year, r.period_month LIMIT 1;
      IF v_month IS NOT NULL THEN
        RAISE EXCEPTION 'The % payroll is already confirmed and pays these leave days. Pay leave salary in advance before that month''s payroll.', v_month
          USING ERRCODE = 'P0001';
      END IF;
    ELSIF NEW.status = 'void' AND OLD.status = 'paid' THEN
      SELECT to_char(make_date(r.period_year, r.period_month, 1), 'FMMonth YYYY') INTO v_month
        FROM public.payroll_runs r JOIN public.payroll_run_items i ON i.run_id = r.id
       WHERE r.company_id = NEW.company_id AND i.employee_id = NEW.employee_id AND r.status IN ('confirmed', 'paid')
         AND COALESCE((i.calc->>'leave_salary_amount')::numeric, 0) > 0
         AND make_date(r.period_year, r.period_month, 1) <= NEW.leave_to
         AND (make_date(r.period_year, r.period_month, 1) + interval '1 month')::date - 1 >= NEW.leave_from
       ORDER BY r.period_year, r.period_month LIMIT 1;
      IF v_month IS NOT NULL THEN
        RAISE EXCEPTION 'The % payroll already took this leave salary off the employee''s pay. Void that payroll run first.', v_month
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END; $fn$;
DROP TRIGGER IF EXISTS leave_salary_payments_advance ON public.leave_salary_payments;
CREATE TRIGGER leave_salary_payments_advance BEFORE INSERT OR UPDATE ON public.leave_salary_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_leave_salary_advance();

-- A leave whose salary was paid in advance cannot be cancelled or rejected
-- until that leave salary is voided.
CREATE OR REPLACE FUNCTION public.tg_leave_request_advance_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
BEGIN
  IF OLD.status = 'approved' AND NEW.status IS DISTINCT FROM OLD.status
     AND EXISTS (SELECT 1 FROM public.leave_salary_payments
                  WHERE leave_request_id = OLD.id AND status = 'paid') THEN
    RAISE EXCEPTION 'Leave salary was paid in advance for this leave. Void that leave salary first.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END; $fn$;
DROP TRIGGER IF EXISTS leave_requests_advance_guard ON public.leave_requests;
CREATE TRIGGER leave_requests_advance_guard BEFORE UPDATE OF status ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.tg_leave_request_advance_guard();

-- A draft run calculated before an advance was paid (or voided) is stale.
CREATE OR REPLACE FUNCTION public.tg_payroll_run_leave_salary_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'confirmed' AND EXISTS (
       SELECT 1 FROM public.payroll_run_items i,
              LATERAL public._leave_salary_advance_in(i.employee_id, (i.calc->>'paid_from')::date, (i.calc->>'paid_to')::date) x
        WHERE i.run_id = NEW.id AND i.calc ? 'paid_from'
          AND abs(x.amount - COALESCE((i.calc->>'leave_salary_amount')::numeric, 0)) > 0.005) THEN
    RAISE EXCEPTION 'Leave salary was paid or voided after this run was calculated. Recalculate the run, then confirm.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END; $fn$;
DROP TRIGGER IF EXISTS payroll_runs_leave_salary_check ON public.payroll_runs;
CREATE TRIGGER payroll_runs_leave_salary_check BEFORE UPDATE OF status ON public.payroll_runs
  FOR EACH ROW EXECUTE FUNCTION public.tg_payroll_run_leave_salary_check();

-- ── build_payroll_run (live body + QC-1 deduction; rate from the shared fn) ──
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
    n := n + 1;
  END LOOP;
  UPDATE public.payroll_runs SET updated_at = now() WHERE id = r.id;
  RETURN jsonb_build_object('run_id', r.id, 'employees', n, 'basis', v_basis, 'unpaid_base', v_base);
END; $function$;

-- ── confirm_payroll_run (live body; gratuity rule + accrual from the shared fns) ──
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
  v_grat_rule  TEXT;   -- phase168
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

  -- phase168 (decision P5): accrual by the company gratuity rule. NULL = UAE for AE, none otherwise.
  -- phase179: the rule and the monthly amount come from one shared function each,
  -- also used by the gratuity due at settlement (same figures as before).
  v_grat_rule := public._gratuity_rule(v_company_id);
  SELECT COALESCE(SUM(public._gratuity_month_accrual(v_grat_rule, i.basic_salary, e.joining_date, v_run.date)), 0)
    INTO v_grat
    FROM public.payroll_run_items i
    JOIN public.employees e ON e.id = i.employee_id
   WHERE i.run_id = p_run_id;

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

-- ── settle_gratuity (live body + QC-3/QC-4 check; 7th parameter p_reason) ──
DROP FUNCTION IF EXISTS public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean);
CREATE OR REPLACE FUNCTION public.settle_gratuity(p_employee_id uuid, p_amount numeric, p_bank_account_id uuid, p_date date DEFAULT NULL::date, p_deactivate boolean DEFAULT true, p_loan_ack boolean DEFAULT false, p_reason text DEFAULT NULL::text)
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
  v_grat_id    UUID;  v_bank_coa UUID;  v_bank_code TEXT;
  v_seq        BIGINT; v_entry TEXT; v_je_id UUID; v_label TEXT;
  v_owed       NUMERIC := 0;
  v_due        JSONB;    -- phase179
  v_reason     TEXT := NULLIF(btrim(p_reason), '');
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']); -- phase158
  SELECT company_id INTO v_company_id FROM public.profiles WHERE id = v_user_id;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'settle_gratuity: no company for user'; END IF;
  IF p_amount <= 0 THEN RAISE EXCEPTION 'Settlement amount must be positive'; END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND company_id = v_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found'; END IF;

  -- phase171 (LOAN-01): an outstanding loan must be acknowledged, never silently left behind.
  v_owed := public.employee_loan_balance(p_employee_id);
  IF v_owed > 0 AND NOT COALESCE(p_loan_ack, false) THEN
    RAISE EXCEPTION 'This employee still owes % on loans or advances. Confirm that you have dealt with it before settling.',
      trim(to_char(v_owed, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;

  -- phase179 (QC-3/QC-4): the amount owed comes from the company rule on the
  -- settlement date. Paying a different amount, or settling twice, needs a reason.
  v_due := public._gratuity_due(v_company_id, p_employee_id, v_date);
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
    p_amount, p_amount, v_user_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO public.general_ledger
    (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES
    (v_company_id, v_je_id, v_grat_id, '2360', v_date, p_amount, 0, v_label, 'gratuity_settlement', p_employee_id),
    (v_company_id, v_je_id, v_bank_coa, v_bank_code, v_date, 0, p_amount, v_label, 'gratuity_settlement', p_employee_id);

  IF p_deactivate THEN
    UPDATE public.employees SET is_active = false, updated_at = NOW() WHERE id = p_employee_id;
  END IF;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company_id, v_user_id, 'gratuity_settlement', 'employee', p_employee_id,
      jsonb_build_object('name', v_emp.name, 'amount', p_amount, 'je', v_entry, 'deactivated', p_deactivate,
                         'loan_outstanding', v_owed, 'due', v_due->'amount', 'reason', v_reason));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('je_id', v_je_id, 'entry_number', v_entry, 'amount', p_amount, 'loan_outstanding', v_owed);
END;
$function$;
ALTER FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text) OWNER TO ledger_writer;
REVOKE ALL ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text) TO authenticated, service_role;

-- ── Grants ────────────────────────────────────────────────────────────────
-- Internal helpers take a company id: never callable by users directly.
-- ledger_writer owns confirm_payroll_run and settle_gratuity, which call them.
DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public._payroll_daily_rate(uuid, uuid, date)', 'public._leave_salary_advance_in(uuid, date, date)',
                           'public._gratuity_rule(uuid)', 'public._gratuity_month_accrual(text, numeric, date, date)',
                           'public._gratuity_due(uuid, uuid, date)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ledger_writer, service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.tg_leave_salary_advance()', 'public.tg_leave_request_advance_guard()',
                           'public.tg_payroll_run_leave_salary_check()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.payroll_daily_rate(uuid, date)', 'public.gratuity_entitlement(uuid, date)',
                           'public.gratuity_estimates(date)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $g$;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check (all true): settle_args = 7, settle_owner = ledger_writer, confirm_owner = ledger_writer,
-- anon cannot run any new function, lw_can_create = false.
SELECT (SELECT pronargs FROM pg_proc WHERE proname = 'settle_gratuity') = 7 AS settle_args,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'settle_gratuity') = 'ledger_writer' AS settle_owner,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'confirm_payroll_run') = 'ledger_writer' AS confirm_owner,
       NOT has_function_privilege('anon', 'public.gratuity_entitlement(uuid, date)', 'execute') AS anon_blocked,
       NOT has_function_privilege('authenticated', 'public._gratuity_due(uuid, uuid, date)', 'execute') AS helper_private,
       (SELECT prosrc ~ '_leave_salary_advance_in' FROM pg_proc WHERE proname = 'build_payroll_run') AS build_patched,
       (SELECT prosrc ~ '_gratuity_month_accrual' FROM pg_proc WHERE proname = 'confirm_payroll_run') AS confirm_patched,
       NOT has_schema_privilege('ledger_writer', 'public', 'create') AS lw_no_create;
