-- Part 8: scoped read-only external inventory API credentials and atomic rate limits.
begin;

create table if not exists public.workspace_inventory_api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  name text not null check(length(btrim(name)) between 2 and 100),
  token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
  scopes text[] not null check(cardinality(scopes)>0 and scopes <@ array['inventory:read','procurement:read']::text[]),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  unique(workspace_id,id)
);
create index if not exists workspace_inventory_api_keys_workspace_idx
  on public.workspace_inventory_api_keys(workspace_id,created_at desc);

create table if not exists public.workspace_inventory_api_rate_limits (
  api_key_id uuid not null references public.workspace_inventory_api_keys(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0 check(request_count>=0),
  primary key(api_key_id,window_start)
);

alter table public.workspace_inventory_api_keys enable row level security;
alter table public.workspace_inventory_api_rate_limits enable row level security;
revoke all on public.workspace_inventory_api_keys,public.workspace_inventory_api_rate_limits from public,anon,authenticated;
grant select on public.workspace_inventory_api_keys,public.workspace_inventory_api_rate_limits to service_role;
grant update(last_used_at) on public.workspace_inventory_api_keys to service_role;
drop policy if exists workspace_inventory_api_keys_deny_client on public.workspace_inventory_api_keys;
create policy workspace_inventory_api_keys_deny_client on public.workspace_inventory_api_keys
  for all to anon,authenticated using(false) with check(false);
drop policy if exists workspace_inventory_api_rate_limits_deny_client on public.workspace_inventory_api_rate_limits;
create policy workspace_inventory_api_rate_limits_deny_client on public.workspace_inventory_api_rate_limits
  for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_create_inventory_api_key(
  p_workspace_id text,p_name text,p_scopes text[],p_expires_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,extensions
as $function$
declare v_user uuid:=auth.uid(); v_token text; v_key public.workspace_inventory_api_keys%rowtype;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_name),'') is null or length(p_name)>100
    or p_scopes is null or cardinality(p_scopes)<1 or cardinality(p_scopes)>2
    or array_position(p_scopes,null) is not null
    or not (p_scopes <@ array['inventory:read','procurement:read']::text[])
    or (p_expires_at is not null and (p_expires_at<=now() or p_expires_at>now()+interval '366 days')) then
    return jsonb_build_object('ok',false,'reason','invalid_api_key_request');
  end if;
  v_token:='plx_live_'||encode(extensions.gen_random_bytes(32),'hex');
  insert into public.workspace_inventory_api_keys(workspace_id,name,token_hash,scopes,created_by,expires_at)
  values(p_workspace_id,btrim(p_name),encode(extensions.digest(v_token,'sha256'),'hex'),
    array(select distinct scope_name from unnest(p_scopes) as scope(scope_name) order by scope_name),v_user,p_expires_at)
  returning * into v_key;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'inventory_api.key_created','inventory_api_key',v_key.id::text,
    jsonb_build_object('name',v_key.name,'scopes',v_key.scopes,'expires_at',v_key.expires_at));
  return jsonb_build_object('ok',true,'id',v_key.id,'name',v_key.name,'api_key',v_token,
    'scopes',v_key.scopes,'expires_at',v_key.expires_at);
end;
$function$;

create or replace function public.main_workspace_list_inventory_api_keys(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_keys jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'scopes',scopes,
    'created_at',created_at,'expires_at',expires_at,'revoked_at',revoked_at,'last_used_at',last_used_at)
    order by created_at desc),'[]'::jsonb)
  into v_keys from public.workspace_inventory_api_keys where workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'keys',v_keys);
end;
$function$;

create or replace function public.main_workspace_revoke_inventory_api_key(p_workspace_id text,p_key_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid(); v_count integer;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  update public.workspace_inventory_api_keys set revoked_at=coalesce(revoked_at,now())
    where workspace_id=p_workspace_id and id=p_key_id and revoked_at is null;
  get diagnostics v_count=row_count;
  if v_count=0 then return jsonb_build_object('ok',false,'reason','api_key_not_found_or_revoked'); end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'inventory_api.key_revoked','inventory_api_key',p_key_id::text,'{}'::jsonb);
  return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.consume_inventory_api_rate_limit(p_api_key_id uuid,p_limit integer default 120)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_count integer; v_window timestamptz:=date_trunc('minute',now());
begin
  if p_api_key_id is null or p_limit is null or p_limit<1 or p_limit>1000 then
    return jsonb_build_object('ok',false,'allowed',false,'reason','invalid_rate_limit');
  end if;
  insert into public.workspace_inventory_api_rate_limits(api_key_id,window_start,request_count)
  values(p_api_key_id,v_window,1)
  on conflict(api_key_id,window_start) do update
    set request_count=public.workspace_inventory_api_rate_limits.request_count+1
    where public.workspace_inventory_api_rate_limits.request_count<p_limit
  returning request_count into v_count;
  if v_count is null then return jsonb_build_object('ok',true,'allowed',false,'limit',p_limit); end if;
  return jsonb_build_object('ok',true,'allowed',true,'remaining',greatest(0,p_limit-v_count));
end;
$function$;

revoke all on function public.main_workspace_create_inventory_api_key(text,text,text[],timestamptz) from public,anon;
revoke all on function public.main_workspace_list_inventory_api_keys(text) from public,anon;
revoke all on function public.main_workspace_revoke_inventory_api_key(text,uuid) from public,anon;
revoke all on function public.consume_inventory_api_rate_limit(uuid,integer) from public,anon,authenticated;
grant execute on function public.main_workspace_create_inventory_api_key(text,text,text[],timestamptz) to authenticated;
grant execute on function public.main_workspace_list_inventory_api_keys(text) to authenticated;
grant execute on function public.main_workspace_revoke_inventory_api_key(text,uuid) to authenticated;
grant execute on function public.consume_inventory_api_rate_limit(uuid,integer) to service_role;

commit;
