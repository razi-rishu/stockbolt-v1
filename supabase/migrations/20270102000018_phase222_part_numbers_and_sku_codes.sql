-- ============================================================================
-- Phase 222 — auto parts: brand SKU codes, part numbers, no accidental twins
-- ============================================================================
-- WHY
--   The same part could be saved twice: the form only warned, looked at the
--   main number but not the cross-reference numbers, and ignored the brand.
--   One part then becomes two items with its stock split between them.
--   (Decided by Rashid 2026-12-16; auto-parts companies only.)
-- WHAT
--   1. brands.sku_code — short code a SKU starts with (BOS). Unique per
--      company, stored in capitals. Existing brands stay empty.
--   2. products.no_part_number — the item has no number (oil, tools).
--      products.shared_number_ok — someone chose "Keep as separate item".
--   3. inventory_settings.part_rules_enabled — NULL follows the business
--      setup (on for a company that chose an automotive activity; off for a
--      company that never finished the setup), true / false is the company's
--      own choice. Never on without the auto-parts catalogue or with brands
--      switched off.
--   4. A trigger on products, only for those companies:
--        a SKU must be filled and unused (capitals and outer spaces ignored);
--        goods need a brand that has a SKU code, and a part number unless
--        no_part_number is ticked;
--        a number (part or cross-reference) may not repeat on the same brand,
--        unless shared_number_ok AND the name, category or make differs.
--      Numbers compare without spaces, dashes or capitals:
--        4D0411327G = 4d0411327g = 4D0 411 327 G = 4D0-411-327-G.
--      The same number on another brand is fine.
--   5. my_part_rules() and check_part(...) — what the forms ask.
--   6. merge_brands: the moved items obey rule 4's number check, and a kept
--      brand without a code takes the merged brand's code.
-- SAFE
--   Only additive. No existing row is changed, no SKU is ever rewritten.
--   An existing item is checked only when its SKU, number, brand or type
--   changes, so a price change on an old item still saves. Stock, ledgers and
--   documents refer to the product id, not to its SKU. Safe to run again.
-- ROLLBACK
--   DROP TRIGGER IF EXISTS part_rules ON public.products;
--   (the new columns can stay; nothing else reads them)
-- ============================================================================
BEGIN;

-- ── 1–3. Columns ───────────────────────────────────────────────────────────
ALTER TABLE public.brands             ADD COLUMN IF NOT EXISTS sku_code text;
ALTER TABLE public.products           ADD COLUMN IF NOT EXISTS no_part_number   boolean NOT NULL DEFAULT false;
ALTER TABLE public.products           ADD COLUMN IF NOT EXISTS shared_number_ok boolean NOT NULL DEFAULT false;
ALTER TABLE public.inventory_settings ADD COLUMN IF NOT EXISTS part_rules_enabled boolean;

COMMENT ON COLUMN public.brands.sku_code IS 'Short code generated SKUs start with, e.g. BOS. Changing it never changes existing SKUs.';
COMMENT ON COLUMN public.products.shared_number_ok IS 'Kept as a separate item on purpose although another item of the same brand has the same number.';
COMMENT ON COLUMN public.inventory_settings.part_rules_enabled IS 'NULL = follow the business setup (on for automotive activities).';

-- ── Number and SKU comparison ──────────────────────────────────────────────
-- Letters and digits only, in capitals. Non-Latin letters are kept, so an
-- Arabic number is still a number.
CREATE OR REPLACE FUNCTION public.part_number_key(p_number text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'pg_catalog', 'pg_temp'
AS $$ SELECT upper(regexp_replace(COALESCE(p_number, ''), '[^A-Za-z0-9À-￿]', '', 'g')) $$;

CREATE OR REPLACE FUNCTION public.part_number_keys(p_number text, p_others text[])
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT COALESCE(array_agg(DISTINCT k), '{}'::text[])
    FROM (SELECT public.part_number_key(n) AS k FROM unnest(array_append(p_others, p_number)) AS n) x
   WHERE k <> ''
$$;

CREATE INDEX IF NOT EXISTS products_part_number_keys_idx
  ON public.products USING gin (public.part_number_keys(oe_number, replacement_numbers));
CREATE INDEX IF NOT EXISTS products_company_sku_key_idx
  ON public.products (company_id, upper(btrim(sku)));

-- ── Brand code: capitals, letters and digits, unique per company ───────────
CREATE OR REPLACE FUNCTION public.tg_brand_sku_code()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  NEW.sku_code := NULLIF(upper(regexp_replace(COALESCE(NEW.sku_code, ''), '[^A-Za-z0-9]', '', 'g')), '');
  IF length(NEW.sku_code) > 10 THEN
    RAISE EXCEPTION 'brand_code: a brand SKU code can have at most 10 letters and numbers.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS brand_sku_code ON public.brands;
CREATE TRIGGER brand_sku_code BEFORE INSERT OR UPDATE OF sku_code ON public.brands
  FOR EACH ROW EXECUTE FUNCTION public.tg_brand_sku_code();

CREATE UNIQUE INDEX IF NOT EXISTS brands_company_sku_code_key
  ON public.brands (company_id, sku_code) WHERE sku_code IS NOT NULL;

-- ── Which companies the rules are for ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public._part_rules_on(p_company_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_setup  boolean;   -- NULL: the business setup was never finished
  v_brands boolean;
  v_own    boolean;
BEGIN
  SELECT 'automotive_catalog' = ANY (c.enabled_modules) INTO v_setup
    FROM public.company_configurations c WHERE c.company_id = p_company_id;
  SELECT s.brands_enabled, s.part_rules_enabled INTO v_brands, v_own
    FROM public.inventory_settings s WHERE s.company_id = p_company_id;
  IF v_setup = false OR v_brands = false THEN
    RETURN false;
  END IF;
  RETURN COALESCE(v_own, v_setup, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.my_part_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT COALESCE(public._part_rules_on(public.current_user_company_id()), false) $$;

-- ── 4. The rules ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tg_part_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_new     boolean := TG_OP = 'INSERT';
  v_merge   boolean := COALESCE(current_setting('stockbolt.brand_merge', true), '') = 'on';
  v_sku     boolean;   -- the SKU is new or changed
  v_brand   boolean;   -- the brand is new or changed
  v_keys    text[];
  v_check   text[];
  v_other   record;
  v_name    text;
  v_code    text;
BEGIN
  IF NOT public._part_rules_on(NEW.company_id) THEN
    RETURN NEW;
  END IF;

  v_keys := public.part_number_keys(NEW.oe_number, NEW.replacement_numbers);
  IF v_new THEN
    v_sku := true;  v_brand := true;  v_check := v_keys;
  ELSE
    v_sku   := upper(btrim(NEW.sku)) IS DISTINCT FROM upper(btrim(OLD.sku));
    v_brand := NEW.brand_id IS DISTINCT FROM OLD.brand_id OR NEW.type IS DISTINCT FROM OLD.type;
    v_check := v_keys;
    IF NOT v_brand THEN   -- only the numbers just added
      SELECT COALESCE(array_agg(k), '{}') INTO v_check FROM unnest(v_keys) k
       WHERE k <> ALL (public.part_number_keys(OLD.oe_number, OLD.replacement_numbers));
    END IF;
    IF NOT v_sku AND NOT v_brand AND cardinality(v_check) = 0
       AND public.part_number_key(NEW.oe_number) = public.part_number_key(OLD.oe_number)
       AND NEW.no_part_number = OLD.no_part_number THEN
      RETURN NEW;   -- nothing these rules are about has changed
    END IF;
  END IF;

  -- Two people saving at the same moment wait for each other here.
  PERFORM pg_advisory_xact_lock(hashtextextended('part_rules:' || NEW.company_id::text, 0));

  IF v_sku THEN
    NEW.sku := btrim(COALESCE(NEW.sku, ''));
    IF NEW.sku = '' THEN
      RAISE EXCEPTION 'part_sku: enter or generate a SKU first.' USING ERRCODE = 'P0001';
    END IF;
    SELECT p.name INTO v_name FROM public.products p
     WHERE p.company_id = NEW.company_id AND upper(btrim(p.sku)) = upper(NEW.sku) AND p.id <> NEW.id LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'part_sku: SKU % is already used by %. Use another SKU.', NEW.sku, v_name USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF NEW.type = 'service' THEN
    RETURN NEW;
  END IF;

  IF public.part_number_key(NEW.oe_number) <> '' THEN
    NEW.no_part_number := false;
    NEW.oe_number := btrim(NEW.oe_number);
  END IF;

  IF NOT v_merge THEN
    IF NEW.brand_id IS NULL THEN
      RAISE EXCEPTION 'part_brand: choose a brand for %.', NEW.name USING ERRCODE = 'P0001';
    END IF;
    IF v_brand THEN
      SELECT b.name, b.sku_code INTO v_name, v_code FROM public.brands b
       WHERE b.id = NEW.brand_id AND b.company_id = NEW.company_id;
      IF v_code IS NULL THEN
        RAISE EXCEPTION 'brand_code: % has no SKU code. Add the code to the brand first.', COALESCE(v_name, 'This brand')
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF public.part_number_key(NEW.oe_number) = '' AND NOT NEW.no_part_number THEN
      RAISE EXCEPTION 'part_number: enter a part number for %, or tick "No part number".', NEW.name USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF cardinality(v_check) > 0 AND NEW.brand_id IS NOT NULL THEN
    FOR v_other IN
      SELECT p.name, p.sku, p.oe_number, p.category_id, p.country_of_origin
        FROM public.products p
       WHERE p.company_id = NEW.company_id AND p.brand_id = NEW.brand_id AND p.id <> NEW.id
         AND p.type <> 'service'
         AND public.part_number_keys(p.oe_number, p.replacement_numbers) && v_check
    LOOP
      IF NOT NEW.shared_number_ok THEN
        RAISE EXCEPTION 'part_dup: % (SKU %, part number %) of the same brand already has this number.',
          v_other.name, v_other.sku, COALESCE(v_other.oe_number, '-') USING ERRCODE = 'P0001';
      END IF;
      IF lower(btrim(v_other.name)) = lower(btrim(NEW.name))
         AND v_other.category_id IS NOT DISTINCT FROM NEW.category_id
         AND lower(btrim(COALESCE(v_other.country_of_origin, ''))) = lower(btrim(COALESCE(NEW.country_of_origin, ''))) THEN
        RAISE EXCEPTION 'part_same: to keep it separate from % (SKU %), give it a different name, category or make.',
          v_other.name, v_other.sku USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS part_rules ON public.products;
CREATE TRIGGER part_rules
  BEFORE INSERT OR UPDATE OF sku, oe_number, replacement_numbers, brand_id, type, no_part_number ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.tg_part_rules();

-- ── 5. What the form asks while typing ─────────────────────────────────────
-- Runs with the caller's own rights: row security keeps it to their company,
-- and the stock shown is the stock they may see (branches).
CREATE OR REPLACE FUNCTION public.check_part(
  p_sku text DEFAULT NULL, p_brand_id uuid DEFAULT NULL, p_numbers text[] DEFAULT NULL, p_exclude_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $$
  WITH me AS (SELECT public.current_user_company_id() AS company_id),
  typed AS (SELECT public.part_number_keys(NULL, p_numbers) AS keys),
  found AS (
    SELECT p.*, (p_brand_id IS NOT NULL AND p.brand_id = p_brand_id AND p.type <> 'service'
                 AND public.part_number_keys(p.oe_number, p.replacement_numbers) && t.keys) AS by_number,
           (btrim(COALESCE(p_sku, '')) <> '' AND upper(btrim(p.sku)) = upper(btrim(p_sku))) AS by_sku
      FROM public.products p, me, typed t
     WHERE p.company_id = me.company_id AND (p_exclude_id IS NULL OR p.id <> p_exclude_id)
       AND ((btrim(COALESCE(p_sku, '')) <> '' AND upper(btrim(p.sku)) = upper(btrim(p_sku)))
            OR (p_brand_id IS NOT NULL AND p.brand_id = p_brand_id AND p.type <> 'service'
                AND public.part_number_keys(p.oe_number, p.replacement_numbers) && t.keys))
     ORDER BY p.created_at LIMIT 20
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'name_ar', f.name_ar, 'sku', f.sku, 'oe_number', f.oe_number,
    'country_of_origin', f.country_of_origin, 'category_id', f.category_id, 'is_active', f.is_active,
    'brand_name', (SELECT b.name FROM public.brands b WHERE b.id = f.brand_id),
    'unit_code',  (SELECT u.code FROM public.units_of_measure u WHERE u.id = f.unit_id),
    'stock', COALESCE((SELECT sum(s.direction * s.quantity) FROM public.stock_active s WHERE s.product_id = f.id), 0),
    'by_sku', f.by_sku, 'by_number', f.by_number,
    'matched_number', CASE WHEN f.by_number THEN
       (SELECT n FROM unnest(array_prepend(f.oe_number, f.replacement_numbers)) WITH ORDINALITY x(n, i)
         WHERE public.part_number_key(n) = ANY (t.keys) ORDER BY i LIMIT 1) END,
    'matched_main', f.by_number AND public.part_number_key(f.oe_number) = ANY (t.keys)
  )), '[]'::jsonb)
  FROM found f, typed t
$$;

-- ── 6. Merging two brands ──────────────────────────────────────────────────
-- As phase32, plus: the number check on the moved items, and the code.
CREATE OR REPLACE FUNCTION public.merge_brands(p_keep_id uuid, p_dup_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_co    uuid := public.current_user_company_id();
  v_keep  public.brands;
  v_dup   public.brands;
  v_moved integer;
BEGIN
  IF v_co IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_keep_id = p_dup_id THEN
    RAISE EXCEPTION 'Cannot merge a brand into itself';
  END IF;
  IF NOT public.has_perm('inventory.write') THEN
    RAISE EXCEPTION 'Permission denied: inventory.write required';
  END IF;

  SELECT * INTO v_keep FROM public.brands WHERE id = p_keep_id;
  SELECT * INTO v_dup  FROM public.brands WHERE id = p_dup_id;
  IF v_keep.id IS NULL OR v_dup.id IS NULL THEN
    RAISE EXCEPTION 'Brand not found';
  END IF;
  IF v_keep.company_id <> v_co OR v_dup.company_id <> v_co THEN
    RAISE EXCEPTION 'Brand belongs to another company';
  END IF;

  -- phase222 — old items without a part number or a brand code still move;
  -- two items with the same number on one brand do not.
  PERFORM set_config('stockbolt.brand_merge', 'on', true);
  UPDATE public.products
     SET brand_id = p_keep_id, updated_at = NOW()
   WHERE brand_id = p_dup_id AND company_id = v_co;
  GET DIAGNOSTICS v_moved = ROW_COUNT;
  PERFORM set_config('stockbolt.brand_merge', '', true);

  DELETE FROM public.brands WHERE id = p_dup_id AND company_id = v_co;
  IF v_keep.sku_code IS NULL AND v_dup.sku_code IS NOT NULL THEN
    UPDATE public.brands SET sku_code = v_dup.sku_code WHERE id = p_keep_id AND company_id = v_co;
  END IF;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_co, auth.uid(), 'merge', 'brand', p_keep_id,
      jsonb_build_object('kept', v_keep.name, 'merged', v_dup.name,
                         'dup_id', p_dup_id, 'products_moved', v_moved));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('kept_id', p_keep_id, 'merged_id', p_dup_id, 'products_moved', v_moved);
END;
$$;

-- ── Rights ─────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public._part_rules_on(uuid)     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_part_rules()          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_brand_sku_code()      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.my_part_rules()          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_part(text, uuid, text[], uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.merge_brands(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_part_rules()          TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_part(text, uuid, text[], uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.merge_brands(uuid, uuid) TO authenticated;
-- Anyone who may write a product runs these two through its index.
REVOKE ALL ON FUNCTION public.part_number_key(text)            FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.part_number_keys(text, text[])   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.part_number_key(text)          TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.part_number_keys(text, text[]) TO authenticated, service_role;

SELECT public.record_migration('20270102000018', 'phase222_part_numbers_and_sku_codes');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect t | t | f | 0 brands with a code | companies the rules are on for):
--   SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'part_rules'),
--          public.part_number_key('4d0-411 327-G') = public.part_number_key('4D0411327G'),
--          has_function_privilege('anon', 'public.check_part(text, uuid, text[], uuid)', 'EXECUTE'),
--          (SELECT count(*) FROM public.brands WHERE sku_code IS NOT NULL),
--          (SELECT count(*) FROM public.companies c WHERE public._part_rules_on(c.id));
