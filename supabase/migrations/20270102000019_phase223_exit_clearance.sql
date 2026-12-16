-- ════════════════════════════════════════════════════════════════════════════
-- phase223 — Exit and end of service: company property, sign-offs, warnings
-- ════════════════════════════════════════════════════════════════════════════
-- Decided by Rashid 2026-12-16:
--   * only three things still stop a settlement: the final payroll not
--     confirmed, a payment date before the last working day, and more leave
--     days than the employee has left. Everything else is a warning the person
--     settling accepts; the accepted warnings are kept in the settlement.
--   * a charge for lost or damaged property goes in the final payroll run's
--     Deductions (Doc 3 P1). Nothing new is posted here; a warning shows until
--     the run carries it.
--
-- New: employee_assets (who holds which item). The sign-offs reuse
-- employee_exits.checklist, whose four old keys keep working.
-- Rebuilt from the live definitions: exit_settlement_sheet (leave days moved to
-- _exit_leave_days, so the warnings and the sheet share one figure) and
-- settle_exit (+ p_loan_deduct, p_accept; NULL = exactly as before, so apps
-- that do not send them keep working).
--
-- Additive + idempotent. Undo: the table needs nothing; the two rebuilt
-- functions go back by redeploying their phase191 bodies.
-- Apply after phase183, phase188, phase191.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── 1. Company property held by an employee ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.employee_assets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id    uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  fixed_asset_id uuid REFERENCES public.fixed_assets(id) ON DELETE SET NULL,
  kind           text NOT NULL CHECK (kind IN ('laptop', 'phone', 'sim', 'vehicle', 'keys', 'access_card', 'tools', 'uniform', 'other')),
  name           text NOT NULL CHECK (btrim(name) <> ''),
  serial_no      text,
  issued_on      date NOT NULL DEFAULT CURRENT_DATE,
  note           text,
  status         text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'returned', 'damaged', 'lost', 'handed_over')),
  closed_on      date,
  closed_by      uuid,
  close_note     text,
  -- What the employee is asked to pay for a lost or damaged item. Not a
  -- balance: it is collected through the final payroll run's deductions.
  charge_amount  numeric(15,3) NOT NULL DEFAULT 0 CHECK (charge_amount >= 0),
  -- A handed-over item is a new row for the receiver, pointing back here.
  from_asset_id  uuid REFERENCES public.employee_assets(id) ON DELETE SET NULL,
  created_by     uuid DEFAULT auth.uid(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_assets_closed CHECK ((status = 'issued') = (closed_on IS NULL)),
  CONSTRAINT employee_assets_charge CHECK (charge_amount = 0 OR status IN ('damaged', 'lost'))
);
CREATE INDEX IF NOT EXISTS employee_assets_employee_idx ON public.employee_assets (employee_id, status);
CREATE INDEX IF NOT EXISTS employee_assets_company_idx  ON public.employee_assets (company_id, status);
CREATE INDEX IF NOT EXISTS employee_assets_fixed_idx    ON public.employee_assets (fixed_asset_id);
CREATE INDEX IF NOT EXISTS employee_assets_from_idx     ON public.employee_assets (from_asset_id);

DROP TRIGGER IF EXISTS set_updated_at ON public.employee_assets;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.employee_assets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Read by HR or payroll; written only through the functions below.
ALTER TABLE public.employee_assets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON public.employee_assets;
DROP POLICY IF EXISTS hr_read ON public.employee_assets;
CREATE POLICY tenant_isolation ON public.employee_assets FOR ALL
  USING (company_id = public.current_user_company_id()) WITH CHECK (company_id = public.current_user_company_id());
CREATE POLICY hr_read ON public.employee_assets AS RESTRICTIVE FOR SELECT USING (public._hr_read());
REVOKE ALL ON public.employee_assets FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.employee_assets FROM authenticated;
GRANT SELECT ON public.employee_assets TO authenticated;
GRANT ALL ON public.employee_assets TO service_role;

-- Add an item, or correct one that is still with the employee (p_id).
CREATE OR REPLACE FUNCTION public.save_employee_asset(p_id uuid, p_employee uuid, p_kind text, p_name text,
  p_serial text DEFAULT NULL, p_issued_on date DEFAULT NULL, p_note text DEFAULT NULL, p_fixed_asset uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); e public.employees%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND company_id = v_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
  IF NULLIF(btrim(p_name), '') IS NULL THEN RAISE EXCEPTION 'Give the item a name.' USING ERRCODE = 'P0001'; END IF;
  IF p_issued_on > CURRENT_DATE + 1 THEN RAISE EXCEPTION 'The date given cannot be in the future.' USING ERRCODE = 'P0001'; END IF;
  IF p_fixed_asset IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fixed_assets WHERE id = p_fixed_asset AND company_id = v_company) THEN
    RAISE EXCEPTION 'Fixed asset not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_id IS NULL THEN
    IF NOT e.is_active THEN RAISE EXCEPTION 'This employee has already left.' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.employee_assets (company_id, employee_id, fixed_asset_id, kind, name, serial_no, issued_on, note, created_by)
    VALUES (v_company, p_employee, p_fixed_asset, p_kind, btrim(p_name), NULLIF(btrim(p_serial), ''),
            COALESCE(p_issued_on, CURRENT_DATE), NULLIF(btrim(p_note), ''), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.employee_assets
       SET fixed_asset_id = p_fixed_asset, kind = p_kind, name = btrim(p_name), serial_no = NULLIF(btrim(p_serial), ''),
           issued_on = COALESCE(p_issued_on, issued_on), note = NULLIF(btrim(p_note), '')
     WHERE id = p_id AND company_id = v_company AND employee_id = p_employee AND status = 'issued'
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Only an item still with the employee can be changed.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'create', 'employee_asset', v_id,
          jsonb_build_object('employee', e.name, 'kind', p_kind, 'name', btrim(p_name), 'serial_no', p_serial));
  ELSE
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'update', 'employee_asset', v_id,
          jsonb_build_object('employee', e.name, 'kind', p_kind, 'name', btrim(p_name), 'serial_no', p_serial));
  END IF;
  RETURN v_id;
END; $function$;

-- Returned, damaged, lost, handed over to a colleague, or back to "with the
-- employee" when it was marked by mistake. Works after the settlement too.
CREATE OR REPLACE FUNCTION public.set_employee_asset_status(p_id uuid, p_status text, p_date date DEFAULT NULL,
  p_note text DEFAULT NULL, p_charge numeric DEFAULT 0, p_to_employee uuid DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); a public.employee_assets%ROWTYPE; v_date date := COALESCE(p_date, CURRENT_DATE); n int;
BEGIN
  SELECT * INTO a FROM public.employee_assets WHERE id = p_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.' USING ERRCODE = 'P0002'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('issued', 'returned', 'damaged', 'lost', 'handed_over') THEN
    RAISE EXCEPTION 'Unknown item status.' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(p_charge, 0) < 0 THEN RAISE EXCEPTION 'Amounts cannot be negative.' USING ERRCODE = 'P0001'; END IF;

  IF p_status = 'issued' THEN
    IF a.status = 'issued' THEN RETURN; END IF;
    IF a.status = 'handed_over' THEN
      DELETE FROM public.employee_assets WHERE from_asset_id = a.id AND status = 'issued';
      GET DIAGNOSTICS n = ROW_COUNT;
      IF n = 0 THEN RAISE EXCEPTION 'The colleague has already returned this item.' USING ERRCODE = 'P0001'; END IF;
    END IF;
    UPDATE public.employee_assets SET status = 'issued', closed_on = NULL, closed_by = NULL, close_note = NULL, charge_amount = 0 WHERE id = a.id;
  ELSE
    IF a.status <> 'issued' THEN RAISE EXCEPTION 'This item is already closed. Undo it first.' USING ERRCODE = 'P0001'; END IF;
    IF v_date < a.issued_on THEN RAISE EXCEPTION 'The date cannot be before the item was given (%).', to_char(a.issued_on, 'YYYY-MM-DD') USING ERRCODE = 'P0001'; END IF;
    IF p_status = 'handed_over' THEN
      IF p_to_employee IS NULL OR p_to_employee = a.employee_id
         OR NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_to_employee AND company_id = v_company AND is_active) THEN
        RAISE EXCEPTION 'Choose the colleague who takes the item.' USING ERRCODE = 'P0001';
      END IF;
      INSERT INTO public.employee_assets (company_id, employee_id, fixed_asset_id, kind, name, serial_no, issued_on, from_asset_id, created_by)
      VALUES (v_company, p_to_employee, a.fixed_asset_id, a.kind, a.name, a.serial_no, v_date, a.id, auth.uid());
    END IF;
    UPDATE public.employee_assets
       SET status = p_status, closed_on = v_date, closed_by = auth.uid(), close_note = NULLIF(btrim(p_note), ''),
           charge_amount = CASE WHEN p_status IN ('damaged', 'lost') THEN round(COALESCE(p_charge, 0), public._money_dp(v_company)) ELSE 0 END
     WHERE id = a.id;
  END IF;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (v_company, auth.uid(), 'update', 'employee_asset', a.id, jsonb_build_object('status', a.status, 'charge', a.charge_amount),
          jsonb_build_object('status', p_status, 'charge', p_charge, 'note', p_note, 'to_employee', p_to_employee));
END; $function$;

-- An item entered by mistake; only while it is still with the employee.
CREATE OR REPLACE FUNCTION public.delete_employee_asset(p_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); a public.employee_assets%ROWTYPE;
BEGIN
  DELETE FROM public.employee_assets WHERE id = p_id AND company_id = v_company AND status = 'issued' AND from_asset_id IS NULL RETURNING * INTO a;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Only an item added by mistake and still with the employee can be removed.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, old_data)
  VALUES (v_company, auth.uid(), 'delete', 'employee_asset', a.id, jsonb_build_object('employee_id', a.employee_id, 'name', a.name, 'serial_no', a.serial_no));
END; $function$;

-- ── 2. Sign-offs and leaving documents ─────────────────────────────────────
-- The items of an exit, by the company's country. 'handover', 'assets',
-- 'documents' and 'exit_interview' are the phase183 keys.
CREATE OR REPLACE FUNCTION public._exit_items(p_country text)
 RETURNS TABLE(grp text, key text, ord int) LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT 'clearance', k, o::int FROM unnest(ARRAY['handover', 'it_access', 'assets', 'finance', 'documents', 'exit_interview']) WITH ORDINALITY u(k, o)
  UNION ALL
  SELECT 'documents', k, 100 + o::int FROM unnest(
    CASE WHEN p_country IN ('AE', 'SA', 'KW', 'BH', 'OM', 'QA')
           THEN ARRAY['settlement_signed', 'service_certificate', 'work_permit_cancel', 'visa_cancel', 'health_insurance', 'social_insurance', 'air_ticket']
         WHEN p_country = 'IN' THEN ARRAY['settlement_signed', 'service_certificate', 'pf_esi', 'health_insurance', 'tax_form']
         ELSE ARRAY['settlement_signed', 'service_certificate', 'health_insurance'] END) WITH ORDINALITY u(k, o);
$function$;

-- Days after the last working day in which the law wants the final pay.
-- UAE Decree-Law 33/2021 Art. 53; Saudi Labour Law Art. 88 (two weeks when the
-- employee resigns); India Code on Wages 2019 s.17(2), two working days.
-- No figure for the others: none is shown until the company confirms one.
CREATE OR REPLACE FUNCTION public._exit_pay_days(p_country text, p_type text)
 RETURNS int LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE p_country WHEN 'AE' THEN 14 WHEN 'SA' THEN CASE WHEN p_type = 'resignation' THEN 14 ELSE 7 END WHEN 'IN' THEN 2 END;
$function$;

-- Sign off an item: cleared, not needed, or back to pending. Open after the
-- settlement too: a visa is often cancelled once the money is paid.
CREATE OR REPLACE FUNCTION public.set_exit_item(p_exit uuid, p_key text, p_state text, p_note text DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(true); v_country text; v_id uuid;
BEGIN
  SELECT country_code INTO v_country FROM public.companies WHERE id = v_company;
  IF NOT EXISTS (SELECT 1 FROM public._exit_items(v_country) i WHERE i.key = p_key) THEN
    RAISE EXCEPTION 'Unknown checklist item.' USING ERRCODE = 'P0001';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('pending', 'done', 'not_needed') THEN RAISE EXCEPTION 'Unknown checklist state.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.employee_exits
     SET checklist = CASE WHEN p_state = 'pending' THEN checklist - p_key
                          ELSE checklist || jsonb_build_object(p_key, jsonb_strip_nulls(jsonb_build_object(
                                 'at', now(), 'by', auth.uid(), 'state', p_state, 'note', NULLIF(left(btrim(p_note), 500), '')))) END
   WHERE id = p_exit AND company_id = v_company AND status <> 'cancelled' RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Exit not found.' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'update', 'employee_exit', p_exit, jsonb_build_object('item', p_key, 'state', p_state, 'note', p_note));
END; $function$;

-- ── 3. One source for the leave days and the warnings ──────────────────────
-- Unused annual leave on the last working day, less requests still waiting.
CREATE OR REPLACE FUNCTION public._exit_leave_days(p_employee uuid, p_last_day date)
 RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_type uuid;
BEGIN
  SELECT lt.id INTO v_type FROM public.leave_types lt JOIN public.employees e ON e.company_id = lt.company_id
   WHERE e.id = p_employee AND lt.code = 'annual' AND lt.needs_balance;
  IF v_type IS NULL OR (public._leave_policy(p_employee, v_type)).id IS NULL THEN RETURN 0; END IF;
  PERFORM public._leave_accrue(p_employee, v_type, LEAST(p_last_day, CURRENT_DATE));
  RETURN public._leave_available(p_employee, v_type, p_last_day)
         - COALESCE((SELECT sum(days) FROM public.leave_requests WHERE employee_id = p_employee
                      AND leave_type_id = v_type AND status IN ('pending', 'returned')), 0);
END; $function$;

-- What still needs attention: [{code, block, count, amount, names, date}].
-- p_pay adds the money warnings; callers pass it only for payroll users.
CREATE OR REPLACE FUNCTION public._exit_warnings(p_exit uuid, p_pay boolean)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  x public.employee_exits%ROWTYPE; e public.employees%ROWTYPE; v_country text; w jsonb := '[]'::jsonb;
  n int; v_names text; v_amt numeric; v_days numeric; v_ded numeric; v_from date; r record; g record;
BEGIN
  SELECT * INTO x FROM public.employee_exits WHERE id = p_exit;
  SELECT * INTO e FROM public.employees WHERE id = x.employee_id;
  SELECT country_code INTO v_country FROM public.companies WHERE id = x.company_id;

  IF p_pay AND x.status = 'open' THEN
    IF e.include_in_payroll IS NOT FALSE THEN
      SELECT q.id, q.status INTO r FROM public.payroll_runs q
       WHERE q.company_id = x.company_id AND q.status <> 'void'
         AND q.period_year = extract(year FROM x.last_working_day) AND q.period_month = extract(month FROM x.last_working_day)
       ORDER BY q.created_at DESC LIMIT 1;
      IF r.id IS NULL OR r.status = 'draft' THEN
        w := w || jsonb_build_object('code', CASE WHEN r.id IS NULL THEN 'run_missing' ELSE 'run_draft' END, 'block', true);
      END IF;
    END IF;
    IF e.joining_date IS NULL THEN w := w || jsonb_build_object('code', 'no_joining_date'); END IF;
  END IF;
  IF p_pay THEN
    v_amt := CASE WHEN x.status = 'settled' THEN COALESCE((x.settlement->>'loan_left')::numeric, 0) ELSE public._loan_outstanding(x.employee_id) END;
    IF v_amt > 0.5 / 10 ^ public._money_dp(x.company_id) THEN w := w || jsonb_build_object('code', 'loan_owed', 'amount', v_amt); END IF;
  END IF;

  SELECT count(*), string_agg(name, ', ' ORDER BY issued_on) INTO n, v_names FROM public.employee_assets WHERE employee_id = x.employee_id AND status = 'issued';
  IF n > 0 THEN w := w || jsonb_build_object('code', 'assets_out', 'count', n, 'names', v_names); END IF;
  -- Charges for lost or damaged property, not yet covered by what payroll has
  -- deducted since the month of the first one (it may be before the notice).
  IF p_pay THEN
    SELECT COALESCE(sum(charge_amount), 0), date_trunc('month', min(closed_on))::date INTO v_amt, v_from
      FROM public.employee_assets WHERE employee_id = x.employee_id AND charge_amount > 0;
    IF v_amt > 0 THEN
      SELECT COALESCE(sum(i.deductions), 0) INTO v_ded FROM public.payroll_run_items i JOIN public.payroll_runs q ON q.id = i.run_id
       WHERE i.employee_id = x.employee_id AND q.status <> 'void' AND make_date(q.period_year, q.period_month, 1) >= v_from;
      IF v_ded < v_amt THEN w := w || jsonb_build_object('code', 'asset_charge', 'amount', v_amt, 'deducted', v_ded); END IF;
    END IF;
  END IF;

  SELECT count(*) INTO n FROM public.leave_requests WHERE employee_id = x.employee_id AND status IN ('pending', 'returned');
  IF n > 0 THEN w := w || jsonb_build_object('code', 'leave_pending', 'count', n); END IF;
  IF x.status = 'open' THEN
    v_days := public._exit_leave_days(x.employee_id, x.last_working_day);
    IF v_days < -0.005 THEN w := w || jsonb_build_object('code', 'leave_overdrawn', 'count', round(-v_days, 2)); END IF;
  END IF;

  FOR g IN SELECT i.grp, count(*) AS c FROM public._exit_items(v_country) i WHERE NOT x.checklist ? i.key GROUP BY i.grp ORDER BY i.grp LOOP
    w := w || jsonb_build_object('code', g.grp || '_pending', 'count', g.c);
  END LOOP;
  IF x.status = 'open' AND CURRENT_DATE > x.last_working_day + public._exit_pay_days(v_country, x.exit_type) THEN
    w := w || jsonb_build_object('code', 'pay_late', 'date', x.last_working_day + public._exit_pay_days(v_country, x.exit_type),
                                 'count', public._exit_pay_days(v_country, x.exit_type));
  END IF;
  RETURN w;
END; $function$;

-- Everything the EOS & clearance tab shows that is not money; the money part
-- stays in exit_settlement_sheet (payroll users only).
CREATE OR REPLACE FUNCTION public.exit_workspace(p_exit uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid := public._exit_guard(false); x public.employee_exits%ROWTYPE; v_country text; v_unpaid numeric;
BEGIN
  SELECT * INTO x FROM public.employee_exits WHERE id = p_exit AND company_id = v_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exit not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT country_code INTO v_country FROM public.companies WHERE id = v_company;
  SELECT COALESCE(sum(public.leave_count_days(x.employee_id, q.leave_type_id, q.date_from, LEAST(q.date_to, x.last_working_day),
           CASE WHEN q.date_from = q.date_to THEN q.half_day ELSE 'none' END)), 0) INTO v_unpaid
    FROM public.leave_requests q JOIN public.leave_types t ON t.id = q.leave_type_id
   WHERE q.employee_id = x.employee_id AND q.status = 'approved' AND t.pay_kind = 'unpaid' AND q.date_from <= x.last_working_day;
  RETURN jsonb_build_object(
    'items', (SELECT jsonb_agg(jsonb_build_object('group', i.grp, 'key', i.key,
                       'state', CASE WHEN x.checklist ? i.key THEN COALESCE(x.checklist->i.key->>'state', 'done') ELSE 'pending' END,
                       'at', x.checklist->i.key->>'at', 'note', x.checklist->i.key->>'note',
                       'by_name', (SELECT p.full_name FROM public.profiles p WHERE p.id::text = x.checklist->i.key->>'by' AND p.company_id = v_company))
                     ORDER BY i.ord) FROM public._exit_items(v_country) i),
    'leave_days', round(CASE WHEN x.status = 'settled' THEN 0 ELSE public._exit_leave_days(x.employee_id, x.last_working_day) END, 2),
    'unpaid_days', v_unpaid,
    'pay_by', x.last_working_day + public._exit_pay_days(v_country, x.exit_type),
    'warnings', public._exit_warnings(p_exit, public.has_perm('payroll.read')));
END; $function$;

-- ── 4. Settlement: the rebuilt functions ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.exit_settlement_sheet(p_exit uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public._exit_guard(false);
  x public.employee_exits%ROWTYPE; e public.employees%ROWTYPE;
  v_run jsonb; v_days numeric := 0; v_rate numeric := 0; v_grat jsonb; v_owed numeric;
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
  v_days := GREATEST(0, public._exit_leave_days(x.employee_id, x.last_working_day));   -- phase223: shared with the warnings
  v_rate := COALESCE(public._payroll_daily_rate(v_company, x.employee_id, x.last_working_day), 0);
  v_grat := public._gratuity_due(v_company, x.employee_id, x.last_working_day, x.exit_type);
  v_owed := public._loan_outstanding(x.employee_id);

  RETURN jsonb_build_object(
    'exit', to_jsonb(x), 'employee_name', e.name, 'include_in_payroll', e.include_in_payroll IS NOT FALSE,
    'user_id', e.user_id, 'final_run', v_run,
    'leave_days', round(v_days, 2), 'daily_rate', round(v_rate, 4), 'leave_amount', round(v_days * v_rate, public._money_dp()),
    'gratuity', v_grat, 'loan_owed', v_owed,
    'loan_from_gratuity', LEAST(v_owed, GREATEST(COALESCE((v_grat->>'amount')::numeric, 0), 0)));
END; $function$;

-- Exactly one version: the old signature goes before the new one is made.
DROP FUNCTION IF EXISTS public.settle_exit(uuid, uuid, date, numeric, numeric, numeric, text, boolean, boolean);
CREATE OR REPLACE FUNCTION public.settle_exit(p_exit uuid, p_bank_account_id uuid, p_date date, p_leave_days numeric, p_leave_amount numeric, p_gratuity numeric, p_reason text DEFAULT NULL::text, p_release boolean DEFAULT false, p_loan_ack boolean DEFAULT false, p_loan_deduct numeric DEFAULT NULL::numeric, p_accept boolean DEFAULT NULL::boolean)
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
  v_ack boolean := COALESCE(p_loan_ack, false) OR COALESCE(p_accept, false); v_warn jsonb;   -- phase223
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

  -- phase223: everything below the three stops is a warning. A new app sends
  -- p_accept; an app that does not (NULL) keeps the phase183 behaviour.
  IF COALESCE(p_loan_deduct, 0) < 0 THEN RAISE EXCEPTION 'Amounts cannot be negative.' USING ERRCODE = 'P0001'; END IF;
  v_warn := public._exit_warnings(p_exit, true);
  v_avail := GREATEST(public._exit_leave_days(x.employee_id, x.last_working_day), 0);
  IF v_avail - COALESCE(p_leave_days, 0) > 0.005 THEN
    v_warn := v_warn || jsonb_build_object('code', 'leave_unpaid', 'count', round(v_avail - COALESCE(p_leave_days, 0), 2));
  END IF;
  v_avail := 0;
  IF p_accept IS FALSE AND jsonb_array_length(v_warn) > 0 THEN
    RAISE EXCEPTION 'There are warnings on this exit. Read them and confirm to settle anyway.' USING ERRCODE = 'P0001';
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
    VALUES (v_company, x.employee_id, round(p_leave_days, 2), round(p_leave_amount, public._money_dp()), p_bank_account_id, p_date, 'Unused leave at exit')
    RETURNING id INTO v_ls;
    PERFORM public.pay_leave_salary(v_ls);
  END IF;

  -- Gratuity, with whatever loan is still owed taken off it first.
  v_owed := public._loan_outstanding(x.employee_id);
  IF COALESCE(p_gratuity, 0) > 0 THEN
    v_offset := LEAST(v_owed, round(p_gratuity, public._money_dp()));
    -- phase223: the person settling may take less of the loan than that, never more.
    IF p_loan_deduct IS NOT NULL THEN
      IF round(p_loan_deduct, public._money_dp()) > v_offset THEN
        RAISE EXCEPTION 'The loan deduction cannot be more than the loan owed or the end of service amount.' USING ERRCODE = 'P0001';
      END IF;
      v_offset := round(p_loan_deduct, public._money_dp());
    END IF;
    v_g := public.settle_gratuity(x.employee_id, round(p_gratuity, public._money_dp()), p_bank_account_id, p_date, true, v_ack,
                                  p_reason, x.exit_type, p_release, v_offset, x.last_working_day, x.id);
  ELSE
    IF v_owed > (0.5 / 10 ^ public._money_dp()) AND NOT v_ack THEN
      RAISE EXCEPTION 'This employee still owes % on loans or advances. Confirm that you have dealt with it before settling.',
        trim(to_char(v_owed, CASE public._money_dp() WHEN 3 THEN 'FM999999999990.000' ELSE 'FM999999999990.00' END)) USING ERRCODE = 'P0001';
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
    'leave_salary_id', v_ls, 'leave_days', COALESCE(round(p_leave_days, 2), 0), 'leave_amount', COALESCE(round(p_leave_amount, public._money_dp()), 0),
    'gratuity', COALESCE(round(p_gratuity, public._money_dp()), 0), 'gratuity_je', v_g->>'entry_number',
    'loan_offset', v_offset, 'loan_left', GREATEST(v_owed - v_offset, 0), 'login', v_login,
    -- phase223: the loan warning is kept as this settlement leaves it.
    'warnings', COALESCE((SELECT jsonb_agg(CASE WHEN q.v->>'code' = 'loan_owed' THEN q.v || jsonb_build_object('amount', GREATEST(v_owed - v_offset, 0)) ELSE q.v END ORDER BY q.n)
      FROM jsonb_array_elements(v_warn) WITH ORDINALITY q(v, n)
     WHERE q.v->>'code' <> 'loan_owed' OR v_owed - v_offset > 0.5 / 10 ^ public._money_dp(v_company)), '[]'::jsonb));
  UPDATE public.employee_exits SET status = 'settled', settled_at = now(), settlement = v_settle WHERE id = p_exit;
  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (v_company, auth.uid(), 'pay', 'employee_exit', p_exit, v_settle);
  RETURN v_settle;
END; $function$;

REVOKE ALL ON FUNCTION public._exit_items(text), public._exit_pay_days(text, text), public._exit_leave_days(uuid, date),
  public._exit_warnings(uuid, boolean) FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.save_employee_asset(uuid, uuid, text, text, text, date, text, uuid)',
    'public.set_employee_asset_status(uuid, text, date, text, numeric, uuid)',
    'public.delete_employee_asset(uuid)', 'public.set_exit_item(uuid, text, text, text)', 'public.exit_workspace(uuid)',
    'public.exit_settlement_sheet(uuid)',
    'public.settle_exit(uuid, uuid, date, numeric, numeric, numeric, text, boolean, boolean, numeric, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

SELECT public.record_migration('20270102000019', 'phase223_exit_clearance');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect t | 1 | f | f | 0):
--   SELECT to_regclass('public.employee_assets') IS NOT NULL,
--          (SELECT count(*) FROM pg_proc WHERE proname = 'settle_exit'),
--          has_function_privilege('anon', 'public.exit_workspace(uuid)', 'EXECUTE'),
--          has_table_privilege('authenticated', 'public.employee_assets', 'INSERT'),
--          (SELECT count(*) FROM public.employee_assets);
