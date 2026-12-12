\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;
insert into auth.users(id,email) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000002','business-task-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000006','hr-colleague@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000004','hr-accountant@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000005','hr-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test')
on conflict(id) do nothing;
set local session_replication_role=origin;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000001','admin','qa-contracts','business-task-owner@example.test','Task owner'),
 ('eeeeeeee-0000-4000-8000-000000000002','admin','qa-contracts','business-task-staff@example.test','Task staff'),
 ('eeeeeeee-0000-4000-8000-000000000006','employee','qa-contracts','hr-colleague@example.test','Other employee'),
 ('eeeeeeee-0000-4000-8000-000000000004','accountant','qa-contracts','hr-accountant@example.test','QA Accountant'),
 ('eeeeeeee-0000-4000-8000-000000000005','employee','qa-contracts','hr-staff@example.test','QA Employee'),
 ('eeeeeeee-0000-4000-8000-000000000003','admin','qa-contract-other','business-task-outsider@example.test','Outside owner');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by) values
 ('qa-contracts','IN','en-IN','INR','eeeeeeee-0000-4000-8000-000000000001'),
 ('qa-contract-other','SG','en-SG','SGD','eeeeeeee-0000-4000-8000-000000000003');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test','qa-contracts','pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test','qa-contract-other','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 select workspace_id||id::text,workspace_id,id,case when workspace_id='qa-contracts'
   then 'eeeeeeee-0000-4000-8000-000000000001'::uuid else id end,email,full_name,role,'active'
 from public.profiles where workspace_id in ('qa-contracts','qa-contract-other') on conflict do nothing;

insert into public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active) values
 ('44444444-0000-4000-8000-000000000001','qa-contracts',gen_random_uuid(),'9841','Payroll expense','expense','debit',true),
 ('44444444-0000-4000-8000-000000000002','qa-contracts',gen_random_uuid(),'9842','Wages payable','liability','credit',true),
 ('44444444-0000-4000-8000-000000000003','qa-contracts',gen_random_uuid(),'9843','Statutory payable','liability','credit',true);
insert into public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active) values
 ('44444444-0000-4000-8000-000000000004','qa-contracts',gen_random_uuid(),'9850','Equipment','asset','debit',true),
 ('44444444-0000-4000-8000-000000000005','qa-contracts',gen_random_uuid(),'9851','Accumulated depreciation','asset','credit',true);
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare w text:='qa-contracts'; expense uuid:='44444444-0000-4000-8000-000000000001';
 wages uuid:='44444444-0000-4000-8000-000000000002'; journal jsonb; totals jsonb; row jsonb; acquired jsonb; depreciation jsonb; repeated jsonb; asset uuid:=gen_random_uuid(); claim uuid:=gen_random_uuid(); claim_input jsonb;
begin
 perform public.main_workspace_save_budget(w,'2026-01-01',expense,200);
 journal:=public.main_workspace_create_journal_entry(w,'2026-01-15','Budget fixture','INR',
 jsonb_build_array(jsonb_build_object('account_id',expense,'debit',125),jsonb_build_object('account_id',wages,'credit',125)),gen_random_uuid());
 if journal->>'ok' is distinct from 'true' then raise exception 'draft failed: %',journal;end if;
 totals:=public.main_workspace_budget_report(w,'2026-01-01');
 if totals#>>'{accounts,0,actual}' <> '0' then raise exception 'draft included in actuals';end if;
 if public.main_workspace_post_journal_entry(w,(journal->>'entry_id')::uuid)->>'ok' is distinct from 'true' then raise exception 'posting failed';end if;
 select value into strict row from jsonb_array_elements(public.main_workspace_budget_report(w,'2026-01-01')->'accounts') where value->>'id'=expense::text;
 if (row->>'actual')::numeric is distinct from 125 or (row->>'variance')::numeric is distinct from -75
  or row#>>'{entries,0,entry_id}' is distinct from journal->>'entry_id' then raise exception 'incorrect amount or journal evidence: %',row;end if;
 acquired:=public.main_workspace_create_journal_entry(w,'2026-01-01','Equipment purchase','INR',
  '[{"account_id":"44444444-0000-4000-8000-000000000004","debit":1000},{"account_id":"44444444-0000-4000-8000-000000000002","credit":1000}]',gen_random_uuid());
 if acquired->>'ok' is distinct from 'true' or public.main_workspace_post_journal_entry(w,(acquired->>'entry_id')::uuid)->>'ok' is distinct from 'true' then raise exception 'acquisition posting failed';end if;
 perform public.main_workspace_fixed_asset(w,'register',asset,jsonb_build_object('entry',acquired->>'entry_id','name','Sample equipment','cost',1000,'residual',100,'months',12,
 'starts_on','2026-01-01','expense',expense,'accumulated','44444444-0000-4000-8000-000000000005'));
 if (public.main_workspace_fixed_asset(w,'preview',asset,'{"period":"2026-01-01"}')->>'amount')::numeric<>75 then raise exception 'depreciation preview mismatch';end if;
 depreciation:=public.main_workspace_fixed_asset(w,'draft',asset,'{"period":"2026-01-01"}');
 repeated:=public.main_workspace_fixed_asset(w,'draft',asset,'{"period":"2026-01-01"}');
 if depreciation->>'ok' is distinct from 'true' or depreciation->>'entry_id' is distinct from repeated->>'entry_id' then raise exception 'depreciation retry failed: %, %',depreciation,repeated;end if;
 claim_input:='{"description":"Client site trip","date":"2026-01-10","amount":25}';
 perform public.main_workspace_expense_claim(w,'submit',claim,claim_input);
 perform public.main_workspace_expense_claim(w,'submit',claim,claim_input);
 begin
  perform public.main_workspace_expense_claim(w,'decide',claim,'{"status":"approved"}');
  raise exception 'self approval allowed';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000002',true);
 if public.main_workspace_expense_claim(w,'decide',claim,'{"status":"approved"}')->>'status' is distinct from 'approved' then raise exception 'independent decision failed';end if;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.workspace_expense_claims where id=claim) then raise exception 'claim leaked';end if;
 if exists(select 1 from public.workspace_financial_budgets where workspace_id=w) then raise exception 'budget leaked';end if;
 begin
  perform public.main_workspace_budget_report(w,'2026-01-01');
  raise exception 'report leaked';
 exception when insufficient_privilege then null;end;
end; $$;
rollback;
