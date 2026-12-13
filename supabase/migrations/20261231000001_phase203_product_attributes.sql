-- ═══════════════════════════════════════════════════════════════════════════
-- phase203 — Extra product details for each industry
-- ═══════════════════════════════════════════════════════════════════════════
-- Inventory plan part 2 (approved 2026-12-13, Doc 2 updated in the same
-- commit). The product form was built for auto parts: a construction company
-- had nowhere to keep "grade" or "size", an electronics shop nowhere to keep
-- "warranty". The app now offers a few ready-made fields per industry
-- (src/lib/product-attributes.ts) and stores what is typed in one column.
--
--   products.attributes                  jsonb  {"grade": "B500", "size": "12 mm"}
--   inventory_settings.hidden_product_fields text[] fields the company turned off
--
-- Descriptive only: no posting function, stock trigger, cost or report reads
-- either column. Nothing is posted, blocked or recalculated because of them.
--
-- EXISTING DATA: every product gets '{}' (no extra details) and every saved
-- settings row gets '{}' (nothing hidden). Companies without an industry in
-- their business setup are offered no fields, so their screens do not change.
--
-- SAFE TO APPLY: two ADD COLUMN IF NOT EXISTS with constant defaults (no table
-- rewrite on PG 11+) and two CHECKs that every default satisfies. No function,
-- policy or grant changes: the existing products and inventory_settings RLS
-- covers the new columns. Re-runnable.
--
-- ROLLBACK (drops the details typed in since — only if never used):
--   ALTER TABLE public.products DROP COLUMN IF EXISTS attributes;
--   ALTER TABLE public.inventory_settings DROP COLUMN IF EXISTS hidden_product_fields;
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS attributes jsonb NOT NULL DEFAULT '{}'::jsonb;

-- A flat object of short values, never an array, a nested blob or a document.
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_attributes_shape;
ALTER TABLE public.products ADD CONSTRAINT products_attributes_shape CHECK (
  jsonb_typeof(attributes) = 'object' AND octet_length(attributes::text) <= 4000
);

COMMENT ON COLUMN public.products.attributes IS
  'phase203 — extra details from the industry presets (grade, size, warranty…). Descriptive only; never read by posting or stock.';

-- The table exists only after phase153; skip quietly on a database without it.
DO $$
BEGIN
  IF to_regclass('public.inventory_settings') IS NOT NULL THEN
    ALTER TABLE public.inventory_settings
      ADD COLUMN IF NOT EXISTS hidden_product_fields text[] NOT NULL DEFAULT '{}';
    ALTER TABLE public.inventory_settings DROP CONSTRAINT IF EXISTS inventory_settings_hidden_fields_size;
    ALTER TABLE public.inventory_settings ADD CONSTRAINT inventory_settings_hidden_fields_size
      CHECK (cardinality(hidden_product_fields) <= 50);
  END IF;
END $$;

COMMIT;

-- ── Check after applying (read-only) ────────────────────────────────────────
-- SELECT
--   (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
--      AND table_name='products' AND column_name='attributes')                    AS products_col,   -- 1
--   (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
--      AND table_name='inventory_settings' AND column_name='hidden_product_fields') AS settings_col,  -- 1
--   (SELECT count(*) FROM public.products WHERE attributes <> '{}'::jsonb)          AS filled;         -- 0 right after
