\set ON_ERROR_STOP on
-- Runs after Global business-data and invoice-ledger fixtures in disposable PostgreSQL only.
SET ROLE service_role;
DO $global_invoice_issuance$
DECLARE
  v_draft jsonb;
  v_issued jsonb;
  v_retry jsonb;
  v_payment jsonb;
  v_refund jsonb;
  v_refund_retry jsonb;
  v_reconciliation jsonb;
  v_us_draft jsonb;
  v_us_issue jsonb;
  v_invoice_id uuid;
  v_payment_id uuid;
  v_invoice global.invoices%rowtype;
  v_line global.invoice_items%rowtype;
  v_product_id uuid := 'a5555555-5555-4555-8555-555555555555';
  v_warehouse_id uuid;
  v_cogs_entry_id uuid;
  v_cogs_debit bigint;
  v_cogs_credit bigint;
  v_cogs_count integer;
  v_rejected boolean;
  v_issue_key uuid := 'a1111111-1111-4111-8111-111111111111';
  v_payment_key uuid := 'a2222222-2222-4222-8222-222222222222';
  v_refund_key uuid := 'a3333333-3333-4333-8333-333333333333';
BEGIN
  UPDATE global.business_profiles
  SET legal_name='Workspace A Ltd',display_name='Workspace A',address='10 Example Street',
      tax_registration_number='GB123456789',tax_registration_type='VAT',
      tax_registration_status='registered',tax_registration_effective_from='2026-01-01'
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  INSERT INTO global.products(id,workspace_id,name,unit,currency_code,created_by)
  VALUES (v_product_id,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','COGS Test Product','unit','GBP',
    '66666666-6666-4666-8666-666666666666');
  SELECT id INTO v_warehouse_id FROM global.warehouses
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND is_default AND is_active
  LIMIT 1;
  IF v_warehouse_id IS NULL THEN RAISE EXCEPTION 'Default warehouse missing for COGS integration test'; END IF;
  UPDATE global.warehouse_stock_levels SET quantity=20
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    AND warehouse_id=v_warehouse_id AND product_id=v_product_id;
  UPDATE global.stock_levels SET quantity=20
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND product_id=v_product_id;
  INSERT INTO global.inventory_batches(workspace_id,warehouse_id,product_id,batch_number,quantity,unit_cost_minor)
  VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_warehouse_id,v_product_id,'COGS-ISSUE-TEST',20,1500);

  v_draft := public.global_create_invoice_draft(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'GBP','2026-11-15','2026-12-15','Part 5 GB VAT issue test',
    jsonb_build_array(jsonb_build_object(
      'description','Global invoice test item','quantity',2,'unit_price_minor',5000,'discount_minor',0,'product_id',v_product_id
    )),
    'a0000000-0000-4000-8000-000000000001'
  );
  IF v_draft->>'ok'<>'true' OR v_draft->'invoice'->>'status'<>'draft' THEN
    RAISE EXCEPTION 'Could not create Global draft for issuance test: %',v_draft;
  END IF;
  v_invoice_id := (v_draft->'invoice'->>'id')::uuid;

  v_issued := public.global_issue_invoice(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    v_invoice_id,
    '{"registration_confirmed":true,"place_of_supply_confirmed":true,"tax_category_confirmed":true,"tax_category":"standard-rated","mode":"automatic","price_mode":"exclusive","place_of_supply":"United Kingdom"}'::jsonb,
    v_issue_key
  );
  IF v_issued->>'ok'<>'true' OR v_issued->'invoice'->>'status'<>'issued'
    OR v_issued->'invoice'->>'invoice_number'<>'INV-GB-2026-000001'
    OR (v_issued->'invoice'->>'tax_minor')::bigint<>2000
    OR (v_issued->'invoice'->>'total_minor')::bigint<>12000
    OR v_issued->'invoice'->'invoice_snapshot'->>'tax_status'<>'calculated'
    OR v_issued->'invoice'->'invoice_snapshot'->'seller'->>'tax_registration_number'<>'GB123456789'
    OR v_issued->'invoice'->'invoice_snapshot'->'buyer'->>'name'<>'Client A' THEN
    RAISE EXCEPTION 'GB invoice issuance, numbering or immutable VAT snapshot failed: %',v_issued;
  END IF;

  -- Flush the deferred stock-allocation trigger and verify the immutable COGS journal.
  SET CONSTRAINTS ALL IMMEDIATE;
  SELECT count(*) INTO v_cogs_count FROM global.journal_entries
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    AND source_type='inventory_cogs' AND source_id=v_invoice_id;
  IF v_cogs_count<>1 THEN RAISE EXCEPTION 'Expected one invoice COGS journal, found %',v_cogs_count; END IF;
  SELECT id INTO v_cogs_entry_id FROM global.journal_entries
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    AND source_type='inventory_cogs' AND source_id=v_invoice_id;
  SELECT coalesce(sum(debit_minor),0),coalesce(sum(credit_minor),0)
  INTO v_cogs_debit,v_cogs_credit FROM global.journal_entry_lines
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND journal_entry_id=v_cogs_entry_id;
  IF v_cogs_debit<>3000 OR v_cogs_credit<>3000 THEN
    RAISE EXCEPTION 'COGS journal must debit and credit the exact batch cost: debit %, credit %',v_cogs_debit,v_cogs_credit;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM global.invoice_stock_allocations
    WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND invoice_id=v_invoice_id
      AND batch_id IS NOT NULL AND unit_cost_minor=1500 AND extended_cost_minor=3000
      AND valuation_status='valued' AND currency_code='GBP'
  ) THEN RAISE EXCEPTION 'Invoice stock allocation did not preserve the consumed batch valuation'; END IF;


  v_retry := public.global_issue_invoice(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    v_invoice_id,
    '{"registration_confirmed":true,"place_of_supply_confirmed":true,"tax_category_confirmed":true,"tax_category":"standard-rated","mode":"automatic","price_mode":"exclusive","place_of_supply":"United Kingdom"}'::jsonb,
    v_issue_key
  );
  IF v_retry->>'ok'<>'true' OR v_retry->>'duplicate'<>'true'
    OR v_retry->'invoice'->>'id'<>v_invoice_id::text THEN
    RAISE EXCEPTION 'Global invoice issuance retry was not idempotent: %',v_retry;
  END IF;
  SELECT count(*) INTO v_cogs_count FROM global.journal_entries
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    AND source_type='inventory_cogs' AND source_id=v_invoice_id;
  IF v_cogs_count<>1 THEN RAISE EXCEPTION 'COGS journal duplicated after invoice issue retry'; END IF;

  v_retry := public.global_issue_invoice(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    v_invoice_id,
    '{"registration_confirmed":true,"place_of_supply_confirmed":true,"tax_category_confirmed":true,"tax_category":"standard-rated","mode":"automatic","price_mode":"inclusive","place_of_supply":"United Kingdom"}'::jsonb,
    v_issue_key
  );
  IF v_retry->>'ok'<>'false' OR v_retry->>'reason'<>'idempotency_conflict' THEN
    RAISE EXCEPTION 'Issuance idempotency key accepted a changed tax context: %',v_retry;
  END IF;

  SELECT * INTO v_line FROM global.invoice_items WHERE invoice_id=v_invoice_id LIMIT 1;
  IF v_line.tax_rate_bps<>2000 OR v_line.tax_minor<>2000 OR v_line.line_total_minor<>12000 THEN
    RAISE EXCEPTION 'GB invoice line VAT values are inconsistent: %',row_to_json(v_line);
  END IF;

  v_rejected := false;
  BEGIN
    UPDATE global.invoices SET invoice_snapshot='{}'::jsonb WHERE id=v_invoice_id;
  EXCEPTION WHEN SQLSTATE '55000' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Issued invoice tax snapshot was mutable'; END IF;

  v_rejected := false;
  BEGIN
    UPDATE global.invoice_items SET description='Tampered line' WHERE id=v_line.id;
  EXCEPTION WHEN SQLSTATE '55000' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Issued invoice line was mutable'; END IF;

  v_payment := public.global_record_invoice_payment(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    v_invoice_id,6000,'GBP','2026-11-15','bank_transfer','GB-PAY-1','Part payment',v_payment_key
  );
  IF v_payment->>'ok'<>'true' OR v_payment->'invoice'->>'status'<>'partially_paid' THEN
    RAISE EXCEPTION 'Global issued invoice payment ledger failed: %',v_payment;
  END IF;

  SELECT id INTO v_payment_id FROM global.invoice_payments
  WHERE invoice_id=v_invoice_id ORDER BY created_at DESC LIMIT 1;
  v_rejected := false;
  BEGIN
    UPDATE global.invoice_payments SET method='tampered' WHERE id=v_payment_id;
  EXCEPTION WHEN SQLSTATE '55000' THEN v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Global payment ledger row was mutable'; END IF;

  v_refund := public.global_record_invoice_refund(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    v_invoice_id,1000,'GBP','2026-11-15','bank_transfer','GB-REF-1','Customer refund',v_refund_key
  );
  IF v_refund->>'ok'<>'true' OR v_refund->'invoice'->>'status'<>'partially_refunded'
    OR (v_refund->'invoice'->>'amount_refunded_minor')::bigint<>1000 THEN
    RAISE EXCEPTION 'Global refund ledger failed: %',v_refund;
  END IF;

  v_refund_retry := public.global_record_invoice_refund(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    v_invoice_id,1000,'GBP','2026-11-15','bank_transfer','GB-REF-1','Customer refund',v_refund_key
  );
  IF v_refund_retry->>'ok'<>'true' OR v_refund_retry->>'duplicate'<>'true' THEN
    RAISE EXCEPTION 'Global refund retry was not idempotent: %',v_refund_retry;
  END IF;

  v_reconciliation := public.global_list_invoice_reconciliation(
    '66666666-6666-4666-8666-666666666666',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',200
  );
  IF v_reconciliation->>'ok'<>'true' OR coalesce(v_reconciliation->>'country_code','')<>'GB'
    OR NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_reconciliation->'records') r
      WHERE r->>'invoice_id'=v_invoice_id::text
        AND (r->>'gross_payments_minor')::bigint=6000
        AND (r->>'refunds_minor')::bigint=1000
        AND (r->>'net_received_minor')::bigint=5000
        AND (r->>'outstanding_minor')::bigint=7000
    ) THEN
    RAISE EXCEPTION 'Global payment/refund reconciliation mismatch: %',v_reconciliation;
  END IF;

  v_us_draft := public.global_create_invoice_draft(
    '77777777-7777-4777-8777-777777777777',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    'USD','2026-11-15',NULL,'US remains draft-only',
    jsonb_build_array(jsonb_build_object('description','US draft','quantity',1,'unit_price_minor',1000)),
    'a0000000-0000-4000-8000-000000000002'
  );
  v_us_issue := public.global_issue_invoice(
    '77777777-7777-4777-8777-777777777777',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    (v_us_draft->'invoice'->>'id')::uuid,
    '{"registration_confirmed":true,"place_of_supply_confirmed":true,"tax_category_confirmed":true,"tax_category":"standard-rated","mode":"automatic","price_mode":"exclusive","place_of_supply":"United States"}'::jsonb,
    'a4444444-4444-4444-8444-444444444444'
  );
  IF v_us_issue->>'reason'<>'country_not_enabled' THEN
    RAISE EXCEPTION 'US invoice issuance did not fail closed: %',v_us_issue;
  END IF;
END
$global_invoice_issuance$;
RESET ROLE;

-- Give the disposable test workspace the Pro entitlement required for team membership and banking.
INSERT INTO public.subscriptions(
 user_id,user_email,workspace_id,plan_id,plan_name,tier,status,amount,currency,gateway,
 started_at,expires_at,plan,country_code,locale_code,billing_period,payment_status
) VALUES (
 '66666666-6666-4666-8666-666666666666','global-data-a@example.test',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','pro','Pro','pro','active',0,'GBP','payu',
 now()-interval '1 minute',now()+interval '1 year','pro','GB','en-GB','year','success'
) ON CONFLICT DO NOTHING;

-- Create a disposable Main Workspace member through the same invite path used by onboarding.
INSERT INTO public.invite_codes(code,email,role,workspace_id,owner_id,expires_at,created_by)
VALUES ('BANK2601','bank-match-admin@example.test','admin',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','66666666-6666-4666-8666-666666666666',
 now()+interval '1 day','66666666-6666-4666-8666-666666666666')
ON CONFLICT(code) DO NOTHING;
INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
VALUES ('99999999-9999-4999-8999-999999999993','bank-match-admin@example.test',
 jsonb_build_object('invite_code','BANK2601','full_name','Bank Match Admin'),'{}'::jsonb)
ON CONFLICT(id) DO NOTHING;
INSERT INTO public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','GB','en-GB','GBP','66666666-6666-4666-8666-666666666666')
ON CONFLICT(workspace_id) DO UPDATE SET country_code='GB',locale_code='en-GB',currency_code='GBP';
INSERT INTO global.workspace_members(workspace_id,user_id,role,status)
VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','99999999-9999-4999-8999-999999999993','owner','active')
ON CONFLICT (workspace_id,user_id) DO UPDATE SET role='owner',status='active';
INSERT INTO public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active)
VALUES ('88888888-8888-4888-8888-000000000005','cccccccc-cccc-4ccc-8ccc-cccccccccccc',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','1099','Refund Matching Bank','asset','debit',true)
ON CONFLICT(id) DO NOTHING;
INSERT INTO global.suppliers(id,workspace_id,name,created_by)
VALUES ('88888888-8888-4888-8888-000000000006','cccccccc-cccc-4ccc-8ccc-cccccccccccc',
 'Bank Match Supplier','66666666-6666-4666-8666-666666666666')
ON CONFLICT(id) DO NOTHING;
INSERT INTO global.purchase_bills(
 id,workspace_id,supplier_id,supplier_invoice_number,purchase_date,due_date,currency_code,
 subtotal_minor,tax_minor,tax_recoverable_minor,base_currency_code,base_subtotal_minor,
 base_tax_minor,base_tax_recoverable_minor,fx_rate_numerator,fx_rate_denominator,
 fx_rate_date,fx_rate_source,amount_paid_minor,base_amount_paid_minor,base_outstanding_minor,
 status,idempotency_key,request_fingerprint,created_by,posted_at
) VALUES (
 '88888888-8888-4888-8888-000000000007','cccccccc-cccc-4ccc-8ccc-cccccccccccc',
 '88888888-8888-4888-8888-000000000006','SUP-BANK-MATCH-001','2026-11-29','2026-12-29','GBP',
 54321,0,0,'GBP',54321,0,0,1,1,'2026-11-29','integration fixture',
 0,0,54321,'posted','99999999-9999-4999-8999-999999999992',
 md5('bank-match-supplier-bill-fixture'),'99999999-9999-4999-8999-999999999993',now()
) ON CONFLICT(id) DO NOTHING;
SELECT set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999993',false);
SELECT set_config('request.jwt.claim.role','authenticated',false);

SET ROLE authenticated;
DO $party_balance_aging$
DECLARE
  v_aging jsonb;
  v_row jsonb;
  v_bucket_total bigint;
BEGIN
  v_aging:=public.main_workspace_party_balance_aging('cccccccc-cccc-4ccc-8ccc-cccccccccccc','2026-11-29'::date);
  IF (public.main_workspace_party_balance_aging('dddddddd-dddd-4ddd-8ddd-dddddddddddd','2026-11-29'::date)->>'reason')<>'forbidden' THEN
    RAISE EXCEPTION 'Party ageing must deny access to another workspace';
  END IF;
  IF v_aging->>'ok'<>'true'
    OR v_aging->>'as_of'<>'2026-11-29'
    OR jsonb_typeof(v_aging->'accounts_receivable')<>'array'
    OR jsonb_typeof(v_aging->'accounts_payable')<>'array'
    OR jsonb_array_length(v_aging->'accounts_receivable')=0 THEN
    RAISE EXCEPTION 'Party ageing result or Main Workspace access guard failed: %',v_aging;
  END IF;
  FOR v_row IN SELECT value FROM jsonb_array_elements(v_aging->'accounts_receivable') AS rows(value) LOOP
    v_bucket_total:=coalesce((v_row->>'current_minor')::bigint,0)
      +coalesce((v_row->>'overdue_1_30_minor')::bigint,0)
      +coalesce((v_row->>'overdue_31_60_minor')::bigint,0)
      +coalesce((v_row->>'overdue_61_90_minor')::bigint,0)
      +coalesce((v_row->>'overdue_91_plus_minor')::bigint,0)
      +coalesce((v_row->>'undated_minor')::bigint,0);
    IF v_bucket_total<>coalesce((v_row->>'outstanding_minor')::bigint,0)
      OR v_row->>'currency_code' IS NULL
      OR v_row->>'payment_ledger_difference_minor' IS NULL
      OR v_row->>'refund_ledger_difference_minor' IS NULL THEN
      RAISE EXCEPTION 'Receivables ageing buckets or ledger differences do not reconcile: %',v_row;
    END IF;
  END LOOP;
  FOR v_row IN SELECT value FROM jsonb_array_elements(v_aging->'accounts_payable') AS rows(value) LOOP
    v_bucket_total:=coalesce((v_row->>'current_minor')::bigint,0)
      +coalesce((v_row->>'overdue_1_30_minor')::bigint,0)
      +coalesce((v_row->>'overdue_31_60_minor')::bigint,0)
      +coalesce((v_row->>'overdue_61_90_minor')::bigint,0)
      +coalesce((v_row->>'overdue_91_plus_minor')::bigint,0)
      +coalesce((v_row->>'undated_minor')::bigint,0);
    IF v_bucket_total<>coalesce((v_row->>'outstanding_minor')::bigint,0)
      OR v_row->>'currency_code' IS NULL
      OR v_row->>'supplier_credit_minor' IS NULL
      OR v_row->>'payment_ledger_difference_minor' IS NULL THEN
      RAISE EXCEPTION 'Payables ageing buckets or supplier credit reconciliation do not balance: %',v_row;
    END IF;
  END LOOP;
END
$party_balance_aging$;
RESET ROLE;

DO $bank_refund_match$
DECLARE
  v_refund record;
  v_bank jsonb;
  v_import jsonb;
  v_suggestions jsonb;
  v_reconcile jsonb;
  v_adjustment jsonb;
  v_confirm jsonb;
  v_reject jsonb;
  v_transaction_id uuid;
  v_matched_refund_id uuid;
BEGIN
  SELECT id,amount_minor,currency_code,refund_date,reference
  INTO v_refund
  FROM global.invoice_refunds
  WHERE workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  ORDER BY created_at DESC
  LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund fixture is required for bank matching integration'; END IF;

  v_bank:=public.main_workspace_create_bank_account(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','Test Bank','Refund Match Account','1234',
    v_refund.currency_code,'88888888-8888-4888-8888-000000000005',1000
  );
  IF v_bank->>'ok'<>'true' THEN RAISE EXCEPTION 'Bank account fixture failed: %',v_bank; END IF;

  v_import:=public.main_workspace_import_bank_statement(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_bank->>'bank_account_id')::uuid,
    jsonb_build_array(
      jsonb_build_object(
        'date',v_refund.refund_date::text,
        'description','Customer refund bank debit',
        'reference',v_refund.reference,
        'amount',round(v_refund.amount_minor::numeric/100,2),
        'direction','debit',
        'sourceRow',1,
        'rawRow',jsonb_build_object('date',v_refund.refund_date::text,'description','Customer refund bank debit',
          'reference',v_refund.reference,'amount',round(v_refund.amount_minor::numeric/100,2),'direction','debit')
      ),
      jsonb_build_object(
        'date','2026-11-29',
        'description','Supplier bill payment Bank Match Supplier',
        'reference','SUP-BANK-MATCH-001',
        'amount',543.21,
        'direction','debit',
        'sourceRow',2,
        'rawRow',jsonb_build_object('date','2026-11-29','description','Supplier bill payment Bank Match Supplier',
          'reference','SUP-BANK-MATCH-001','amount',543.21,'direction','debit')
      )
    ),
    1000,447.79,least(v_refund.refund_date,'2026-11-29'::date),greatest(v_refund.refund_date,'2026-11-29'::date),
    '99999999-9999-4999-8999-999999999991'
  );
  IF v_import->>'ok'<>'true' THEN RAISE EXCEPTION 'Bank statement import failed: %',v_import; END IF;

  v_adjustment:=public.main_workspace_record_bank_reconciliation_adjustment(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_import->>'import_id')::uuid,
    100,'Unlisted bank interest credit','99999999-9999-4999-8999-999999999994'
  );
  IF v_adjustment->>'ok'<>'true' OR v_adjustment->>'ledger_posted'<>'false' THEN
    RAISE EXCEPTION 'Authorized reconciliation-only adjustment failed: %',v_adjustment;
  END IF;
  v_adjustment:=public.main_workspace_record_bank_reconciliation_adjustment(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_import->>'import_id')::uuid,
    100,'Unlisted bank interest credit','99999999-9999-4999-8999-999999999994'
  );
  IF v_adjustment->>'ok'<>'true' OR v_adjustment->>'duplicate'<>'true' THEN
    RAISE EXCEPTION 'Reconciliation adjustment retry was not idempotent: %',v_adjustment;
  END IF;

  v_reconcile:=public.main_workspace_reconcile_bank_import(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_import->>'import_id')::uuid
  );
  IF v_reconcile->>'ok'<>'true' OR v_reconcile->>'status'<>'needs_review'
    OR (v_reconcile->>'unresolved_transactions')::integer<>2 THEN
    RAISE EXCEPTION 'Balanced statement with unresolved rows must remain in review: %',v_reconcile;
  END IF;

  v_suggestions:=public.main_workspace_suggest_bank_matches(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_import->>'import_id')::uuid
  );
  IF v_suggestions->>'ok'<>'true' OR (v_suggestions->>'suggestions')::integer<>2 THEN
    RAISE EXCEPTION 'Refund and supplier bill matches were not uniquely suggested: %',v_suggestions;
  END IF;

  SELECT id,matched_refund_id INTO v_transaction_id,v_matched_refund_id
  FROM public.bank_statement_transactions
  WHERE import_id=(v_import->>'import_id')::uuid AND matched_refund_id IS NOT NULL;
  IF v_matched_refund_id IS DISTINCT FROM v_refund.id THEN
    RAISE EXCEPTION 'Refund suggestion linked the wrong refund: expected %, got %',v_refund.id,v_matched_refund_id;
  END IF;
  v_confirm:=public.main_workspace_confirm_bank_match(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_transaction_id
  );
  IF v_confirm->>'ok'<>'true' OR NOT EXISTS(
    SELECT 1 FROM public.bank_statement_transactions
    WHERE id=v_transaction_id AND status='matched'
  ) THEN RAISE EXCEPTION 'Refund match confirmation failed: %',v_confirm; END IF;
  v_confirm:=public.main_workspace_confirm_bank_match(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_transaction_id
  );
  IF v_confirm->>'ok'<>'true' OR v_confirm->>'duplicate'<>'true' THEN
    RAISE EXCEPTION 'Refund match retry was not idempotent: %',v_confirm;
  END IF;

  SELECT id INTO v_transaction_id
  FROM public.bank_statement_transactions
  WHERE import_id=(v_import->>'import_id')::uuid AND matched_purchase_bill_id IS NOT NULL;
  v_reject:=public.main_workspace_reject_bank_match(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_transaction_id
  );
  IF v_reject->>'ok'<>'true' OR NOT EXISTS(
    SELECT 1 FROM public.bank_statement_transactions
    WHERE id=v_transaction_id AND status='unmatched' AND matched_purchase_bill_id IS NULL
  ) THEN RAISE EXCEPTION 'Supplier bill suggestion was not returned to unmatched queue: %',v_reject; END IF;
  v_reject:=public.main_workspace_reject_bank_match(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_transaction_id
  );
  IF v_reject->>'ok'<>'true' OR v_reject->>'duplicate'<>'true' THEN
    RAISE EXCEPTION 'Reject suggestion retry was not idempotent: %',v_reject;
  END IF;
  v_suggestions:=public.main_workspace_suggest_bank_matches(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_import->>'import_id')::uuid
  );
  IF v_suggestions->>'ok'<>'true' OR (v_suggestions->>'suggestions')::integer<>1 THEN
    RAISE EXCEPTION 'Rejected supplier bill was not safely re-suggested: %',v_suggestions;
  END IF;

  SELECT id,matched_purchase_bill_id INTO v_transaction_id,v_matched_refund_id
  FROM public.bank_statement_transactions
  WHERE import_id=(v_import->>'import_id')::uuid AND matched_purchase_bill_id IS NOT NULL;
  IF v_matched_refund_id IS DISTINCT FROM '88888888-8888-4888-8888-000000000007'::uuid THEN
    RAISE EXCEPTION 'Supplier bill suggestion linked the wrong bill: %',v_matched_refund_id;
  END IF;
  v_confirm:=public.main_workspace_confirm_bank_match(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_transaction_id
  );
  IF v_confirm->>'ok'<>'true' OR NOT EXISTS(
    SELECT 1 FROM public.bank_statement_transactions
    WHERE id=v_transaction_id AND status='matched'
  ) THEN RAISE EXCEPTION 'Supplier bill match confirmation failed: %',v_confirm; END IF;
  v_confirm:=public.main_workspace_confirm_bank_match(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',v_transaction_id
  );
  IF v_confirm->>'ok'<>'true' OR v_confirm->>'duplicate'<>'true' THEN
    RAISE EXCEPTION 'Supplier bill match retry was not idempotent: %',v_confirm;
  END IF;

  v_reconcile:=public.main_workspace_reconcile_bank_import(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',(v_import->>'import_id')::uuid
  );
  IF v_reconcile->>'ok'<>'true' OR v_reconcile->>'status'<>'reconciled'
    OR (v_reconcile->>'unresolved_transactions')::integer<>0
    OR abs((v_reconcile->>'difference')::numeric)>=0.01 THEN
    RAISE EXCEPTION 'Fully matched and balanced statement did not reconcile: %',v_reconcile;
  END IF;
END
$bank_refund_match$;
RESET ROLE;

SET ROLE authenticated;
DO $invoice_rpc_privileges$
BEGIN
  IF has_function_privilege('authenticated','public.global_issue_invoice(uuid,uuid,uuid,jsonb,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.global_record_invoice_refund(uuid,uuid,uuid,bigint,text,date,text,text,text,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.global_list_invoice_reconciliation(uuid,uuid,integer)','EXECUTE')
    OR has_table_privilege('authenticated','global.invoice_number_sequences','SELECT')
    OR has_table_privilege('authenticated','global.invoice_number_sequences','INSERT') THEN
    RAISE EXCEPTION 'Authenticated role can access privileged Global invoice issuance functions or sequence table';
  END IF;
END
$invoice_rpc_privileges$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SELECT set_config('request.jwt.claim.role','',false);

SELECT 'PASS GB invoice numbering, VAT snapshot, immutability, payment/refund ledger, reconciliation and non-GB fail-closed issuance' AS result;
