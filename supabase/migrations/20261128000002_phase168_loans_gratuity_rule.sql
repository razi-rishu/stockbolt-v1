-- ═══════════════════════════════════════════════════════════════════════════
-- phase168 — Payroll upgrade part 2 (HRMS H3.5, H3.6, H3.8).
-- ═══════════════════════════════════════════════════════════════════════════
-- Decisions accepted 2026-11-28 (docs/hrms-audit/04_H3_PAYROLL_DESIGN.md):
--  P4  Loans and salary advances get a posting rule — Document 3 P5:
--        give a loan:   Dr 1450 Employee Advances / Cr Bank or Cash
--        recover it:    unchanged, Doc 3 P1 (Cr 1450 inside the payroll entry)
--      New source_type 'employee_loan' (constraint widened from the live list,
--      AGENTS §4.3 updated). give_employee_loan / void_employee_loan run as
--      ledger_writer like every posting function and check payroll.write.
--      The balance is DERIVED: loans given − recoveries in confirmed payroll.
--      The stored employee_loans.balance column is no longer used.
--      build_payroll_run proposes each month's instalment (HR can still type).
--  P5  Gratuity accrual follows the company rule (hr_settings.gratuity_rule;
--      NULL = UAE for AE companies, none for others). UAE: the formula used
--      until now, unchanged. India: 15/26 of basic per year of service
--      accrued monthly (Payment of Gratuity Act — verify before relying on
--      it). None: no accrual. Only NEW confirmations are affected; posted
--      runs and the 2360 balance are never touched.
--  H3.8 A leave salary payment for days NOT covered by approved leave is an
--      encashment: it reduces the annual leave balance (leave ledger). Paid
--      days already approved as leave are not deducted twice. Voiding the
--      payment gives the days back.
-- confirm_payroll_run, tg_payroll_period_lock and build_payroll_run are
-- patched from their CURRENT bodies (read from this database), not from old
-- migration files. SAFE TO RE-RUN.
-- UNDO: see the end of the file.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. Source type and period lock ─────────────────────────────────────────
DO $st$
DECLARE v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def FROM pg_constraint
   WHERE conrelid = 'public.journal_entries'::regclass AND conname = 'journal_entries_source_type_check';
  IF v_def IS NULL THEN RAISE EXCEPTION 'phase168: source_type constraint not found'; END IF;
  IF v_def !~ '''employee_loan''' THEN
    ALTER TABLE public.journal_entries DROP CONSTRAINT journal_entries_source_type_check;
    EXECUTE 'ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check '
         || regexp_replace(v_def, '\]\)\)\)\s*$', ', ''employee_loan''::text])))');
  END IF;
END
$st$;

DO $pl$
DECLARE v_def text := pg_get_functiondef('public.tg_payroll_period_lock()'::regprocedure); v_new text;
BEGIN
  IF v_def ~ 'employee_loan' THEN RETURN; END IF;
  v_new := regexp_replace(v_def, $$\('payroll_run', 'gratuity_settlement', 'leave_salary'\)$$,
                                 $$('payroll_run', 'gratuity_settlement', 'leave_salary', 'employee_loan')$$);
  IF v_new = v_def THEN RAISE EXCEPTION 'phase168: payroll period lock list not found'; END IF;
  EXECUTE v_new;
END
$pl$;

-- ── 2. Loans ───────────────────────────────────────────────────────────────
DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_loans_status_check' AND pg_get_constraintdef(oid) LIKE '%void%') THEN
    ALTER TABLE public.employee_loans DROP CONSTRAINT IF EXISTS employee_loans_status_check;
    ALTER TABLE public.employee_loans ADD CONSTRAINT employee_loans_status_check
      CHECK (status IN ('active', 'settled', 'written_off', 'void'));
  END IF;
END
$c$;
ALTER TABLE public.employee_loans
  ADD COLUMN IF NOT EXISTS kind            text NOT NULL DEFAULT 'loan',
  ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE RESTRICT;
DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_loans_kind_check') THEN
    ALTER TABLE public.employee_loans ADD CONSTRAINT employee_loans_kind_check CHECK (kind IN ('loan', 'advance'));
  END IF;
END
$c$;
CREATE INDEX IF NOT EXISTS employee_loans_employee_idx ON public.employee_loans (employee_id);
COMMENT ON COLUMN public.employee_loans.balance IS 'Not maintained since phase168: the amount given. The balance owed is employee_loan_balance(employee).';

-- A posted loan changes only through its functions.
CREATE OR REPLACE FUNCTION public.tg_employee_loan_lock()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $fn$
BEGIN
  IF current_user IN ('ledger_writer', 'postgres', 'supabase_admin') THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.journal_entry_id IS NOT NULL THEN RAISE EXCEPTION 'A posted loan cannot be deleted. Void it instead.' USING ERRCODE = 'P0001'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.journal_entry_id IS NOT NULL THEN
    RAISE EXCEPTION 'Use Give loan to post a loan.' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.journal_entry_id IS NOT NULL
     AND (NEW.amount, NEW.date, NEW.employee_id, NEW.journal_entry_id, NEW.status, NEW.bank_account_id)
         IS DISTINCT FROM (OLD.amount, OLD.date, OLD.employee_id, OLD.journal_entry_id, OLD.status, OLD.bank_account_id) THEN
    RAISE EXCEPTION 'A posted loan can only change its instalment or notes.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END; $fn$;
DROP TRIGGER IF EXISTS employee_loans_lock ON public.employee_loans;
CREATE TRIGGER employee_loans_lock BEFORE INSERT OR UPDATE OR DELETE ON public.employee_loans
  FOR EACH ROW EXECUTE FUNCTION public.tg_employee_loan_lock();

-- Outstanding = loans given (not void / written off) − recoveries in confirmed payroll.
CREATE OR REPLACE FUNCTION public.employee_loan_balance(p_employee uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid := public._leave_guard(); v numeric;
BEGIN
  IF NOT public.has_perm('payroll.read') THEN RAISE EXCEPTION 'Only payroll users can see loans.' USING ERRCODE = '42501'; END IF;
  SELECT COALESCE((SELECT sum(amount) FROM public.employee_loans
                    WHERE employee_id = p_employee AND company_id = v_company AND status IN ('active', 'settled')), 0)
       - COALESCE((SELECT sum(i.loan_repayment) FROM public.payroll_run_items i JOIN public.payroll_runs r ON r.id = i.run_id
                    WHERE i.employee_id = p_employee AND r.company_id = v_company AND r.status IN ('confirmed', 'paid')), 0)
    INTO v;
  RETURN GREATEST(v, 0);
END; $fn$;

-- Instalment the builder proposes for a month (internal, no user check).
CREATE OR REPLACE FUNCTION public._loan_due(p_employee uuid, p_period_end date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT GREATEST(0, LEAST(
    COALESCE((SELECT sum(monthly_installment) FROM public.employee_loans
               WHERE employee_id = p_employee AND status = 'active' AND date <= p_period_end), 0),
    COALESCE((SELECT sum(amount) FROM public.employee_loans
               WHERE employee_id = p_employee AND status IN ('active', 'settled')), 0)
    - COALESCE((SELECT sum(i.loan_repayment) FROM public.payroll_run_items i JOIN public.payroll_runs r ON r.id = i.run_id
                 WHERE i.employee_id = p_employee AND r.status IN ('confirmed', 'paid')), 0)));
$fn$;

-- Doc 3 P5: give a loan or salary advance. Dr 1450 / Cr bank or cash.
CREATE OR REPLACE FUNCTION public.give_employee_loan(p_employee uuid, p_amount numeric, p_installment numeric,
  p_date date, p_bank_account_id uuid, p_kind text DEFAULT 'loan', p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_user uuid := auth.uid(); v_company uuid; v_emp text; v_adv uuid; v_bank uuid; v_bank_code text;
  v_seq bigint; v_entry text; v_je uuid; v_label text; v_id uuid;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']);
  v_company := public.current_user_company_id();
  IF v_user IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF p_kind NOT IN ('loan', 'advance') THEN RAISE EXCEPTION 'Choose loan or advance.'; END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN RAISE EXCEPTION 'Amount must be positive.'; END IF;
  IF COALESCE(p_installment, -1) < 0 OR p_installment > p_amount THEN RAISE EXCEPTION 'The monthly instalment must be between 0 and the amount.'; END IF;
  SELECT name INTO v_emp FROM public.employees WHERE id = p_employee AND company_id = v_company AND is_active;
  IF v_emp IS NULL THEN RAISE EXCEPTION 'Active employee not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT id INTO v_adv FROM public.chart_of_accounts WHERE company_id = v_company AND code = '1450';
  IF v_adv IS NULL THEN RAISE EXCEPTION 'Account 1450 Employee Advances missing'; END IF;
  SELECT ba.coa_account_id, a.code INTO v_bank, v_bank_code
    FROM public.bank_accounts ba JOIN public.chart_of_accounts a ON a.id = ba.coa_account_id
   WHERE ba.id = p_bank_account_id AND ba.company_id = v_company;
  IF v_bank IS NULL THEN RAISE EXCEPTION 'Bank or cash account not found'; END IF;

  INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES (v_company, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::text;
  v_label := CASE p_kind WHEN 'advance' THEN 'Salary advance — ' ELSE 'Employee loan — ' END || v_emp;

  -- balance (legacy, NOT NULL) holds the amount given and is never updated; the
  -- balance owed is employee_loan_balance() (AGENTS Rule 1).
  INSERT INTO public.employee_loans (company_id, employee_id, date, amount, balance, monthly_installment, status, kind, bank_account_id, notes)
  VALUES (v_company, p_employee, COALESCE(p_date, CURRENT_DATE), p_amount, p_amount, p_installment, 'active', p_kind, p_bank_account_id, NULLIF(btrim(p_note), ''))
  RETURNING id INTO v_id;
  INSERT INTO public.journal_entries (company_id, entry_number, date, description, source_type, source_id, total_debit, total_credit, created_by)
  VALUES (v_company, v_entry, COALESCE(p_date, CURRENT_DATE), v_label, 'employee_loan', v_id, p_amount, p_amount, v_user)
  RETURNING id INTO v_je;
  INSERT INTO public.general_ledger (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES (v_company, v_je, v_adv, '1450', COALESCE(p_date, CURRENT_DATE), p_amount, 0, v_label, 'employee_loan', v_id),
         (v_company, v_je, v_bank, v_bank_code, COALESCE(p_date, CURRENT_DATE), 0, p_amount, v_label, 'employee_loan', v_id);
  UPDATE public.employee_loans SET journal_entry_id = v_je WHERE id = v_id;
  RETURN jsonb_build_object('loan_id', v_id, 'je_id', v_je, 'entry_number', v_entry);
END; $fn$;

-- Void a loan nothing has been recovered on since it was given (posted reversal).
CREATE OR REPLACE FUNCTION public.void_employee_loan(p_loan uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_company uuid; l public.employee_loans%ROWTYPE; v_rev jsonb;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']);
  v_company := public.current_user_company_id();
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NULLIF(btrim(p_reason), '') IS NULL THEN RAISE EXCEPTION 'Please give a reason.'; END IF;
  SELECT * INTO l FROM public.employee_loans WHERE id = p_loan AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found.' USING ERRCODE = 'P0002'; END IF;
  IF l.status <> 'active' OR l.journal_entry_id IS NULL THEN RAISE EXCEPTION 'Only an active posted loan can be voided.'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_run_items i JOIN public.payroll_runs r ON r.id = i.run_id
              WHERE i.employee_id = l.employee_id AND i.loan_repayment > 0 AND r.status IN ('confirmed', 'paid')
                AND r.date >= l.date) THEN
    RAISE EXCEPTION 'Recoveries have already been taken in payroll after this loan. It cannot be voided.';
  END IF;
  v_rev := public.reverse_journal_entry(l.journal_entry_id, 'Loan voided: ' || btrim(p_reason));
  UPDATE public.employee_loans SET status = 'void', notes = concat_ws(' · ', notes, 'void: ' || btrim(p_reason)), updated_at = now() WHERE id = l.id;
  RETURN jsonb_build_object('loan_id', l.id, 'reversal', v_rev);
END; $fn$;

-- Owned by ledger_writer like every posting function (phase119).
GRANT CREATE ON SCHEMA public TO ledger_writer;
ALTER FUNCTION public.give_employee_loan(uuid, numeric, numeric, date, uuid, text, text) OWNER TO ledger_writer;
ALTER FUNCTION public.void_employee_loan(uuid, text) OWNER TO ledger_writer;
REVOKE CREATE ON SCHEMA public FROM ledger_writer;

-- ── 3. Builder proposes the loan instalment ────────────────────────────────
DO $bp$
DECLARE v_def text := pg_get_functiondef('public.build_payroll_run(uuid)'::regprocedure); v_new text;
BEGIN
  IF v_def ~ '_loan_due' THEN RETURN; END IF;
  v_new := replace(v_def, $$COALESCE((v_keep->e.id::text->>'loan')::numeric, 0)$$,
                          $$COALESCE((v_keep->e.id::text->>'loan')::numeric, public._loan_due(e.id, pe))$$);
  IF v_new = v_def THEN RAISE EXCEPTION 'phase168: loan line not found in build_payroll_run'; END IF;
  EXECUTE v_new;
END
$bp$;

-- ── 4. Gratuity accrual by company rule (confirm_payroll_run) ──────────────
DO $gr$
DECLARE v_def text := pg_get_functiondef('public.confirm_payroll_run(uuid)'::regprocedure); v_new text; v_n int;
BEGIN
  IF v_def ~ 'phase168' THEN RETURN; END IF;
  -- a) declare the rule variable
  v_new := regexp_replace(v_def, '(v_grat\s+NUMERIC\(15,2\) := 0;)', E'\\1\n  v_grat_rule  TEXT;   -- phase168', '');
  -- b) wrap the existing UAE accrual (unchanged) and add India / none
  v_new := regexp_replace(v_new,
    '(  -- P2: one month of EOSB per employee with a joining date\..*?WHERE i\.run_id = p_run_id;)',
    E'  -- phase168 (decision P5): accrual by the company gratuity rule. NULL = UAE for AE, none otherwise.\n'
    || E'  v_grat_rule := COALESCE((SELECT gratuity_rule FROM public.hr_settings WHERE company_id = v_company_id),\n'
    || E'                          CASE (SELECT country_code FROM public.companies WHERE id = v_company_id) WHEN ''AE'' THEN ''uae'' ELSE ''none'' END);\n'
    || E'  IF v_grat_rule = ''uae'' THEN\n'
    || E'\\1\n'
    || E'  ELSIF v_grat_rule = ''india'' THEN\n'
    || E'    -- Payment of Gratuity Act: 15/26 of monthly wages per year of service, accrued monthly (verify before use).\n'
    || E'    SELECT COALESCE(SUM(ROUND(i.basic_salary * 15.0 / 26.0 / 12.0, 2)), 0) INTO v_grat\n'
    || E'      FROM public.payroll_run_items i JOIN public.employees e ON e.id = i.employee_id\n'
    || E'     WHERE i.run_id = p_run_id AND e.joining_date IS NOT NULL AND i.basic_salary > 0;\n'
    || E'  ELSE\n'
    || E'    v_grat := 0;\n'
    || E'  END IF;', '');
  SELECT count(*) INTO v_n FROM regexp_matches(v_new, 'phase168', 'g');
  IF v_n < 2 THEN RAISE EXCEPTION 'phase168: gratuity block or declaration not found in confirm_payroll_run'; END IF;
  EXECUTE v_new;   -- same name, owner (ledger_writer), grants and settings
END
$gr$;

-- ── 5. Leave salary ↔ leave ledger (H3.8) ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.tg_leave_salary_ledger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_type uuid; v_days numeric; v_cov numeric := 0;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  SELECT lt.id INTO v_type FROM public.leave_types lt WHERE lt.company_id = NEW.company_id AND lt.code = 'annual' AND lt.needs_balance;
  IF v_type IS NULL OR (public._leave_policy(NEW.employee_id, v_type)).id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status = 'paid' THEN
    -- Days already approved as leave in the same dates are pay for taken leave, not encashment.
    IF NEW.leave_from IS NOT NULL AND NEW.leave_to IS NOT NULL THEN
      SELECT COALESCE(sum(q.days), 0) INTO v_cov FROM public.leave_requests q
       WHERE q.employee_id = NEW.employee_id AND q.leave_type_id = v_type AND q.status = 'approved'
         AND q.date_from <= NEW.leave_to AND q.date_to >= NEW.leave_from;
    END IF;
    v_days := GREATEST(COALESCE(NEW.days, 0) - v_cov, 0);
    IF v_days > 0 THEN
      INSERT INTO public.leave_ledger (company_id, employee_id, leave_type_id, entry_date, kind, days, period, note, by_user)
      VALUES (NEW.company_id, NEW.employee_id, v_type, NEW.date, 'encashment', -v_days, 'LS-' || NEW.id, 'leave salary paid', auth.uid())
      ON CONFLICT (employee_id, leave_type_id, kind, period) WHERE period IS NOT NULL DO NOTHING;
    END IF;
  ELSIF NEW.status = 'void' AND OLD.status = 'paid' THEN
    SELECT -days INTO v_days FROM public.leave_ledger
     WHERE employee_id = NEW.employee_id AND leave_type_id = v_type AND kind = 'encashment' AND period = 'LS-' || NEW.id;
    IF v_days > 0 THEN
      INSERT INTO public.leave_ledger (company_id, employee_id, leave_type_id, entry_date, kind, days, period, note, by_user)
      VALUES (NEW.company_id, NEW.employee_id, v_type, NEW.date, 'adjustment', v_days, 'LSV-' || NEW.id, 'leave salary voided', auth.uid())
      ON CONFLICT (employee_id, leave_type_id, kind, period) WHERE period IS NOT NULL DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END; $fn$;
REVOKE ALL ON FUNCTION public.tg_leave_salary_ledger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS leave_salary_payments_ledger ON public.leave_salary_payments;
CREATE TRIGGER leave_salary_payments_ledger AFTER UPDATE OF status ON public.leave_salary_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_leave_salary_ledger();

-- ── Grants ─────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public._loan_due(uuid, date) FROM PUBLIC, anon, authenticated;
DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['employee_loan_balance(uuid)', 'give_employee_loan(uuid, numeric, numeric, date, uuid, text, text)',
                           'void_employee_loan(uuid, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END
$g$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: loan_type = true, lock_has_loan = true, gratuity_rule_in_confirm = true, builder_loan = true, owners = 2.
SELECT pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'journal_entries_source_type_check')) ~ 'employee_loan' AS loan_type,
       pg_get_functiondef('public.tg_payroll_period_lock()'::regprocedure) ~ 'employee_loan' AS lock_has_loan,
       pg_get_functiondef('public.confirm_payroll_run(uuid)'::regprocedure) ~ 'v_grat_rule' AS gratuity_rule_in_confirm,
       pg_get_functiondef('public.build_payroll_run(uuid)'::regprocedure) ~ '_loan_due' AS builder_loan,
       (SELECT count(*) FROM pg_proc WHERE proname IN ('give_employee_loan', 'void_employee_loan') AND pg_get_userbyid(proowner) = 'ledger_writer') AS owners;

-- UNDO (only if needed):
--   DROP TRIGGER leave_salary_payments_ledger ON leave_salary_payments; DROP FUNCTION tg_leave_salary_ledger();
--   confirm_payroll_run / build_payroll_run / tg_payroll_period_lock: CREATE OR REPLACE from pg_get_functiondef
--     with the blocks marked phase168 removed (UAE path is the original text).
--   DROP FUNCTION give_employee_loan(...), void_employee_loan(...), employee_loan_balance(uuid), _loan_due(uuid, date);
--   DROP TRIGGER employee_loans_lock ON employee_loans; the widened CHECK lists may stay.
