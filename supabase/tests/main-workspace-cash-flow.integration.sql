\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration coverage for classified direct cash-flow reporting.
begin;

set session_replication_role = replica;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
values ('77777777-7777-4777-8777-777777777777','cash-flow-regression@example.test','{}'::jsonb,'{}'::jsonb)
on conflict(id) do nothing;
set session_replication_role = origin;

select set_config('request.jwt.claim.sub','77777777-7777-4777-8777-777777777777',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,email,full_name,role,workspace_id)
values ('77777777-7777-4777-8777-777777777777','cash-flow-regression@example.test','Cash Flow Regression','admin','workspace-cash-flow-regression')
on conflict(id) do update set role='admin',workspace_id='workspace-cash-flow-regression';
select set_config('request.jwt.claim.role','authenticated',true);

insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,workspace_type,created_by)
values ('workspace-cash-flow-regression','IN','en-IN','INR','business','77777777-7777-4777-8777-777777777777')
on conflict(workspace_id) do nothing;

insert into public.accounting_accounts(
 id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active,cash_flow_activity
) values
 ('77777777-7777-4777-8777-000000000001','workspace-cash-flow-regression',gen_random_uuid(),'1000','Regression Cash','asset','debit',true,'cash'),
 ('77777777-7777-4777-8777-000000000002','workspace-cash-flow-regression',gen_random_uuid(),'4000','Regression Revenue','revenue','credit',true,'operating'),
 ('77777777-7777-4777-8777-000000000003','workspace-cash-flow-regression',gen_random_uuid(),'6000','Regression Expense','expense','debit',true,'operating'),
 ('77777777-7777-4777-8777-000000000004','workspace-cash-flow-regression',gen_random_uuid(),'1500','Regression Fixed Asset','asset','debit',true,'investing'),
 ('77777777-7777-4777-8777-000000000005','workspace-cash-flow-regression',gen_random_uuid(),'3000','Regression Equity','equity','credit',true,'financing'),
 ('77777777-7777-4777-8777-000000000006','workspace-cash-flow-regression',gen_random_uuid(),'9999','Regression Unclassified Expense','expense','debit',true,'unclassified'),
 ('77777777-7777-4777-8777-000000000007','workspace-cash-flow-regression',gen_random_uuid(),'1590','Regression Accumulated Depreciation','asset','debit',true,'investing')
on conflict(id) do nothing;

do $$
declare
 v_workspace text:='workspace-cash-flow-regression';
 v_cash uuid:='77777777-7777-4777-8777-000000000001';
 v_revenue uuid:='77777777-7777-4777-8777-000000000002';
 v_expense uuid:='77777777-7777-4777-8777-000000000003';
 v_fixed_asset uuid:='77777777-7777-4777-8777-000000000004';
 v_equity uuid:='77777777-7777-4777-8777-000000000005';
 v_unclassified uuid:='77777777-7777-4777-8777-000000000006';
 v_accumulated_depreciation uuid:='77777777-7777-4777-8777-000000000007';
 v_from date:=date_trunc('month',current_date)::date;
 v_to date:=current_date;
 v_result jsonb;
 v_report jsonb;
 v_id uuid;
 v_key uuid;
begin
 -- Prior-period opening cash: INR 500.
 v_key:='77777777-7777-4777-8777-111111111111';
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_from-1,'Opening cash','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',500,'credit',0),
                    jsonb_build_object('account_id',v_equity,'debit',0,'credit',500)),v_key);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Opening journal failed: %',v_result; end if;
 v_id:=(v_result->>'entry_id')::uuid;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,v_id);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Opening journal post failed: %',v_result; end if;

 -- Current-period operating inflow +200.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Cash sale','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',200,'credit',0),
                    jsonb_build_object('account_id',v_revenue,'debit',0,'credit',200)),
  '77777777-7777-4777-8777-111111111112');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Cash sale journal failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Cash sale post failed: %',v_result; end if;

 -- Current-period operating outflow -50.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Cash expense','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_expense,'debit',50,'credit',0),
                    jsonb_build_object('account_id',v_cash,'debit',0,'credit',50)),
  '77777777-7777-4777-8777-111111111113');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Cash expense journal failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Cash expense post failed: %',v_result; end if;

 -- Investing outflow -100.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Fixed asset purchase','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_fixed_asset,'debit',100,'credit',0),
                    jsonb_build_object('account_id',v_cash,'debit',0,'credit',100)),
  '77777777-7777-4777-8777-111111111114');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Fixed asset journal failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Fixed asset post failed: %',v_result; end if;

 -- Financing inflow +75.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Owner contribution','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_cash,'debit',75,'credit',0),
                    jsonb_build_object('account_id',v_equity,'debit',0,'credit',75)),
  '77777777-7777-4777-8777-111111111115');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Owner contribution journal failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Owner contribution post failed: %',v_result; end if;

 -- A non-cash depreciation journal must not be misreported as cash movement.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Non-cash depreciation','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_expense,'debit',10,'credit',0),
                    jsonb_build_object('account_id',v_accumulated_depreciation,'debit',0,'credit',10)),
  '77777777-7777-4777-8777-111111111117');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Non-cash journal failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Non-cash post failed: %',v_result; end if;

 -- Unclassified cash outflow -20 must be visible, not silently hidden.
 v_result:=public.main_workspace_create_journal_entry(v_workspace,v_to,'Unclassified cash expense','INR',
  jsonb_build_array(jsonb_build_object('account_id',v_unclassified,'debit',20,'credit',0),
                    jsonb_build_object('account_id',v_cash,'debit',0,'credit',20)),
  '77777777-7777-4777-8777-111111111116');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Unclassified journal failed: %',v_result; end if;
 v_result:=public.main_workspace_post_journal_entry(v_workspace,(v_result->>'entry_id')::uuid);
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Unclassified post failed: %',v_result; end if;

 v_report:=public.main_workspace_cash_flow_statement(v_workspace,v_from,v_to);
 if coalesce((v_report->>'ok')::boolean,false) is not true then raise exception 'Cash flow report failed: %',v_report; end if;
 if (v_report->>'opening_cash')::numeric<>500
   or (v_report->>'closing_cash')::numeric<>605
   or (v_report->>'net_change_cash')::numeric<>105
   or (v_report->'operating'->>'net_cash_flow')::numeric<>150
   or (v_report->'investing'->>'net_cash_flow')::numeric<>-100
   or (v_report->'financing'->>'net_cash_flow')::numeric<>75
   or (v_report->'unclassified'->>'net_cash_flow')::numeric<>-20
   or (v_report->>'classification_complete')::boolean is not false
   or (v_report->>'reconciled')::boolean is not true then
   raise exception 'Cash flow totals or reconciliation incorrect: %',v_report;
 end if;

 v_result:=public.main_workspace_set_account_cash_flow_activity(v_workspace,v_unclassified,'operating');
 if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Cash-flow classification update failed: %',v_result; end if;
 if not exists(
  select 1 from public.workspace_audit_events
  where workspace_id=v_workspace and action='accounting.cash_flow_classification_updated'
    and entity_id=v_unclassified::text
 ) then raise exception 'Cash-flow classification update did not create an audit event'; end if;
 v_report:=public.main_workspace_cash_flow_statement(v_workspace,v_from,v_to);
 if (v_report->'operating'->>'net_cash_flow')::numeric<>130
   or (v_report->'unclassified'->>'net_cash_flow')::numeric<>0
   or (v_report->>'classification_complete')::boolean is not true
   or (v_report->>'reconciled')::boolean is not true then
   raise exception 'Updated classification did not reconcile: %',v_report;
 end if;

 v_result:=public.main_workspace_set_account_cash_flow_activity(v_workspace,v_revenue,'cash');
 if v_result->>'reason' is distinct from 'cash_account_must_be_asset' then
   raise exception 'Non-asset account was incorrectly accepted as cash: %',v_result;
 end if;
 if public.main_workspace_cash_flow_statement('workspace-india-regression',v_from,v_to)->>'reason' is distinct from 'forbidden' then
  raise exception 'Cross-workspace cash flow statements must be denied';
 end if;
end;
$$;

select 'PASS Main Workspace cash flow opening/closing balances, operating/investing/financing classification, unclassified warnings, mapping update and reconciliation';

rollback;
