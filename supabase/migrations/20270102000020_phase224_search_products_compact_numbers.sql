-- ============================================================================
-- Phase 224 — product search finds part numbers typed with spaces or dashes
-- ============================================================================
-- WHY
--   The invoice line picker (search_products) found 4D0411327H but not
--   4D0-411-327-H or 4D0 411 327 H, although they are the same part number.
--   Users type numbers the way they are printed on the box or the catalogue.
--   (Reported by Rashid 2026-12-18.)
-- WHAT
--   search_products also matches SKU, part number (oe_number) and every
--   cross-reference number after removing spaces . / _ - and capitals from
--   both sides. Everything else is unchanged: same arguments, same columns,
--   same ranking, same tenant guard, same limit.
-- SAFE
--   Read-only function; no table, row or posting is touched. Only adds
--   matches, never removes one. Safe to run again.
-- UNDO
--   Re-run the function definition that was live before this file
--   (pg_get_functiondef from the database, never an old migration file).
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.search_products(p_company_id uuid, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 20, p_brand_id uuid DEFAULT NULL::uuid, p_category_id uuid DEFAULT NULL::uuid, p_include_inactive boolean DEFAULT false)
 RETURNS TABLE(id uuid, sku text, name text, name_ar text, oe_number text, barcode text, brand_id uuid, brand_name text, category_id uuid, category_name text, unit_id uuid, unit_code text, selling_price numeric, is_active boolean, match_rank real)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_q TEXT := NULLIF(TRIM(COALESCE(p_q, '')), '');
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
  -- phase224: the typed text without spaces, dashes, dots, slashes or
  -- underscores, so 4D0-411 327 H finds 4D0411327H (and the other way round).
  v_qc TEXT := NULLIF(regexp_replace(lower(COALESCE(p_q, '')), '[[:space:]./_-]+', '', 'g'), '');
BEGIN

  -- ---- Phase 65 (AC-V2) cross-tenant guard --------------------------------
  -- This function is SECURITY DEFINER, so it bypasses RLS. Without this check
  -- any authenticated user could pass another company's UUID and read or
  -- write that tenant's data.
  --
  -- Two deliberate carve-outs keep existing behaviour intact:
  --   * auth.uid() IS NULL  -> service_role / maintenance / the test harness
  --   * caller has no company yet -> onboarding, where seed_default_tax_rates
  --     runs from a trigger on companies INSERT before the profile is linked
  -- phase109 (E2): no caller without a company passes. A missing user is
  -- allowed only for trusted server-side callers: the service_role key, or a
  -- direct database session (SQL editor, migrations), whose session_user is
  -- not PostgREST's 'authenticator'.
  IF auth.uid() IS NULL THEN
    IF session_user = 'authenticator' AND coalesce(auth.role(), '') <> 'service_role' THEN
      RAISE EXCEPTION 'search_products: not signed in' USING ERRCODE = '42501';
    END IF;
  ELSIF p_company_id IS DISTINCT FROM public.current_user_company_id() THEN
    RAISE EXCEPTION 'search_products: cross-tenant access denied' USING ERRCODE = '42501';
  END IF;
  -- ---- end Phase 65 -------------------------------------------------------
  RETURN QUERY
  SELECT
    p.id::UUID,
    p.sku::TEXT,
    p.name::TEXT,
    p.name_ar::TEXT,
    p.oe_number::TEXT,
    p.barcode::TEXT,
    p.brand_id::UUID,
    b.name::TEXT,
    p.category_id::UUID,
    c.name::TEXT,
    p.unit_id::UUID,
    u.code::TEXT,
    p.selling_price::NUMERIC,
    p.is_active::BOOLEAN,
    -- Rank:
    --   2.0 = exact barcode hit
    --   1.5 = exact SKU hit
    --   1.0 + similarity = trigram match on SKU/name/oe_number/replacement_numbers
    --   0.0 = no query (just list-all path)
    (CASE
      WHEN v_q IS NULL THEN 0::REAL
      WHEN p.barcode = v_q THEN 2.0::REAL
      WHEN LOWER(p.sku) = LOWER(v_q) THEN 1.5::REAL
      ELSE (1.0 + GREATEST(
        similarity(p.sku,                 v_q),
        similarity(p.name,                v_q),
        similarity(COALESCE(p.oe_number,''), v_q),
        similarity(COALESCE(public.flatten_replacement_numbers(p.replacement_numbers), ''), v_q)
      ))::REAL
    END)::REAL AS match_rank
  FROM public.products p
  LEFT JOIN public.brands               b ON b.id = p.brand_id
  LEFT JOIN public.categories           c ON c.id = p.category_id
  LEFT JOIN public.units_of_measure     u ON u.id = p.unit_id
  WHERE p.company_id = p_company_id
    AND (p_include_inactive OR p.is_active = TRUE)
    AND (p_brand_id    IS NULL OR p.brand_id    = p_brand_id)
    AND (p_category_id IS NULL OR p.category_id = p_category_id)
    AND (
      v_q IS NULL
      OR p.barcode = v_q
      OR p.sku       ILIKE '%' || v_q || '%'
      OR p.name      ILIKE '%' || v_q || '%'
      OR p.oe_number ILIKE '%' || v_q || '%'
      OR public.flatten_replacement_numbers(p.replacement_numbers) ILIKE '%' || v_q || '%'
      -- phase224: part, cross and SKU numbers however they were typed.
      OR (v_qc IS NOT NULL AND (
           regexp_replace(lower(p.sku), '[[:space:]./_-]+', '', 'g') LIKE '%' || v_qc || '%'
        OR regexp_replace(lower(COALESCE(p.oe_number, '')), '[[:space:]./_-]+', '', 'g') LIKE '%' || v_qc || '%'
        OR EXISTS (SELECT 1 FROM unnest(COALESCE(p.replacement_numbers, '{}'::text[])) r(n)
                   WHERE regexp_replace(lower(r.n), '[[:space:]./_-]+', '', 'g') LIKE '%' || v_qc || '%')
      ))
    )
  ORDER BY 15 DESC, p.name ASC
  LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_products(uuid, text, integer, uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_products(uuid, text, integer, uuid, uuid, boolean) TO authenticated, service_role;

SELECT public.record_migration('20270102000020', 'phase224_search_products_compact_numbers');

COMMIT;
