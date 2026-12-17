\set ON_ERROR_STOP on
begin;

-- Load isolated balances into the existing two-workspace test fixture.
select id as forecast_entity,country_code as forecast_country,
  base_currency_code as forecast_functional_currency,default_tax_jurisdiction_id as forecast_jurisdiction
from global.legal_entities
where workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' and is_default
\gset

set local session_replication_role=replica;
insert into global.invoices(
 id,workspace_id,invoice_number,status,currency_code,issue_date,due_date,subtotal_minor,total_minor,
 amount_paid_minor,created_by,legal_entity_id,country_code,functional_currency_code,tax_jurisdiction_id
) values
 ('f0123456-1000-4000-8000-000000000001','cccccccc-cccc-4ccc-8ccc-cccccccccccc','FORECAST-1','partially_paid','CAD',
  current_date-45,current_date-20,10000,10000,4000,'66666666-6666-4666-8666-666666666666',
  :'forecast_entity',:'forecast_country',:'forecast_functional_currency',:'forecast_jurisdiction'),
 ('f0123456-1000-4000-8000-000000000002','cccccccc-cccc-4ccc-8ccc-cccccccccccc','FORECAST-2','draft','CAD',
  current_date,current_date+2,10000,10000,0,'66666666-6666-4666-8666-666666666666',
  :'forecast_entity',:'forecast_country',:'forecast_functional_currency',:'forecast_jurisdiction'),
 ('f0123456-1000-4000-8000-000000000003','cccccccc-cccc-4ccc-8ccc-cccccccccccc','FORECAST-3','issued','AED',
  current_date,current_date,2000,2000,0,'66666666-6666-4666-8666-666666666666',
  :'forecast_entity',:'forecast_country',:'forecast_functional_currency',:'forecast_jurisdiction');

insert into global.suppliers(id,workspace_id,name,created_by)
values ('f0123456-1000-4000-8000-000000000004','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Forecast Supplier','66666666-6666-4666-8666-666666666666');

insert into global.purchase_bills(
 workspace_id,supplier_id,supplier_invoice_number,purchase_date,due_date,currency_code,
 subtotal_minor,base_currency_code,base_subtotal_minor,fx_rate_numerator,fx_rate_denominator,
 fx_rate_date,fx_rate_source,amount_paid_minor,base_amount_paid_minor,base_outstanding_minor,status,idempotency_key,request_fingerprint,created_by,
 legal_entity_id,country_code,functional_currency_code,tax_jurisdiction_id
) values (
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','f0123456-1000-4000-8000-000000000004','FORECAST-BILL',
 current_date-40,current_date-35,'CAD',5000,'GBP',2500,1,2,current_date-40,'fixture',3000,1500,1000,
 'partially_paid','f0123456-1000-4000-8000-000000000005',md5('forecast-bill-fixture'),'66666666-6666-4666-8666-666666666666',
 :'forecast_entity',:'forecast_country',:'forecast_functional_currency',:'forecast_jurisdiction'
);

insert into global.expenses(
 workspace_id,category,amount_minor,currency_code,transaction_amount_minor,transaction_currency_code,expense_date,created_by,
 legal_entity_id,country_code,functional_currency_code,tax_jurisdiction_id
)
values
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Forecast expense',3000,'CAD',3000,'CAD',
  date_trunc('month',current_date)::date-1,'66666666-6666-4666-8666-666666666666',
  :'forecast_entity',:'forecast_country',:'forecast_functional_currency',:'forecast_jurisdiction'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Ongoing month',99900,'CAD',99900,'CAD',
  current_date,'66666666-6666-4666-8666-666666666666',
  :'forecast_entity',:'forecast_country',:'forecast_functional_currency',:'forecast_jurisdiction');

-- Synthetic issued and void credit notes. The return ledger is covered separately.
insert into global.supplier_credit_notes(
 workspace_id,purchase_return_id,supplier_id,supplier_name,credit_note_number,credit_date,currency_code,amount_minor,status,created_by
)
select 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',gen_random_uuid(),supplier_id,'Forecast Supplier',
       credit_note_number,current_date,currency_code,amount_minor,status,'66666666-6666-4666-8666-666666666666'
from (values
 ('f0123456-1000-4000-8000-000000000004'::uuid,'AGE-CAD','CAD',300,'issued'),
 ('f0123456-1000-4000-8000-000000000004'::uuid,'AGE-USD','USD',700,'issued'),
 ('f0123456-1000-4000-8000-000000000004'::uuid,'AGE-VOID','USD',900,'void'),
 (null::uuid,'AGE-UNLINKED','USD',100,'issued')
) credits(supplier_id,credit_note_number,currency_code,amount_minor,status);
set local session_replication_role=origin;

select set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;

do $$
declare
  forecast jsonb;
  cad jsonb;
  aed jsonb;
  ageing jsonb;
  supplier_id constant text := 'f0123456-1000-4000-8000-000000000004';
  supplier_row jsonb;
  plan jsonb;
  scenario_id uuid;
  target_id uuid;
begin
  forecast:=public.main_workspace_cashflow_forecast('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  select value into cad from jsonb_array_elements(forecast->'forecast')
    where value->>'currency'='CAD' and (value->>'month')::date=date_trunc('month',current_date)::date;
  select value into aed from jsonb_array_elements(forecast->'forecast')
    where value->>'currency'='AED' and (value->>'month')::date=date_trunc('month',current_date)::date;
  if (cad->>'expected_receivables')::numeric is distinct from 60
    or (cad->>'expected_payables')::numeric is distinct from 20
    or (cad->>'projected_expenses')::numeric is distinct from 10
    or (cad->>'projected_net')::numeric is distinct from 30
    or (cad->>'expense_sample_count')::int is distinct from 1 then
    raise exception 'Cash-flow forecast amounts failed to reconcile: %',cad;
  end if;
  if (aed->>'expected_receivables')::numeric is distinct from 20
    or aed->>'projected_net' is not null then
    raise exception 'Missing expense coverage must keep net unknown: %',aed;
  end if;
  if public.main_workspace_cashflow_forecast('dddddddd-dddd-4ddd-8ddd-dddddddddddd')->>'reason'
    is distinct from 'forbidden' then
    raise exception 'Cross-workspace forecast request must be denied';
  end if;

  ageing:=public.main_workspace_party_balance_aging('cccccccc-cccc-4ccc-8ccc-cccccccccccc',current_date);
  if ageing->>'ok' is distinct from 'true' or not exists (
    select 1 from jsonb_array_elements(ageing->'accounts_receivable') ar
    where ar->>'currency_code'='CAD' and ar->>'overdue_1_30_minor'='6000'
      and ar->>'outstanding_minor'='6000' and ar->>'payment_ledger_difference_minor'='4000'
  ) then raise exception 'Outstanding receivable or missing-payment reconciliation is incorrect: %',ageing; end if;

  select value into supplier_row from jsonb_array_elements(ageing->'accounts_payable')
  where value->>'party_id'=supplier_id and value->>'currency_code'='CAD';
  if not coalesce(supplier_row @> '{"overdue_31_60_minor":2000,"supplier_credit_minor":300,"net_payable_after_credits_minor":1700,"payment_ledger_difference_minor":3000}',false) then
    raise exception 'Bill balance and same-currency credit did not reconcile: %',supplier_row;
  end if;

  select value into supplier_row from jsonb_array_elements(ageing->'accounts_payable')
  where value->>'party_id'=supplier_id and value->>'currency_code'='USD';
  if not coalesce(supplier_row @> '{"outstanding_minor":0,"supplier_credit_minor":700,"net_payable_after_credits_minor":0,"credit_surplus_minor":700}',false) then
    raise exception 'Credit-only USD balance or void-note exclusion is incorrect: %',supplier_row;
  end if;
  if not exists (select 1 from jsonb_array_elements(ageing->'accounts_payable') ap
    where ap @> '{"party_id":null,"party_name":"Forecast Supplier","currency_code":"USD","credit_surplus_minor":100}') then
    raise exception 'Unlinked credit note disappeared or was assigned to another supplier';
  end if;
  if public.main_workspace_party_balance_aging('dddddddd-dddd-4ddd-8ddd-dddddddddddd')->>'ok' is distinct from 'false' then
    raise exception 'Cross-workspace ageing request must be denied';
  end if;

  plan:=public.main_workspace_forecast_plan(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','save_scenario',
    jsonb_build_object('name','Conservative','receivables_adjustment_pct',-10,
      'payables_adjustment_pct',10,'expenses_adjustment_pct',15));
  if plan->>'ok' is distinct from 'true' then raise exception 'Scenario save failed: %',plan; end if;
  scenario_id:=(plan->>'id')::uuid;

  plan:=public.main_workspace_forecast_plan(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','save_target',
    jsonb_build_object('month',date_trunc('month',current_date)::date,
      'currency_code','CAD','target_net',25));
  if plan->>'ok' is distinct from 'true' then raise exception 'Target save failed: %',plan; end if;
  target_id:=(plan->>'id')::uuid;

  plan:=public.main_workspace_forecast_plan(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','save_target',
    jsonb_build_object('month',date_trunc('month',current_date)::date,
      'currency_code','CAD','target_net',30));
  if plan->>'ok' is distinct from 'true' or (select count(*) from public.workspace_cashflow_targets
    where workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' and month=date_trunc('month',current_date)::date and currency_code='CAD')<>1 then
    raise exception 'Target update must upsert the same month and currency';
  end if;

  plan:=public.main_workspace_forecast_plan(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','list','{}'::jsonb);
  if not (plan->'scenarios' @> jsonb_build_array(jsonb_build_object('id',scenario_id))) then
    raise exception 'Saved scenario is missing from the workspace plan list';
  end if;
  if not (plan->'targets' @> jsonb_build_array(jsonb_build_object('id',target_id,'target_net',30))) then
    raise exception 'Saved target is missing or has the wrong value';
  end if;
  if public.main_workspace_forecast_plan(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd','save_scenario',
    jsonb_build_object('name','Forbidden','receivables_adjustment_pct',0,
      'payables_adjustment_pct',0,'expenses_adjustment_pct',0))->>'reason' is distinct from 'forbidden' then
    raise exception 'Cross-workspace forecast plan write must be denied';
  end if;
  if has_table_privilege('authenticated','public.workspace_cashflow_targets','INSERT') then
    raise exception 'Authenticated clients must not directly write forecast targets';
  end if;
end $;

rollback;
select 'PASS partial receipts, supplier balances, currency separation, sealed workspace scope and expense coverage';
