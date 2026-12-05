begin;

create table public.workspace_lead_source_records (
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  source_key text not null check(source_key ~ '^[0-9a-f]{64}$'),
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  lead_id uuid,
  created_at timestamptz not null default now(),
  primary key(workspace_id,source_key),
  foreign key(workspace_id,lead_id) references public.leads(workspace_id,id) on delete set null (lead_id)
);
create index workspace_lead_source_records_lead_idx
  on public.workspace_lead_source_records(workspace_id,lead_id) where lead_id is not null;
alter table public.workspace_lead_source_records enable row level security;
revoke all on public.workspace_lead_source_records from public,anon,authenticated;
grant all on public.workspace_lead_source_records to service_role;
create policy workspace_lead_source_records_deny_client_access on public.workspace_lead_source_records
  for all to anon,authenticated using(false) with check(false);

create function public.main_workspace_api_create_source_lead(
  p_api_key_id uuid,p_idempotency_key text,p_request_hash text,p_correlation_id uuid,
  p_name text,p_company text,p_email text,p_phone text,p_requirement text,p_value numeric,p_source_key text
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public
as $$
declare
  v_workspace text;
  v_source public.workspace_lead_source_records%rowtype;
  v_result jsonb;
  v_lead jsonb;
begin
  if p_source_key is null or p_source_key !~ '^[0-9a-f]{64}$'
    or p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok',false,'error','INVALID_SOURCE_RECORD');
  end if;

  select workspace_id into v_workspace from public.public_api_keys
    where id=p_api_key_id and revoked_at is null and expires_at>now() and 'leads.write'=any(scopes)
    for share;
  if not found then
    return jsonb_build_object('ok',false,'error','API_KEY_OR_SCOPE_INVALID');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_workspace||':lead-source:'||p_source_key,0));
  select * into v_source from public.workspace_lead_source_records
    where workspace_id=v_workspace and source_key=p_source_key;
  if found then
    if v_source.request_hash<>p_request_hash then
      return jsonb_build_object('ok',false,'error','SOURCE_RECORD_REUSED');
    end if;
    select jsonb_build_object('id',id,'name',name,'company',company,'email',email,'phone',phone,
      'stage',stage,'value',value,'currency_code',currency_code,'created_at',created_at) into v_lead
    from public.leads where workspace_id=v_workspace and id=v_source.lead_id;
    if not found then
      return jsonb_build_object('ok',false,'error','SOURCE_RECORD_REMOVED');
    end if;
    return jsonb_build_object('ok',true,'lead',v_lead,'replayed',true);
  end if;

  v_result:=public.main_workspace_api_create_lead(
    p_api_key_id,p_idempotency_key,p_request_hash,p_correlation_id,
    p_name,p_company,p_email,p_phone,p_requirement,p_value
  );
  if v_result->>'ok' IS DISTINCT FROM 'true' then return v_result; end if;

  insert into public.workspace_lead_source_records(workspace_id,source_key,request_hash,lead_id)
    values(v_workspace,p_source_key,p_request_hash,(v_result#>>'{lead,id}')::uuid);
  return v_result;
end;
$$;

revoke all on function public.main_workspace_api_create_source_lead(uuid,text,text,uuid,text,text,text,text,text,numeric,text)
  from public,anon,authenticated;
grant execute on function public.main_workspace_api_create_source_lead(uuid,text,text,uuid,text,text,text,text,text,numeric,text)
  to service_role;

commit;
