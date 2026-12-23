-- ─────────────────────────────────────────────────────────────────────────
-- StockBolt v1 — phase226 — pre-launch checks (2026-12-23)
--
-- Found by the pre-launch scan (a signed-in user of one company counting the
-- companies they can see in every table with company_id):
--
-- 1. payroll_gratuity_accruals (phase180). Its permission rules were created
--    PERMISSIVE, unlike every other rbac_* rule (RESTRICTIVE since phase22c).
--    Permissive rules are OR-ed with tenant_isolation, so anyone with
--    payroll.read could read every company's gratuity accruals. Recreated as
--    RESTRICTIVE: tenant_isolation decides the company, the permission
--    narrows it further — the same shape as the other payroll tables.
--
-- 2. role_permissions. The read rule was USING (true) from when the table
--    held only the built-in roles. Since custom roles it also holds each
--    company's own rows, so any signed-in user could read other companies'
--    custom-role settings. Now: built-in rows (company_id NULL) and your own.
--    has_perm() is SECURITY DEFINER and is not affected.
--
-- 3. Upload limits on the three original buckets (phase0_18 set none):
--    5 MB and image/PDF types only, as AGENTS.md §7.8 asks. The newer buckets
--    (support-attachments, employee-files) already have them. Files already
--    stored are not touched; only new uploads are checked.
--
-- Additive and safe to run twice. No data is changed.
-- Undo: scripts/undo-phase226-prelaunch.sql.
-- ─────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1 ── gratuity accruals: permission rules RESTRICTIVE ─────────────────────
DO $$
BEGIN
  IF to_regclass('public.payroll_gratuity_accruals') IS NULL THEN
    RAISE NOTICE 'phase226: payroll_gratuity_accruals not here — skipped';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS rbac_r_sel_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
  CREATE POLICY rbac_r_sel_payroll_gratuity_accruals ON public.payroll_gratuity_accruals
    AS RESTRICTIVE FOR SELECT USING (public.has_perm('payroll.read'));
  DROP POLICY IF EXISTS rbac_w_ins_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
  CREATE POLICY rbac_w_ins_payroll_gratuity_accruals ON public.payroll_gratuity_accruals
    AS RESTRICTIVE FOR INSERT WITH CHECK (public.has_perm('payroll.write'));
  DROP POLICY IF EXISTS rbac_w_upd_payroll_gratuity_accruals ON public.payroll_gratuity_accruals;
  CREATE POLICY rbac_w_upd_payroll_gratuity_accruals ON public.payroll_gratuity_accruals
    AS RESTRICTIVE FOR UPDATE USING (public.has_perm('payroll.write')) WITH CHECK (public.has_perm('payroll.write'));
END $$;

-- 2 ── role_permissions: built-in rows and your own company's ──────────────
DROP POLICY IF EXISTS role_permissions_read ON public.role_permissions;
CREATE POLICY role_permissions_read ON public.role_permissions
  FOR SELECT TO authenticated
  USING (company_id IS NULL OR company_id = public.current_user_company_id());

-- 3 ── upload limits ────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'phase226: Storage not installed here — upload limits skipped';
    RETURN;
  END IF;
  -- Logos and letterheads: SVG stays allowed (company logos print sharp);
  -- the bucket is on Supabase's own address, not ours.
  UPDATE storage.buckets SET file_size_limit = 5242880,
         allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp','image/gif','image/svg+xml']
   WHERE id = 'logos';
  UPDATE storage.buckets SET file_size_limit = 5242880,
         allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp','image/gif']
   WHERE id = 'products';
  UPDATE storage.buckets SET file_size_limit = 5242880,
         allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp','application/pdf']
   WHERE id = 'attachments';
END $$;

SELECT public.record_migration('20270102000022', 'phase226_prelaunch_tenant_and_upload_limits');

COMMIT;

-- ── Check after running (all four rows should say ok) ──────────────────────
-- SELECT 'gratuity rules restrictive' AS check_name,
--        CASE WHEN bool_and(NOT polpermissive) THEN 'ok' ELSE 'FAIL' END
--   FROM pg_policy WHERE polrelid = 'public.payroll_gratuity_accruals'::regclass AND polname LIKE 'rbac_%'
-- UNION ALL
-- SELECT 'role_permissions scoped',
--        CASE WHEN pg_get_expr(polqual, polrelid) LIKE '%current_user_company_id%' THEN 'ok' ELSE 'FAIL' END
--   FROM pg_policy WHERE polrelid = 'public.role_permissions'::regclass AND polname = 'role_permissions_read'
-- UNION ALL
-- SELECT 'bucket limits', CASE WHEN count(*) = 3 THEN 'ok' ELSE 'FAIL' END
--   FROM storage.buckets WHERE id IN ('logos','products','attachments') AND file_size_limit = 5242880;
