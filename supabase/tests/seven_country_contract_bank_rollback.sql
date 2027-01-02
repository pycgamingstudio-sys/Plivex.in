-- Run as one transaction on a disposable copy of the Plivex schema.
-- No provider calls, no storage objects, no real signers or payments.
-- Only generated identities are used. Always roll back.
begin;
set local statement_timeout='35s';
create temporary table qa_results(country text, result jsonb) on commit drop;
do $qa$
declare x record; u uuid; tok text; chart uuid; bank uuid; data jsonb; approver uuid; rid uuid; w text; k uuid; c uuid; v uuid; r uuid; a jsonb; b jsonb; t uuid; step text;
begin
for x in select * from (values ('IN','INR','en-IN'),('GB','GBP','en-GB'),('US','USD','en-US'),('CA','CAD','en-CA'),('AU','AUD','en-AU'),('AE','AED','en-AE'),('SG','SGD','en-SG')) f(cc,cur,loc) loop
begin
step:='fixture';perform set_config('request.jwt.claim.sub','',true);u:=gen_random_uuid();k:=gen_random_uuid();c:=gen_random_uuid();v:=gen_random_uuid();r:=gen_random_uuid();
insert into auth.users(id,email,raw_user_meta_data) values(u,u::text||'@example.invalid','{}');
select workspace_id into strict w from profiles where id=u;
insert into workspace_settings(workspace_id,country_code,currency_code,locale_code,business_os_tasks_enabled,business_os_contracts_enabled,business_os_financial_intelligence_enabled) values(w,x.cc,x.cur,x.loc,true,true,true);
perform set_config('request.jwt.claim.sub',u::text,true);
step:='task';a:=main_workspace_task_command(w,'create_task','{"title":"QA task"}',k);
if a->>'ok' is distinct from 'true' then raise exception '%',a->>'reason';end if;
t:=(a->>'id')::uuid;
if t is null then raise exception 'Missing task id';end if;
step:='replay';b:=main_workspace_task_command(w,'create_task','{"title":"QA task"}',k);
if b->>'id' is distinct from t::text then raise exception 'task duplicate';end if;
step:='done';a:=main_workspace_task_command(w,'set_status',jsonb_build_object('task_id',t,'status','done','previous_status','todo'),gen_random_uuid());
if not exists(select 1 from workspace_tasks where id=t and status='done') then raise exception 'not complete %',a;end if;
step:='contract';perform main_workspace_contract_draft(w,'create',c,'{"title":"Test contract","body":"Example agreement for rollback verification only."}');
step:='revision';perform main_workspace_contract_draft(w,'revise',v,jsonb_build_object('contract_id',c,'body','Revised sample contract for rollback verification.'));
if (select count(*) from workspace_contract_versions where contract_id=c)<>2 then raise exception 'revision count';end if;
step:='signature request';a:=main_workspace_request_contract_signature(w,r,v,'Sample Signer','qa@example.invalid',5);
if a->>'ok' is distinct from 'true' then raise exception 'signature failed';end if;
step:='request replay';b:=main_workspace_request_contract_signature(w,r,v,'Sample Signer','qa@example.invalid',5);
if b->>'approval_id' is distinct from a->>'approval_id' or a->>'approval_id' is null then raise exception 'approval mismatch';end if;
rid:=(a->>'approval_id')::uuid;
step:='self approval';b:=main_workspace_decide_approval_v2(w,u,rid,'approve','qa');
if b->>'reason' is distinct from 'self_approval_blocked' then raise exception 'self %',b;end if;
step:='independent approver';approver:=gen_random_uuid();
perform set_config('request.jwt.claim.sub','',true);
insert into auth.users(id,email,raw_user_meta_data) values(approver,approver::text||'@example.invalid','{}');
insert into workspace_members(membership_key,workspace_id,owner_id,user_id,email,role,status,accepted_at,activated_at) values(w||':'||approver::text,w,u,approver,approver::text||'@example.invalid','admin','active',now(),now());
perform set_config('request.jwt.claim.sub',approver::text,true);
b:=main_workspace_decide_approval_v2(w,approver,rid,'approve','qa');
if b->>'ok' is distinct from 'true' then raise exception 'approval %',b;end if;
step:='release';perform set_config('request.jwt.claim.sub',u::text,true);
tok:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); b:=main_workspace_release_contract_signature(w,u,r,tok);
if b->>'ok' is distinct from 'true' or not exists(select 1 from workspace_contract_signature_requests where id=r and status='pending') then raise exception 'link failure';end if;
step:='test signature';perform main_workspace_contract_signing_record(tok,'Sample Signer','[]',repeat('1',64),'Rollback fixture');
step:='archive metadata';perform main_workspace_archive_signed_contract(tok,repeat('2',64),1024);
if not exists(select 1 from workspace_contract_signature_requests where id=r and status='signed' and certificate_document_id is not null) then raise exception 'archive';end if;
step:='chart';chart:=gen_random_uuid();
insert into accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance) values(chart,w,u,'1011','QA cash','asset','debit');
step:='bank';a:=main_workspace_create_bank_account(w,'QA bank','QA bank account','1234',x.cur,chart,100);
bank:=(a->>'bank_account_id')::uuid;if bank is null then raise exception '%',a;end if;
step:='import';data:='[{"date":"2026-12-01","direction":"credit","description":"Sample receipt","amount":75.50,"sourceRow":1,"rawRow":{}},{"date":"2026-12-02","direction":"debit","description":"Sample expense","amount":25.25,"sourceRow":2,"rawRow":{}}]';
a:=main_workspace_import_bank_statement(w,bank,data,100,150.25,'2026-12-01','2026-12-31',k);
if a->>'transaction_count' is distinct from '2' then raise exception '%',a;end if;
step:='replay import';b:=main_workspace_import_bank_statement(w,bank,data,100,150.25,'2026-12-01','2026-12-31',k);
if b->>'import_id' is distinct from a->>'import_id' then raise exception 'replay %',b;end if;
step:='balance';b:=main_workspace_reconcile_bank_import(w,(a->>'import_id')::uuid);
if (b->>'difference')::numeric is distinct from 0 or (b->>'expected_closing')::numeric is distinct from 150.25 then raise exception '%',b;end if;
step:='manual order';data:='[{"description":"Example service","quantity":2,"unit_price":50,"tax_rate":5}]';
a:=main_workspace_create_sales_order(w,null,'Example client',data,current_date,null,k);
if a->>'currency_code' is distinct from x.cur or (a->>'total')::numeric is distinct from 105 then raise exception 'total %',a;end if;
step:='order replay';b:=main_workspace_create_sales_order(w,null,'Example client',data,current_date,null,k);
if b->>'duplicate' is distinct from 'true' or b->>'sales_order_id' is distinct from a->>'sales_order_id' then raise exception 'order duplicate %',b;end if;
step:='forecast';a:=main_workspace_cashflow_forecast(w);
if a->>'ok' is distinct from 'true' then raise exception 'forecast %',a;end if;
step:='free locks claims';
begin perform main_workspace_expense_claim(w,'submit',k,jsonb_build_object('description','Travel expense test','date',current_date,'amount',50));raise exception 'unexpected free claim';exception when others then if sqlerrm not like 'PLAN_FEATURE_LOCKED|claims%' then raise;end if;end;
step:='business test fixture';
insert into subscriptions(user_id,workspace_id,plan_id,tier,status,started_at,expires_at,internal_plan_key,plan_version,plan,currency,country_code,locale_code) values(u,w,'qa_business','business','active',now()-interval '1 day',now()+interval '1 day','business',2,'business',x.cur,x.cc,x.loc);
step:='expense claim';a:=main_workspace_expense_claim(w,'submit',k,jsonb_build_object('description','Travel expense test','date',current_date,'amount',50));
if a->>'status' is distinct from 'submitted' then raise exception 'claim submit';end if;
step:='self-review';
begin perform main_workspace_expense_claim(w,'decide',k,'{"status":"approved"}');raise exception 'unexpected self approval';exception when insufficient_privilege then if sqlerrm<>'independent_claim_reviewer_required' then raise;end if;end;
step:='claim approval';perform set_config('request.jwt.claim.sub',approver::text,true);
b:=main_workspace_expense_claim(w,'decide',k,'{"status":"approved"}');
if b->>'status' is distinct from 'approved' then raise exception 'claim review';end if;
insert into qa_results values(x.cc,'{"passed":true}');
exception when others then insert into qa_results values(x.cc,jsonb_build_object('step',step,'reason',left(sqlerrm,125)));end;
end loop;
if (select count(*) from qa_results where result='{"passed":true}') <> 7 then
 raise exception 'QA failed: %',(select jsonb_agg(to_jsonb(q)) from qa_results q where result <> '{"passed":true}');
end if;
end $qa$;
select result,array_agg(country) countries from qa_results group by result;rollback;