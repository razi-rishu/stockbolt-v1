-- ============================================================================
-- phase215 — two small access gaps (found by the safety net, Step 3)
--
-- 1. Signed-out visitors could address the views gl_active and stock_active.
--    They got no rows (security_invoker + RLS), so nothing leaked, but phase71
--    closed that door on purpose and the views were re-created since with it
--    open. Closed again. Signed-in use is unchanged.
-- 2. employee_documents had a rule for adding and for removing a document but
--    none for changing one, so a user who may only READ HR records could edit
--    the document list. The app never changes these rows.
--
-- ROLLBACK:
--   GRANT SELECT ON public.gl_active, public.stock_active TO anon;
--   DROP POLICY IF EXISTS employee_documents_change ON public.employee_documents;
-- ============================================================================
BEGIN;

REVOKE ALL ON public.gl_active, public.stock_active FROM PUBLIC, anon;

DROP POLICY IF EXISTS employee_documents_change ON public.employee_documents;
CREATE POLICY employee_documents_change ON public.employee_documents
  AS RESTRICTIVE FOR UPDATE
  USING (public._hr_write()) WITH CHECK (public._hr_write());

SELECT public.record_migration('20270102000011', 'phase215_access_tidy');

COMMIT;

-- CHECK (expect f | t | t | 1):
--   SELECT has_table_privilege('anon', 'public.gl_active', 'SELECT'),
--          has_table_privilege('authenticated', 'public.gl_active', 'SELECT'),
--          (SELECT reloptions FROM pg_class WHERE oid = 'public.gl_active'::regclass) @> ARRAY['security_invoker=true'],
--          (SELECT count(*) FROM pg_policies WHERE policyname = 'employee_documents_change');
