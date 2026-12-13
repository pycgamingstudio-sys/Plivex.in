begin;

do $$ declare allowed text; begin
 select pg_get_expr(conbin,conrelid) into strict allowed from pg_constraint
  where conrelid='public.workspace_approval_policies'::regclass and conname='workspace_approval_policies_action_type_check';
 alter table public.workspace_approval_policies drop constraint workspace_approval_policies_action_type_check;
 execute 'alter table public.workspace_approval_policies add constraint workspace_approval_policies_action_type_check check ('||allowed||' or action_type in (''whatsapp.transactional.send'',''nova.whatsapp.high_impact.review''))';
end $$;

create function public.main_workspace_wa_transaction(w text,actor uuid,operation text,reference uuid,details jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare a public.workspace_approval_requests%rowtype; currency text;
begin
 if not public.main_workspace_user_has_permission(w,actor,'message.send')
 or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') then
   return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(w,145));
 if operation='request' then
  select * into a from public.workspace_approval_requests
   where workspace_id=w and requested_by=actor and action_type='whatsapp.transactional.send' and entity_id=reference::text limit 1;
  if found then
    if a.approval_snapshot is distinct from details then return jsonb_build_object('ok',false,'error','REQUEST_CHANGED'); end if;
    return jsonb_build_object('ok',true,'request_id',a.id);
  end if;
  select currency_code into strict currency from public.workspace_settings where workspace_id=w;
  insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,
   escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
  values(w,'whatsapp.transactional.send',true,0,currency,array['admin'::public.app_role],24,'admin',true,actor,actor)
  on conflict(workspace_id,action_type) do nothing;
  if not exists(select 1 from public.workspace_approval_policies where workspace_id=w and action_type='whatsapp.transactional.send'
   and enabled and prevent_self_approval and approval_levels=array['admin'::public.app_role]) then
   return jsonb_build_object('ok',false,'error','APPROVAL_POLICY_REQUIRED');
  end if;
  return public.main_workspace_request_approval_v2(w,actor,'whatsapp.transactional.send','whatsapp_transaction',reference::text,0,currency,details,'{}');
 elsif operation='claim' then
  select * into a from public.workspace_approval_requests where workspace_id=w and requested_by=actor
   and id=reference and action_type='whatsapp.transactional.send' and status='approved' and stale_at is null
   and consumed_at is null and expires_at>now() and prevent_self_approval
   and exists(select 1 from public.workspace_approval_group_steps s where s.request_id=reference and s.workspace_id=w
    and s.status='approved' and s.decided_by<>actor) for update;
  if not found or a.approval_snapshot is distinct from details then
    return jsonb_build_object('ok',false,'error','APPROVED_TRANSACTION_REQUIRED');
  end if;
  if (select count(*) from public.workspace_approval_requests r where r.workspace_id=w
    and r.action_type='whatsapp.transactional.send' and r.consumed_at>=date_trunc('day',now(),'UTC'))>=25 then
    return jsonb_build_object('ok',false,'error','TRANSACTIONAL_LIMIT_REACHED');
  end if;
  update public.workspace_approval_requests set consumed_at=now(),consumed_by=actor,updated_at=now() where id=reference;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
   values(w,actor,'whatsapp.transaction_claimed','approval_request',reference::text);
  return jsonb_build_object('ok',true);
 end if;
 return jsonb_build_object('ok',false,'error','INVALID_REQUEST');
end $$;
revoke all on function public.main_workspace_wa_transaction(text,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_transaction(text,uuid,text,uuid,jsonb) to service_role;
commit;
