-- ═══════════════════════════════════════════════════════════════════════════
-- phase169 — HR role without salary (HRMS H3.9, docs/hrms-audit/05_HR_ROLE_DESIGN.md).
-- ═══════════════════════════════════════════════════════════════════════════
-- Decisions accepted 2026-11-29 (R1–R4): HR never sees bank details; HR may
-- deactivate; a system role "HR officer" (hr.read + hr.write) is shipped,
-- unused until an admin assigns it; managers get nothing new (H4).
--
-- New permissions hr.read / hr.write. Unlike payroll.* they are NOT admin-only:
-- a role grant or per-user override opens them (has_perm() is unchanged —
-- only 'payroll.%' is admin-only there). payroll.* keeps everything it gives,
-- and an admin passes every check, so nothing changes for existing users.
--
-- 1. _hr_read() / _hr_write()  = payroll.X OR hr.X.
-- 2. hr_employees(id?)          employees WITHOUT pay or bank fields (nulled),
--                               for hr.read; the employees table stays payroll-only.
-- 3. hr_save_employee(id, f)    add / edit the non-pay fields only (hr.write);
--                               the history and audit triggers fire as usual.
-- 4. employee_history(id)       employment history; for HR without payroll,
--                               salary events hidden and salary figures removed.
-- 5. Leave, documents, files, import and my_hr_context: "payroll" checks become
--    "payroll or HR". Function bodies are patched from THIS database (not old
--    files); RLS policies are rebuilt from pg_policies with the same text change.
-- 6. import_employees runs with its own rights (HR cannot insert into employees
--    directly) and ignores salary columns unless the caller has payroll.write.
-- 7. hr_settings: the pay rules (phase167) change only with payroll.write.
-- 8. System role 'hr' (HR officer).
-- Leave salary payouts, runs, loans, payslips, salary history stay payroll-only.
-- Additive. SAFE TO RE-RUN.
-- UNDO: see the end of the file.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. Helpers ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._hr_read()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT COALESCE(public.has_perm('payroll.read') OR public.has_perm('hr.read'), false);
$fn$;
CREATE OR REPLACE FUNCTION public._hr_write()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT COALESCE(public.has_perm('payroll.write') OR public.has_perm('hr.write'), false);
$fn$;
REVOKE ALL ON FUNCTION public._hr_read() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._hr_write() FROM PUBLIC, anon;
-- Policies evaluate them as the signed-in user.
GRANT EXECUTE ON FUNCTION public._hr_read() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._hr_write() TO authenticated, service_role;

-- Pay and bank fields HR never sees or sets (R1).
CREATE OR REPLACE FUNCTION public._hr_hidden_fields()
RETURNS text[] LANGUAGE sql IMMUTABLE AS $fn$
  SELECT ARRAY['basic_salary', 'housing_allowance', 'transport_allowance', 'other_allowance',
               'bank_name', 'iban', 'bank_routing_code', 'pay_method', 'mol_id'];
$fn$;

-- ── 2. Employees without pay ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.hr_employees(p_id uuid DEFAULT NULL, p_include_inactive boolean DEFAULT true)
RETURNS SETOF public.employees LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id();
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RETURN; END IF;
  IF NOT public._hr_read() THEN
    RAISE EXCEPTION 'You do not have permission to see employees.' USING ERRCODE = '42501';
  END IF;
  -- jsonb round trip: the row keeps the employees shape (new columns follow
  -- automatically) with every pay and bank field NULL.
  RETURN QUERY
    SELECT (jsonb_populate_record(NULL::public.employees, to_jsonb(e) - public._hr_hidden_fields())).*
      FROM public.employees e
     WHERE e.company_id = v_company
       AND (p_id IS NULL OR e.id = p_id)
       AND (p_include_inactive OR e.is_active)
     ORDER BY e.name;
END; $fn$;
REVOKE ALL ON FUNCTION public.hr_employees(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_employees(uuid, boolean) TO authenticated, service_role;

-- ── 3. HR saves the non-pay fields ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.hr_save_employee(p_id uuid, p_fields jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_allowed text[] := ARRAY['code', 'name', 'name_ar', 'designation', 'phone', 'email', 'emirates_id', 'emirates_id_expiry',
    'passport_no', 'passport_expiry', 'visa_no', 'visa_expiry', 'labour_card_no', 'labour_card_expiry', 'joining_date',
    'is_active', 'notes', 'department', 'photo_path', 'branch_id', 'warehouse_id', 'employment_type', 'nationality',
    'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'gender', 'marital_status', 'address',
    'probation_end', 'confirmation_date', 'contract_start', 'contract_end'];
  v_cols text; v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501';
  END IF;
  IF NOT public._hr_write() THEN
    RAISE EXCEPTION 'You do not have permission to change employees.' USING ERRCODE = '42501';
  END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'Nothing to save.'; END IF;
  -- Only the allowed keys, in a fixed order; anything else (pay, bank, login,
  -- manager, work roles) is ignored, never written.
  SELECT string_agg(quote_ident(k), ', ' ORDER BY k) INTO v_cols
    FROM unnest(v_allowed) k WHERE p_fields ? k;
  IF p_id IS NULL THEN
    IF NULLIF(btrim(p_fields->>'name'), '') IS NULL THEN RAISE EXCEPTION 'Name is required.'; END IF;
    EXECUTE format('INSERT INTO public.employees (company_id, %s) SELECT $1, %s FROM jsonb_populate_record(NULL::public.employees, $2) RETURNING id',
                   v_cols, v_cols)
      INTO v_id USING v_company, p_fields;
    RETURN v_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_id AND company_id = v_company) THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_cols IS NULL THEN RETURN p_id; END IF;
  IF p_fields ? 'name' AND NULLIF(btrim(p_fields->>'name'), '') IS NULL THEN RAISE EXCEPTION 'Name is required.'; END IF;
  EXECUTE format('UPDATE public.employees SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.employees, $1)), updated_at = now() WHERE id = $2 AND company_id = $3',
                 v_cols || ', company_id', v_cols || ', $3::uuid')
    USING p_fields, p_id, v_company;
  RETURN p_id;
END; $fn$;
REVOKE ALL ON FUNCTION public.hr_save_employee(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_save_employee(uuid, jsonb) TO authenticated, service_role;

-- ── 4. Employment history (salary hidden from HR without payroll) ─────────
CREATE OR REPLACE FUNCTION public.employee_history(p_employee uuid)
RETURNS SETOF public.employee_events LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public.current_user_company_id(); v_pay boolean;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL THEN RETURN; END IF;
  IF NOT public._hr_read() THEN
    RAISE EXCEPTION 'You do not have permission to see employees.' USING ERRCODE = '42501';
  END IF;
  v_pay := COALESCE(public.has_perm('payroll.read'), false);
  RETURN QUERY
    SELECT x.id, x.company_id, x.employee_id, x.event_type, x.effective_date,
           CASE WHEN v_pay THEN x.old_value WHEN jsonb_typeof(x.old_value) = 'object' THEN x.old_value - public._hr_hidden_fields() ELSE x.old_value END,
           CASE WHEN v_pay THEN x.new_value WHEN jsonb_typeof(x.new_value) = 'object' THEN x.new_value - public._hr_hidden_fields() ELSE x.new_value END,
           x.by_user, x.created_at
      FROM public.employee_events x
     WHERE x.employee_id = p_employee AND x.company_id = v_company
       AND (v_pay OR x.event_type <> 'salary')
     ORDER BY x.created_at;
END; $fn$;
REVOKE ALL ON FUNCTION public.employee_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_history(uuid) TO authenticated, service_role;

-- ── 5. "payroll" → "payroll or HR" in the leave, document and HR functions ─
DO $p$
DECLARE f text; v_def text; v_new text;
BEGIN
  FOREACH f IN ARRAY ARRAY['_leave_can_view(uuid)', 'act_on_leave(uuid, text, text, uuid)',
    'adjust_leave_balance(uuid, uuid, text, numeric, date, text)', 'cancel_leave(uuid, text)',
    'install_leave_template(text)', 'leave_calendar(date, date, uuid)', 'leave_inbox()', 'my_hr_context()',
    'record_leave(uuid, uuid, date, date, text, text)', 'resubmit_leave(uuid, date, date, text, text)',
    'submit_leave(uuid, uuid, date, date, text, text)', 'import_employees(jsonb)', 'employee_file_ok(text, boolean)'] LOOP
    v_def := pg_get_functiondef(('public.' || f)::regprocedure);
    IF v_def ~ '_hr_(read|write)\(\)' THEN CONTINUE; END IF;   -- already patched
    v_new := regexp_replace(v_def, '(public\.)?has_perm\(''payroll\.read''(::text)?\)', 'public._hr_read()', 'g');
    v_new := regexp_replace(v_new, '(public\.)?has_perm\(''payroll\.write''(::text)?\)', 'public._hr_write()', 'g');
    v_new := regexp_replace(v_new, '(public\.)?has_perm\(CASE WHEN p_write THEN ''payroll\.write'' ELSE ''payroll\.read'' END\)',
                                   '(CASE WHEN p_write THEN public._hr_write() ELSE public._hr_read() END)', 'g');
    IF v_new = v_def THEN RAISE EXCEPTION 'phase169: no payroll check found in %', f; END IF;
    EXECUTE v_new;
  END LOOP;
END
$p$;

-- import_employees: HR cannot insert into employees directly, so the import runs
-- with its own rights (it already checks the caller and fixes the company), and
-- salary columns in the file are dropped unless the caller has payroll.write.
DO $i$
DECLARE v_def text := pg_get_functiondef('public.import_employees(jsonb)'::regprocedure); v_new text;
BEGIN
  IF v_def !~ 'phase169' THEN
    v_new := regexp_replace(v_def,
      '(  IF p_rows IS NULL OR jsonb_typeof\(p_rows\) <> ''array'')',
      E'  -- phase169: pay is set by payroll users only.\n'
      || E'  IF NOT COALESCE(public.has_perm(''payroll.write''), false) AND jsonb_typeof(p_rows) = ''array'' THEN\n'
      || E'    SELECT COALESCE(jsonb_agg(value - ARRAY[''basic_salary'', ''housing_allowance'', ''transport_allowance'', ''other_allowance'']), ''[]''::jsonb)\n'
      || E'      INTO p_rows FROM jsonb_array_elements(p_rows);\n'
      || E'  END IF;\n\\1', '');
    IF v_new = v_def THEN RAISE EXCEPTION 'phase169: import_employees row check not found'; END IF;
    EXECUTE v_new;
  END IF;
END
$i$;
ALTER FUNCTION public.import_employees(jsonb) SECURITY DEFINER;
REVOKE ALL ON FUNCTION public.import_employees(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_employees(jsonb) TO authenticated, service_role;

-- ── RLS: leave tables and employee documents ───────────────────────────────
DO $r$
DECLARE p record; q text; c text; v_roles text;
BEGIN
  FOR p IN SELECT * FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename IN ('holidays', 'hr_settings', 'leave_types', 'leave_policies', 'leave_requests',
                                'leave_request_steps', 'leave_ledger', 'employee_documents')
              AND (COALESCE(qual, '') ~ 'payroll\.' OR COALESCE(with_check, '') ~ 'payroll\.') LOOP
    q := regexp_replace(regexp_replace(p.qual, 'has_perm\(''payroll\.read''::text\)', 'public._hr_read()', 'g'),
                        'has_perm\(''payroll\.write''::text\)', 'public._hr_write()', 'g');
    c := regexp_replace(regexp_replace(p.with_check, 'has_perm\(''payroll\.read''::text\)', 'public._hr_read()', 'g'),
                        'has_perm\(''payroll\.write''::text\)', 'public._hr_write()', 'g');
    SELECT string_agg(CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END, ', ') INTO v_roles FROM unnest(p.roles) r;
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    EXECUTE format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s', p.policyname, p.tablename, p.permissive, p.cmd, v_roles,
                   CASE WHEN q IS NOT NULL THEN ' USING (' || q || ')' ELSE '' END,
                   CASE WHEN c IS NOT NULL THEN ' WITH CHECK (' || c || ')' ELSE '' END);
  END LOOP;
END
$r$;

-- ── 7. Pay rules in hr_settings: payroll users only ────────────────────────
CREATE OR REPLACE FUNCTION public.tg_hr_settings_pay_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $fn$
BEGIN
  IF COALESCE(public.has_perm('payroll.write'), false) OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND (NEW.pay_day_basis, NEW.unpaid_base, NEW.gratuity_rule) IS DISTINCT FROM ('thirty'::text, 'gross'::text, NULL::text)
  OR TG_OP = 'UPDATE' AND (NEW.pay_day_basis, NEW.unpaid_base, NEW.gratuity_rule) IS DISTINCT FROM (OLD.pay_day_basis, OLD.unpaid_base, OLD.gratuity_rule) THEN
    RAISE EXCEPTION 'Only payroll users can change the pay rules.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $fn$;
REVOKE ALL ON FUNCTION public.tg_hr_settings_pay_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hr_settings_pay_guard ON public.hr_settings;
CREATE TRIGGER hr_settings_pay_guard BEFORE INSERT OR UPDATE ON public.hr_settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_hr_settings_pay_guard();

-- ── 8. System role: HR officer (R3) ────────────────────────────────────────
INSERT INTO public.roles (company_id, key, name, is_system)
SELECT NULL, 'hr', 'HR officer', true
 WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE company_id IS NULL AND key = 'hr');
INSERT INTO public.role_permissions (role, permission, company_id)
SELECT 'hr', p, NULL FROM unnest(ARRAY['hr.read', 'hr.write']) p
 WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions rp WHERE rp.company_id IS NULL AND rp.role = 'hr' AND rp.permission = p);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: helpers = 2, hr_fns = 3, patched = 13, payroll_policies_left = 0, hr_role = 1, import_definer = true, anon_hr = false.
SELECT (SELECT count(*) FROM pg_proc WHERE proname IN ('_hr_read', '_hr_write')) AS helpers,
       (SELECT count(*) FROM pg_proc WHERE proname IN ('hr_employees', 'hr_save_employee', 'employee_history')) AS hr_fns,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_leave_can_view', 'act_on_leave',
          'adjust_leave_balance', 'cancel_leave', 'install_leave_template', 'leave_calendar', 'leave_inbox', 'my_hr_context',
          'record_leave', 'resubmit_leave', 'submit_leave', 'import_employees', 'employee_file_ok')
          AND pg_get_functiondef(oid) ~ '_hr_(read|write)\(\)') AS patched,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('holidays', 'hr_settings', 'leave_types',
          'leave_policies', 'leave_requests', 'leave_request_steps', 'leave_ledger', 'employee_documents')
          AND (COALESCE(qual, '') ~ 'payroll\.' OR COALESCE(with_check, '') ~ 'payroll\.')) AS payroll_policies_left,
       (SELECT count(*) FROM public.roles WHERE company_id IS NULL AND key = 'hr') AS hr_role,
       (SELECT prosecdef FROM pg_proc WHERE proname = 'import_employees') AS import_definer,
       has_function_privilege('anon', 'public.hr_employees(uuid, boolean)', 'execute') AS anon_hr;

-- UNDO (only if needed): DROP the five new functions and the hr_settings_pay_guard trigger;
--   recreate the 13 patched functions from pg_get_functiondef with public._hr_read() /
--   public._hr_write() put back to has_perm('payroll.read') / has_perm('payroll.write');
--   ALTER FUNCTION import_employees(jsonb) SECURITY INVOKER; rebuild the leave and document
--   policies the same way; DELETE the 'hr' role rows (only if no user holds it).
