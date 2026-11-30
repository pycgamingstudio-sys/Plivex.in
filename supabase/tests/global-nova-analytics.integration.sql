\set ON_ERROR_STOP on
-- Isolated disposable-DB fixtures for the Global Main Workspace analytics RPC.
INSERT INTO auth.users (id,email,raw_user_meta_data,raw_app_meta_data)
VALUES
 ('a1000000-0000-4000-8000-000000000001','nova-analytics-owner@example.test','{}'::jsonb,'{}'::jsonb),
 ('a1000000-0000-4000-8000-000000000002','nova-analytics-other@example.test','{}'::jsonb,'{}'::jsonb),
 ('a1000000-0000-4000-8000-000000000003','nova-analytics-employee@example.test','{}'::jsonb,'{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

SET ROLE service_role;
INSERT INTO global.workspaces(id,name,country_code,locale_code,currency_code,created_by)
VALUES
 ('a2000000-0000-4000-8000-000000000001','Nova Analytics A','GB','en-GB','GBP','a1000000-0000-4000-8000-000000000001'),
 ('a2000000-0000-4000-8000-000000000002','Nova Analytics B','US','en-US','USD','a1000000-0000-4000-8000-000000000002');
INSERT INTO global.workspace_members(workspace_id,user_id,role,status)
VALUES
 ('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','owner','active'),
 ('a2000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000002','owner','active'),
 ('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000003','employee','active');

INSERT INTO global.suppliers(id,workspace_id,name,created_by)
VALUES ('a9000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Supplier Analytics A','a1000000-0000-4000-8000-000000000001');

INSERT INTO global.products(id,workspace_id,name,unit,currency_code,purchase_cost_minor,created_by)
VALUES
 ('a3000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Analytics Product A','kg','GBP',1000,'a1000000-0000-4000-8000-000000000001'),
 ('a3000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','Analytics Product B','unit','USD',0,'a1000000-0000-4000-8000-000000000002');

INSERT INTO global.warehouses(id,workspace_id,code,name,is_default,created_by)
VALUES
 ('a4000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','MAIN','Main Warehouse',true,'a1000000-0000-4000-8000-000000000001');

INSERT INTO global.warehouse_stock_levels(workspace_id,warehouse_id,product_id,quantity,reorder_level)
VALUES
 ('a2000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001',2,5);
INSERT INTO global.stock_levels(workspace_id,product_id,quantity,reorder_level)
VALUES ('a2000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001',2,5)
ON CONFLICT (workspace_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity,reorder_level=EXCLUDED.reorder_level;

INSERT INTO global.inventory_batches(id,workspace_id,warehouse_id,product_id,batch_number,quantity,unit_cost_minor,expires_on)
VALUES
 ('a5000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001','EXPIRED-A',3,100,current_date-1),
 ('a5000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001','EXPIRING-A',4,100,current_date+10);

INSERT INTO global.stock_movements(workspace_id,product_id,movement_type,quantity_delta,created_by)
VALUES ('a2000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001','receipt',2,'a1000000-0000-4000-8000-000000000001');

INSERT INTO global.warehouse_stock_movements(
  workspace_id,warehouse_id,product_id,movement_type,quantity_delta,reference_type,reference_id,created_by
) VALUES (
  'a2000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001',
  'a3000000-0000-4000-8000-000000000001','receipt',2,'purchase_receipt',
  'a6000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001'
);

INSERT INTO global.invoices(
  id,workspace_id,invoice_number,status,currency_code,issue_date,due_date,subtotal_minor,discount_minor,tax_minor,total_minor,amount_paid_minor,created_by
) VALUES
 ('a7000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','NOVA-A-001','draft','GBP',current_date-10,current_date-1,10000,0,0,10000,2000,'a1000000-0000-4000-8000-000000000001'),
 ('a7000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','NOVA-A-002','draft','GBP',current_date-5,current_date-1,5000,0,0,5000,5000,'a1000000-0000-4000-8000-000000000001'),
 ('a7000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000002','NOVA-B-001','draft','USD',current_date-5,current_date+5,25000,0,0,25000,0,'a1000000-0000-4000-8000-000000000002'),
 ('a7000000-0000-4000-8000-000000000004','a2000000-0000-4000-8000-000000000001','NOVA-A-003','draft','GBP',current_date-2,current_date+10,3000,0,0,3000,0,'a1000000-0000-4000-8000-000000000001');

INSERT INTO global.invoice_items(
  id,workspace_id,invoice_id,product_id,description,quantity,unit_price_minor,discount_minor,tax_rate_bps,tax_minor,line_total_minor,sort_order
) VALUES
 ('a7100000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001','Analytics item A1',2,5000,0,0,0,10000,1),
 ('a7100000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000002','a3000000-0000-4000-8000-000000000001','Analytics item A2',1,5000,0,0,0,5000,1),
 ('a7100000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000002','a7000000-0000-4000-8000-000000000003','a3000000-0000-4000-8000-000000000002','Analytics item B1',1,25000,0,0,0,25000,1),
 ('a7100000-0000-4000-8000-000000000004','a2000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000004','a3000000-0000-4000-8000-000000000001','Analytics item A3',1,3000,0,0,0,3000,1);

-- Issue the first three invoices while their line items are still editable.
UPDATE global.invoices SET status='issued' WHERE id='a7000000-0000-4000-8000-000000000001';
UPDATE global.invoices SET status='paid' WHERE id='a7000000-0000-4000-8000-000000000002';
UPDATE global.invoices SET status='issued' WHERE id='a7000000-0000-4000-8000-000000000003';

DO $cost_snapshot$
DECLARE old_cost bigint; draft_cost bigint;
BEGIN
  SELECT unit_cost_minor INTO old_cost FROM global.invoice_items WHERE id='a7100000-0000-4000-8000-000000000001';
  SELECT unit_cost_minor INTO draft_cost FROM global.invoice_items WHERE id='a7100000-0000-4000-8000-000000000004';
  IF old_cost<>1000 OR draft_cost IS NOT NULL THEN
    RAISE EXCEPTION 'Issued line must snapshot cost and draft line must not: old %, draft %',old_cost,draft_cost;
  END IF;
  UPDATE global.products SET purchase_cost_minor=2000 WHERE id='a3000000-0000-4000-8000-000000000001' AND workspace_id='a2000000-0000-4000-8000-000000000001';
  UPDATE global.invoices SET status='issued' WHERE id='a7000000-0000-4000-8000-000000000004' AND workspace_id='a2000000-0000-4000-8000-000000000001';
  SELECT unit_cost_minor INTO old_cost FROM global.invoice_items WHERE id='a7100000-0000-4000-8000-000000000001';
  SELECT unit_cost_minor INTO draft_cost FROM global.invoice_items WHERE id='a7100000-0000-4000-8000-000000000004';
  IF old_cost<>1000 OR draft_cost<>2000 THEN
    RAISE EXCEPTION 'Cost snapshot must be immutable and captured at issue: old %, newly issued %',old_cost,draft_cost;
  END IF;
END
$cost_snapshot$;

INSERT INTO global.expenses(workspace_id,category,amount_minor,currency_code,expense_date,created_by)
VALUES
 ('a2000000-0000-4000-8000-000000000001','Office',1500,'GBP',current_date-15,'a1000000-0000-4000-8000-000000000001'),
 ('a2000000-0000-4000-8000-000000000002','Travel',2200,'USD',current_date-15,'a1000000-0000-4000-8000-000000000002');

INSERT INTO global.purchase_bills(
  id,workspace_id,supplier_id,supplier_invoice_number,purchase_date,due_date,currency_code,
  subtotal_minor,total_minor,base_currency_code,base_subtotal_minor,base_total_minor,
  fx_rate_numerator,fx_rate_denominator,fx_rate_date,fx_rate_source,base_outstanding_minor,
  status,idempotency_key,request_fingerprint,created_by
) VALUES (
  'aa000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001',
  'a9000000-0000-4000-8000-000000000001','SUP-A-001',current_date-10,current_date-1,'GBP',
  9000,9000,'GBP',9000,9000,1,1,current_date,'same-currency',9000,
  'posted','ab000000-0000-4000-8000-000000000001',repeat('a',32),'a1000000-0000-4000-8000-000000000001'
);

INSERT INTO global.purchase_orders(id,workspace_id,supplier_name,status,currency_code,order_date,expected_date,created_by)
VALUES
 ('a8000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Supplier A','ordered','GBP',current_date-10,current_date-1,'a1000000-0000-4000-8000-000000000001');
INSERT INTO global.purchase_order_items(workspace_id,purchase_order_id,product_id,quantity_ordered,quantity_received,unit_cost_minor)
VALUES ('a2000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001',10,2,1000);
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',false);
DO $owner_analytics$
DECLARE result jsonb; row jsonb;
BEGIN
  result := public.global_workspace_nova_analytics('a2000000-0000-4000-8000-000000000001',6);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'Owner analytics denied: %',result; END IF;
  IF result->'coverage'->>'invoice_record_count'<>'3'
     OR result->'coverage'->>'expense_record_count'<>'1'
     OR result->'coverage'->>'active_product_count'<>'1'
     OR result->'coverage'->>'purchase_order_count'<>'1' THEN
    RAISE EXCEPTION 'Analytics coverage leaked or omitted workspace records: %',result->'coverage';
  END IF;
  IF result->'sales'->'monthlyInvoiceTotals' IS DISTINCT FROM result->'sales'->'monthly' THEN
    RAISE EXCEPTION 'Sales alias consumed by Nova prompts is inconsistent: %',result->'sales';
  END IF;
  IF jsonb_array_length(result->'sales'->'monthly')<>1
     OR result->'sales'->'monthly'->0->>'currency'<>'GBP'
     OR result->'sales'->'monthly'->0->>'sales_minor'<>'18000'
     OR result->'sales'->'monthly'->0->>'paid_minor'<>'7000' THEN
    RAISE EXCEPTION 'Sales aggregation or currency isolation failed: %',result->'sales';
  END IF;
  IF jsonb_array_length(result->'gross_profit_estimate')<>1
     OR result->'gross_profit_estimate'->0->>'currency'<>'GBP'
     OR result->'gross_profit_estimate'->0->>'revenue_minor'<>'18000'
     OR result->'gross_profit_estimate'->0->>'cost_of_goods_sold_minor'<>'5000'
     OR result->'gross_profit_estimate'->0->>'gross_profit_minor'<>'13000'
     OR result->'gross_profit_estimate'->0->>'coverage_status'<>'complete' THEN
    RAISE EXCEPTION 'Invoice-time product cost snapshots or gross-profit estimate failed: %',result->'gross_profit_estimate';
  END IF;
  IF jsonb_array_length(result->'receivables')<>1
     OR result->'receivables'->0->>'currency'<>'GBP'
     OR result->'receivables'->0->>'outstanding_minor'<>'11000'
     OR result->'receivables'->0->>'overdue_minor'<>'8000' THEN
    RAISE EXCEPTION 'Receivables aggregation failed: %',result->'receivables';
  END IF;
  IF result->'expenses'->'monthlyRecordedExpenses' IS DISTINCT FROM result->'expenses'->'monthly' THEN
    RAISE EXCEPTION 'Expense trend alias consumed by Nova prompts is inconsistent: %',result->'expenses';
  END IF;
  IF jsonb_array_length(result->'expenses'->'monthly')<>1
     OR result->'expenses'->'monthly'->0->>'expenses_minor'<>'1500' THEN
    RAISE EXCEPTION 'Expense aggregation failed: %',result->'expenses';
  END IF;
  IF (result->'inventory'->>'low_stock_count')::integer<>1
     OR (result->'inventory'->>'expired_batch_count')::integer<>1
     OR (result->'inventory'->>'expiring_within_30_days_count')::integer<>1
     OR (result->'inventory'->>'active_warehouse_count')::integer<>1 THEN
    RAISE EXCEPTION 'Inventory analytics failed: %',result->'inventory';
  END IF;
  IF jsonb_array_length(result->'purchase_bills')<>1
     OR result->'purchase_bills'->0->>'currency'<>'GBP'
     OR result->'purchase_bills'->0->>'outstanding_minor'<>'9000'
     OR result->'purchase_bills'->0->>'overdue_bill_count'<>'1'
     OR result->'coverage'->>'purchase_bill_count'<>'1' THEN
    RAISE EXCEPTION 'Supplier purchase-bill analytics failed: %',result->'purchase_bills';
  END IF;
  IF jsonb_array_length(result->'purchasing')<>1
     OR result->'purchasing'->0->>'overdue_purchase_order_count'<>'1'
     OR result->'purchasing'->0->>'outstanding_value_minor'<>'8000' THEN
    RAISE EXCEPTION 'Procurement analytics failed: %',result->'purchasing';
  END IF;
  IF jsonb_array_length(result->'insights')<4 THEN
    RAISE EXCEPTION 'Expected overdue, low-stock, expiry and procurement insights: %',result->'insights';
  END IF;
  IF jsonb_array_length(result->'cashflow_forecast')<>3
     OR result->'cashflow_forecast'->0->>'currency'<>'GBP'
     OR result->'cashflow_forecast'->0->>'expected_payables_minor'<>'9000'
     OR result->'cashflow_forecast'->0->>'projected_net_minor'<>'-1500' THEN
    RAISE EXCEPTION 'Cashflow forecast must include posted supplier payables and remain currency-separated: %',result->'cashflow_forecast';
  END IF;
  IF jsonb_array_length(result->'actual_cash_movements')<>0
     OR result->'coverage'->>'bank_statement_transaction_count'<>'0' THEN
    RAISE EXCEPTION 'Analytics fabricated bank statement movements: %',result->'actual_cash_movements';
  END IF;
END
$owner_analytics$;

SELECT set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',false);
DO $workspace_b_profit_coverage$
DECLARE result jsonb;
BEGIN
  result := public.global_workspace_nova_analytics('a2000000-0000-4000-8000-000000000002',6);
  IF result->>'ok'<>'true'
     OR result->'gross_profit_estimate'->0->>'coverage_status'<>'incomplete_cost_snapshots'
     OR result->'gross_profit_estimate'->0->>'gross_profit_minor' IS NOT NULL THEN
    RAISE EXCEPTION 'Missing product cost must be reported as incomplete, not zero profit: %',result->'gross_profit_estimate';
  END IF;
END
$workspace_b_profit_coverage$;

DO $cross_workspace_denial$
DECLARE result jsonb;
BEGIN
  result := public.global_workspace_nova_analytics('a2000000-0000-4000-8000-000000000001',6);
  IF result->>'ok'<>'false' OR result->>'reason'<>'forbidden' THEN
    RAISE EXCEPTION 'Analytics RPC allowed cross-workspace access: %',result;
  END IF;
END
$cross_workspace_denial$;

SELECT set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',false);
DO $employee_denial$
DECLARE result jsonb;
BEGIN
  result := public.global_workspace_nova_analytics('a2000000-0000-4000-8000-000000000001',6);
  IF result->>'ok'<>'false' OR result->>'reason'<>'forbidden' THEN
    RAISE EXCEPTION 'Employee unexpectedly read finance analytics: %',result;
  END IF;
END
$employee_denial$;
RESET ROLE;
