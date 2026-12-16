\set ON_ERROR_STOP on
-- Disposable schema/RLS/idempotency contract for confirmed Main Workspace quotations.
-- Run only against the workflow's isolated migration replay database.
BEGIN;

DO $quotation_tax_confirmation$
DECLARE
  v_missing text;
  v_rls boolean;
  v_index boolean;
  v_policy_check text;
  v_key_type text;
BEGIN
  SELECT string_agg(required.column_name, ', ' ORDER BY required.column_name)
    INTO v_missing
  FROM (VALUES
    ('client_email'),('notes'),('terms'),('bank'),('signature'),('design'),('tax_confirmation_key')
  ) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public' AND c.table_name='quotations'
      AND c.column_name=required.column_name
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Quotation confirmation columns missing: %', v_missing;
  END IF;

  SELECT c.relrowsecurity INTO v_rls
  FROM pg_class c WHERE c.oid='public.quotations'::regclass;
  IF v_rls IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RLS must remain enabled on public.quotations';
  END IF;

  SELECT data_type INTO v_key_type
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='quotations'
    AND column_name='tax_confirmation_key';
  IF v_key_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION 'tax_confirmation_key must be UUID, found %', v_key_type;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='quotations'
      AND indexname='quotations_workspace_tax_confirmation_key_uq'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX%'
      AND indexdef ILIKE '%(workspace_id, tax_confirmation_key)%'
      AND indexdef ILIKE '%WHERE (tax_confirmation_key IS NOT NULL)%'
  ) INTO v_index;
  IF NOT v_index THEN
    RAISE EXCEPTION 'Workspace-scoped unique quotation confirmation key index is missing or malformed';
  END IF;

  SELECT coalesce(qual, '') || ' ' || coalesce(with_check, '')
    INTO v_policy_check
  FROM pg_policies
  WHERE schemaname='public' AND tablename='quotations'
    AND policyname='quotations rw' AND cmd='ALL'
    AND 'authenticated' = ANY(roles);
  IF v_policy_check IS NULL
    OR v_policy_check NOT LIKE '%admin%'
    OR v_policy_check NOT LIKE '%manager%'
    OR v_policy_check NOT LIKE '%employee%'
    OR v_policy_check LIKE '%accountant%' THEN
    RAISE EXCEPTION 'Quotation RLS role policy changed unexpectedly: %', v_policy_check;
  END IF;
END
$quotation_tax_confirmation$;

ROLLBACK;
SELECT 'PASS quotation confirmation columns, workspace-scoped idempotency index and existing RLS role boundary' AS result;
