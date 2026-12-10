-- ═══════════════════════════════════════════════════════════════════════════
-- phase193 — India gratuity: the wage is at least half of total pay
-- (country queue item 3, last part; 2026-12-11)
-- Also fixes the India part-year rule for employees with no employment type (§3).
--
-- Code on Social Security 2020 (in force 21 Nov 2025), s. 2(88) "wages":
-- allowances left out of wages (HRA, conveyance, …) may not be more than half
-- of total remuneration; anything above half is added back into wages. So the
-- wage used for gratuity is the larger of the rule's wage (basic) and half of
-- total pay (basic + all fixed allowances). Gratuity stays 15/26 of that wage
-- per year (s. 53); the ₹20 lakh cap stays (the new ceiling is not notified
-- yet) and is editable as before.
--
-- How: one new figure, min_wage_share, on the india rule only (0.5). The one
-- wage calculation (_gratuity_wage) uses it, so the monthly accrual
-- (confirm_payroll_run), the employee list and the settlement all agree.
-- Every other rule has no such figure, so its results do not change.
--
-- No posting changes (accrual Dr 6100 / Cr 2360 as before). Confirmed runs
-- keep the amounts they set aside (payroll_gratuity_accruals).
-- Anchors are single lines (production bodies have CRLF line endings) and no
-- new text contains its own anchor: SAFE TO RE-RUN ("already done").
-- UNDO (forward only): run the three patches with old/new swapped.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regprocedure('public._dp3_patch(regprocedure,text,text,integer)') IS NULL THEN
    RAISE EXCEPTION 'phase193 needs phase188 (_dp3_patch) first';
  END IF;
  IF to_regprocedure('public._gratuity_wage(jsonb,numeric,numeric,numeric)') IS NULL THEN
    RAISE EXCEPTION 'phase193 needs phase180 (_gratuity_wage) first';
  END IF;
END $$;

-- ── 1. The india rule's default figures gain min_wage_share 0.5 ────────────
SELECT public._dp3_patch('public._gratuity_default_params(text)',
  $o$"cap_amount":2000000,"wage_basis":"basic"$o$,
  $n$"cap_amount":2000000,"min_wage_share":0.5,"wage_basis":"basic"$n$, 1);

-- ── 2. The wage is at least that share of total pay ────────────────────────
SELECT public._dp3_patch('public._gratuity_wage(jsonb,numeric,numeric,numeric)',
  $o$SELECT GREATEST(CASE p->>'wage_basis'$o$,
  $n$SELECT GREATEST(COALESCE((p->>'min_wage_share')::numeric, 0) * COALESCE(p_gross, 0), CASE p->>'wage_basis'$n$, 1);

-- ── 3. An employee with no employment type is not contract staff ───────────
-- employment_type is nullable; "NULL = 'contract'" is NULL, which made the
-- India part-year rule ("over 6 months counts as a year") fall back to exact
-- fractions for such employees (7.0055 years instead of 7). Only rules with
-- part_year = 'over_half' (india) are affected.
SELECT public._dp3_patch('public._gratuity_due(uuid,uuid,date,text)',
  $o$v_contract := e.employment_type = 'contract'$o$,
  $n$v_contract := COALESCE(e.employment_type, '') = 'contract'$n$, 1);

-- ── Check row ──────────────────────────────────────────────────────────────
SELECT
  (public._gratuity_default_params('india')->>'min_wage_share') = '0.5'                                   AS india_share,
  NOT (public._gratuity_default_params('uae') ? 'min_wage_share')                                          AS uae_untouched,
  public._gratuity_wage(public._gratuity_default_params('india'), 300, 500, 1000) = 500                    AS floor_applies,
  public._gratuity_wage(public._gratuity_default_params('india'), 700, 100, 1000) = 700                    AS basic_kept,
  public._gratuity_wage(public._gratuity_default_params('uae'), 300, 500, 1000) = 300                      AS uae_basic,
  pg_get_functiondef('public._gratuity_due(uuid,uuid,date,text)'::regprocedure)
    LIKE '%COALESCE(e.employment_type, '''') = ''contract''%'                                              AS null_type_fixed;

COMMIT;
