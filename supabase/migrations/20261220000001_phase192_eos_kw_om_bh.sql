-- ═══════════════════════════════════════════════════════════════════════════
-- phase192 — End of service for Kuwait, Oman and Bahrain
-- (country queue item 1, stage D; approved by Rashid 2026-12-10)
--
-- Three new rules, each the default for its country (like phase180):
--
--   kuwait  — Law 6/2010 art. 51/53: 15 days a year for the first 5 years,
--             a month after; daily wage = monthly / 26; part-years pro rata;
--             capped at 18 months' wage. Resignation: nothing under 3 years,
--             1/2 for 3–5, 2/3 for 5–10, full from 10. Wage: gross.
--   oman    — Royal Decree 53/2023 art. 61 (expatriates): one month's basic a
--             year from 31 Jul 2023; service before that at the old rate
--             (15 days a year for the first 3 years, 30 after). Employees in
--             the Omani Social Protection Fund scheme (spf_omani) get none.
--   bahrain — since 1 Mar 2024 expatriate end of service is paid monthly to
--             SIO (4.2% / 8.4%, already the sio_expat_eos social-insurance
--             scheme, phase182). The employer still owes the old-law amount
--             for service before 1 Mar 2024: half a month a year for the
--             first 3 years, a month after. Bahrainis (sio_bahraini) get none.
--
-- New figures (null / absent for the existing rules, so UAE, Saudi, Qatar and
-- India give exactly the old results — proven on staging before/after):
--   old_until, old_days_first, old_first_years, old_days_after
--       service up to old_until (inclusive) counts at the old rates; service
--       after it at days_first / first_years / days_after.
--   skip_schemes
--       an employee in one of these social-insurance schemes gets no gratuity.
-- All figures stay editable per company (hr_settings.gratuity_params).
--
-- Accounting: the existing gratuity postings (Doc 3: accrual Dr 6100 /
-- Cr 2360 in confirm_payroll_run, settlement Dr 2360 / Cr bank). No new
-- source_type, account or posting.
--
-- Every anchor (old text) is a single line: production function bodies were
-- pasted through the SQL editor and keep Windows line endings (CRLF), so an
-- anchor spanning two lines never matches there (first prod try, 2026-12-10,
-- stopped at step 3 and rolled back). No new text contains its own anchor, so
-- a second run finds "already done".
-- Edits are exact text with expected counts through public._dp3_patch
-- (phase188): it raises if a live function differs and skips an edit already
-- done, so this file is SAFE TO RE-RUN. Needs phase180 and phase188.
-- UNDO (forward only): run the patches with old/new swapped; the constraint
-- can stay wider. Confirmed runs and settlements are not changed.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regprocedure('public._dp3_patch(regprocedure,text,text,integer)') IS NULL THEN
    RAISE EXCEPTION 'phase192 needs phase188 (_dp3_patch) first';
  END IF;
  IF to_regprocedure('public._gratuity_due(uuid,uuid,date,text)') IS NULL THEN
    RAISE EXCEPTION 'phase192 needs phase180 (_gratuity_due) first';
  END IF;
END $$;

-- ── 1. The rule names ──────────────────────────────────────────────────────
ALTER TABLE public.hr_settings DROP CONSTRAINT IF EXISTS hr_settings_gratuity_rule_check;
ALTER TABLE public.hr_settings ADD CONSTRAINT hr_settings_gratuity_rule_check
  CHECK (gratuity_rule IS NULL OR gratuity_rule = ANY (ARRAY['uae', 'india', 'saudi', 'qatar', 'kuwait', 'oman', 'bahrain', 'none']));

-- ── 2. Country default ─────────────────────────────────────────────────────
SELECT public._dp3_patch('public._gratuity_rule(uuid)',
  $o$WHEN 'QA' THEN 'qatar' ELSE$o$,
  $n$WHEN 'QA' THEN 'qatar' WHEN 'KW' THEN 'kuwait' WHEN 'OM' THEN 'oman' WHEN 'BH' THEN 'bahrain' ELSE$n$, 1);

-- ── 3. Default figures ─────────────────────────────────────────────────────
SELECT public._dp3_patch('public._gratuity_default_params(text)',
  $o$ELSE NULL END;$o$,
  $n$WHEN 'kuwait' THEN '{"days_first":15,"first_years":5,"days_after":26,"month_days":26,"min_years":0,"contract_min_years":null,
                      "cap_months":18,"cap_amount":null,"wage_basis":"gross","exclude_unpaid":false,"part_year":"prorata",
                      "resignation":[{"under":3,"share":0},{"under":5,"share":0.5},{"under":10,"share":0.6666666667}],
                      "old_until":null,"old_days_first":null,"old_first_years":null,"old_days_after":null,"skip_schemes":null}'::jsonb
    WHEN 'oman' THEN '{"days_first":30,"first_years":0,"days_after":30,"month_days":30,"min_years":0,"contract_min_years":null,
                      "cap_months":null,"cap_amount":null,"wage_basis":"basic","exclude_unpaid":false,"part_year":"prorata","resignation":null,
                      "old_until":"2023-07-30","old_days_first":15,"old_first_years":3,"old_days_after":30,"skip_schemes":["spf_omani"]}'::jsonb
    WHEN 'bahrain' THEN '{"days_first":0,"first_years":0,"days_after":0,"month_days":30,"min_years":0,"contract_min_years":null,
                      "cap_months":null,"cap_amount":null,"wage_basis":"gross","exclude_unpaid":false,"part_year":"prorata","resignation":null,
                      "old_until":"2024-02-29","old_days_first":15,"old_first_years":3,"old_days_after":30,"skip_schemes":["sio_bahraini"]}'::jsonb
    ELSE NULL::jsonb END;$n$, 1);

-- ── 4. Monthly accrual (confirm_payroll_run) ───────────────────────────────
-- a. An employee in a skipped scheme accrues nothing (the run passes the
--    employee's schemes in as emp_schemes).
SELECT public._dp3_patch('public._gratuity_accrual(jsonb,numeric,numeric,numeric,date,date)',
  $o$WHEN p IS NULL OR p_joining IS NULL$o$,
  $n$WHEN p IS NULL OR (jsonb_typeof(p->'skip_schemes') = 'array' AND jsonb_typeof(p->'emp_schemes') = 'array'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(p->'skip_schemes') s(x) WHERE p->'emp_schemes' ? s.x))
      OR p_joining IS NULL$n$, 1);
-- b. A run dated on or before old_until accrues at the old rates.
SELECT public._dp3_patch('public._gratuity_accrual(jsonb,numeric,numeric,numeric,date,date)',
  $o$* CASE WHEN COALESCE((p->>'first_years')::numeric, 0) > 0$o$,
  $n$* CASE WHEN p->>'old_until' IS NOT NULL AND p_on <= (p->>'old_until')::date
                      THEN CASE WHEN COALESCE((p->>'old_first_years')::numeric, 0) > 0
                                 AND (EXTRACT(YEAR FROM AGE(p_on, p_joining)) * 12 + EXTRACT(MONTH FROM AGE(p_on, p_joining)))
                                     < (p->>'old_first_years')::numeric * 12
                                THEN COALESCE((p->>'old_days_first')::numeric, 0) ELSE COALESCE((p->>'old_days_after')::numeric, 0) END
                      WHEN COALESCE((p->>'first_years')::numeric, 0) > 0$n$, 1);
SELECT public._dp3_patch('public.confirm_payroll_run(uuid)',
  $o$jsonb_build_object('money_dp', public._money_dp(v_company_id))$o$,
  $n$jsonb_build_object('emp_schemes', to_jsonb(COALESCE(e.social_schemes, '{}'::text[])), 'money_dp', public._money_dp(v_company_id))$n$, 1);

-- ── 5. Amount due (employee list, settlement, exit sheet) ──────────────────
SELECT public._dp3_patch('public._gratuity_due(uuid,uuid,date,text)',
  $o$v_accrued numeric; v_settled numeric;$o$,
  $n$v_accrued numeric; v_old numeric := 0; v_of numeric; v_settled numeric;$n$, 1);
SELECT public._dp3_patch('public._gratuity_due(uuid,uuid,date,text)',
  $o$v_elig := v_years >= v_min;$o$,
  $n$v_elig := v_years >= v_min
      AND NOT (jsonb_typeof(p->'skip_schemes') = 'array' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(p->'skip_schemes') sk(code) WHERE sk.code = ANY (COALESCE(e.social_schemes, '{}'::text[]))));$n$, 1);
SELECT public._dp3_patch('public._gratuity_due(uuid,uuid,date,text)',
  $o$IF v_cap IS NOT NULL THEN v_amt := LEAST(v_amt, v_cap); END IF;$o$,
  $n$IF p->>'old_until' IS NOT NULL AND COALESCE((p->>'month_days')::numeric, 0) > 0 THEN
      -- Service up to old_until at the old rates, the rest at the current ones
      -- (years are counted from joining, so the first-years band carries over).
      v_old := LEAST(v_counted, GREATEST(LEAST((p->>'old_until')::date, p_as_of) - e.joining_date + 1, 0) / 365.0);
      v_of := COALESCE((p->>'old_first_years')::numeric, 0);
      v_amt := (LEAST(v_old, v_of) * COALESCE((p->>'old_days_first')::numeric, 0)
                + GREATEST(v_old - v_of, 0) * COALESCE((p->>'old_days_after')::numeric, 0)
                + (LEAST(v_counted, v_first) - LEAST(v_old, v_first)) * COALESCE((p->>'days_first')::numeric, 0)
                + (GREATEST(v_counted, v_first) - GREATEST(v_old, v_first)) * COALESCE((p->>'days_after')::numeric, 0))
               * v_wage / (p->>'month_days')::numeric;
    END IF;
    IF v_cap IS NOT NULL THEN v_amt := LEAST(v_cap, v_amt); END IF;$n$, 1);

-- ── Check row ──────────────────────────────────────────────────────────────
SELECT
  (SELECT public._gratuity_default_params('kuwait')->>'month_days') = '26'                             AS kuwait_rule,
  (SELECT public._gratuity_default_params('oman')->>'old_until') = '2023-07-30'                        AS oman_rule,
  (SELECT public._gratuity_default_params('bahrain')->>'old_until') = '2024-02-29'                     AS bahrain_rule,
  (SELECT public._gratuity_default_params('uae') ? 'old_until') = false                                AS uae_untouched,
  pg_get_functiondef('public._gratuity_rule(uuid)'::regprocedure) LIKE '%WHEN ''BH'' THEN ''bahrain''%' AS country_defaults,
  pg_get_functiondef('public.confirm_payroll_run(uuid)'::regprocedure) LIKE '%''emp_schemes''%'        AS run_passes_schemes,
  pg_get_functiondef('public._gratuity_due(uuid,uuid,date,text)'::regprocedure) LIKE '%v_old := LEAST%' AS due_splits_service,
  (SELECT prosecdef AND pg_get_userbyid(proowner) IN ('postgres', 'ledger_writer')
     FROM pg_proc WHERE oid = 'public.confirm_payroll_run(uuid)'::regprocedure)                       AS run_definer_kept;

COMMIT;
