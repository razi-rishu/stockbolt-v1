-- ═══════════════════════════════════════════════════════════════════════════
-- phase181 — leave templates per country + emergency leave setting
--            (country audit 2026-12, task B5)
--
-- 1. install_leave_template(p_pack) learns five country packs: 'sa', 'bh',
--    'om', 'kw', 'qa'. Built from the LIVE definition (phase169 put
--    _hr_write() in it): the 'basic' and 'ae_mainland' packs behave exactly
--    as before. A country pack installs only for a company of that country
--    (its policies carry country_code, so on another company they would never
--    apply). Like the UAE pack, every policy is installed SWITCHED OFF and
--    marked needs_verification with its legal source: HR checks, then turns
--    it on. Hajj is paid leave in SA/BH/OM/KW, so a NEW hajj type in those
--    packs is 'paid'; an existing type is never changed.
--    India is not included: its leave rules are set state by state.
-- 2. set_emergency_leave(p_days): emergency leave is not in any of the seven
--    countries' laws; it is company policy. On: its own paid yearly balance
--    (one 'Emergency leave (company rule)' policy, no carry forward). Off
--    (0 or NULL): that policy is switched off. It never draws on annual leave,
--    so the leave engine, payroll and leave salary are unchanged.
--
-- Additive: one replaced function (same signature), one new function. No
-- table or data change for existing companies. SAFE TO RE-RUN.
-- UNDO: re-run the install_leave_template section of phase166 and then the
--       phase169 section 5 patch loop (or redeploy the pre-181 body from
--       pg_get_functiondef); DROP FUNCTION public.set_emergency_leave(numeric).
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.install_leave_template(p_pack text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public._leave_guard();
  v_types int := 0; v_pols int := 0; t record; v_type uuid;
  v_src text := 'UAE Federal Decree-Law No. 33 of 2021 and its Executive Regulations. Template only: verify with your adviser before activating; free zones (DIFC, ADGM) differ.';
  v_country text; v_pack_country text;
BEGIN
  IF NOT public._hr_write() THEN RAISE EXCEPTION 'Only HR can install templates.' USING ERRCODE = '42501'; END IF;
  IF p_pack NOT IN ('basic', 'ae_mainland', 'sa', 'bh', 'om', 'kw', 'qa') THEN RAISE EXCEPTION 'Unknown template.'; END IF;
  -- phase181: a country pack belongs to that country's companies only.
  IF p_pack IN ('sa', 'bh', 'om', 'kw', 'qa') THEN
    v_pack_country := upper(p_pack);
    SELECT upper(country_code) INTO v_country FROM public.companies WHERE id = v_company;
    IF v_country IS DISTINCT FROM v_pack_country THEN
      RAISE EXCEPTION 'This template is for companies in %.', v_pack_country USING ERRCODE = '22023';
    END IF;
  END IF;
  -- Leave types (all packs). Existing codes are left as they are.
  FOR t IN SELECT * FROM (VALUES
      ('annual', 'Annual leave', 'إجازة سنوية', 'paid', true, false, true, NULL::numeric, NULL::text, 10),
      ('sick', 'Sick leave', 'إجازة مرضية', 'partly_paid', true, true, true, NULL, NULL, 20),
      ('emergency', 'Emergency leave', 'إجازة طارئة', 'paid', true, false, true, NULL, NULL, 30),
      ('unpaid', 'Unpaid leave', 'إجازة بدون راتب', 'unpaid', false, false, true, NULL, NULL, 40),
      ('maternity', 'Maternity leave', 'إجازة أمومة', 'partly_paid', false, true, false, NULL, 'female', 50),
      ('parental', 'Parental leave', 'إجازة والدية', 'paid', false, false, false, NULL, NULL, 60),
      ('bereavement', 'Bereavement leave', 'إجازة حداد', 'paid', false, false, false, NULL, NULL, 70),
      ('marriage', 'Marriage leave', 'إجازة زواج', 'paid', false, false, false, NULL, NULL, 80),
      ('study', 'Study leave', 'إجازة دراسية', 'paid', true, true, false, NULL, NULL, 90),
      ('hajj', 'Hajj leave', 'إجازة حج', 'unpaid', false, false, false, NULL, NULL, 100),
      ('comp_off', 'Compensatory off', 'راحة تعويضية', 'paid', true, false, true, NULL, NULL, 110),
      ('special', 'Special leave', 'إجازة خاصة', 'paid', false, false, true, NULL, NULL, 120)
    ) AS v(code, name, name_ar, pay_kind, needs_balance, requires_document, allow_half_day, max_days, gender_only, sort_order) LOOP
    INSERT INTO public.leave_types (company_id, code, name, name_ar, pay_kind, needs_balance, requires_document, allow_half_day,
                                    max_days_per_request, gender_only, sort_order)
    VALUES (v_company, t.code, t.name, t.name_ar,
            -- phase181: paid Hajj leave in Saudi Arabia, Bahrain, Oman and Kuwait.
            CASE WHEN t.code = 'hajj' AND p_pack IN ('sa', 'bh', 'om', 'kw') THEN 'paid' ELSE t.pay_kind END,
            t.needs_balance, t.requires_document, t.allow_half_day,
            t.max_days, t.gender_only, t.sort_order)
    ON CONFLICT (company_id, code) DO NOTHING;
    IF FOUND THEN v_types := v_types + 1; END IF;
  END LOOP;

  IF p_pack = 'ae_mainland' THEN
    FOR t IN SELECT * FROM (VALUES
        ('annual', 'UAE mainland — annual leave', 'monthly', 30::numeric, '[{"from_month":0,"days":2},{"from_month":12,"days":2.5}]'::jsonb, 6, true, NULL::jsonb, NULL::numeric, NULL::numeric),
        ('sick', 'UAE mainland — sick leave', 'annual', 90, NULL, 0, false, '[{"days":15,"pay_pct":100},{"days":30,"pay_pct":50},{"days":45,"pay_pct":0}]'::jsonb, NULL, 0),
        ('maternity', 'UAE mainland — maternity leave', 'none', 60, NULL, 0, true, '[{"days":45,"pay_pct":100},{"days":15,"pay_pct":50}]'::jsonb, NULL, NULL),
        ('parental', 'UAE mainland — parental leave', 'none', 5, NULL, 0, true, NULL, NULL, NULL),
        ('bereavement', 'UAE mainland — bereavement leave', 'none', 5, NULL, 0, true, NULL, NULL, NULL),
        ('study', 'UAE mainland — study leave', 'annual', 10, NULL, 24, true, NULL, NULL, 0),
        ('unpaid', 'Unpaid leave (company rule)', 'none', 0, NULL, 0, true, '[{"days":9999,"pay_pct":0}]'::jsonb, NULL, NULL)
      ) AS v(code, name, accrual, ent, bands, min_months, probation_ok, pay, doc_after, carry) LOOP
      SELECT id INTO v_type FROM public.leave_types WHERE company_id = v_company AND code = t.code;
      IF v_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leave_policies WHERE company_id = v_company AND name = t.name) THEN
        INSERT INTO public.leave_policies (company_id, leave_type_id, name, country_code, accrual, entitlement_days, service_bands,
               min_service_months, probation_allowed, pay_bands, document_after_days, carry_forward_max, needs_verification, source_note, is_active)
        VALUES (v_company, v_type, t.name, 'AE', t.accrual, t.ent, t.bands, t.min_months, t.probation_ok, t.pay, t.doc_after,
                t.carry, true, v_src, false);
        v_pols := v_pols + 1;
      END IF;
    END LOOP;
    -- Per-event caps for the leave types limited by days per request.
    UPDATE public.leave_types SET max_days_per_request = CASE code WHEN 'maternity' THEN 60 WHEN 'parental' THEN 5 WHEN 'bereavement' THEN 5 END
     WHERE company_id = v_company AND code IN ('maternity', 'parental', 'bereavement') AND max_days_per_request IS NULL;
  END IF;

  -- ── phase181: Gulf country packs ────────────────────────────────────────
  -- Figures are the private-sector legal minimum (country audit 2026-12 §5,
  -- checked 2026-12-09). Monthly annual leave: days credited per completed
  -- month, by months of service (service_bands). Sick and maternity: pay_bands
  -- in the order the law pays them. 'none' policies are per event; the per
  -- request cap is set on the type below. "Once in service" (Hajj) is noted in
  -- the source: the engine does not count it, HR does.
  IF p_pack IN ('sa', 'bh', 'om', 'kw', 'qa') THEN
    v_src := CASE p_pack
      WHEN 'sa' THEN 'Saudi Labor Law (Royal Decree M/51) as amended in 2025. Annual 21 days, 30 after 5 years; sick 30 full, 60 at 75%, 30 unpaid; maternity 12 weeks; Hajj 10-15 days once, after 2 years. Template only: verify with your adviser before activating.'
      WHEN 'bh' THEN 'Bahrain Labour Law for the Private Sector (Law No. 36 of 2012). Annual 30 days (2.5 a month); sick 15 full, 20 half, 20 unpaid; maternity 60 days (15 more unpaid on request); Hajj 14 days once. Template only: verify with your adviser before activating.'
      WHEN 'om' THEN 'Oman Labour Law (Royal Decree 53/2023). Annual 30 days after 6 months, carry up to 30; sick up to 182 days in pay bands; maternity 98 days; paternity 7 days; Hajj 15 days once. Emergency leave was repealed in 2023. Template only: verify with your adviser before activating.'
      WHEN 'kw' THEN 'Kuwait Labour Law (Law No. 6 of 2010, as amended). Annual 30 days (first-year leave after 6 months since 2017; the law does not say calendar or working days); sick 15 full, 10 at 75%, 10 half, 10 quarter, 30 unpaid; maternity 70 days; Hajj 21 days once, after 2 years. Template only: verify with your adviser before activating.'
      ELSE 'Qatar Labour Law (Law No. 14 of 2004). Annual 3 weeks, 4 weeks after 5 years, after 1 year of service; sick after 3 months: 2 weeks full, 4 weeks half, 6 weeks unpaid; maternity 50 days after 1 year; Hajj unpaid up to 20 days once. Template only: verify with your adviser before activating.'
    END;
    FOR t IN SELECT * FROM (VALUES
        -- Saudi Arabia
        ('sa', 'annual', 'Saudi Arabia — annual leave', 'monthly', 21::numeric, '[{"from_month":0,"days":1.75},{"from_month":60,"days":2.5}]'::jsonb, 0, true, NULL::jsonb, NULL::numeric),
        ('sa', 'sick', 'Saudi Arabia — sick leave', 'annual', 120, NULL, 0, true, '[{"days":30,"pay_pct":100},{"days":60,"pay_pct":75},{"days":30,"pay_pct":0}]'::jsonb, 0),
        ('sa', 'maternity', 'Saudi Arabia — maternity leave', 'none', 84, NULL, 0, true, '[{"days":84,"pay_pct":100}]'::jsonb, NULL),
        ('sa', 'parental', 'Saudi Arabia — paternity leave', 'none', 3, NULL, 0, true, NULL, NULL),
        ('sa', 'bereavement', 'Saudi Arabia — bereavement leave', 'none', 5, NULL, 0, true, NULL, NULL),
        ('sa', 'marriage', 'Saudi Arabia — marriage leave', 'none', 5, NULL, 0, true, NULL, NULL),
        ('sa', 'hajj', 'Saudi Arabia — Hajj leave (once)', 'none', 15, NULL, 24, true, NULL, NULL),
        -- Bahrain
        ('bh', 'annual', 'Bahrain — annual leave', 'monthly', 30, '[{"from_month":0,"days":2.5}]'::jsonb, 0, true, NULL, NULL),
        ('bh', 'sick', 'Bahrain — sick leave', 'annual', 55, NULL, 0, true, '[{"days":15,"pay_pct":100},{"days":20,"pay_pct":50},{"days":20,"pay_pct":0}]'::jsonb, 0),
        ('bh', 'maternity', 'Bahrain — maternity leave', 'none', 60, NULL, 0, true, '[{"days":60,"pay_pct":100}]'::jsonb, NULL),
        ('bh', 'parental', 'Bahrain — paternity leave', 'none', 1, NULL, 0, true, NULL, NULL),
        ('bh', 'bereavement', 'Bahrain — bereavement leave', 'none', 3, NULL, 0, true, NULL, NULL),
        ('bh', 'marriage', 'Bahrain — marriage leave', 'none', 3, NULL, 0, true, NULL, NULL),
        ('bh', 'hajj', 'Bahrain — Hajj leave (once)', 'none', 14, NULL, 0, true, NULL, NULL),
        -- Oman
        ('om', 'annual', 'Oman — annual leave', 'monthly', 30, '[{"from_month":0,"days":2.5}]'::jsonb, 6, true, NULL, 30),
        ('om', 'sick', 'Oman — sick leave', 'annual', 182, NULL, 0, true, '[{"days":21,"pay_pct":100},{"days":14,"pay_pct":75},{"days":35,"pay_pct":50},{"days":112,"pay_pct":35}]'::jsonb, 0),
        ('om', 'maternity', 'Oman — maternity leave', 'none', 98, NULL, 0, true, '[{"days":98,"pay_pct":100}]'::jsonb, NULL),
        ('om', 'parental', 'Oman — paternity leave', 'none', 7, NULL, 0, true, NULL, NULL),
        ('om', 'bereavement', 'Oman — bereavement leave', 'none', 3, NULL, 0, true, NULL, NULL),
        ('om', 'marriage', 'Oman — marriage leave', 'none', 3, NULL, 0, true, NULL, NULL),
        ('om', 'hajj', 'Oman — Hajj leave (once)', 'none', 15, NULL, 0, true, NULL, NULL),
        -- Kuwait
        ('kw', 'annual', 'Kuwait — annual leave', 'monthly', 30, '[{"from_month":0,"days":2.5}]'::jsonb, 6, true, NULL, NULL),
        ('kw', 'sick', 'Kuwait — sick leave', 'annual', 75, NULL, 0, true, '[{"days":15,"pay_pct":100},{"days":10,"pay_pct":75},{"days":10,"pay_pct":50},{"days":10,"pay_pct":25},{"days":30,"pay_pct":0}]'::jsonb, 0),
        ('kw', 'maternity', 'Kuwait — maternity leave', 'none', 70, NULL, 0, true, '[{"days":70,"pay_pct":100}]'::jsonb, NULL),
        ('kw', 'bereavement', 'Kuwait — bereavement leave', 'none', 3, NULL, 0, true, NULL, NULL),
        ('kw', 'hajj', 'Kuwait — Hajj leave (once)', 'none', 21, NULL, 24, true, NULL, NULL),
        -- Qatar
        ('qa', 'annual', 'Qatar — annual leave', 'monthly', 21, '[{"from_month":0,"days":1.75},{"from_month":60,"days":2.333}]'::jsonb, 12, true, NULL, NULL),
        ('qa', 'sick', 'Qatar — sick leave', 'annual', 84, NULL, 3, true, '[{"days":14,"pay_pct":100},{"days":28,"pay_pct":50},{"days":42,"pay_pct":0}]'::jsonb, 0),
        ('qa', 'maternity', 'Qatar — maternity leave', 'none', 50, NULL, 12, true, '[{"days":50,"pay_pct":100}]'::jsonb, NULL),
        ('qa', 'hajj', 'Qatar — Hajj leave (once, unpaid)', 'none', 20, NULL, 0, true, NULL, NULL)
      ) AS v(pack, code, name, accrual, ent, bands, min_months, probation_ok, pay, carry) LOOP
      CONTINUE WHEN t.pack <> p_pack;
      SELECT id INTO v_type FROM public.leave_types WHERE company_id = v_company AND code = t.code;
      IF v_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leave_policies WHERE company_id = v_company AND name = t.name) THEN
        INSERT INTO public.leave_policies (company_id, leave_type_id, name, country_code, accrual, entitlement_days, service_bands,
               min_service_months, probation_allowed, pay_bands, carry_forward_max, needs_verification, source_note, is_active)
        VALUES (v_company, v_type, t.name, v_pack_country, t.accrual, t.ent, t.bands, t.min_months, t.probation_ok, t.pay,
                t.carry, true, v_src, false);
        v_pols := v_pols + 1;
      END IF;
    END LOOP;
    -- Unpaid leave, as in the UAE pack (company rule, deducted by payroll).
    SELECT id INTO v_type FROM public.leave_types WHERE company_id = v_company AND code = 'unpaid';
    IF v_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leave_policies WHERE company_id = v_company AND name = 'Unpaid leave (company rule)') THEN
      INSERT INTO public.leave_policies (company_id, leave_type_id, name, country_code, accrual, entitlement_days,
             min_service_months, probation_allowed, pay_bands, needs_verification, source_note, is_active)
      VALUES (v_company, v_type, 'Unpaid leave (company rule)', v_pack_country, 'none', 0, 0, true,
              '[{"days":9999,"pay_pct":0}]'::jsonb, true, v_src, false);
      v_pols := v_pols + 1;
    END IF;
    -- Per-event caps, only where the company has not set one.
    UPDATE public.leave_types lt SET max_days_per_request = c.cap
      FROM (SELECT * FROM (VALUES
              ('sa', 'maternity', 84::numeric), ('sa', 'parental', 3), ('sa', 'bereavement', 5), ('sa', 'marriage', 5), ('sa', 'hajj', 15),
              ('bh', 'maternity', 60), ('bh', 'parental', 1), ('bh', 'bereavement', 3), ('bh', 'marriage', 3), ('bh', 'hajj', 14),
              ('om', 'maternity', 98), ('om', 'parental', 7), ('om', 'bereavement', 3), ('om', 'marriage', 3), ('om', 'hajj', 15),
              ('kw', 'maternity', 70), ('kw', 'bereavement', 3), ('kw', 'hajj', 21),
              ('qa', 'maternity', 50), ('qa', 'hajj', 20)
            ) AS x(pack, code, cap) WHERE x.pack = p_pack) c
     WHERE lt.company_id = v_company AND lt.code = c.code AND lt.max_days_per_request IS NULL;
  END IF;
  RETURN jsonb_build_object('types_added', v_types, 'policies_added', v_pols);
END; $function$;
REVOKE ALL ON FUNCTION public.install_leave_template(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.install_leave_template(text) TO authenticated, service_role;

-- ── 2. Emergency leave: the company's own yearly days ─────────────────────
CREATE OR REPLACE FUNCTION public.set_emergency_leave(p_days numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company uuid := public._leave_guard();
  v_type uuid; v_pol uuid;
  v_name constant text := 'Emergency leave (company rule)';
BEGIN
  IF NOT public._hr_write() THEN RAISE EXCEPTION 'Only HR can change leave settings.' USING ERRCODE = '42501'; END IF;
  IF p_days IS NOT NULL AND (p_days < 0 OR p_days > 30) THEN
    RAISE EXCEPTION 'Emergency leave must be between 0 and 30 days a year.' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_pol FROM public.leave_policies WHERE company_id = v_company AND name = v_name;

  IF COALESCE(p_days, 0) = 0 THEN
    UPDATE public.leave_policies SET is_active = false WHERE id = v_pol;
    RETURN jsonb_build_object('enabled', false, 'days', 0);
  END IF;

  INSERT INTO public.leave_types (company_id, code, name, name_ar, pay_kind, needs_balance, requires_document, allow_half_day, sort_order)
  VALUES (v_company, 'emergency', 'Emergency leave', 'إجازة طارئة', 'paid', true, false, true, 30)
  ON CONFLICT (company_id, code) DO NOTHING;
  SELECT id INTO v_type FROM public.leave_types WHERE company_id = v_company AND code = 'emergency';
  UPDATE public.leave_types SET is_active = true WHERE id = v_type AND NOT is_active;

  IF v_pol IS NULL THEN
    INSERT INTO public.leave_policies (company_id, leave_type_id, name, country_code, accrual, entitlement_days,
           min_service_months, probation_allowed, carry_forward_max, needs_verification, source_note, is_active)
    VALUES (v_company, v_type, v_name, NULL, 'annual', p_days, 0, true, 0, false,
            'Company rule, not required by law in any of the seven countries. Its own paid balance each leave year; unused days lapse.', true)
    RETURNING id INTO v_pol;
  ELSE
    -- A change applies from the next leave year for days already credited this year.
    UPDATE public.leave_policies SET entitlement_days = p_days, leave_type_id = v_type, is_active = true WHERE id = v_pol;
  END IF;
  RETURN jsonb_build_object('enabled', true, 'days', p_days, 'policy_id', v_pol);
END; $function$;
REVOKE ALL ON FUNCTION public.set_emergency_leave(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_emergency_leave(numeric) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: packs = true, emergency_fn = true, anon_install = false, anon_emergency = false.
SELECT pg_get_functiondef('public.install_leave_template(text)'::regprocedure) LIKE '%''sa'', ''bh'', ''om'', ''kw'', ''qa''%' AS packs,
       pg_get_functiondef('public.install_leave_template(text)'::regprocedure) LIKE '%public._hr_write()%' AS hr_guard,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_emergency_leave') AS emergency_fn,
       has_function_privilege('anon', 'public.install_leave_template(text)', 'execute') AS anon_install,
       has_function_privilege('anon', 'public.set_emergency_leave(numeric)', 'execute') AS anon_emergency;
