-- ═══════════════════════════════════════════════════════════════════════════
-- phase170 — SEC-01 (P0): pay and bank data in the audit log.
-- ═══════════════════════════════════════════════════════════════════════════
-- Problem: the employee history trigger (phase164) writes basic salary,
-- allowances, bank name, IBAN, routing code, MOL id and pay method into
-- audit_logs.old_data / new_data; gratuity settlements and payroll runs write
-- pay amounts. audit_logs_select only checked the company, so every signed-in
-- user of the company (sales, HR officer, cashier…) could read them through the
-- Audit log report, document activity panels, the company backup export or the
-- REST API.
--
-- Fix: audit rows that carry pay or bank data are readable only with
-- payroll.read (admins — payroll is admin-only since phase131). Every other
-- audit row keeps exactly today's rule (same company). Nothing is deleted or
-- edited: the audit history is preserved in full for payroll users.
--
-- Payroll-sensitive rows (_audit_row_payroll_sensitive):
--   • entity_type 'employee' whose old_data or new_data holds any pay or bank key
--   • entity_type 'employee', action 'gratuity_settlement' (amount paid)
--   • entity_type 'payroll_run' (confirm / pay / void: payroll totals)
-- HR officers still see employment history through employee_history()
-- (phase169), which already removes salary.
--
-- Only the SELECT policy changes. Inserts, triggers and posting functions are
-- untouched. SAFE TO RE-RUN.
-- UNDO: DROP POLICY audit_logs_select ON public.audit_logs;
--       CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT
--         USING (company_id = public.current_user_company_id());
--       DROP FUNCTION public._audit_row_payroll_sensitive(text, text, jsonb, jsonb);
--       (this re-opens SEC-01 — use only if the new rule breaks something)
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;
-- audit_logs is written by every posting; never wait long for the lock.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public._audit_row_payroll_sensitive(p_entity_type text, p_action text, p_old jsonb, p_new jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT CASE
    WHEN p_entity_type = 'payroll_run' THEN true
    WHEN p_entity_type = 'employee' THEN
         p_action = 'gratuity_settlement'
      OR COALESCE(p_old, '{}'::jsonb) ?| ARRAY['basic_salary', 'housing_allowance', 'transport_allowance', 'other_allowance',
                                                 'bank_name', 'iban', 'bank_routing_code', 'mol_id', 'pay_method']
      OR COALESCE(p_new, '{}'::jsonb) ?| ARRAY['basic_salary', 'housing_allowance', 'transport_allowance', 'other_allowance',
                                                 'bank_name', 'iban', 'bank_routing_code', 'mol_id', 'pay_method']
    ELSE false
  END;
$fn$;
REVOKE ALL ON FUNCTION public._audit_row_payroll_sensitive(text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._audit_row_payroll_sensitive(text, text, jsonb, jsonb) TO authenticated, service_role;

DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
-- (SELECT …) makes each check run once per query, not once per row.
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT
  USING (
    company_id = (SELECT public.current_user_company_id())
    AND (NOT public._audit_row_payroll_sensitive(entity_type, action, old_data, new_data)
         OR (SELECT public.has_perm('payroll.read')))
  );

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: policy_has_payroll_gate = true, helper = 1, anon_helper = false.
SELECT pg_get_expr(polqual, polrelid) ~ 'payroll\.read' AS policy_has_payroll_gate,
       (SELECT count(*) FROM pg_proc WHERE proname = '_audit_row_payroll_sensitive') AS helper,
       has_function_privilege('anon', 'public._audit_row_payroll_sensitive(text, text, jsonb, jsonb)', 'execute') AS anon_helper
  FROM pg_policy WHERE polrelid = 'public.audit_logs'::regclass AND polname = 'audit_logs_select';
