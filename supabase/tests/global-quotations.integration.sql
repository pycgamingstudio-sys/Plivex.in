\set ON_ERROR_STOP on
-- Runs against the disposable Global migration replay fixture only.
BEGIN;
SET LOCAL ROLE service_role;
DO $global_quotations$
DECLARE
  v_created jsonb;
  v_retry jsonb;
  v_conflict jsonb;
  v_sent jsonb;
  v_accepted jsonb;
  v_converted jsonb;
  v_convert_retry jsonb;
  v_unaccepted jsonb;
  v_quote_id uuid;
  v_invoice_id uuid;
  v_invoice global.invoices%rowtype;
  v_issued jsonb;
  v_payment jsonb;
  v_payment_id uuid;
  v_issue_key uuid := 'afe00000-0000-4000-8000-000000000001';
  v_payment_key uuid := 'afe00000-0000-4000-8000-000000000002';
  v_workspace constant uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  v_actor constant uuid := '66666666-6666-4666-8666-666666666666';
  v_tax_context constant jsonb := '{"registration_confirmed":true,"place_of_supply_confirmed":true,"tax_category_confirmed":true,"tax_category":"standard-rated","mode":"automatic","price_mode":"exclusive","place_of_supply":"United Kingdom"}';

  v_key uuid := 'b1111111-1111-4111-8111-111111111111';
  v_unaccepted_key uuid := 'b2222222-2222-4222-8222-222222222222';
BEGIN
  v_created := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'create',NULL,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','GBP',
    current_date,current_date+14,'Quotation integration test',
    jsonb_build_array(jsonb_build_object(
      'description','Consulting service','quantity',2,'unit_price_minor',5000,'discount_minor',500
    )),NULL,v_key
  );
  IF v_created->>'ok'<>'true' OR v_created->'quotation'->>'status'<>'draft'
    OR (v_created->'quotation'->>'subtotal_minor')::bigint<>10000
    OR (v_created->'quotation'->>'discount_minor')::bigint<>500
    OR (v_created->'quotation'->>'total_minor')::bigint<>9500 THEN
    RAISE EXCEPTION 'Global quotation creation or totals failed: %',v_created;
  END IF;
  v_quote_id := (v_created->'quotation'->>'id')::uuid;

  v_retry := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'create',NULL,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','GBP',
    current_date,current_date+14,'Quotation integration test',
    jsonb_build_array(jsonb_build_object(
      'description','Consulting service','quantity',2,'unit_price_minor',5000,'discount_minor',500
    )),NULL,v_key
  );
  IF v_retry->>'ok'<>'true' OR v_retry->>'duplicate'<>'true'
    OR v_retry->'quotation'->>'id'<>v_quote_id::text THEN
    RAISE EXCEPTION 'Quotation create retry was not idempotent: %',v_retry;
  END IF;

  v_conflict := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'create',NULL,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','GBP',
    current_date,current_date+14,'Changed payload',
    jsonb_build_array(jsonb_build_object(
      'description','Different service','quantity',2,'unit_price_minor',5000,'discount_minor',500
    )),NULL,v_key
  );
  IF v_conflict->>'ok'<>'false' OR v_conflict->>'reason'<>'idempotency_conflict' THEN
    RAISE EXCEPTION 'Quotation idempotency accepted a changed payload: %',v_conflict;
  END IF;

  v_unaccepted := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'create',NULL,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','GBP',
    current_date,NULL,NULL,
    jsonb_build_array(jsonb_build_object('description','Not accepted','quantity',1,'unit_price_minor',1000)),NULL,v_unaccepted_key
  );
  IF v_unaccepted->>'ok'<>'true' THEN RAISE EXCEPTION 'Could not create unaccepted quotation fixture: %',v_unaccepted; END IF;
  v_unaccepted := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'convert',(v_unaccepted->'quotation'->>'id')::uuid
  );
  IF v_unaccepted->>'ok'<>'false' OR v_unaccepted->>'reason'<>'quotation_not_accepted' THEN
    RAISE EXCEPTION 'Unaccepted quotation converted to an invoice: %',v_unaccepted;
  END IF;

  v_sent := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','status',v_quote_id,
    NULL,NULL,NULL,NULL,NULL,'[]'::jsonb,'sent',NULL
  );
  IF v_sent->>'ok'<>'true' OR v_sent->'quotation'->>'status'<>'sent' THEN
    RAISE EXCEPTION 'Quotation sent transition failed: %',v_sent;
  END IF;
  v_accepted := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','status',v_quote_id,
    NULL,NULL,NULL,NULL,NULL,'[]'::jsonb,'accepted',NULL
  );
  IF v_accepted->>'ok'<>'true' OR v_accepted->'quotation'->>'status'<>'accepted' THEN
    RAISE EXCEPTION 'Quotation accepted transition failed: %',v_accepted;
  END IF;

  v_converted := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','convert',v_quote_id
  );
  IF v_converted->>'ok'<>'true' OR v_converted->'quotation'->>'status'<>'converted'
    OR v_converted->'invoice'->>'status'<>'draft'
    OR (v_converted->'invoice'->>'total_minor')::bigint<>9500 THEN
    RAISE EXCEPTION 'Accepted quotation did not convert to a matching invoice draft: %',v_converted;
  END IF;
  v_invoice_id := (v_converted->'invoice'->>'id')::uuid;
  SELECT * INTO v_invoice FROM global.invoices WHERE id=v_invoice_id AND workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  IF v_invoice.notes NOT LIKE '%Converted from quotation %' OR v_invoice.amount_paid_minor<>0 THEN
    RAISE EXCEPTION 'Converted invoice draft has unexpected notes or payment balance: %',row_to_json(v_invoice);
  END IF;
  IF EXISTS (SELECT 1 FROM global.invoice_payments WHERE invoice_id=v_invoice_id) THEN
    RAISE EXCEPTION 'Quotation conversion unexpectedly created payment ledger entries';
  END IF;

  v_convert_retry := public.global_manage_quotation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','convert',v_quote_id
  );
  IF v_convert_retry->>'ok'<>'true' OR v_convert_retry->>'duplicate'<>'true'
    OR v_convert_retry->'invoice'->>'id'<>v_invoice_id::text THEN
    RAISE EXCEPTION 'Quotation conversion retry was not idempotent: %',v_convert_retry;
  END IF;

  UPDATE global.business_profiles SET legal_name='Workspace A Ltd',address='10 Example Street',
    tax_registration_number='GB123456789',tax_registration_type='VAT',
    tax_registration_status='registered',tax_registration_effective_from='2026-01-01'
  WHERE workspace_id=v_workspace;

  v_issued := public.global_issue_invoice(v_actor,v_workspace,v_invoice_id,v_tax_context,v_issue_key);
  IF v_issued->'invoice'->>'status' IS DISTINCT FROM 'issued'
    OR (v_issued->'invoice'->>'tax_minor')::bigint IS DISTINCT FROM 1900
    OR (v_issued->'invoice'->>'total_minor')::bigint IS DISTINCT FROM 11400 THEN
    RAISE EXCEPTION 'Converted invoice did not issue with the expected VAT and net quote amount: %',v_issued;
  END IF;
  PERFORM public.global_issue_invoice(v_actor,v_workspace,v_invoice_id,v_tax_context,v_issue_key);

  v_payment := public.global_record_invoice_payment(v_actor,v_workspace,v_invoice_id,
    11400,'GBP',current_date,'bank_transfer','QUOTE-E2E-PAY','Converted quote paid',v_payment_key);
  IF v_payment->'invoice'->>'status' IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Converted invoice could not be settled: %',v_payment;
  END IF;
  PERFORM public.global_record_invoice_payment(v_actor,v_workspace,v_invoice_id,
    11400,'GBP',current_date,'bank_transfer','QUOTE-E2E-PAY','Converted quote paid',v_payment_key);

  SELECT id INTO STRICT v_payment_id FROM global.invoice_payments
    WHERE workspace_id=v_workspace AND invoice_id=v_invoice_id AND amount_minor=11400;
  IF (SELECT count(*) FROM global.journal_entries
      WHERE workspace_id=v_workspace AND currency_code='GBP'
      AND ((source_type='invoice_issued' AND source_id=v_invoice_id)
        OR (source_type='invoice_payment' AND source_id=v_payment_id))) <> 2 THEN
    RAISE EXCEPTION 'Quote-to-payment lifecycle did not create one journal for each posted transaction';
  END IF;
  IF EXISTS (
    SELECT j.id FROM global.journal_entries j JOIN global.journal_entry_lines l ON l.journal_entry_id=j.id
    WHERE j.workspace_id=v_workspace AND j.source_id IN (v_invoice_id,v_payment_id)
    GROUP BY j.id HAVING sum(l.debit_minor)<>11400 OR sum(l.credit_minor)<>11400
  ) THEN RAISE EXCEPTION 'Converted invoice or payment journal did not balance at the issued total'; END IF;
  IF has_function_privilege('anon','public.global_manage_quotation(uuid,uuid,text,uuid,uuid,text,date,date,text,jsonb,text,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.global_manage_quotation(uuid,uuid,text,uuid,uuid,text,date,date,text,jsonb,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.global_manage_quotation(uuid,uuid,text,uuid,uuid,text,date,date,text,jsonb,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Global quotation RPC privileges are not service-role-only';
  END IF;
  RAISE NOTICE 'PASS Global quotations: isolated model, totals, idempotency, status lifecycle, accepted-only conversion, invoice draft and payment isolation';
END;
$global_quotations$;
ROLLBACK;
