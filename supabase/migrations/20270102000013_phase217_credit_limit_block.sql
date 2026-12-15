-- ============================================================================
-- phase217 — credit limit: warn (as today) or block (audit SAL-03, plan 6.5)
-- ============================================================================
--
-- WHY
--   A customer's credit limit only ever coloured a banner in the invoice
--   screen. An approval, the edit function or a second user saw nothing.
--
-- WHAT
--   companies.credit_limit_mode: 'warn' (default — nothing changes) or 'block'.
--   With 'block', confirming an invoice, or raising / re-addressing a confirmed
--   one, is refused when what the customer owes plus this invoice passes the
--   limit. Company admins may go over it; that is written to the audit log.
--   Never applied to: a limit of 0 (= no limit), opening balances, POS sales
--   (paid on the spot), or an edit that lowers the total.
--   While blocking is on, only an admin may raise or clear a customer's limit
--   or switch blocking off; otherwise anyone could step around it.
--
--   What the customer owes = their balance on 1200 less their unused advances
--   on 2400, straight from the ledger (Rule 1), in base currency.
--   customer_credit_status() gives the screen the same figures.
--
-- SAFE TO RE-RUN.
--
-- ROLLBACK
--   DROP TRIGGER IF EXISTS credit_limit_guard ON public.invoices;
--   DROP TRIGGER IF EXISTS credit_limit_settings_guard ON public.contacts;
--   DROP TRIGGER IF EXISTS credit_limit_settings_guard ON public.companies;
--   DROP FUNCTION IF EXISTS public.tg_credit_limit_guard();
--   DROP FUNCTION IF EXISTS public.tg_credit_limit_settings_guard();
--   DROP FUNCTION IF EXISTS public.customer_credit_status(uuid, uuid);
--   DROP FUNCTION IF EXISTS public._customer_owes(uuid, uuid, uuid);
--   DROP FUNCTION IF EXISTS public.is_company_admin_caller();
--   ALTER TABLE public.companies DROP COLUMN IF EXISTS credit_limit_mode;
--   DELETE FROM public.applied_migrations WHERE version = '20270102000013';
-- ============================================================================

BEGIN;

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS credit_limit_mode text NOT NULL DEFAULT 'warn';
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_credit_limit_mode_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_credit_limit_mode_check
  CHECK (credit_limit_mode IN ('warn', 'block'));

-- Internal: what a customer owes, leaving one invoice's own posting out.
CREATE OR REPLACE FUNCTION public._customer_owes(p_company uuid, p_contact uuid, p_except_invoice uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(SUM(g.debit - g.credit), 0)
    FROM public.general_ledger g
    JOIN public.chart_of_accounts a ON a.id = g.account_id
   WHERE g.company_id = p_company
     AND g.contact_id = p_contact
     AND a.code IN ('1200', '2400')
     AND NOT (p_except_invoice IS NOT NULL
              AND g.related_doc_type = 'invoice' AND g.related_doc_id = p_except_invoice);
$$;
REVOKE ALL ON FUNCTION public._customer_owes(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- For the invoice and quote screens.
CREATE OR REPLACE FUNCTION public.customer_credit_status(p_contact_id uuid, p_except_invoice_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_company uuid := public.current_user_company_id();
  v_limit   numeric;
BEGIN
  IF auth.uid() IS NULL OR v_company IS NULL OR NOT public.has_perm('sales.read') THEN
    RAISE EXCEPTION 'customer_credit_status: not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(credit_limit, 0) INTO v_limit
    FROM public.contacts WHERE id = p_contact_id AND company_id = v_company;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'mode',         (SELECT credit_limit_mode FROM public.companies WHERE id = v_company),
    'credit_limit', v_limit,
    'owed',         public._customer_owes(v_company, p_contact_id, p_except_invoice_id),
    'can_override', public.is_company_admin_caller());
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_credit_limit_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_mode   text;
  v_name   text;
  v_limit  numeric;
  v_owed   numeric;
  v_after  numeric;
BEGIN
  -- Confirming, or a confirmed invoice that grows or moves to another customer.
  IF NEW.status <> 'confirmed'
     OR (OLD.status = 'confirmed' AND NEW.contact_id = OLD.contact_id
         AND NEW.total_amount * NEW.exchange_rate <= OLD.total_amount * OLD.exchange_rate)
     OR NEW.is_opening OR NEW.pos_session_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT credit_limit_mode INTO v_mode FROM public.companies WHERE id = NEW.company_id;
  IF v_mode IS DISTINCT FROM 'block' THEN RETURN NEW; END IF;

  -- The lock makes two invoices confirmed at the same moment wait for each other.
  SELECT name, COALESCE(credit_limit, 0) INTO v_name, v_limit
    FROM public.contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id FOR UPDATE;
  IF COALESCE(v_limit, 0) <= 0 THEN RETURN NEW; END IF;

  v_owed  := public._customer_owes(NEW.company_id, NEW.contact_id, NEW.id);
  v_after := v_owed + NEW.total_amount * NEW.exchange_rate;
  IF v_after <= v_limit + 0.005 THEN RETURN NEW; END IF;

  IF NOT public.is_company_admin_caller() THEN
    RAISE EXCEPTION 'credit_limit: % owes % and the credit limit is %. This invoice would bring it to %. Ask an administrator to confirm it, or collect a payment first.',
      v_name, trim_scale(v_owed), trim_scale(v_limit), trim_scale(v_after) USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.audit_logs (company_id, user_id, action, entity_type, entity_id, new_data)
  VALUES (NEW.company_id, auth.uid(), 'update', 'invoice', NEW.id,
          jsonb_build_object('credit_limit_override', true, 'credit_limit', v_limit, 'owed_after', v_after));
  RETURN NEW;
END;
$$;

-- An active admin of the caller's own company.
CREATE OR REPLACE FUNCTION public.is_company_admin_caller()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles
                  WHERE id = auth.uid() AND role = 'admin' AND is_active AND company_id IS NOT NULL);
$$;

REVOKE ALL ON FUNCTION public.is_company_admin_caller() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.customer_credit_status(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tg_credit_limit_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_company_admin_caller() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.customer_credit_status(uuid, uuid) TO authenticated, service_role;

DROP TRIGGER IF EXISTS credit_limit_guard ON public.invoices;
CREATE TRIGGER credit_limit_guard BEFORE UPDATE OF status, total_amount, contact_id, exchange_rate ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_credit_limit_guard();

-- The limit and the switch themselves.
CREATE OR REPLACE FUNCTION public.tg_credit_limit_settings_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  -- No signed-in user: owner and service code.
  IF auth.uid() IS NULL OR public.is_company_admin_caller() THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'companies' THEN
    IF NEW.credit_limit_mode IS DISTINCT FROM OLD.credit_limit_mode THEN
      RAISE EXCEPTION 'credit_limit: only an administrator can change how credit limits work.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF COALESCE(OLD.credit_limit, 0) > 0
        AND (COALESCE(NEW.credit_limit, 0) = 0 OR NEW.credit_limit > OLD.credit_limit)
        AND (SELECT credit_limit_mode FROM public.companies WHERE id = NEW.company_id) = 'block' THEN
    RAISE EXCEPTION 'credit_limit: only an administrator can raise or remove a credit limit while limits are blocking.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_credit_limit_settings_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS credit_limit_settings_guard ON public.contacts;
CREATE TRIGGER credit_limit_settings_guard BEFORE UPDATE OF credit_limit ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.tg_credit_limit_settings_guard();
DROP TRIGGER IF EXISTS credit_limit_settings_guard ON public.companies;
CREATE TRIGGER credit_limit_settings_guard BEFORE UPDATE OF credit_limit_mode ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.tg_credit_limit_settings_guard();

SELECT public.record_migration('20270102000013', 'phase217_credit_limit_block');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECK (expect 1 | 0 | f):
--   SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'credit_limit_guard'),
--          (SELECT count(*) FROM public.companies WHERE credit_limit_mode <> 'warn'),
--          has_function_privilege('anon', 'public.customer_credit_status(uuid,uuid)', 'EXECUTE');
