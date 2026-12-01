-- ═══════════════════════════════════════════════════════════════════════════
-- phase171 — HR quality audit stage-1 fixes (PR-01, LS-01, LS-02, LOAN-01).
-- ═══════════════════════════════════════════════════════════════════════════
-- No new accounting rule. Every posting below already exists (Doc 3 P1–P5);
-- the leave-salary void uses the standard reverse_journal_entry at the
-- voucher date.
--
-- PR-01  A voided payroll month could never be run again: the unique rule
--        (company_id, period_year, period_month) counted void runs. It now
--        counts only live runs (draft / confirmed / paid). A second live run
--        for the same month is still refused.
-- LS-01  Leave salary could pay more days than the leave balance (balance went
--        to −30). For employees covered by an annual leave policy, paying is
--        refused when the days not already approved as leave in the same dates
--        exceed the available balance (balance − pending requests, the same
--        figure the screen shows). Employees without a policy are unchanged.
-- LS-02  A paid leave salary could not be reversed. New void_leave_salary(id,
--        reason): reverses its journal at the voucher date and marks it void;
--        the existing ledger trigger gives the days back.
-- LOAN-01 Final settlement ignored an outstanding loan. settle_gratuity now
--        refuses while the employee still owes on loans or advances, unless
--        the caller confirms it (p_loan_ack = true). Warning only: nothing is
--        recovered or written off — that needs a Document 3 rule (decision L1).
--        The settlement audit row records the amount still owed.
--
-- settle_gratuity gains a 6th parameter (default false), so the old 5-argument
-- function is dropped and recreated with the same owner, security and grants.
-- An older app calling it without the new argument still works, except that
-- an employee with a loan is refused with a clear message.
--
-- SAFE TO RE-RUN.
-- UNDO (forward only): recreate the unique constraint after checking no month
-- has a void and a live run; redeploy the prior bodies of tg_leave_salary_ledger
-- and settle_gratuity (5 arguments) from the phase168 dry-run copies; drop
-- void_leave_salary. Voided leave salaries keep their reversal entries.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '5s';
-- ALTER ... OWNER needs the new owner to hold CREATE on the schema. Granted
-- only for this transaction and taken back before COMMIT (phase119 pattern).
GRANT CREATE ON SCHEMA public TO ledger_writer;

-- ── PR-01 ────────────────────────────────────────────────────────────────
ALTER TABLE public.payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_company_id_period_year_period_month_key;
CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_live_period_key
  ON public.payroll_runs (company_id, period_year, period_month) WHERE status <> 'void';

-- ── LS-01 (inside the ledger trigger, so the pay transaction rolls back) ──
CREATE OR REPLACE FUNCTION public.tg_leave_salary_ledger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_type uuid; v_days numeric; v_cov numeric := 0; v_avail numeric; v_pending numeric;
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
      -- phase171 (LS-01): never encash more than the available balance.
      PERFORM public._leave_accrue(NEW.employee_id, v_type, LEAST(NEW.date, CURRENT_DATE));
      v_avail := public._leave_available(NEW.employee_id, v_type, NEW.date);
      SELECT COALESCE(sum(days), 0) INTO v_pending FROM public.leave_requests
       WHERE employee_id = NEW.employee_id AND leave_type_id = v_type AND status IN ('pending', 'returned');
      v_avail := v_avail - v_pending;
      IF v_days > v_avail + 0.0005 THEN
        RAISE EXCEPTION 'Leave salary for % days is more than the % days of annual leave available.',
          trim(to_char(v_days, 'FM999990.0')), trim(to_char(GREATEST(v_avail, 0), 'FM999990.0'))
          USING ERRCODE = 'P0001';
      END IF;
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
END; $function$;

-- ── LS-02 ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.void_leave_salary(p_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_company uuid; r public.leave_salary_payments%ROWTYPE; v_rev jsonb;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']);
  v_company := public.current_user_company_id();
  IF auth.uid() IS NULL OR v_company IS NULL THEN RAISE EXCEPTION 'Not signed in to a company.' USING ERRCODE = '42501'; END IF;
  IF NULLIF(btrim(p_reason), '') IS NULL THEN RAISE EXCEPTION 'Please give a reason.'; END IF;
  SELECT * INTO r FROM public.leave_salary_payments WHERE id = p_id AND company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Leave salary record not found.' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'paid' OR r.journal_entry_id IS NULL THEN RAISE EXCEPTION 'Only a paid leave salary can be voided.'; END IF;
  -- Reversal at the voucher date; reverse_journal_entry enforces the period lock.
  v_rev := public.reverse_journal_entry(r.journal_entry_id, 'Leave salary voided: ' || btrim(p_reason));
  UPDATE public.leave_salary_payments
     SET status = 'void', notes = concat_ws(' · ', NULLIF(notes, ''), 'void: ' || btrim(p_reason)), updated_at = now()
   WHERE id = r.id;
  RETURN jsonb_build_object('id', r.id, 'reversal', v_rev);
END; $function$;
ALTER FUNCTION public.void_leave_salary(uuid, text) OWNER TO ledger_writer;
REVOKE ALL ON FUNCTION public.void_leave_salary(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_leave_salary(uuid, text) TO authenticated, service_role;

-- ── LOAN-01 ──────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.settle_gratuity(uuid, numeric, uuid, date, boolean);
CREATE OR REPLACE FUNCTION public.settle_gratuity(p_employee_id uuid, p_amount numeric, p_bank_account_id uuid, p_date date DEFAULT NULL::date, p_deactivate boolean DEFAULT true, p_loan_ack boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id    UUID := auth.uid();
  v_company_id UUID;
  v_emp        public.employees%ROWTYPE;
  v_date       DATE := COALESCE(p_date, CURRENT_DATE);
  v_grat_id    UUID;  v_bank_coa UUID;  v_bank_code TEXT;
  v_seq        BIGINT; v_entry TEXT; v_je_id UUID; v_label TEXT;
  v_owed       NUMERIC := 0;
BEGIN
  PERFORM public._require_post(ARRAY['payroll.write']); -- phase158
  SELECT company_id INTO v_company_id FROM public.profiles WHERE id = v_user_id;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'settle_gratuity: no company for user'; END IF;
  IF p_amount <= 0 THEN RAISE EXCEPTION 'Settlement amount must be positive'; END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND company_id = v_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found'; END IF;

  -- phase171 (LOAN-01): an outstanding loan must be acknowledged, never silently left behind.
  v_owed := public.employee_loan_balance(p_employee_id);
  IF v_owed > 0 AND NOT COALESCE(p_loan_ack, false) THEN
    RAISE EXCEPTION 'This employee still owes % on loans or advances. Confirm that you have dealt with it before settling.',
      trim(to_char(v_owed, 'FM999999999990.00')) USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_grat_id FROM public.chart_of_accounts WHERE company_id = v_company_id AND code = '2360';
  IF v_grat_id IS NULL THEN RAISE EXCEPTION 'Account 2360 Gratuity Accrual missing'; END IF;
  SELECT ba.coa_account_id, a.code INTO v_bank_coa, v_bank_code
  FROM public.bank_accounts ba JOIN public.chart_of_accounts a ON a.id = ba.coa_account_id
  WHERE ba.id = p_bank_account_id AND ba.company_id = v_company_id;
  IF v_bank_coa IS NULL THEN RAISE EXCEPTION 'Bank account not found'; END IF;

  INSERT INTO public.document_sequences (company_id, prefix, current_value, format, pad_zeros, reset_yearly)
  VALUES (v_company_id, 'JE', 1001, 'JE-{NUMBER}', 0, false)
  ON CONFLICT (company_id, prefix) DO UPDATE
    SET current_value = public.document_sequences.current_value + 1, updated_at = NOW()
  RETURNING current_value INTO v_seq;
  v_entry := 'JE-' || v_seq::TEXT;
  v_label := 'Gratuity settlement — ' || v_emp.name;

  INSERT INTO public.journal_entries (
    company_id, entry_number, date, description, source_type, source_id,
    total_debit, total_credit, created_by
  ) VALUES (
    v_company_id, v_entry, v_date, v_label, 'gratuity_settlement', p_employee_id,
    p_amount, p_amount, v_user_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO public.general_ledger
    (company_id, journal_entry_id, account_id, account_code, date, debit, credit, description, related_doc_type, related_doc_id)
  VALUES
    (v_company_id, v_je_id, v_grat_id, '2360', v_date, p_amount, 0, v_label, 'gratuity_settlement', p_employee_id),
    (v_company_id, v_je_id, v_bank_coa, v_bank_code, v_date, 0, p_amount, v_label, 'gratuity_settlement', p_employee_id);

  IF p_deactivate THEN
    UPDATE public.employees SET is_active = false, updated_at = NOW() WHERE id = p_employee_id;
  END IF;

  BEGIN
    INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
    VALUES (v_company_id, v_user_id, 'gratuity_settlement', 'employee', p_employee_id,
      jsonb_build_object('name', v_emp.name, 'amount', p_amount, 'je', v_entry, 'deactivated', p_deactivate,
                         'loan_outstanding', v_owed));
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('je_id', v_je_id, 'entry_number', v_entry, 'amount', p_amount, 'loan_outstanding', v_owed);
END;
$function$;
ALTER FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean) OWNER TO ledger_writer;
REVOKE ALL ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean) TO authenticated, service_role;

REVOKE CREATE ON SCHEMA public FROM ledger_writer;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check: old_rule = 0, live_rule = 1, void_fn_owner = ledger_writer, settle_args = 6,
--        settle_owner = ledger_writer, anon_void = false, anon_settle = false, ls_guard = true,
--        lw_can_create = false.
SELECT (SELECT count(*) FROM pg_constraint WHERE conname = 'payroll_runs_company_id_period_year_period_month_key') AS old_rule,
       (SELECT count(*) FROM pg_indexes WHERE indexname = 'payroll_runs_live_period_key') AS live_rule,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'void_leave_salary') AS void_fn_owner,
       (SELECT pronargs FROM pg_proc WHERE proname = 'settle_gratuity') AS settle_args,
       (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'settle_gratuity') AS settle_owner,
       has_function_privilege('anon', 'public.void_leave_salary(uuid, text)', 'execute') AS anon_void,
       has_function_privilege('anon', 'public.settle_gratuity(uuid, numeric, uuid, date, boolean, boolean)', 'execute') AS anon_settle,
       (SELECT prosrc ~ 'LS-01' FROM pg_proc WHERE proname = 'tg_leave_salary_ledger') AS ls_guard,
       has_schema_privilege('ledger_writer', 'public', 'create') AS lw_can_create;   -- must be false
