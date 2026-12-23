-- Undo phase226: puts the three rules and bucket settings back exactly as
-- they were before (phase180, phase22 and phase0_18). Only for an emergency:
-- it re-opens the two cross-company reads phase226 closed.
BEGIN;
DROP POLICY IF EXISTS rbac_r_sel_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
CREATE POLICY rbac_r_sel_payroll_gratuity_accruals ON public.payroll_gratuity_accruals FOR SELECT
  USING (public.has_perm('payroll.read'));
DROP POLICY IF EXISTS rbac_w_ins_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
CREATE POLICY rbac_w_ins_payroll_gratuity_accruals ON public.payroll_gratuity_accruals FOR INSERT
  WITH CHECK (public.has_perm('payroll.write'));
DROP POLICY IF EXISTS rbac_w_upd_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
CREATE POLICY rbac_w_upd_payroll_gratuity_accruals ON public.payroll_gratuity_accruals FOR UPDATE
  USING (public.has_perm('payroll.write')) WITH CHECK (public.has_perm('payroll.write'));
DROP POLICY IF EXISTS role_permissions_read ON public.role_permissions;
CREATE POLICY role_permissions_read ON public.role_permissions FOR SELECT TO authenticated USING (TRUE);
UPDATE storage.buckets SET file_size_limit = NULL, allowed_mime_types = NULL
 WHERE id IN ('logos', 'products', 'attachments');
COMMIT;
