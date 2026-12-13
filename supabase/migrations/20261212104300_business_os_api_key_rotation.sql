begin;

alter table public.public_api_keys add column rotated_from uuid;
create index public_api_keys_rotation_idx
 on public.public_api_keys(workspace_id,rotated_from) where rotated_from is not null and revoked_at is null;

-- The Edge Function generates the secret and passes its hash only. Lock the
-- predecessor so concurrent or repeated requests cannot issue two replacements.
create function public.main_workspace_rotate_api_key(
 p_workspace text,p_actor uuid,p_previous uuid,p_prefix text,p_hash text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
 previous public.public_api_keys%rowtype;
 replacement public.public_api_keys%rowtype;
 previous_deadline timestamptz;
begin
 if not public.main_workspace_user_has_permission(p_workspace,p_actor,'api.manage')
   or not exists(select 1 from public.workspace_members m where m.workspace_id=p_workspace and m.user_id=p_actor and m.status='active' and m.role in ('admin','manager'))
   or not public.main_workspace_user_can_access_scope(p_workspace,p_actor,'workspace','*') then
  return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
 end if;
 if p_prefix is null or p_prefix !~ '^plx_[a-z0-9]{6}$' or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then
  return jsonb_build_object('ok',false,'error','INVALID_API_KEY');
 end if;
 select * into previous from public.public_api_keys where workspace_id=p_workspace and id=p_previous for update;
 if not found or previous.revoked_at is not null or previous.expires_at<=now() then
  return jsonb_build_object('ok',false,'error','API_KEY_NOT_ACTIVE');
 end if;
 if exists(select 1 from public.public_api_keys k where k.workspace_id=p_workspace and k.rotated_from=p_previous
             and k.revoked_at is null and k.expires_at>now()) then
  return jsonb_build_object('ok',false,'error','API_KEY_REPLACEMENT_ALREADY_ACTIVE');
 end if;
 insert into public.public_api_keys(workspace_id,created_by,label,key_hash,key_prefix,scopes,expires_at,rotated_from)
 values(p_workspace,p_actor,previous.label,p_hash,p_prefix,previous.scopes,now()+interval '90 days',previous.id)
 returning * into replacement;
 previous_deadline:=least(previous.expires_at,now()+interval '24 hours');
 update public.public_api_keys set expires_at=previous_deadline where workspace_id=p_workspace and id=p_previous;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values (p_workspace,p_actor,'api_key.rotated','api_key',replacement.id::text,
   jsonb_build_object('previous_key_id',p_previous,'previous_expires_at',previous_deadline,'scopes',replacement.scopes));
 return jsonb_build_object('ok',true,'key_id',replacement.id,'previous_expires_at',previous_deadline);
end;
$$;
revoke all on function public.main_workspace_rotate_api_key(text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_rotate_api_key(text,uuid,uuid,text,text) to service_role;

commit;
