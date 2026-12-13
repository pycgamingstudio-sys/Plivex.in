begin;

-- These tables already deny direct access through grants. Keep that boundary explicit in RLS.
do $$
declare table_name text;
begin
 foreach table_name in array array['invoice_share_links','invoice_share_rate_limits','whatsapp_delivery_logs'] loop
  execute format('alter table public.%I enable row level security', table_name);
  execute format('create policy workspace_service_only on public.%I as restrictive for all to anon, authenticated using (false) with check (false)', table_name);
 end loop;
end $$;

-- Reuse existing expiry, rate limits, activity counters and revocation for quotations.
alter table public.invoice_share_links
 alter column invoice_id drop not null,
 add column quotation_snapshot jsonb,
 add constraint invoice_share_links_single_document check (
  (invoice_id is not null and quotation_snapshot is null) or
  (invoice_id is null and quotation_snapshot is not null and jsonb_typeof(quotation_snapshot)='object'
   and octet_length(quotation_snapshot::text)<=65536)
 );

alter table public.nova_wa_events
 add column reply_payload jsonb check (jsonb_typeof(reply_payload) = 'object' and octet_length(reply_payload::text) <= 6000),
 add column reply_lease uuid,
 add column reply_lease_until timestamptz,
 add column reply_role public.app_role,
 add column replied_at timestamptz;

create index nova_wa_events_reply_expiry_idx on public.nova_wa_events(created_at) where reply_payload is not null;

do $$
begin
 if to_regprocedure('cron.schedule(text,text,text)') is not null then
  perform cron.schedule('nova-wa-clear-expired-reply-payloads', '*/10 * * * *', $cleanup$
   update public.nova_wa_events set reply_payload=null,reply_role=null,reply_lease=null,reply_lease_until=null
   where reply_payload is not null and created_at<=now()-interval '23 hours'
  $cleanup$);
 end if;
end $$;

grant select, update on public.nova_wa_events to service_role;
grant select on public.nova_wa_links to service_role;

-- Service-role callers must have validated Meta's signature and hashed the sender and event.
-- The raw phone number stays in the incoming request and is never put in the retry payload.
-- Replies expire before the 24-hour customer conversation window closes.
create function public.main_workspace_wa_reply(sender text, event_key text, operation text, content jsonb default null, lease uuid default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare e public.nova_wa_events%rowtype; active_role public.app_role;
begin
 select * into e from public.nova_wa_events x where x.event_hash=event_key and x.sender_hash=sender for update;
 if not found or e.deleted_at is not null then return null; end if;
 if operation in ('finish','release') then
  if e.reply_lease is distinct from lease or lease is null then return null; end if;
  update public.nova_wa_events set reply_lease=null,reply_lease_until=null,
   replied_at=case when operation='finish' then now() else replied_at end,
   reply_payload=case when operation='finish' then null else reply_payload end,updated_at=now() where id=e.id;
  return jsonb_build_object('ok',true);
 end if;
 if operation not in ('stage','claim') or e.replied_at is not null or e.created_at<=now()-interval '23 hours' then return null; end if;
 if e.kind='accepted' then
  select m.role into active_role from public.nova_wa_links l join public.workspace_members m
   on m.workspace_id=l.workspace_id and m.user_id=l.created_by and m.status='active'
   where l.sender_hash=sender and l.workspace_id=e.workspace_id and l.created_by=e.created_by
    and l.state='linked' and l.expires_at>now()
    and public.main_workspace_wa_entitled(l.workspace_id)
    and public.main_workspace_user_can_access_scope(l.workspace_id,l.created_by,'workspace','*');
  if active_role is null or (e.reply_payload is not null and active_role is distinct from e.reply_role) then return null; end if;
 elsif e.kind not in ('link_rejected','link_review','unknown_reply') then return null;
 end if;
 if e.reply_lease_until>now() then return jsonb_build_object('busy',true); end if;
 if e.reply_payload is null and operation='stage' and content is not null then
  e.reply_payload:=content;
 end if;
 if e.reply_payload is null then return null; end if;
 -- Read replies are reauthorized on every attempt, including after a local role override.
 if e.reply_payload->>'permission'='tasks.read' and (e.kind<>'accepted' or
  not public.main_workspace_user_has_permission(e.workspace_id,e.created_by,'tasks.read')) then return null; end if;
 e.reply_lease:=gen_random_uuid();
 update public.nova_wa_events set reply_payload=e.reply_payload,reply_lease=e.reply_lease,
  reply_lease_until=now()+interval '15 seconds',reply_role=active_role,updated_at=now() where id=e.id;
 return jsonb_build_object('lease',e.reply_lease,'content',e.reply_payload - 'permission');
end $$;
revoke all on function public.main_workspace_wa_reply(text,text,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_reply(text,text,text,jsonb,uuid) to service_role;

-- Editing is bound to the current sender, event, linked user, workspace and draft type.
create function public.main_workspace_wa_edit(link_key uuid,event_key uuid,operation text,payload jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare l public.nova_wa_links%rowtype; d public.nova_wa_drafts%rowtype; outcome jsonb; action text;
begin
 select x.* into l from public.nova_wa_links x
  join public.nova_wa_events e on e.id=event_key and e.sender_hash=x.sender_hash and e.workspace_id=x.workspace_id
   and e.created_by=x.created_by and e.counted and e.created_at>now()-interval '5 min'
  where x.id=link_key and x.state='linked' and x.expires_at>now()
   and public.main_workspace_wa_entitled(x.workspace_id)
   and public.main_workspace_user_can_access_scope(x.workspace_id,x.created_by,'workspace','*')
   and exists(select 1 from public.workspace_members m where m.workspace_id=x.workspace_id and m.user_id=x.created_by and m.status='active');
 if not found then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 perform pg_advisory_xact_lock(hashtextextended(l.id::text,145));
 select * into d from public.nova_wa_drafts x where x.link_id=l.id and x.workspace_id=l.workspace_id and x.created_by=l.created_by
  and x.state='review' and x.expires_at>now() and x.deleted_at is null
  and (x.kind='task' or (x.kind='business_request' and x.action_type in ('create_lead','add_lead_note','create_global_expense')))
  and case when operation='start' then x.id=(payload->>'id')::uuid
   else x.whatsapp_edit_requested_at>now()-interval '10 minutes' end
  order by x.whatsapp_edit_requested_at desc nulls last limit 1 for update;
 if not found then return jsonb_build_object('ok',false,'error','DRAFT_UNAVAILABLE'); end if;
 action:=case when d.kind='task' then 'task' else d.action_type end;
 if operation='start' then
  update public.nova_wa_drafts set whatsapp_edit_requested_at=now()-interval '11 minutes' where link_id=l.id and id<>d.id and whatsapp_edit_requested_at is not null;
  update public.nova_wa_drafts set whatsapp_edit_requested_at=now() where id=d.id;
 elsif operation='apply' then
  if d.id is distinct from (payload->>'id')::uuid then return jsonb_build_object('ok',false,'error','DRAFT_CHANGED'); end if;
  if action='task' then
   if coalesce(length(btrim(payload#>>'{details,title}')),0) not between 2 and 120 then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
   outcome:=public.main_workspace_wa_tool(link_key,event_key,'task_preview',jsonb_build_object('title',payload#>>'{details,title}'));
  else
   outcome:=public.main_workspace_wa_business(null,null,link_key,event_key,'preview',jsonb_build_object('action',action,'details',payload->'details'));
  end if;
  if outcome->>'ok'='true' then
   update public.nova_wa_drafts set state='cancelled',deleted_at=now(),updated_at=now() where id=d.id;
  end if;
  return outcome;
 elsif operation<>'context' then return jsonb_build_object('ok',false,'error','INVALID_REQUEST'); end if;
 return jsonb_build_object('ok',true,'id',d.id,'action',action,'fields',d.details-'lead_id');
end $$;
revoke all on function public.main_workspace_wa_edit(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_edit(uuid,uuid,text,jsonb) to service_role;
grant select, update on public.nova_wa_drafts to service_role;

-- The app must explicitly submit the locked draft. Approving it records a decision;
-- it does not call a payment, messaging, deletion or membership API.
create function public.main_workspace_wa_request_review(w text,actor uuid,draft_key uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare d public.nova_wa_drafts%rowtype; currency text; permission text; previous uuid; outcome jsonb;
begin
 if not public.main_workspace_wa_entitled(w) or not public.main_workspace_user_has_permission(w,actor,'approval.request')
  or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') then
  return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 select * into d from public.nova_wa_drafts x where x.id=draft_key and x.workspace_id=w and x.created_by=actor
  and x.kind='business_request' and x.action_type is null and x.expires_at>now() and x.deleted_at is null for update;
 if not found then return jsonb_build_object('ok',false,'error','DRAFT_UNAVAILABLE'); end if;
 permission:=public.main_workspace_wa_review_permission(d.details->>'operation');
 if permission is null or not public.main_workspace_user_has_permission(w,actor,permission)
  or (d.details->>'operation'='invoice_send' and not public.main_workspace_user_has_permission(w,actor,'invoice.read'))
  or (d.details->>'operation'='role_change' and not public.main_workspace_user_has_permission(w,actor,'workspace.administer')) then
  return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 select id into previous from public.workspace_approval_requests r where r.workspace_id=w and r.requested_by=actor
  and r.action_type='nova.whatsapp.high_impact.review' and r.entity_id=draft_key::text;
 if previous is not null then return jsonb_build_object('ok',true,'request_id',previous); end if;
 if d.state<>'review' or coalesce(length(btrim(d.details->>'reference')),0) not between 1 and 240
  then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
 select currency_code into strict currency from public.workspace_settings where workspace_id=w;
 insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,
  escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
 values(w,'nova.whatsapp.high_impact.review',true,0,currency,array['admin'::public.app_role],24,'admin',true,actor,actor)
 on conflict(workspace_id,action_type) do nothing;
 if not exists(select 1 from public.workspace_approval_policies where workspace_id=w and action_type='nova.whatsapp.high_impact.review'
  and enabled and prevent_self_approval and approval_levels=array['admin'::public.app_role] and approval_groups='[]'::jsonb) then
  return jsonb_build_object('ok',false,'error','APPROVAL_UNAVAILABLE'); end if;
 outcome:=public.main_workspace_request_approval_v2(w,actor,'nova.whatsapp.high_impact.review','whatsapp_draft',draft_key::text,0,currency,
  jsonb_build_object('operation',d.details->>'operation','category',left(d.details->>'category',80),'reference',btrim(d.details->>'reference')),'{}');
 if outcome->>'ok'='true' then
  update public.nova_wa_drafts set state='saved',updated_at=now() where id=draft_key;
 end if;
 return outcome;
end $$;
revoke all on function public.main_workspace_wa_request_review(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_request_review(text,uuid,uuid) to service_role;

commit;
