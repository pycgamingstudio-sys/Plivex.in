begin;

alter table public.lead_activities
  add column if not exists assistant_idempotency_key uuid,
  add column if not exists assistant_request_hash text;

create unique index if not exists lead_activities_assistant_idempotency_uidx
  on public.lead_activities(workspace_id,assistant_idempotency_key)
  where assistant_idempotency_key is not null;

alter table public.lead_activities
  drop constraint if exists lead_activities_assistant_idempotency_pair_check;
alter table public.lead_activities
  add constraint lead_activities_assistant_idempotency_pair_check
  check (
    (assistant_idempotency_key is null and assistant_request_hash is null)
    or
    (assistant_idempotency_key is not null and assistant_request_hash ~ '^[0-9a-f]{64}$')
  ) not valid;

create or replace function public.main_workspace_schedule_lead_follow_up_idempotent(
  p_workspace_id text,
  p_idempotency_key uuid,
  p_request_hash text,
  p_lead_id uuid,
  p_due_at timestamptz,
  p_body text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid := auth.uid();
  v_existing public.lead_activities%rowtype;
  v_activity_id uuid;
  v_body text := btrim(coalesce(p_body,''));
  v_hash text := lower(coalesce(p_request_hash,''));
begin
  if v_user is null or nullif(btrim(p_workspace_id),'') is null
    or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  if p_idempotency_key is null or v_hash !~ '^[0-9a-f]{64}$'
    or p_lead_id is null or p_due_at is null or p_due_at<=clock_timestamp()
    or length(v_body)<2 or length(v_body)>1000 then
    return jsonb_build_object('ok',false,'reason','invalid_request');
  end if;

  if not exists(
    select 1 from public.leads l
    where l.workspace_id=p_workspace_id and l.id=p_lead_id
  ) then
    return jsonb_build_object('ok',false,'reason','lead_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));

  select * into v_existing
  from public.lead_activities
  where workspace_id=p_workspace_id and assistant_idempotency_key=p_idempotency_key
  limit 1
  for update;

  if found then
    if v_existing.assistant_request_hash is distinct from v_hash then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'activity_id',v_existing.id);
  end if;

  insert into public.lead_activities(
    workspace_id,lead_id,activity_type,body,due_at,created_by,
    assistant_idempotency_key,assistant_request_hash
  ) values (
    p_workspace_id,p_lead_id,'follow_up',v_body,p_due_at,v_user,
    p_idempotency_key,v_hash
  )
  returning id into v_activity_id;

  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,correlation_id,outcome,metadata
  ) values (
    p_workspace_id,v_user,'crm.follow_up_scheduled','lead_activity',v_activity_id::text,
    gen_random_uuid(),'success',
    jsonb_build_object('lead_id',p_lead_id,'due_at',p_due_at,'idempotency_key',p_idempotency_key)
  );

  return jsonb_build_object('ok',true,'duplicate',false,'activity_id',v_activity_id);
end;
$function$;

revoke all on function public.main_workspace_schedule_lead_follow_up_idempotent(text,uuid,text,uuid,timestamptz,text) from public,anon;
grant execute on function public.main_workspace_schedule_lead_follow_up_idempotent(text,uuid,text,uuid,timestamptz,text) to authenticated;

comment on function public.main_workspace_schedule_lead_follow_up_idempotent(text,uuid,text,uuid,timestamptz,text)
  is 'Schedules an internal CRM follow-up with workspace-role checks and payload-bound idempotency.';

commit;
