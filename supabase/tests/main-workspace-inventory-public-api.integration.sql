-- Part 8 scoped public inventory API contract and runtime key lifecycle.
begin;
do $contract$
declare v_proc regprocedure;
begin
  foreach v_proc in array array[
    to_regprocedure('public.main_workspace_create_inventory_api_key(text,text,text[],timestamptz)'),
    to_regprocedure('public.main_workspace_list_inventory_api_keys(text)'),
    to_regprocedure('public.main_workspace_revoke_inventory_api_key(text,uuid)'),
    to_regprocedure('public.consume_inventory_api_rate_limit(uuid,integer)')
  ] loop
    if v_proc is null then raise exception 'Public inventory API RPC missing'; end if;
    if not (select prosecdef from pg_proc where oid=v_proc) then raise exception 'API RPC must be SECURITY DEFINER: %',v_proc; end if;
    if coalesce((select array_to_string(proconfig,',') from pg_proc where oid=v_proc),'') not ilike '%search_path=%' then
      raise exception 'API RPC must pin search_path: %',v_proc;
    end if;
  end loop;
  if not has_function_privilege('authenticated','public.main_workspace_create_inventory_api_key(text,text,text[],timestamp with time zone)','EXECUTE')
    or has_function_privilege('anon','public.main_workspace_create_inventory_api_key(text,text,text[],timestamp with time zone)','EXECUTE') then
    raise exception 'API key issuance must be authenticated-only';
  end if;
  if has_function_privilege('authenticated','public.consume_inventory_api_rate_limit(uuid,integer)','EXECUTE')
    or not has_function_privilege('service_role','public.consume_inventory_api_rate_limit(uuid,integer)','EXECUTE') then
    raise exception 'Rate limit consumption must be service-role-only';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.workspace_inventory_api_keys'::regclass)
    or not (select relrowsecurity from pg_class where oid='public.workspace_inventory_api_rate_limits'::regclass) then
    raise exception 'API key and rate limit tables must have RLS enabled';
  end if;
end
$contract$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('plivex.test_workspace','ws-a',false);
select set_config('plivex.test_role','admin',false);

do $lifecycle$
declare v jsonb; v_key_id uuid; v_token text; v_count integer; v_hash text;
begin
  v:=public.main_workspace_create_inventory_api_key('ws-a','ERP Read Only',
    array['inventory:read','procurement:read'],null);
  if v->>'ok'<>'true' then raise exception 'API key creation failed: %',v; end if;
  v_key_id:=(v->>'id')::uuid; v_token:=v->>'api_key';
  if length(v_token)<>73 or left(v_token,9)<>'plx_live_' then raise exception 'Unexpected API token format'; end if;
  v_hash:=encode(extensions.digest(v_token,'sha256'),'hex');
  if not exists(select 1 from public.workspace_inventory_api_keys where id=v_key_id
    and workspace_id='ws-a' and token_hash=v_hash and token_hash<>v_token) then
    raise exception 'API key must be stored as a one-way hash and workspace-scoped';
  end if;
  v:=public.main_workspace_list_inventory_api_keys('ws-a');
  if v->>'ok'<>'true' or jsonb_array_length(v->'keys')<>1
    or (v->'keys'->0) ? 'token_hash' then
    raise exception 'API key list exposed incorrect fields: %',v;
  end if;
  v:=public.consume_inventory_api_rate_limit(v_key_id,1);
  if v->>'allowed'<>'true' then raise exception 'First API request should be allowed: %',v; end if;
  v:=public.consume_inventory_api_rate_limit(v_key_id,1);
  if v->>'allowed'<>'false' then raise exception 'Second API request should be rate limited: %',v; end if;
  v:=public.main_workspace_revoke_inventory_api_key('ws-a',v_key_id);
  if v->>'ok'<>'true' then raise exception 'API key revocation failed: %',v; end if;
  if not exists(select 1 from public.workspace_inventory_api_keys where id=v_key_id and revoked_at is not null) then
    raise exception 'API key revocation timestamp missing';
  end if;
end
$lifecycle$;
rollback;
