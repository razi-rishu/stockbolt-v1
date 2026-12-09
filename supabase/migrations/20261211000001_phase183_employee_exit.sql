-- ════════════════════════════════════════════════════════════════════════════
-- phase183 — Employee exit workflow (H6, country queue item 8)
-- ════════════════════════════════════════════════════════════════════════════
-- Decided by Rashid 2026-12-09:
--   * L1 — a loan still owed at exit is recovered from the final salary as far
--     as it goes; the rest comes off the gratuity (Doc 3 P4: Cr 1450 inside the
--     gratuity_settlement entry, the bank pays the net).
--   * unused annual leave is paid through the existing leave salary engine
--     (Doc 3 P3, Dr 6100 / Cr bank); the days leave the leave balance.
--   * the leaver's StockBolt login is switched off at settlement.
--
-- Flow: Start exit (type, notice date, last working day) → checklist →
-- final payroll run pays salary to the last working day (and recovers the
-- loan) → Settle: leave salary + gratuity (loan offset) → employee inactive,
-- login off, exit settled. Existing engines only; no new source type.
--
-- Additive + idempotent. build_payroll_run, settle_gratuity,
-- employee_loan_balance and _loan_due are rebuilt from the live definitions
-- (pg_get_functiondef). settle_gratuity gains three trailing parameters with
-- defaults, so older apps keep calling it unchanged; the old signature is
-- dropped first so exactly one version exists.
-- Undo: new tables/functions need nothing; the four replaced functions go
-- back by redeploying their phase182/phase180 bodies from pg_get_functiondef.
-- Apply after phase180, phase181, phase182.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT CREATE ON SCHEMA public TO ledger_writer;   -- for ALTER OWNER; revoked below

-- ── 1. Tables ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.employee_exits (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id      uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  exit_type        text NOT NULL CHECK (exit_type IN ('resignation', 'termination', 'contract_end', 'retirement', 'death', 'other')),
  notice_date      date NOT NULL,
  last_working_day date NOT NULL,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled', 'cancelled')),
  checklist        jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes            text,
  cancel_reason    text,
  settlement       jsonb,
  settled_at       timestamptz,
  created_by       uuid DEFAULT auth.uid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_exits_dates CHECK (last_working_day >= notice_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS employee_exits_one_live ON public.employee_exits (employee_id) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS employee_exits_company_idx ON public.employee_exits (company_id, status, last_working_day);
CREATE INDEX IF NOT EXISTS employee_exits_employee_idx ON public.employee_exits (employee_id);

-- Loan recovered from a gratuity (decision L1). A record of what happened,
-- not a balance: the amount owed stays derived (_loan_outstanding).
CREATE TABLE IF NOT EXISTS public.employee_loan_recoveries (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id      uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  exit_id          uuid REFERENCES public.employee_exits(id) ON DELETE RESTRICT,
  amount           numeric(15,2) NOT NULL CHECK (amount > 0),
  date             date NOT NULL,
  journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  status           text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_loan_recoveries_employee_idx ON public.employee_loan_recoveries (employee_id);
CREATE INDEX IF NOT EXISTS employee_loan_recoveries_company_idx ON public.employee_loan_recoveries (company_id, date);
CREATE INDEX IF NOT EXISTS employee_loan_recoveries_exit_idx ON public.employee_loan_recoveries (exit_id);
CREATE INDEX IF NOT EXISTS employee_loan_recoveries_je_idx ON public.employee_loan_recoveries (journal_entry_id);

DROP TRIGGER IF EXISTS set_updated_at ON public.employee_exits;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.employee_exits FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at ON public.employee_loan_recoveries;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.employee_loan_recoveries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS: readable by HR or payroll; written only through the functions below.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['employee_exits', 'employee_loan_recoveries'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS hr_read ON public.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON public.%I FOR ALL USING (company_id = public.current_user_company_id()) WITH CHECK (company_id = public.current_user_company_id())', t);
    IF t = 'employee_exits' THEN
      EXECUTE format('CREATE POLICY hr_read ON public.%I AS RESTRICTIVE FOR SELECT USING (public.has_perm(''hr.read'') OR public.has_perm(''payroll.read''))', t);
    ELSE
      EXECUTE format('CREATE POLICY hr_read ON public.%I AS RESTRICTIVE FOR SELECT USING (public.has_perm(''payroll.read''))', t);
    END IF;
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ── 2. Loan owed: one calculation ──────────────────────────────────────────
-- Loans given − recoveries in confirmed / paid runs − recoveries from a gratuity.
CREATE OR REPLACE FUNCTION public._loan_outstanding(p_employee uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT GREATEST(0,
      COALESCE((SELECT sum(amount) FROM public.employee_loans
                 WHERE employee_id = p_employee AND status IN ('active', 'settled')), 0)
    - COALESCE((SELECT sum(i.loan_repayment) FROM public.payroll_run_items i JOIN public.payroll_runs r ON r.id = i.run_id
                 WHERE i.employee_id = p_employee AND r.status IN ('confirmed', 'paid')), 0)
    - COALESCE((SELECT sum(amount) FROM public.employee_loan_recoveries
                 WHERE employee_id = p_employee AND status = 'posted'), 0));
$function$;
REVOKE ALL ON FUNCTION public._loan_outstanding(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._loan_outstanding(uuid) TO ledger_writer, service_role;

CREATE OR REPLACE FUNCTION public.employee_loan_balance(p_employee uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._leave_guard();
BEGIN
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see loans.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee AND company_id = v_company) THEN RETURN 0; END IF;
  RETURN public._loan_outstanding(p_employee);   -- phase183: gratuity recoveries count too
END; $function$;

CREATE OR REPLACE FUNCTION public._loan_due(p_employee uuid, p_period_end date)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT GREATEST(0, LEAST(
    COALESCE((SELECT sum(monthly_installment) FROM public.employee_loans
               WHERE employee_id = p_employee AND status = 'active' AND date <= p_period_end), 0),
    public._loan_outstanding(p_employee)));
$function$;

-- ── 3. Payroll builder: last working day + final-salary loan recovery ──────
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
                    'notes', notes)), '{}'::jsonb)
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
                                          other_allowance, overtime, bonus, deductions, loan_repayment, notes, branch_id, calc)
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
                               'leave_salary_days', v_ls_days, 'leave_salary_amount', v_ls_amt))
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

-- ── 4. Gratuity settlement: loan offset (Doc 3 P4) ─────────────────────────
DROP FUNCTION IF EXISTS public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean);
CREATE OR REPLACE FUNCTION public.settle_gratuity(p_employee_id uuid, p_amount numeric, p_bank_account_id uuid, p_date date DEFAULT NULL::date, p_deactivate boolean DEFAULT true, p_loan_ack boolean DEFAULT false, p_reason text DEFAULT NULL::text, p_leaving_reason text DEFAULT NULL::text, p_release boolean DEFAULT false,
  p_loan_offset numeric DEFAULT 0, p_service_end date DEFAULT NULL::date, p_exit_id uuid DEFAULT NULL::uuid)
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
  v_offset     NUMERIC := round(COALESCE(p_loan_offset, 0), 2);   -- phase183 (L1)
  v_loan_coa   UUID;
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
  -- phase183 (decision L1): part or all of it may be recovered from the gratuity.
  IF v_offset < 0 OR v_offset > v_owed + 0.005 OR v_offset > p_amount + 0.005 THEN
    RAISE EXCEPTION 'The loan taken from the gratuity (%) cannot be more than the loan owed (%) or the gratuity (%).',
      trim(to_char(v_offset, 'FM999999999990.00')), trim(to_char(v_owed, 'FM999999999990.00')),
      trim(to_char(p_amount, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;
  IF v_owed - v_offset > 0.005 AND NOT COALESCE(p_loan_ack, false) THEN
    RAISE EXCEPTION 'This employee still owes % on loans or advances. Confirm that you have dealt with it before settling.',
      trim(to_char(v_owed - v_offset, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;

  -- phase179 (QC-3/QC-4): the amount owed comes from the company rule on the
  -- settlement date (phase180: and the reason for leaving). Paying a different
  -- amount, or settling twice, needs a reason. Nothing else is blocked.
  v_due := public._gratuity_due(v_company_id, p_employee_id, COALESCE(p_service_end, v_date), v_leaving);
  IF COALESCE((v_due->>'settled')::numeric, 0) > 0 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Gratuity of % was already settled for this employee. To pay more, give a reason.',
      trim(to_char((v_due->>'settled')::numeric, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;
  IF abs(p_amount - COALESCE((v_due->>'amount')::numeric, 0)) > 0.005 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'The gratuity due on % is %. To pay a different amount, give a reason.',
      to_char(COALESCE(p_service_end, v_date), 'YYYY-MM-DD'), trim(to_char(COALESCE((v_due->>'amount')::numeric, 0), 'FM999999999990.00'))
      USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_grat_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '2360';
  IF v_grat_id IS NULL THEN RAISE EXCEPTION 'Account 2360 Gratuity Accrual missing'; END IF;
  SELECT ba.coa_account_id, a.code INTO v_bank_coa, v_bank_code
  FROM public.bank_accounts ba JOIN public.chart_of_accounts a ON a.id = ba.coa_account_id
  WHERE ba.id = p_bank_account_id AND ba.company_id = v_company_id;
  IF v_bank_coa IS NULL THEN RAISE EXCEPTION 'Bank account not found'; END IF;
  IF v_offset > 0 THEN
    SELECT id INTO v_loan_coa FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '1450';
    IF v_loan_coa IS NULL THEN RAISE EXCEPTION 'Account 1450 Employee Advances missing'; END IF;
  END IF;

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
    (v_company_id, v_je_id, v_grat_id, '2360', v_date, p_amount, 0, v_label, 'gratuity_settlement', p_employee_id);
  -- phase183 (Doc 3 P4, decision L1): the loan part is credited to 1450, the bank pays the rest.
  IF p_amount - v_offset > 0 THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES (v_company_id, v_je_id, v_bank_coa, v_bank_code, v_date, 0, p_amount - v_offset, v_label, 'gratuity_settlement', p_employee_id);
  END IF;
  IF v_offset > 0 THEN
    INSERT INTO public.general_ledger
      (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
    VALUES (v_company_id, v_je_id, v_loan_coa, '1450', v_date, 0, v_offset, v_label || ' — loan recovered', 'gratuity_settlement', p_employee_id);
    INSERT INTO public.employee_loan_recoveries (company_id, employee_id, exit_id, amount, date, journal_entry_id)
    VALUES (v_company_id, p_employee_id, p_exit_id, v_offset, v_date, v_je_id);
  END IF;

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
                         'released', CASE WHEN COALESCE(p_release, false) THEN v_diff END,
                         'loan_offset', v_offset, 'exit_id', p_exit_id));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('je_id', v_je_id, 'entry_number', v_entry, 'amount', p_amount, 'loan_outstanding', v_owed,
                            'released', v_diff, 'loan_offset', v_offset);
END;
$function$;
ALTER FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean, numeric, date, uuid) OWNER TO ledger_writer;
REVOKE ALL ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean, numeric, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean, text, text, boolean, numeric, date, uuid) TO authenticated, service_role;
GRANT SELECT, INSERT ON public.employee_loan_recoveries TO ledger_writer;
GRANT SELECT ON public.employee_exits TO ledger_writer;


-- ── 5. Exit actions ────────────────────────────────────────────────────────
-- Shared guard: signed in, in a company, allowed to run exits.
CREATE OR REPLACE FUNCTION public._exit_guard(p_write boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v uuid := public._leave_guard();
BEGIN
  IF p_write AND NOT (public.has_perm('hr.write') OR public.has_perm('payroll.write')) THEN
    RAISE EXCEPTION 'Only HR or payroll users can manage exits.' USING ERRCODE = '42501';
  END IF;
  IF NOT p_write AND NOT (public.has_perm('hr.read') OR public.has_perm('payroll.read')) THEN
    RAISE EXCEPTION 'Only HR or payroll users can see exits.' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END; $function$;
REVOKE ALL ON FUNCTION public._exit_guard(boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.start_exit(p_employee uuid, p_type text, p_notice_date date, p_last_day date, p_notes text DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); e public.employees%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
  IF NOT e.is_active THEN RAISE EXCEPTION 'This employee has already left.' USING ERRCODE = 'P0001'; END IF;
  IF p_notice_date IS NULL OR p_last_day IS NULL THEN RAISE EXCEPTION 'Give the notice date and the last working day.' USING ERRCODE = 'P0001'; END IF;
  IF p_last_day < p_notice_date THEN RAISE EXCEPTION 'The last working day cannot be before the notice date.' USING ERRCODE = 'P0001'; END IF;
  IF e.joining_date IS NOT NULL AND p_last_day < e.joining_date THEN
    RAISE EXCEPTION 'The last working day cannot be before the joining date.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.employee_exits WHERE employee_id = p_employee AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'An exit is already open for this employee.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.employee_exits (company_id, employee_id, exit_type, notice_date, last_working_day, notes)
  VALUES (v_company, p_employee, p_type, p_notice_date, p_last_day, NULLIF(btrim(p_notes), ''))
  RETURNING id INTO v_id;
  UPDATE public.employees SET leaving_reason = p_type, updated_at = now() WHERE id = p_employee;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'create', 'employee_exit', v_id,
          jsonb_build_object('employee', e.name, 'type', p_type, 'notice_date', p_notice_date, 'last_working_day', p_last_day));
  RETURN v_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.update_exit(p_exit uuid, p_type text, p_notice_date date, p_last_day date, p_notes text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); x public.employee_exits%ROWTYPE;
BEGIN
  SELECT * INTO x FROM public.employee_exits WHERE id = p_exit AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exit not found.' USING ERRCODE = 'P0002'; END IF;
  IF x.status <> 'open' THEN RAISE EXCEPTION 'Only an open exit can be changed (this one is %).', x.status USING ERRCODE = 'P0001'; END IF;
  IF p_last_day < p_notice_date THEN RAISE EXCEPTION 'The last working day cannot be before the notice date.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.employee_exits SET exit_type = p_type, notice_date = p_notice_date, last_working_day = p_last_day,
         notes = NULLIF(btrim(p_notes), '') WHERE id = p_exit;
  UPDATE public.employees SET leaving_reason = p_type, updated_at = now() WHERE id = x.employee_id;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (v_company, auth.uid(), 'update', 'employee_exit', p_exit,
          jsonb_build_object('type', x.exit_type, 'notice_date', x.notice_date, 'last_working_day', x.last_working_day),
          jsonb_build_object('type', p_type, 'notice_date', p_notice_date, 'last_working_day', p_last_day));
END; $function$;

CREATE OR REPLACE FUNCTION public.set_exit_check(p_exit uuid, p_key text, p_done boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); v jsonb;
BEGIN
  IF p_key NOT IN ('handover', 'assets', 'documents', 'exit_interview') THEN
    RAISE EXCEPTION 'Unknown checklist item.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.employee_exits
     SET checklist = CASE WHEN p_done THEN checklist || jsonb_build_object(p_key, jsonb_build_object('at', now(), 'by', auth.uid()))
                          ELSE checklist - p_key END
   WHERE id = p_exit AND company_id = v_company AND status = 'open'
  RETURNING checklist INTO v;
  IF v IS NULL THEN RAISE EXCEPTION 'Only an open exit can be changed.' USING ERRCODE = 'P0001'; END IF;
  RETURN v;
END; $function$;

CREATE OR REPLACE FUNCTION public.cancel_exit(p_exit uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); x public.employee_exits%ROWTYPE;
BEGIN
  IF NULLIF(btrim(p_reason), '') IS NULL THEN RAISE EXCEPTION 'Give a reason.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO x FROM public.employee_exits WHERE id = p_exit AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exit not found.' USING ERRCODE = 'P0002'; END IF;
  IF x.status <> 'open' THEN RAISE EXCEPTION 'Only an open exit can be cancelled (this one is %).', x.status USING ERRCODE = 'P0001'; END IF;
  -- A final salary already confirmed up to the last day would be short: say so.
  IF EXISTS (SELECT 1 FROM public.payroll_runs r JOIN public.payroll_run_items i ON i.run_id = r.id
              WHERE i.employee_id = x.employee_id AND r.status IN ('confirmed', 'paid')
                AND r.period_year = extract(year FROM x.last_working_day) AND r.period_month = extract(month FROM x.last_working_day)
                AND (i.calc->>'paid_to')::date = x.last_working_day
                AND x.last_working_day < (make_date(r.period_year, r.period_month, 1) + interval '1 month')::date - 1) THEN
    RAISE EXCEPTION 'The payroll run for that month already paid salary only up to the last working day. Void that run first, then cancel the exit.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.employee_exits SET status = 'cancelled', cancel_reason = btrim(p_reason) WHERE id = p_exit;
  UPDATE public.employees SET leaving_reason = NULL, updated_at = now() WHERE id = x.employee_id;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'void', 'employee_exit', p_exit, jsonb_build_object('reason', btrim(p_reason)));
END; $function$;

-- The settlement sheet: everything owed at exit, from the existing calculations.
CREATE OR REPLACE FUNCTION public.exit_settlement_sheet(p_exit uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public._exit_guard(false);
  x public.employee_exits%ROWTYPE; e public.employees%ROWTYPE;
  v_run jsonb; v_type uuid; v_days numeric := 0; v_rate numeric := 0; v_grat jsonb; v_owed numeric;
BEGIN
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see the settlement.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO x FROM public.employee_exits WHERE id = p_exit AND company_id = v_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exit not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO e FROM public.employees WHERE id = x.employee_id;

  -- Final salary: the run of the month of the last working day.
  SELECT jsonb_build_object('id', r.id, 'run_number', r.run_number, 'status', r.status,
                            'period_year', r.period_year, 'period_month', r.period_month,
                            'included', i.id IS NOT NULL, 'paid_to', i.calc->>'paid_to',
                            'net', CASE WHEN i.id IS NULL THEN NULL ELSE
                              i.basic_salary + i.housing_allowance + i.transport_allowance + i.other_allowance + i.overtime + i.bonus
                              - i.deductions - i.loan_repayment - COALESCE(i.social_employee, 0) END,
                            'loan_repayment', i.loan_repayment)
    INTO v_run
    FROM public.payroll_runs r
    LEFT JOIN public.payroll_run_items i ON i.run_id = r.id AND i.employee_id = x.employee_id
   WHERE r.company_id = v_company AND r.status <> 'void'
     AND r.period_year = extract(year FROM x.last_working_day) AND r.period_month = extract(month FROM x.last_working_day)
   ORDER BY r.created_at DESC LIMIT 1;

  -- Unused annual leave on the last working day (the leave engine's balance).
  SELECT lt.id INTO v_type FROM public.leave_types lt WHERE lt.company_id = v_company AND lt.code = 'annual' AND lt.needs_balance;
  IF v_type IS NOT NULL AND (public._leave_policy(x.employee_id, v_type)).id IS NOT NULL THEN
    PERFORM public._leave_accrue(x.employee_id, v_type, LEAST(x.last_working_day, CURRENT_DATE));
    v_days := GREATEST(0, public._leave_available(x.employee_id, v_type, x.last_working_day)
              - COALESCE((SELECT sum(days) FROM public.leave_requests WHERE employee_id = x.employee_id
                           AND leave_type_id = v_type AND status IN ('pending', 'returned')), 0));
  END IF;
  v_rate := COALESCE(public._payroll_daily_rate(v_company, x.employee_id, x.last_working_day), 0);
  v_grat := public._gratuity_due(v_company, x.employee_id, x.last_working_day, x.exit_type);
  v_owed := public._loan_outstanding(x.employee_id);

  RETURN jsonb_build_object(
    'exit', to_jsonb(x), 'employee_name', e.name, 'include_in_payroll', e.include_in_payroll IS NOT FALSE,
    'user_id', e.user_id, 'final_run', v_run,
    'leave_days', round(v_days, 2), 'daily_rate', round(v_rate, 4), 'leave_amount', round(v_days * v_rate, 2),
    'gratuity', v_grat, 'loan_owed', v_owed,
    'loan_from_gratuity', LEAST(v_owed, GREATEST(COALESCE((v_grat->>'amount')::numeric, 0), 0)));
END; $function$;

-- Settle: leave salary + gratuity (with the loan offset), employee inactive,
-- login off. One transaction: any refusal leaves nothing behind.
CREATE OR REPLACE FUNCTION public.settle_exit(p_exit uuid, p_bank_account_id uuid, p_date date,
  p_leave_days numeric, p_leave_amount numeric, p_gratuity numeric,
  p_reason text DEFAULT NULL, p_release boolean DEFAULT false, p_loan_ack boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public._exit_guard(true);
  x public.employee_exits%ROWTYPE; e public.employees%ROWTYPE; r public.payroll_runs%ROWTYPE;
  v_type uuid; v_avail numeric := 0; v_ls uuid; v_g jsonb; v_owed numeric; v_offset numeric := 0;
  v_login text := 'none'; v_role text; v_settle jsonb;
BEGIN
  IF NOT public.has_perm('payroll.write') THEN RAISE EXCEPTION 'Only payroll users can settle an exit.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO x FROM public.employee_exits WHERE id = p_exit AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exit not found.' USING ERRCODE = 'P0002'; END IF;
  IF x.status <> 'open' THEN RAISE EXCEPTION 'This exit is already %.', x.status USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO e FROM public.employees WHERE id = x.employee_id FOR UPDATE;
  IF p_date IS NULL OR p_date < x.last_working_day THEN
    RAISE EXCEPTION 'Settle on or after the last working day (%).', to_char(x.last_working_day, 'YYYY-MM-DD') USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(p_leave_days, 0) < 0 OR COALESCE(p_leave_amount, 0) < 0 OR COALESCE(p_gratuity, 0) < 0 THEN
    RAISE EXCEPTION 'Amounts cannot be negative.' USING ERRCODE = 'P0001';
  END IF;

  -- The final salary must be confirmed first: it pays up to the last working
  -- day and recovers the loan as far as it goes (decision L1).
  IF e.include_in_payroll IS NOT FALSE THEN
    SELECT * INTO r FROM public.payroll_runs
     WHERE company_id = v_company AND status <> 'void'
       AND period_year = extract(year FROM x.last_working_day) AND period_month = extract(month FROM x.last_working_day)
     ORDER BY created_at DESC LIMIT 1;
    IF NOT FOUND OR r.status = 'draft' THEN
      RAISE EXCEPTION 'Confirm the payroll run for %/% first. It pays the salary up to the last working day.',
        lpad(extract(month FROM x.last_working_day)::text, 2, '0'), extract(year FROM x.last_working_day) USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Unused leave: the leave salary engine (Doc 3 P3); the days leave the balance.
  IF COALESCE(p_leave_days, 0) > 0 OR COALESCE(p_leave_amount, 0) > 0 THEN
    IF NOT (p_leave_days > 0 AND p_leave_amount > 0) THEN
      RAISE EXCEPTION 'Give both the leave days and the amount, or neither.' USING ERRCODE = 'P0001';
    END IF;
    SELECT lt.id INTO v_type FROM public.leave_types lt WHERE lt.company_id = v_company AND lt.code = 'annual' AND lt.needs_balance;
    IF v_type IS NOT NULL AND (public._leave_policy(x.employee_id, v_type)).id IS NOT NULL THEN
      PERFORM public._leave_accrue(x.employee_id, v_type, LEAST(x.last_working_day, CURRENT_DATE));
      v_avail := public._leave_available(x.employee_id, v_type, x.last_working_day);
      IF p_leave_days > v_avail + 0.0005 THEN
        RAISE EXCEPTION 'Only % days of annual leave are left on the last working day.', trim(to_char(GREATEST(v_avail, 0), 'FM999990.99')) USING ERRCODE = 'P0001';
      END IF;
    END IF;
    INSERT INTO public.leave_salary_payments (company_id, employee_id, days, amount, bank_account_id, date, notes)
    VALUES (v_company, x.employee_id, round(p_leave_days, 2), round(p_leave_amount, 2), p_bank_account_id, p_date, 'Unused leave at exit')
    RETURNING id INTO v_ls;
    PERFORM public.pay_leave_salary(v_ls);
  END IF;

  -- Gratuity, with whatever loan is still owed taken off it first.
  v_owed := public._loan_outstanding(x.employee_id);
  IF COALESCE(p_gratuity, 0) > 0 THEN
    v_offset := LEAST(v_owed, round(p_gratuity, 2));
    v_g := public.settle_gratuity(x.employee_id, round(p_gratuity, 2), p_bank_account_id, p_date, true, p_loan_ack,
                                  p_reason, x.exit_type, p_release, v_offset, x.last_working_day, x.id);
  ELSE
    IF v_owed > 0.005 AND NOT COALESCE(p_loan_ack, false) THEN
      RAISE EXCEPTION 'This employee still owes % on loans or advances. Confirm that you have dealt with it before settling.',
        trim(to_char(v_owed, 'FM999999999990.00')) USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.employees SET is_active = false, leaving_reason = x.exit_type, updated_at = now() WHERE id = x.employee_id;
  END IF;

  -- Login off (decision 2026-12-09). Never the person settling, never the last admin.
  IF e.user_id IS NOT NULL THEN
    SELECT role INTO v_role FROM public.profiles WHERE id = e.user_id AND company_id = v_company AND is_active;
    IF v_role IS NULL THEN v_login := 'none';
    ELSIF e.user_id = auth.uid() THEN v_login := 'kept_self';
    ELSIF v_role = 'admin' AND (SELECT count(*) FROM public.profiles WHERE company_id = v_company AND role = 'admin' AND is_active) <= 1 THEN
      v_login := 'kept_last_admin';
    ELSE
      UPDATE public.profiles SET is_active = false WHERE id = e.user_id AND company_id = v_company;
      INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, metadata)
      VALUES (v_company, auth.uid(), 'update', 'profile', e.user_id, jsonb_build_object('is_active', false, 'exit', p_exit));
      v_login := 'removed';
    END IF;
  END IF;

  v_settle := jsonb_build_object('date', p_date, 'bank_account_id', p_bank_account_id,
    'leave_salary_id', v_ls, 'leave_days', COALESCE(round(p_leave_days, 2), 0), 'leave_amount', COALESCE(round(p_leave_amount, 2), 0),
    'gratuity', COALESCE(round(p_gratuity, 2), 0), 'gratuity_je', v_g->>'entry_number',
    'loan_offset', v_offset, 'loan_left', GREATEST(v_owed - v_offset, 0), 'login', v_login);
  UPDATE public.employee_exits SET status = 'settled', settled_at = now(), settlement = v_settle WHERE id = p_exit;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'pay', 'employee_exit', p_exit, v_settle);
  RETURN v_settle;
END; $function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.start_exit(uuid, text, date, date, text)', 'public.update_exit(uuid, text, date, date, text)',
    'public.set_exit_check(uuid, text, boolean)', 'public.cancel_exit(uuid, text)',
    'public.exit_settlement_sheet(uuid)',
    'public.settle_exit(uuid, uuid, date, numeric, numeric, numeric, text, boolean, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check (all true).
SELECT (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'
         AND tablename IN ('employee_exits', 'employee_loan_recoveries')) = 2 AS tables,
       (SELECT count(*) FROM pg_proc WHERE proname = 'settle_gratuity') = 1 AS one_settle,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'settle_gratuity') = 'ledger_writer' AS settle_owner,
       (SELECT prosrc ~ 'employee_loan_recoveries' FROM pg_proc WHERE proname = 'settle_gratuity') AS settle_patched,
       (SELECT prosrc ~ 'employee_exits' FROM pg_proc WHERE proname = 'build_payroll_run') AS build_patched,
       (SELECT prosrc ~ '_loan_outstanding' FROM pg_proc WHERE proname = 'employee_loan_balance') AS balance_patched,
       NOT has_function_privilege('anon', 'public.settle_exit(uuid, uuid, date, numeric, numeric, numeric, text, boolean, boolean)', 'execute') AS anon_blocked,
       NOT has_function_privilege('authenticated', 'public._loan_outstanding(uuid)', 'execute') AS calc_private,
       NOT has_table_privilege('authenticated', 'public.employee_exits', 'insert') AS exits_read_only,
       NOT has_schema_privilege('ledger_writer', 'public', 'create') AS lw_no_create;
