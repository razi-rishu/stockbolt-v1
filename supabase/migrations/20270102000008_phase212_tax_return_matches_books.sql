-- ============================================================================
-- phase212 — a tax return is filed only with the figures in the books
-- (audit ACC-04)
-- ============================================================================
--
-- WHY
--   file_tax_return stored whatever output / input tax and net payable the
--   caller sent. A direct call could file 999 for a period whose books say 450,
--   and lock the period on it.
--
-- WHAT
--   Inside file_tax_return, before anything is written:
--     - the jurisdiction must be the company's own (India → IN_GST, every other
--       country → AE_VAT, the same rule as the screen);
--     - output tax, input tax and net payable are worked out from the posted
--       ledger for the period (AE_VAT: 2200 / 1500; IN_GST: 2210-2230 /
--       1510-1530, the same accounts the screen sums) and the call is refused
--       when a figure differs by more than 0.01.
--   The screen already sends exactly these figures, so a normal filing is
--   unchanged. Filed returns are not touched.
--
-- SAFE TO RE-RUN (stops if the anchor line is missing; skips if patched).
--
-- ROLLBACK
--   Re-run the previous definition of file_tax_return (pg_get_functiondef
--   taken before applying), or remove the block between the two
--   "-- phase212" marker lines and re-create the function.
-- ============================================================================

BEGIN;

DO $mig$
DECLARE
  v_def  text;
  v_new  text;
  v_hits int;
  v_anchor constant text := '  -- Idempotency: lock the register row; reject a re-file of a filed period.';
  v_block constant text := $blk$  -- phase212 — the figures must be the books' own (ACC-04).
  DECLARE
    v_country text;  -- the company's own jurisdiction
    v_out_codes text[];
    v_in_codes text[];
    v_gl_out numeric;
    v_gl_in numeric;
  BEGIN
    SELECT CASE WHEN upper(coalesce(country_code, '')) = 'IN' THEN 'IN_GST' ELSE 'AE_VAT' END
      INTO v_country FROM public.companies WHERE id = v_company;
    IF p_jurisdiction IS DISTINCT FROM v_country THEN
      RAISE EXCEPTION 'tax_return: % is not this company''s tax return.', p_jurisdiction USING ERRCODE = 'P0001';
    END IF;
    IF p_jurisdiction = 'IN_GST' THEN
      v_out_codes := ARRAY['2210','2220','2230']; v_in_codes := ARRAY['1510','1520','1530'];
    ELSE
      v_out_codes := ARRAY['2200']; v_in_codes := ARRAY['1500'];
    END IF;
    SELECT coalesce(sum(credit - debit) FILTER (WHERE account_code = ANY (v_out_codes)), 0),
           coalesce(sum(debit - credit) FILTER (WHERE account_code = ANY (v_in_codes)), 0)
      INTO v_gl_out, v_gl_in
      FROM public.general_ledger
     WHERE company_id = v_company
       AND date BETWEEN p_period_start AND p_period_end
       AND account_code = ANY (v_out_codes || v_in_codes);
    IF abs(coalesce(p_output_tax, 0) - v_gl_out) > 0.01
       OR abs(coalesce(p_input_tax, 0) - v_gl_in) > 0.01
       OR abs(coalesce(p_net_payable, 0) - (v_gl_out - v_gl_in)) > 0.01 THEN
      RAISE EXCEPTION 'tax_return: the figures sent (output %, input %, net %) do not match the books for this period (output %, input %, net %). Refresh the return and file again.',
        trim_scale(coalesce(p_output_tax, 0)), trim_scale(coalesce(p_input_tax, 0)), trim_scale(coalesce(p_net_payable, 0)),
        trim_scale(round(v_gl_out, 3)), trim_scale(round(v_gl_in, 3)), trim_scale(round(v_gl_out - v_gl_in, 3))
        USING ERRCODE = 'P0001';
    END IF;
  END;
  -- phase212 end

$blk$;
BEGIN
  SELECT pg_get_functiondef('public.file_tax_return(text,text,date,date,numeric,numeric,numeric,jsonb,jsonb,text)'::regprocedure)
    INTO v_def;
  IF v_def LIKE '%-- phase212 —%' THEN
    RAISE NOTICE 'phase212: file_tax_return already patched';
    RETURN;
  END IF;
  v_hits := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  IF v_hits <> 1 THEN
    RAISE EXCEPTION 'phase212: expected the Idempotency line once in file_tax_return, found %. Nothing changed.', v_hits;
  END IF;
  v_new := replace(v_def, v_anchor, v_block || v_anchor);
  EXECUTE v_new;
END $mig$;

COMMIT;

-- CHECK (expect t):
--   SELECT pg_get_functiondef('public.file_tax_return(text,text,date,date,numeric,numeric,numeric,jsonb,jsonb,text)'::regprocedure)
--          LIKE '%-- phase212 —%';
