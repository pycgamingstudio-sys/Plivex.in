\set ON_ERROR_STOP on
begin;
set local session_replication_role=replica;
insert into auth.users(id,email,email_confirmed_at) values
 ('eeeeeeee-0000-4000-8000-000000000011','support-owner@example.test',now()),
 ('eeeeeeee-0000-4000-8000-000000000012','support-customer-a@example.test',now()),
 ('eeeeeeee-0000-4000-8000-000000000013','support-customer-b@example.test',now()),
 ('eeeeeeee-0000-4000-8000-000000000014','support-other-owner@example.test',now());
set local session_replication_role=origin;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000011','admin','qa-business-support','support-owner@example.test','Support Owner');
insert into global.workspaces(id,name,country_code,locale_code,currency_code,created_by)
values('eeeeeeee-0000-4000-8000-000000000021','Support fixture','GB','en-GB','GBP','eeeeeeee-0000-4000-8000-000000000011');
insert into global.workspace_members(workspace_id,user_id,role,status)
values('eeeeeeee-0000-4000-8000-000000000021','eeeeeeee-0000-4000-8000-000000000011','owner','active');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by,legacy_global_workspace_id)
values('qa-business-support','GB','en-GB','GBP','eeeeeeee-0000-4000-8000-000000000011','eeeeeeee-0000-4000-8000-000000000021');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000011','support-owner@example.test','qa-business-support','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
values('qa-business-support-owner','qa-business-support','eeeeeeee-0000-4000-8000-000000000011','eeeeeeee-0000-4000-8000-000000000011',
  'support-owner@example.test','Support Owner','admin','active');
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000014','admin','qa-independent-support','support-other-owner@example.test','Other owner');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by) values
 ('qa-independent-support','SG','en-SG','SGD','eeeeeeee-0000-4000-8000-000000000014');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000014','support-other-owner@example.test','qa-independent-support','pro','pro','active',now(),now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 select workspace_id||id::text,workspace_id,id,id,email,full_name,role,'active'
 from public.profiles where workspace_id='qa-independent-support' on conflict do nothing;
insert into global.clients(id,workspace_id,name,created_by) values
 ('eeeeeeee-0000-4000-8000-000000000031','eeeeeeee-0000-4000-8000-000000000021','Customer A','eeeeeeee-0000-4000-8000-000000000011'),
 ('eeeeeeee-0000-4000-8000-000000000032','eeeeeeee-0000-4000-8000-000000000021','Customer B','eeeeeeee-0000-4000-8000-000000000011');
insert into global.customer_portal_access(workspace_id,client_id,user_id,granted_by) values
 ('eeeeeeee-0000-4000-8000-000000000021','eeeeeeee-0000-4000-8000-000000000031','eeeeeeee-0000-4000-8000-000000000012','eeeeeeee-0000-4000-8000-000000000011'),
 ('eeeeeeee-0000-4000-8000-000000000021','eeeeeeee-0000-4000-8000-000000000032','eeeeeeee-0000-4000-8000-000000000013','eeeeeeee-0000-4000-8000-000000000011');
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$
declare
  v_workspace constant text:='qa-business-support';
  v_global constant uuid:='eeeeeeee-0000-4000-8000-000000000021';
  v_a constant uuid:='eeeeeeee-0000-4000-8000-000000000031';
  v_b constant uuid:='eeeeeeee-0000-4000-8000-000000000032';
  v_key uuid:=gen_random_uuid();
  v_ticket uuid;
  v_payload jsonb;
  v_result jsonb;
  v_status text;
begin
  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000012',true);
  v_result:=public.main_workspace_support_portal(v_global,v_a,'create','{"subject":"Order question","body":"Where is the parcel?"}',v_key);
  if v_result->>'ok' is distinct from 'true' then raise exception 'Portal ticket failed: %',v_result; end if;
  v_ticket:=(v_result->>'id')::uuid;
  if public.main_workspace_support_portal(v_global,v_a,'create','{"subject":"Order question","body":"Where is the parcel?"}',v_key)->>'id'
    is distinct from v_ticket::text then raise exception 'Portal ticket retry changed identity'; end if;
  v_payload:=jsonb_build_object('ticket_id',v_ticket);
  if exists(select id from public.workspace_support_tickets where workspace_id=v_workspace)
    or exists(select id from public.workspace_support_messages where workspace_id=v_workspace)
    or public.main_workspace_support_command(v_workspace,'set_status',v_payload||'{"status":"resolved"}',gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'Customer access crossed staff boundary';
  end if;

  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000011',true);
  if public.main_workspace_support_command(v_workspace,'note',v_payload||'{"body":"Private note"}',gen_random_uuid())->>'ok' is distinct from 'true'
    or public.main_workspace_support_command(v_workspace,'reply',v_payload||'{"body":"We are checking"}',gen_random_uuid())->>'ok' is distinct from 'true'
    or public.main_workspace_support_command(v_workspace,'tag',v_payload||'{"label":"Delivery"}',gen_random_uuid())->>'ok' is distinct from 'true'
    or public.main_workspace_support_command(v_workspace,'set_priority',v_payload||'{"priority":"urgent"}',gen_random_uuid())->>'ok' is distinct from 'true' then
    raise exception 'Staff could not manage a portal ticket';
  end if;
  if not exists(select id from public.workspace_support_tickets where id=v_ticket and sla_due_at=created_at+interval '4 hours') then
    raise exception 'SLA did not update with priority';
  end if;
  foreach v_status in array array['open','in_progress','waiting','resolved','closed'] loop
    v_result:=public.main_workspace_support_command(v_workspace,'set_status',v_payload||jsonb_build_object('status',v_status),gen_random_uuid());
    if v_result->>'ok' is distinct from 'true' then raise exception 'Ticket lifecycle status % was rejected: %',v_status,v_result; end if;
  end loop;
  perform public.main_workspace_support_command(v_workspace,'set_status',v_payload||'{"status":"open"}',gen_random_uuid());
  v_result:=public.main_workspace_support_customer_history(v_workspace,v_ticket);
  if v_result#>>'{customer,name}' is distinct from 'Customer A' then raise exception 'Customer history mismatch: %',v_result; end if;
  if public.main_workspace_task_command(v_workspace,'create_task',
    jsonb_build_object('title','Check parcel','linked_entity_type','ticket','linked_entity_id',v_ticket),gen_random_uuid())->>'ok' is distinct from 'true' then
    raise exception 'Could not create a task linked to an accessible ticket';
  end if;

  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000014',true);
  if not business_access.support_permission('qa-independent-support','support.manage')
    or exists(select id from public.workspace_support_tickets where id=v_ticket)
    or exists(select id from public.workspace_support_messages where ticket_id=v_ticket)
    or public.main_workspace_support_command(v_workspace,'set_status',v_payload||'{"status":"resolved"}',gen_random_uuid())->>'ok' is distinct from 'false' then
    raise exception 'An independent workspace owner crossed the staff boundary or the owner fixture is invalid';
  end if;
  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000013',true);
  if public.main_workspace_support_portal(v_global,v_b,'thread',v_payload,null)->>'ok' is distinct from 'false'
    or public.main_workspace_support_portal(v_global,v_a,'list','{}',null)->>'ok' is distinct from 'false' then
    raise exception 'Another customer could read a private ticket';
  end if;

  perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000012',true);
  v_result:=public.main_workspace_support_portal(v_global,v_a,'thread',v_payload,null);
  if jsonb_array_length(v_result->'messages') is distinct from 2 or v_result::text like '%Private note%' then
    raise exception 'Portal thread missing a public message or exposing an internal note: %',v_result;
  end if;
end;
$$;
reset role;
rollback;
