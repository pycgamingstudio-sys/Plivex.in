\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;
insert into auth.users(id,email) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000002','business-task-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test')
on conflict(id) do nothing;
set local session_replication_role=origin;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000001','admin','qa-contracts','business-task-owner@example.test','Task owner'),
 ('eeeeeeee-0000-4000-8000-000000000002','admin','qa-contracts','business-task-staff@example.test','Task staff'),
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

select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare
 w constant text:='qa-contracts'; customer uuid:=gen_random_uuid(); aud uuid:=gen_random_uuid(); tpl uuid:=gen_random_uuid(); camp uuid:=gen_random_uuid();
 key uuid:=gen_random_uuid(); preview jsonb; approved jsonb; actor uuid:=auth.uid();
begin
 insert into public.clients(id,workspace_id,name,email,company) values(customer,w,'Test Buyer','buyer@example.test','Retail');
 perform public.main_workspace_campaign_command(w,'audience',aud,'{"name":"Retail","company":"Retail"}');
 perform public.main_workspace_campaign_command(w,'template',tpl,'{"name":"Launch","channel":"email","subject":"New items","body":"See the collection."}');
 begin
  perform public.main_workspace_campaign_command(w,'template',gen_random_uuid(),'{"name":"Legacy channel","channel":"whatsapp","subject":"No","body":"No delivery."}'::jsonb);
  raise exception 'non-email marketing template was accepted';
 exception when check_violation then null; end;
 perform public.main_workspace_campaign_command(w,'draft',camp,jsonb_build_object('name','Launch','audience',aud,'template',tpl,'schedule',now()));
 perform public.main_workspace_campaign_command(w,'automation_rule',gen_random_uuid(),jsonb_build_object('campaign',camp,'trigger_type','lead_created'));
 preview:=public.main_workspace_campaign_command(w,'preview',key,jsonb_build_object('campaign',camp));
 if preview->>'count' is distinct from '0' then raise exception 'customer without consent was included'; end if;
 perform public.main_workspace_campaign_command(w,'consent',gen_random_uuid(),jsonb_build_object('customer',customer,'channel','email','granted',true,'evidence','Customer signed the test form'));
 preview:=public.main_workspace_campaign_command(w,'preview',key,jsonb_build_object('campaign',camp));
 if preview->>'count' is distinct from '1' then raise exception 'consenting customer missing'; end if;
 approved:=public.main_workspace_campaign_command(w,'request',key,jsonb_build_object('campaign',camp));
 if approved->>'ok' is distinct from 'true' then raise exception 'approval was not requested'; end if;
 begin
  perform public.main_workspace_campaign_command(w,'queue',gen_random_uuid(),jsonb_build_object('campaign',camp));
  raise exception 'queued without an approval';
 exception when no_data_found then null; end;
 perform set_config('test.marketing_campaign',camp::text,true);
 perform set_config('test.marketing_customer',customer::text,true);
 perform set_config('test.marketing_approval',approved->>'request_id',true);
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
 if exists(select id from public.workspace_marketing_campaigns where id=camp) then raise exception 'outside owner saw campaign'; end if;
 begin
  perform public.main_workspace_campaign_command(w,'preview',gen_random_uuid(),jsonb_build_object('campaign',camp));
  raise exception 'outside owner could preview';
 exception when insufficient_privilege then null; end;
end; $$;
reset role;
do $$
declare event_id uuid;
begin
 insert into public.workspace_marketing_automation_events(workspace_id,rule_id,event_type,source_entity_id,payload)
 select 'qa-contracts',id,'lead_created','fixture-lead-event','{}'::jsonb
 from public.workspace_marketing_automation_rules
 where workspace_id='qa-contracts' and campaign_id=current_setting('test.marketing_campaign')::uuid
 returning id into event_id;
 if event_id is null then raise exception 'trigger event fixture was not created'; end if;
 perform set_config('test.marketing_event',event_id::text,true);
end; $$;
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare result jsonb;
begin
 result:=public.main_workspace_marketing_review_event('qa-contracts',current_setting('test.marketing_event')::uuid,'processed');
 if result->>'ok' is distinct from 'true' or result->>'status' is distinct from 'processed' then
  raise exception 'Trigger event review failed: %',result;
 end if;
 result:=public.main_workspace_marketing_review_event('qa-contracts',current_setting('test.marketing_event')::uuid,'skipped');
 if result->>'reason' is distinct from 'event_not_pending' then
  raise exception 'Reviewed trigger event must not be processed twice: %',result;
 end if;
end; $$;
reset role;
do $$
begin
 if public.main_workspace_decide_approval_v2('qa-contracts','eeeeeeee-0000-4000-8000-000000000002',current_setting('test.marketing_approval')::uuid,'approve','Campaign reviewed')->>'ok' is distinct from 'true' then raise exception 'approval failed'; end if;
end; $$;
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare k uuid:=gen_random_uuid(); v jsonb:=jsonb_build_object('campaign',current_setting('test.marketing_campaign')::uuid);
begin
 if public.main_workspace_campaign_command('qa-contracts','queue',k,v)->>'queued' is distinct from '1' then raise exception 'queue failed'; end if;
 perform public.main_workspace_campaign_command('qa-contracts','queue',k,v);
 if (select count(*) from public.workspace_marketing_messages where campaign_id=current_setting('test.marketing_campaign')::uuid)<>1 then raise exception 'duplicate queue entry'; end if;
end; $$;
reset role;
do $$
declare mid uuid; result jsonb; w constant text:='qa-contracts'; token text:=repeat('e',64);
begin
 select id into strict mid from public.workspace_marketing_messages where workspace_id=w;
 result:=public.main_workspace_marketing_claim(w,mid,token);
 if result->>'to' is distinct from 'buyer@example.test' then raise exception 'claim failed'; end if;
 if not public.main_workspace_marketing_receipt(w,mid,'fixture-accepted') then raise exception 'receipt was not saved'; end if;
 if not public.main_workspace_marketing_receipt(w,mid,'fixture-accepted') then raise exception 'receipt retry failed'; end if;
 if not public.main_workspace_marketing_unsubscribe(token) then raise exception 'unsubscribe failed'; end if;
 if exists(select 1 from public.workspace_marketing_consents where workspace_id=w and granted) then raise exception 'unsubscribe left consent active'; end if;
 if (select count(*) from public.workspace_marketing_events where workspace_id=w)<>2 then raise exception 'duplicate events'; end if;
end; $$;
rollback;
