\set ON_ERROR_STOP on
-- Disposable Main Workspace tax invoice issuance integration test.
-- The caller supplies a verified server-calculated tax snapshot; no hosted DB is touched.
BEGIN;

SET LOCAL session_replication_role = replica;
INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
VALUES ('55555555-5555-4555-8555-555555555551','tax-issue-regression@example.test','{}'::jsonb,'{}'::jsonb)
ON CONFLICT(id) DO NOTHING;
SET LOCAL session_replication_role = origin;

INSERT INTO public.profiles(id,email,full_name,role,workspace_id)
VALUES ('55555555-5555-4555-8555-555555555551','tax-issue-regression@example.test','Tax Issue Regression','admin','workspace-tax-issue-regression')
ON CONFLICT(id) DO UPDATE SET role='admin',workspace_id='workspace-tax-issue-regression';

SET LOCAL session_replication_role = replica;
INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
VALUES ('55555555-5555-4555-8555-555555555553','tax-issue-employee@example.test','{}'::jsonb,'{}'::jsonb)
ON CONFLICT(id) DO NOTHING;
SET LOCAL session_replication_role = origin;

INSERT INTO public.profiles(id,email,full_name,role,workspace_id)
VALUES ('55555555-5555-4555-8555-555555555553','tax-issue-employee@example.test','Tax Issue Employee','employee','workspace-tax-issue-regression')
ON CONFLICT(id) DO UPDATE SET role='employee',workspace_id='workspace-tax-issue-regression';

INSERT INTO public.workspace_members(membership_key,workspace_id,owner_id,user_id,name,email,role,status)
VALUES
 ('workspace-tax-issue-regression:owner','workspace-tax-issue-regression','55555555-5555-4555-8555-555555555551','55555555-5555-4555-8555-555555555551','Tax Issue Regression','tax-issue-regression@example.test','admin','active'),
 ('workspace-tax-issue-regression:employee','workspace-tax-issue-regression','55555555-5555-4555-8555-555555555551','55555555-5555-4555-8555-555555555553','Tax Issue Employee','tax-issue-employee@example.test','employee','active');

INSERT INTO public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
VALUES ('workspace-tax-issue-regression','GB','en-GB','GBP','55555555-5555-4555-8555-555555555551')
ON CONFLICT(workspace_id) DO UPDATE SET country_code='GB',locale_code='en-GB',currency_code='GBP';

INSERT INTO public.business_profile(workspace_id,name,address,email,phone,tax_registration_number,tax_registration_type,tax_registration_status,tax_registration_effective_from,tax_jurisdiction_code)
VALUES ('workspace-tax-issue-regression','Tax Issue Seller Ltd','10 Test Street, London','seller@example.test','+442000000000','GB123456789','VAT','registered','2026-01-01',NULL)
ON CONFLICT(workspace_id) DO UPDATE SET
 name=excluded.name,address=excluded.address,email=excluded.email,phone=excluded.phone,
 tax_registration_number=excluded.tax_registration_number,tax_registration_type=excluded.tax_registration_type,
 tax_registration_status=excluded.tax_registration_status,tax_registration_effective_from=excluded.tax_registration_effective_from,
 tax_jurisdiction_code=NULL;

SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555551',true);
SELECT set_config('request.jwt.claim.role','authenticated',true);

INSERT INTO public.stock(workspace_id,name,quantity)
VALUES ('workspace-tax-issue-regression','Tax issue integration item',10);

DO $privileges$
BEGIN
  IF has_function_privilege('anon','public.save_and_issue_tax_invoice(jsonb,jsonb,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.save_and_issue_tax_invoice(jsonb,jsonb,uuid,uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.save_and_issue_tax_invoice(jsonb,jsonb,uuid,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Tax invoice issuance RPC grants are not service-role-only';
  END IF;
  IF has_function_privilege('anon','public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.main_workspace_record_invoice_payment(uuid,text,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Main Workspace invoice payment RPC grants are not service-role-only';
  END IF;
END
$privileges$;

SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555551',true);
SELECT set_config('request.jwt.claim.role','service_role',true);
SET LOCAL ROLE service_role;

DO $issue$
DECLARE
  v_data jsonb := jsonb_build_object(
    'client_name','Tax Issue Customer',
    'client_email','customer@example.test',
    'business_name','Tax Issue Seller Ltd',
    'issue_date','2026-12-15',
    'due_date','2027-01-14',
    'currency','GBP',
    'discount_type','percent',
    'discount',0,
    'status','Pending',
    'is_draft',false,
    'invoice_snapshot',jsonb_build_object(
      'globalTax',jsonb_build_object('countryCode','GB','taxMode','taxable','priceMode','exclusive'),
      'globalTaxCalculation',jsonb_build_object(
        'ok',true,'status','calculated','countryCode','GB','currencyCode','GBP',
        'invoiceDate','2026-12-15','priceMode','exclusive',
        'taxableMinor',10000,'taxMinor',2000,'totalMinor',12000,
        'taxDisclosure','UK VAT calculated using the verified rule.',
        'components',jsonb_build_array(jsonb_build_object('id','GB-VAT','name','VAT','rateBps',2000,'amountMinor',2000)),
        'ruleSnapshot',jsonb_build_object('id','GB-VAT','version','verified-fixture','effectiveFrom','2011-01-04','effectiveTo',null,'ruleMode','verified','status','verified')
      )
    )
  );
  v_items jsonb := '[{"description":"Tax issue integration item","quantity":2,"rate":50,"gst_rate":0}]'::jsonb;
  v_key uuid := '55555555-5555-4555-8555-555555555552';
  v_first jsonb;
  v_retry jsonb;
  v_invoice_id uuid;
  v_invoice public.invoices%rowtype;
  v_stock numeric;
  v_rejected boolean;
  v_payment_first jsonb;
  v_payment_retry jsonb;
  v_payment_conflict jsonb;
  v_payment_overpay jsonb;
  v_payment_wrong_currency jsonb;
  v_payment_forbidden jsonb;
  v_payment_final jsonb;
  v_payment_count integer;
  v_snapshot jsonb;
BEGIN
  v_first := public.save_and_issue_tax_invoice(v_data,v_items,v_key,NULL,'55555555-5555-4555-8555-555555555551');
  v_invoice_id := (v_first->'invoice'->>'id')::uuid;
  SELECT * INTO v_invoice FROM public.invoices WHERE id=v_invoice_id AND workspace_id='workspace-tax-issue-regression';
  IF v_invoice.id IS NULL OR v_invoice.is_draft IS DISTINCT FROM false
    OR v_invoice.currency <> 'GBP' OR v_invoice.tax_value <> 20 OR v_invoice.total <> 120
    OR v_invoice.number !~ '^INV-GB-2026-[0-9]{6}$'
    OR v_invoice.invoice_snapshot->>'documentType' <> 'tax_invoice'
    OR v_invoice.invoice_snapshot->>'documentStatus' <> 'issued'
    OR (v_invoice.invoice_snapshot->>'tax_minor')::bigint <> 2000
    OR (v_invoice.invoice_snapshot->>'total_minor')::bigint <> 12000 THEN
    RAISE EXCEPTION 'Verified tax invoice was not issued with the expected number, totals and immutable snapshot: %',to_jsonb(v_invoice);
  END IF;

  SELECT quantity INTO v_stock FROM public.stock
  WHERE workspace_id='workspace-tax-issue-regression' AND name='Tax issue integration item';
  IF v_stock <> 8 OR v_invoice.stock_applied IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Stock was not deducted exactly once during issuance: %',v_stock;
  END IF;

  v_retry := public.save_and_issue_tax_invoice(v_data,v_items,v_key,NULL,'55555555-5555-4555-8555-555555555551');
  IF coalesce((v_retry->>'duplicate')::boolean,false) IS NOT TRUE
    OR (v_retry->'invoice'->>'id')::uuid <> v_invoice_id THEN
    RAISE EXCEPTION 'Tax invoice idempotent retry did not return the original issued invoice';
  END IF;
  SELECT quantity INTO v_stock FROM public.stock
  WHERE workspace_id='workspace-tax-issue-regression' AND name='Tax issue integration item';
  IF v_stock <> 8 THEN RAISE EXCEPTION 'Idempotent retry deducted stock more than once'; END IF;
  IF EXISTS (SELECT 1 FROM public.invoices WHERE workspace_id='workspace-tax-issue-regression' AND issue_request_key=v_key AND is_draft) THEN
    RAISE EXCEPTION 'Issued tax invoice left a persistent draft record';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.save_and_issue_tax_invoice(
      jsonb_set(v_data,'{invoice_snapshot,globalTaxCalculation,taxMinor}',to_jsonb(1999)),
      v_items,'55555555-5555-4555-8555-555555555553',NULL,'55555555-5555-4555-8555-555555555551'
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Tampered tax calculation was not rejected by total reconciliation'; END IF;

  v_snapshot := v_invoice.invoice_snapshot;
  v_payment_first := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555551','workspace-tax-issue-regression',v_invoice_id,
    5000,'GBP',current_date,'bank_transfer','UTR-TEST-001','Part payment',
    '55555555-5555-4555-8555-555555555554'
  );
  IF coalesce((v_payment_first->>'ok')::boolean,false) IS NOT TRUE
    OR coalesce((v_payment_first->>'duplicate')::boolean,true) IS NOT FALSE
    OR (v_payment_first->'invoice'->>'amount_paid_minor')::bigint <> 5000
    OR v_payment_first->'invoice'->>'status' <> 'Pending' THEN
    RAISE EXCEPTION 'First partial invoice payment was not recorded correctly: %',v_payment_first;
  END IF;

  v_payment_retry := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555551','workspace-tax-issue-regression',v_invoice_id,
    5000,'GBP',current_date,'bank_transfer','UTR-TEST-001','Part payment',
    '55555555-5555-4555-8555-555555555554'
  );
  IF coalesce((v_payment_retry->>'ok')::boolean,false) IS NOT TRUE
    OR coalesce((v_payment_retry->>'duplicate')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Invoice payment retry was not idempotent: %',v_payment_retry;
  END IF;

  v_payment_conflict := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555551','workspace-tax-issue-regression',v_invoice_id,
    5001,'GBP',current_date,'bank_transfer','UTR-TEST-001','Part payment',
    '55555555-5555-4555-8555-555555555554'
  );
  IF v_payment_conflict->>'reason' <> 'idempotency_conflict' THEN
    RAISE EXCEPTION 'Changed payment payload did not return an idempotency conflict: %',v_payment_conflict;
  END IF;

  v_payment_overpay := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555551','workspace-tax-issue-regression',v_invoice_id,
    8000,'GBP',current_date,'bank_transfer','UTR-TEST-OVER','Overpayment attempt',
    '55555555-5555-4555-8555-555555555555'
  );
  IF v_payment_overpay->>'reason' <> 'overpayment'
    OR (v_payment_overpay->>'remaining_minor')::bigint <> 7000 THEN
    RAISE EXCEPTION 'Overpayment was not blocked against the remaining invoice balance: %',v_payment_overpay;
  END IF;

  v_payment_wrong_currency := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555551','workspace-tax-issue-regression',v_invoice_id,
    1000,'USD',current_date,'bank_transfer','UTR-TEST-WRONG','Wrong currency attempt',
    '55555555-5555-4555-8555-555555555556'
  );
  IF v_payment_wrong_currency->>'reason' <> 'invalid_currency' THEN
    RAISE EXCEPTION 'Payment in a different currency was not rejected: %',v_payment_wrong_currency;
  END IF;

  v_payment_forbidden := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555553','workspace-tax-issue-regression',v_invoice_id,
    1000,'GBP',current_date,'bank_transfer','UTR-TEST-EMP','Employee attempt',
    '55555555-5555-4555-8555-555555555557'
  );
  IF v_payment_forbidden->>'reason' <> 'forbidden' THEN
    RAISE EXCEPTION 'Read-only employee role was allowed to record an invoice payment: %',v_payment_forbidden;
  END IF;

  v_payment_final := public.main_workspace_record_invoice_payment(
    '55555555-5555-4555-8555-555555555551','workspace-tax-issue-regression',v_invoice_id,
    7000,'GBP',current_date,'bank_transfer','UTR-TEST-002','Final payment',
    '55555555-5555-4555-8555-555555555558'
  );
  IF coalesce((v_payment_final->>'ok')::boolean,false) IS NOT TRUE
    OR (v_payment_final->'invoice'->>'amount_paid_minor')::bigint <> 12000
    OR v_payment_final->'invoice'->>'status' <> 'Paid'
    OR v_payment_final->'invoice'->'invoice_snapshot' IS DISTINCT FROM v_snapshot THEN
    RAISE EXCEPTION 'Final payment did not close the balance while preserving the immutable tax snapshot: %',v_payment_final;
  END IF;

  SELECT count(*) INTO v_payment_count
  FROM public.invoice_payments
  WHERE workspace_id='workspace-tax-issue-regression' AND invoice_id=v_invoice_id;
  IF v_payment_count <> 2 THEN
    RAISE EXCEPTION 'Payment ledger should contain exactly two distinct successful payments, found %',v_payment_count;
  END IF;

END
$issue$;

RESET ROLE;
ROLLBACK;
SELECT 'PASS Main Workspace tax invoice issuance, service-role grants, verified snapshot, numbering, idempotency and one-time stock deduction' AS result;
