-- Disposable test fixtures only. Run the entire file in one transaction.
begin;
set local statement_timeout='35s';
create temporary table qa_results(country text, result jsonb) on commit drop;
do $qa$
declare x record; u uuid; lead_id_qa uuid; client_qa uuid; portal_qa uuid; contact_qa uuid; guest uuid; ticket uuid; wh uuid; wh2 uuid; sku_id uuid; po uuid; pi_id uuid; supp uuid; tok text; chart uuid; bank uuid; data jsonb; approver uuid; rid uuid; w text; k uuid; c uuid; v uuid; r uuid; a jsonb; b jsonb; t uuid; step text;
begin
for x in select * from (values ('IN','INR','en-IN'),('GB','GBP','en-GB'),('US','USD','en-US'),('CA','CAD','en-CA'),('AU','AUD','en-AU'),('AE','AED','en-AE'),('SG','SGD','en-SG')) f(cc,cur,loc) loop
begin
step:='fixture';perform set_config('request.jwt.claim.sub','',true);u:=gen_random_uuid();k:=gen_random_uuid();c:=gen_random_uuid();v:=gen_random_uuid();r:=gen_random_uuid();
insert into auth.users(id,email,raw_user_meta_data) values(u,u::text||'@example.invalid','{}');
select workspace_id into strict w from profiles where id=u;
insert into workspace_settings(workspace_id,country_code,currency_code,locale_code,business_os_support_enabled,business_os_tasks_enabled,business_os_contracts_enabled,business_os_financial_intelligence_enabled) values(w,x.cc,x.cur,x.loc,true,true,true,true);
perform set_config('request.jwt.claim.sub',u::text,true);
insert into subscriptions(user_id,workspace_id,plan_id,tier,status,started_at,expires_at,internal_plan_key,plan_version,plan,currency,country_code,locale_code) values(u,w,'qa_business','business','active',now()-interval '1 day',now()+interval '1 day','business',2,'business',x.cur,x.cc,x.loc);
step:='unsupported metric';a:=main_workspace_save_custom_report(w,'Sales QA',array['invoice_count','unknown'],'month',90);
if a->>'reason' is distinct from 'invalid_report_config' then raise exception 'invalid metric accepted';end if;
step:='save report';a:=main_workspace_save_custom_report(w,'Sales QA',array['invoice_count','invoice_total'],'month',90);
t:=(a->>'report_id')::uuid;if t is null then raise exception '%',a;end if;
step:='list';b:=main_workspace_list_custom_reports(w);if position(t::text in b::text)=0 then raise exception 'missing';end if;
step:='delete';a:=main_workspace_delete_custom_report(w,t);if a->>'ok' is distinct from 'true' or position(t::text in main_workspace_list_custom_reports(w)::text)>0 then raise exception 'delete';end if;
step:='project';a:=main_workspace_task_command(w,'create_project','{"name":"QA Project"}',k);
if a->>'id' is null then raise exception '%',a;end if;
step:='task';data:=jsonb_build_object('project_id',a->>'id','title','QA stock review');
a:=main_workspace_task_command(w,'create_task',data,v);
b:=main_workspace_task_command(w,'create_task',data,v);
t:=(a->>'id')::uuid;if t is null or b->>'id' is distinct from a->>'id' then raise exception '%',a;end if;
step:='complete';a:=main_workspace_task_command(w,'set_status',jsonb_build_object('task_id',t,'status','done','previous_status','todo'),gen_random_uuid());if a->>'changed' is distinct from 'true' then raise exception '%',a;end if;
step:='key';a:=main_workspace_create_inventory_api_key(w,'QA inventory',array['inventory:read']);
t:=(a->>'id')::uuid;if t is null or a->>'api_key' is null then raise exception '%',a->>'reason';end if;
step:='revoke';a:=main_workspace_revoke_inventory_api_key(w,t);if a->>'ok' is distinct from 'true' then raise exception 'revoke';end if;
step:='webhook';a:=main_workspace_create_webhook_subscription(w,u,'custom','QA hook',array['invoice.created']);
if a->>'subscription_id' is null or a->>'secret' is null then raise exception '%',a->>'error';end if;
step:='draft';a:=main_workspace_contract_draft(w,'create',c,'{"title":"Fixture services","body":"QA fixture agreement for synthetic services and example deliverables only."}');
if a->>'ok' is distinct from 'true' then raise exception '%',a;end if;
step:='request';a:=main_workspace_request_contract_signature(w,r,c,'Example QA','tester@example.invalid',5);
if a->>'approval_id' is null then raise exception '%',a->>'reason';end if;
insert into qa_results values(x.cc,'{"passed":true}');exception when others then insert into qa_results values(x.cc,jsonb_build_object('step',step,'reason',left(sqlerrm,150)));end;end loop;
if (select count(*) from qa_results where result='{"passed":true}')<>7 then
  raise exception 'Failed checks: %',(select jsonb_agg(to_jsonb(q)) from qa_results q where result<>'{"passed":true}');
end if;
end $qa$;
select result,array_agg(country) countries from qa_results group by result;rollback;