\set ON_ERROR_STOP on
-- Disposable schema/security contract for the Main Workspace invoice payment ledger.
BEGIN;

DO $invoice_payment_schema$
DECLARE
  v_rls boolean;
  v_index boolean;
  v_policy text;
  v_amount_paid_type text;
BEGIN
  SELECT data_type INTO v_amount_paid_type
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='invoices'
    AND column_name='amount_paid_minor';
  IF v_amount_paid_type IS DISTINCT FROM 'bigint' THEN
    RAISE EXCEPTION 'invoices.amount_paid_minor must be bigint, found %',v_amount_paid_type;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.invoices'::regclass
      AND conname='invoices_amount_paid_minor_within_total'
  ) THEN
    RAISE EXCEPTION 'Invoice paid balance must be constrained to the invoice total';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='invoice_payments'
      AND column_name='invoice_id' AND data_type='uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='invoice_payments'
      AND column_name='amount_minor' AND data_type='bigint'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='invoice_payments'
      AND column_name='idempotency_key' AND data_type='uuid'
  ) THEN
    RAISE EXCEPTION 'Invoice payment ledger is missing required typed columns';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.invoices'::regclass
      AND tgname='main_workspace_invoice_payment_fields_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Issued invoice payment fields must be guarded against direct client updates';
  END IF;

  IF position('auth.role()' in pg_get_functiondef('public.guard_main_workspace_invoice_payment_fields()'::regprocedure)) = 0
    OR position('INVOICE_PAYMENT_FIELDS_SERVER_ONLY' in pg_get_functiondef('public.guard_main_workspace_invoice_payment_fields()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Invoice payment field guard is missing its server-role check';
  END IF;

  SELECT c.relrowsecurity INTO v_rls
  FROM pg_class c WHERE c.oid='public.invoice_payments'::regclass;
  IF v_rls IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RLS must be enabled on public.invoice_payments';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='invoice_payments'
      AND indexname='invoice_payments_workspace_idempotency_uq'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX%'
      AND indexdef ILIKE '%(workspace_id, idempotency_key)%'
  ) INTO v_index;
  IF NOT v_index THEN
    RAISE EXCEPTION 'Workspace-scoped payment idempotency index is missing';
  END IF;

  SELECT coalesce(qual,'') INTO v_policy
  FROM pg_policies
  WHERE schemaname='public' AND tablename='invoice_payments'
    AND policyname='invoice_payments_read' AND cmd='SELECT'
    AND 'authenticated'=ANY(roles);
  IF v_policy IS NULL
    OR v_policy NOT LIKE '%admin%'
    OR v_policy NOT LIKE '%manager%'
    OR v_policy NOT LIKE '%accountant%'
    OR v_policy LIKE '%employee%' THEN
    RAISE EXCEPTION 'Invoice payment read policy is missing the expected workspace roles: %',v_policy;
  END IF;

  IF has_function_privilege('anon','public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Invoice payment RPC must be service-role-only';
  END IF;

  IF has_table_privilege('authenticated','public.invoice_payments','INSERT')
    OR has_table_privilege('authenticated','public.invoice_payments','UPDATE')
    OR has_table_privilege('authenticated','public.invoice_payments','DELETE')
    OR has_table_privilege('anon','public.invoice_payments','SELECT') THEN
    RAISE EXCEPTION 'Invoice payment table must be read-only for authenticated clients and unavailable to anon';
  END IF;
END
$invoice_payment_schema$;

ROLLBACK;
SELECT 'PASS Main Workspace payment ledger schema, RLS, workspace idempotency and service-only RPC' AS result;
