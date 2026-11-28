-- ═══════════════════════════════════════════════════════════════════════════
-- phase166 — Leave screens support (HRMS H2 part 2).
-- ═══════════════════════════════════════════════════════════════════════════
-- 1. my_hr_context(): who the caller is as an employee, whether they approve
--    anyone, and how many requests wait for them. Lets the menu show Leave to
--    staff who are not payroll users, with a badge. Reveals nothing about
--    other people.
-- 2. An employee may attach a supporting document (medical certificate) to
--    their OWN leave request, without payroll rights:
--    - employee_documents: insert allowed when the row is the caller's own,
--      type medical / leave, linked to the caller's own request;
--    - storage: employee_file_ok also accepts the caller's own folder for
--      files named leave-…; they may read those same files back.
--    Everything else on employee documents stays payroll-only (phase163).
-- 3. install_leave_template: sick and study leave reset each leave year.
-- Additive: one new function, replaced functions (same signature and
-- rules for payroll users), one policy widened for this single case.
-- SAFE TO RE-RUN.
-- UNDO: DROP FUNCTION public.my_hr_context(), public._leave_doc_ok(uuid, uuid, text, text); re-run the phase163 section 3
--       body of employee_file_ok; recreate employee_documents_add as phase163.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.my_hr_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_me uuid; v_name text; v_mgr boolean := false; v_pending int := 0; v_hr boolean;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  v_me := public._my_employee();
  v_hr := public.has_perm('payroll.write');
  IF v_me IS NOT NULL THEN
    SELECT name INTO v_name FROM public.employees WHERE id = v_me;
    v_mgr := EXISTS (SELECT 1 FROM public.employees WHERE reports_to_id = v_me AND is_active)
          OR EXISTS (SELECT 1 FROM public.branches WHERE manager_employee_id = v_me);
  END IF;
  SELECT count(*) INTO v_pending FROM public.leave_requests r
   WHERE r.company_id = v_company AND r.status = 'pending'
     AND COALESCE(v_hr OR (v_me IS NOT NULL AND r.employee_id <> v_me
                           AND (r.chain -> (r.current_step - 1) ->> 'kind') <> 'hr'
                           AND (v_me::text IS NOT DISTINCT FROM r.chain -> (r.current_step - 1) ->> 'employee_id'
                                OR v_me::text IS NOT DISTINCT FROM r.chain -> (r.current_step - 1) ->> 'delegate_id')), false);
  RETURN jsonb_build_object('employee_id', v_me, 'name', v_name, 'is_manager', v_mgr, 'is_hr', v_hr,
                            'pending_approvals', v_pending, 'weekend_days', to_jsonb(public._leave_weekend(v_company)));
END; $fn$;
REVOKE ALL ON FUNCTION public.my_hr_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_hr_context() TO authenticated, service_role;

-- my_leave (phase165) again, now also returning each type's rules (half day,
-- document, pay kind) and each request's leave_type_id: employees cannot read
-- leave_types (payroll.read) but the request form needs them.
CREATE OR REPLACE FUNCTION public.my_leave()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_company uuid := public._leave_guard(); v_me uuid := public._my_employee(); v_bal jsonb := '[]'::jsonb; t record;
BEGIN
  IF v_me IS NULL THEN RETURN jsonb_build_object('employee_id', NULL, 'requests', '[]'::jsonb, 'balances', '[]'::jsonb); END IF;
  FOR t IN SELECT lt.* FROM public.leave_types lt
            WHERE lt.company_id = v_company AND lt.is_active ORDER BY lt.sort_order, lt.name LOOP
    IF (public._leave_policy(v_me, t.id)).id IS NOT NULL THEN
      v_bal := v_bal || (jsonb_build_object('leave_type_id', t.id, 'leave_type', t.name, 'leave_type_ar', t.name_ar,
                           'code', t.code, 'needs_balance', t.needs_balance, 'allow_half_day', t.allow_half_day,
                           'requires_document', t.requires_document, 'pay_kind', t.pay_kind,
                           'max_days_per_request', t.max_days_per_request)
                         || public.leave_balance(v_me, t.id, CURRENT_DATE));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('employee_id', v_me, 'balances', v_bal, 'requests', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', r.id, 'leave_type_id', r.leave_type_id, 'leave_type', lt.name,
             'date_from', r.date_from, 'date_to', r.date_to, 'half_day', r.half_day, 'days', r.days, 'status', r.status,
             'reason', r.reason,
             'last_note', (SELECT s.note FROM public.leave_request_steps s WHERE s.request_id = r.id ORDER BY s.created_at DESC LIMIT 1))
           ORDER BY r.date_from DESC)
      FROM public.leave_requests r JOIN public.leave_types lt ON lt.id = r.leave_type_id
     WHERE r.employee_id = v_me), '[]'::jsonb));
END; $fn$;
REVOKE ALL ON FUNCTION public.my_leave() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_leave() TO authenticated, service_role;

-- Storage rule: payroll users as before; the employee for their own leave- files.
-- Is this the caller's own leave document? Signed-in users can neither call
-- _my_employee() nor read employees / leave_requests, so this runs with its
-- own rights and only answers yes / no about the caller's own record.
CREATE OR REPLACE FUNCTION public._leave_doc_ok(p_employee uuid, p_request uuid, p_doc_type text, p_path text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
BEGIN
  -- No user or no company: always no (Finding E shape).
  IF auth.uid() IS NULL OR public.current_user_company_id() IS NULL THEN RETURN false; END IF;
  IF p_employee IS NULL OR p_employee IS DISTINCT FROM public._my_employee() THEN RETURN false; END IF;
  IF p_doc_type IS NOT NULL AND p_doc_type NOT IN ('medical', 'leave') THEN RETURN false; END IF;
  IF split_part(COALESCE(p_path, ''), '/', 3) NOT LIKE 'leave-%' THEN RETURN false; END IF;
  IF p_request IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leave_requests r
                                            WHERE r.id = p_request AND r.employee_id = p_employee
                                              AND r.status IN ('pending', 'returned')) THEN RETURN false; END IF;
  RETURN true;
END; $fn$;
REVOKE ALL ON FUNCTION public._leave_doc_ok(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._leave_doc_ok(uuid, uuid, text, text) TO authenticated, service_role;

-- Runs with its own rights (it reads employees, which an ordinary employee
-- cannot); every check is on the caller: signed in, same company, the
-- employee belongs to it, then payroll rights or their own leave- file.
CREATE OR REPLACE FUNCTION public.employee_file_ok(p_name text, p_write boolean)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_company text := split_part(p_name, '/', 1);
  v_emp     text := split_part(p_name, '/', 2);
  v_file    text := split_part(p_name, '/', 3);
  v_uuid    text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF auth.uid() IS NULL OR public.current_user_company_id() IS NULL THEN RETURN false; END IF;
  IF v_company !~ v_uuid OR v_emp !~ v_uuid OR v_file = '' THEN RETURN false; END IF;
  IF v_company::uuid <> public.current_user_company_id() THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = v_emp::uuid AND e.company_id = v_company::uuid) THEN RETURN false; END IF;
  IF public.has_perm(CASE WHEN p_write THEN 'payroll.write' ELSE 'payroll.read' END) THEN RETURN true; END IF;
  -- phase166: the employee's own leave documents only.
  RETURN public._leave_doc_ok(v_emp::uuid, NULL, NULL, p_name);
END;
$fn$;
REVOKE ALL ON FUNCTION public.employee_file_ok(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_file_ok(text, boolean) TO authenticated, service_role;

-- Document rows: payroll users as before, or the employee for their own request.
DROP POLICY IF EXISTS employee_documents_add ON public.employee_documents;
CREATE POLICY employee_documents_add ON public.employee_documents AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    -- Payroll users: exactly as phase163.
    (public.has_perm('payroll.write')
     AND EXISTS (SELECT 1 FROM public.employees e
                  WHERE e.id = employee_documents.employee_id AND e.company_id = employee_documents.company_id))
    -- The employee: their own leave- file on their own open request.
    OR (employee_documents.leave_request_id IS NOT NULL
        AND public._leave_doc_ok(employee_documents.employee_id, employee_documents.leave_request_id,
                                 employee_documents.doc_type, employee_documents.storage_path)));

-- install_leave_template (phase165) again: sick and study leave are yearly
-- allowances, so the template sets carry_forward_max = 0 (unused days lapse at
-- the end of the leave year). Without it, 90 sick days a year piled up.
CREATE OR REPLACE FUNCTION public.install_leave_template(p_pack text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_company uuid := public._leave_guard();
  v_types int := 0; v_pols int := 0; t record; v_type uuid;
  v_src text := 'UAE Federal Decree-Law No. 33 of 2021 and its Executive Regulations. Template only: verify with your adviser before activating; free zones (DIFC, ADGM) differ.';
BEGIN
  IF NOT public.has_perm('payroll.write') THEN RAISE EXCEPTION 'Only HR can install templates.' USING ERRCODE = '42501'; END IF;
  IF p_pack NOT IN ('basic', 'ae_mainland') THEN RAISE EXCEPTION 'Unknown template.'; END IF;
  -- Leave types (both packs). Existing codes are left as they are.
  FOR t IN SELECT * FROM (VALUES
      ('annual', 'Annual leave', 'إجازة سنوية', 'paid', true, false, true, NULL::numeric, NULL::text, 10),
      ('sick', 'Sick leave', 'إجازة مرضية', 'partly_paid', true, true, true, NULL, NULL, 20),
      ('emergency', 'Emergency leave', 'إجازة طارئة', 'paid', true, false, true, NULL, NULL, 30),
      ('unpaid', 'Unpaid leave', 'إجازة بدون راتب', 'unpaid', false, false, true, NULL, NULL, 40),
      ('maternity', 'Maternity leave', 'إجازة أمومة', 'partly_paid', false, true, false, NULL, 'female', 50),
      ('parental', 'Parental leave', 'إجازة والدية', 'paid', false, false, false, NULL, NULL, 60),
      ('bereavement', 'Bereavement leave', 'إجازة حداد', 'paid', false, false, false, NULL, NULL, 70),
      ('marriage', 'Marriage leave', 'إجازة زواج', 'paid', false, false, false, NULL, NULL, 80),
      ('study', 'Study leave', 'إجازة دراسية', 'paid', true, true, false, NULL, NULL, 90),
      ('hajj', 'Hajj leave', 'إجازة حج', 'unpaid', false, false, false, NULL, NULL, 100),
      ('comp_off', 'Compensatory off', 'راحة تعويضية', 'paid', true, false, true, NULL, NULL, 110),
      ('special', 'Special leave', 'إجازة خاصة', 'paid', false, false, true, NULL, NULL, 120)
    ) AS v(code, name, name_ar, pay_kind, needs_balance, requires_document, allow_half_day, max_days, gender_only, sort_order) LOOP
    INSERT INTO public.leave_types (company_id, code, name, name_ar, pay_kind, needs_balance, requires_document, allow_half_day,
                                    max_days_per_request, gender_only, sort_order)
    VALUES (v_company, t.code, t.name, t.name_ar, t.pay_kind, t.needs_balance, t.requires_document, t.allow_half_day,
            t.max_days, t.gender_only, t.sort_order)
    ON CONFLICT (company_id, code) DO NOTHING;
    IF FOUND THEN v_types := v_types + 1; END IF;
  END LOOP;

  IF p_pack = 'ae_mainland' THEN
    FOR t IN SELECT * FROM (VALUES
        ('annual', 'UAE mainland — annual leave', 'monthly', 30::numeric, '[{"from_month":0,"days":2},{"from_month":12,"days":2.5}]'::jsonb, 6, true, NULL::jsonb, NULL::numeric, NULL::numeric),
        ('sick', 'UAE mainland — sick leave', 'annual', 90, NULL, 0, false, '[{"days":15,"pay_pct":100},{"days":30,"pay_pct":50},{"days":45,"pay_pct":0}]'::jsonb, NULL, 0),
        ('maternity', 'UAE mainland — maternity leave', 'none', 60, NULL, 0, true, '[{"days":45,"pay_pct":100},{"days":15,"pay_pct":50}]'::jsonb, NULL, NULL),
        ('parental', 'UAE mainland — parental leave', 'none', 5, NULL, 0, true, NULL, NULL, NULL),
        ('bereavement', 'UAE mainland — bereavement leave', 'none', 5, NULL, 0, true, NULL, NULL, NULL),
        ('study', 'UAE mainland — study leave', 'annual', 10, NULL, 24, true, NULL, NULL, 0),
        ('unpaid', 'Unpaid leave (company rule)', 'none', 0, NULL, 0, true, '[{"days":9999,"pay_pct":0}]'::jsonb, NULL, NULL)
      ) AS v(code, name, accrual, ent, bands, min_months, probation_ok, pay, doc_after, carry) LOOP
      SELECT id INTO v_type FROM public.leave_types WHERE company_id = v_company AND code = t.code;
      IF v_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leave_policies WHERE company_id = v_company AND name = t.name) THEN
        INSERT INTO public.leave_policies (company_id, leave_type_id, name, country_code, accrual, entitlement_days, service_bands,
               min_service_months, probation_allowed, pay_bands, document_after_days, carry_forward_max, needs_verification, source_note, is_active)
        VALUES (v_company, v_type, t.name, 'AE', t.accrual, t.ent, t.bands, t.min_months, t.probation_ok, t.pay, t.doc_after,
                t.carry, true, v_src, false);
        v_pols := v_pols + 1;
      END IF;
    END LOOP;
    -- Per-event caps for the leave types limited by days per request.
    UPDATE public.leave_types SET max_days_per_request = CASE code WHEN 'maternity' THEN 60 WHEN 'parental' THEN 5 WHEN 'bereavement' THEN 5 END
     WHERE company_id = v_company AND code IN ('maternity', 'parental', 'bereavement') AND max_days_per_request IS NULL;
  END IF;
  RETURN jsonb_build_object('types_added', v_types, 'policies_added', v_pols);
END; $fn$;
REVOKE ALL ON FUNCTION public.install_leave_template(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.install_leave_template(text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: context_fn = 1, anon_context = false.
SELECT (SELECT count(*) FROM pg_proc WHERE proname = 'my_hr_context') AS context_fn,
       has_function_privilege('anon', 'public.my_hr_context()', 'execute') AS anon_context;
