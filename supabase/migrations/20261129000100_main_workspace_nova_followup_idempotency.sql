-- Make Nova CRM follow-up confirmations exactly-once under retries.
alter table public.lead_activities
  add column if not exists assistant_idempotency_key uuid,
  add column if not exists assistant_request_hash text;

create unique index if not exists lead_activities_assistant_idempotency_uidx
  on public.lead_activities (workspace_id, assistant_idempotency_key)
  where assistant_idempotency_key is not null;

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
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_lead uuid;
  v_activity_id uuid;
  v_existing_hash text;
begin
  if v_user is null
    or not public.has_ws_role(p_workspace_id, array['admin'::app_role, 'manager'::app_role]) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if p_idempotency_key is null
    or p_request_hash is null
    or p_request_hash !~ '^[0-9a-f]{64}$'
    or p_body is null
    or length(btrim(p_body)) < 1
    or length(p_body) > 5000
    or p_due_at is null
    or p_due_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'invalid_follow_up');
  end if;

  select id into v_lead
  from public.leads
  where workspace_id = p_workspace_id and id = p_lead_id;

  if v_lead is null then
    return jsonb_build_object('ok', false, 'reason', 'lead_not_found');
  end if;

  select id, assistant_request_hash
    into v_activity_id, v_existing_hash
  from public.lead_activities
  where workspace_id = p_workspace_id
    and assistant_idempotency_key = p_idempotency_key
  for update;

  if v_activity_id is not null then
    if v_existing_hash is distinct from p_request_hash then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'activity_id', v_activity_id, 'duplicate', true);
  end if;

  insert into public.lead_activities (
    workspace_id, lead_id, activity_type, body, due_at, created_by,
    assistant_idempotency_key, assistant_request_hash
  ) values (
    p_workspace_id, p_lead_id, 'follow_up', btrim(p_body), p_due_at, v_user,
    p_idempotency_key, p_request_hash
  )
  on conflict (workspace_id, assistant_idempotency_key)
    where assistant_idempotency_key is not null
    do nothing
  returning id into v_activity_id;

  if v_activity_id is null then
    select id, assistant_request_hash
      into v_activity_id, v_existing_hash
    from public.lead_activities
    where workspace_id = p_workspace_id
      and assistant_idempotency_key = p_idempotency_key;

    if v_activity_id is null or v_existing_hash is distinct from p_request_hash then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;

    return jsonb_build_object('ok', true, 'activity_id', v_activity_id, 'duplicate', true);
  end if;

  insert into public.workspace_audit_events (
    workspace_id, actor_id, action, entity_type, entity_id, metadata
  ) values (
    p_workspace_id, v_user, 'crm.follow_up_scheduled', 'lead_activity', v_activity_id::text,
    jsonb_build_object('lead_id', p_lead_id, 'assistant_idempotency_key', p_idempotency_key)
  );

  return jsonb_build_object('ok', true, 'activity_id', v_activity_id, 'duplicate', false);
end;
$function$;

revoke all on function public.main_workspace_schedule_lead_follow_up_idempotent(text, uuid, text, uuid, timestamptz, text) from public, anon;
grant execute on function public.main_workspace_schedule_lead_follow_up_idempotent(text, uuid, text, uuid, timestamptz, text) to authenticated;
