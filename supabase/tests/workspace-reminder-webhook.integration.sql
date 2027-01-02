-- Run as postgres in a disposable database. Synthetic records only.
begin isolation level repeatable read;
set local statement_timeout='10s';
do $q$
declare u uuid:=gen_random_uuid();w text:='WS-'||upper(u::text);x jsonb;sub uuid;evt uuid; inv uuid; p text; stages text[];v int:=1;begin
if exists(select from public.workspace_webhook_events where status in ('pending','retrying') and next_attempt_at<=now()) then raise exception 'live events due';end if;
insert into auth.users(id,email,raw_user_meta_data) values(u,'qa-'||u||'@example.invalid','{}');
insert into public.workspace_settings(workspace_id,country_code,currency_code,locale_code,created_by,workspace_type,onboarding_version) values(w,'GB','GBP','en-GB',u,'business',1);
perform set_config('request.jwt.claim.sub',u::text,true);
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
if public.workspace_reminder_schedule()<>'all' then raise exception 'unexpected default';end if;
insert into public.invoices(workspace_id,number,status,is_draft,currency,created_by,due_date) values(w,'QA','Draft',true,'GBP',u,current_date+10) returning id into inv;
foreach p in array array['due_date','3_days_overdue','7_days_overdue','both','all'] loop
 perform public.workspace_reminder_schedule(p);
 if public.workspace_reminder_schedule() is distinct from p then raise exception 'save failed';end if;
 v:=v+1;
 insert into public.invoice_reminder_events(workspace_id,invoice_id,schedule_version,stage,scheduled_for,status,recipient_email)
 select w,inv,v,t,current_date+10,'scheduled','qa@example.invalid' from unnest(array['before_due_2','due_date','overdue_3','overdue_7','overdue_15']) t;
 select array_agg(stage order by stage) into stages from public.invoice_reminder_events where invoice_id=inv and schedule_version=v and status='scheduled';
 if stages is distinct from (case p when 'due_date' then array['due_date'] when '3_days_overdue' then array['overdue_3'] when '7_days_overdue' then array['overdue_7'] when 'both' then array['due_date','overdue_3'] else array['before_due_2','due_date','overdue_15','overdue_3','overdue_7'] end) then raise exception 'bad stages %',stages;end if;
end loop;
x:=public.main_workspace_create_inventory_api_key(w,'QA',array['inventory:read'],now()+interval '1 day');
if x->>'ok' is distinct from 'true' then raise exception 'api %',x->>'reason';end if;
x:=public.main_workspace_revoke_inventory_api_key(w,(x->>'id')::uuid);
if x->>'ok' is distinct from 'true' then raise exception 'api revoke';end if;
x:=public.main_workspace_create_webhook_subscription(w,u,'custom','QA',array['invoice.created']);
if x->>'error' is distinct from 'PLAN_FEATURE_LOCKED' then raise exception 'unexpected plan access';end if;
insert into public.subscriptions(user_id,workspace_id,plan_id,tier,status,started_at,expires_at) values(u,w,'qa_business','business','active',now(),now()+interval '1 day');
insert into public.public_api_keys(workspace_id,created_by,label,key_hash,key_prefix,scopes,expires_at)
values(w,u,'QA',encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex'),'plx_QAtest',array['workspace.read','mcp.read'],now()+interval '1 hour');
x:=public.main_workspace_create_einvoice_webhook_subscription(w,u,'QA callback');
if x->>'ok' is distinct from 'true' then raise exception 'callback %',x->>'error';end if;
x:=public.main_workspace_create_webhook_subscription(w,u,'custom','QA',array['invoice.created']);
if x->>'ok' is distinct from 'true' then raise exception 'subscription %',x->>'error';end if;
sub:=(x->>'subscription_id')::uuid;
insert into public.workspace_webhook_events(workspace_id,subscription_id,provider_key,provider_event_id,event_type,event_timestamp,payload,payload_sha256,signature_verified) values(w,sub,'custom','qa-'||u,'invoice.created',now(),'{}',repeat('a',64),true) returning id into evt;
if public.process_main_workspace_webhook_events(1)<>1 then raise exception 'event not processed';end if;
if public.process_main_workspace_webhook_events(1)<>0 then raise exception 'duplicate';end if;
if (select count(*) from public.workspace_event_outbox where workspace_id=w and entity_id=evt::text)<>1 then raise exception 'outbox';end if;
end $q$;select 'pass' as webhook;rollback;
