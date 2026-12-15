begin;

create table if not exists public.api_cache_vault (
  workspace_id uuid not null,
  provider_key text not null check (provider_key in ('taxautomator','avatcado','rel_tax')),
  cache_key text not null check (cache_key ~ '^[a-f0-9]{64}$'),
  input_hash text not null check (input_hash ~ '^[a-f0-9]{64}$'),
  response_payload jsonb,
  previous_payload jsonb,
  payload_hash text check (payload_hash is null or payload_hash ~ '^[a-f0-9]{64}$'),
  previous_hash text check (previous_hash is null or previous_hash ~ '^[a-f0-9]{64}$'),
  value_changed boolean,
  unchanged_refresh_count bigint not null default 0 check (unchanged_refresh_count >= 0),
  last_unchanged_at timestamptz,
  fetched_at timestamptz,
  last_verified_at timestamptz,
  expires_at timestamptz not null default to_timestamp(0),
  hit_count bigint not null default 0 check (hit_count >= 0),
  last_accessed_at timestamptz,
  refresh_lease_until timestamptz,
  refresh_token uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, provider_key, cache_key)
);

create index if not exists api_cache_vault_expiry_idx
  on public.api_cache_vault (expires_at);
create index if not exists api_cache_vault_workspace_provider_idx
  on public.api_cache_vault (workspace_id, provider_key, last_verified_at desc);

create table if not exists public.api_usage_monthly (
  workspace_id uuid not null,
  provider_key text not null check (provider_key in ('taxautomator','avatcado','rel_tax')),
  month_start date not null,
  request_count bigint not null default 0 check (request_count >= 0),
  quota_limit bigint not null check (quota_limit > 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, provider_key, month_start)
);

create table if not exists public.api_cache_incidents (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  provider_key text not null check (provider_key in ('taxautomator','avatcado','rel_tax')),
  cache_key text not null check (cache_key ~ '^[a-f0-9]{64}$'),
  incident_code text not null check (incident_code ~ '^[A-Z0-9_]{1,64}$'),
  http_status integer,
  occurred_at timestamptz not null default now()
);

create index if not exists api_cache_incidents_workspace_time_idx
  on public.api_cache_incidents (workspace_id, occurred_at desc);
create index if not exists api_usage_monthly_workspace_month_idx
  on public.api_usage_monthly (workspace_id, month_start desc);

alter table public.api_cache_vault enable row level security;
alter table public.api_usage_monthly enable row level security;
alter table public.api_cache_incidents enable row level security;

revoke all on public.api_cache_vault, public.api_usage_monthly, public.api_cache_incidents from public, anon, authenticated;
grant all on public.api_cache_vault, public.api_usage_monthly, public.api_cache_incidents to service_role;
revoke all on sequence public.api_cache_incidents_id_seq from public, anon, authenticated;
grant usage, select on sequence public.api_cache_incidents_id_seq to service_role;

create or replace function public.api_cache_vault_increment_hit(
  p_workspace_id uuid, p_provider_key text, p_cache_key text
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.api_cache_vault
     set hit_count = hit_count + 1,
         last_accessed_at = now(),
         updated_at = now()
   where workspace_id = p_workspace_id
     and provider_key = p_provider_key
     and cache_key = p_cache_key
     and response_payload is not null
     and expires_at > now();
  return found;
end;
$$;

create or replace function public.api_usage_monthly_reserve(
  p_workspace_id uuid, p_provider_key text, p_monthly_limit bigint
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_reserved bigint;
begin
  if p_monthly_limit < 1 then return false; end if;
  insert into public.api_usage_monthly(workspace_id,provider_key,month_start,request_count,quota_limit)
  values (p_workspace_id,p_provider_key,date_trunc('month',now())::date,1,p_monthly_limit)
  on conflict (workspace_id,provider_key,month_start) do update
    set request_count = public.api_usage_monthly.request_count + 1,
        quota_limit = excluded.quota_limit,
        updated_at = now()
    where public.api_usage_monthly.request_count < least(public.api_usage_monthly.quota_limit, excluded.quota_limit)
  returning request_count into v_reserved;
  return v_reserved is not null;
end;
$$;

create or replace function public.api_cache_vault_claim_refresh(
  p_workspace_id uuid, p_provider_key text, p_cache_key text, p_input_hash text,
  p_refresh_token uuid, p_lease_seconds integer default 30
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_claimed uuid;
begin
  insert into public.api_cache_vault(
    workspace_id,provider_key,cache_key,input_hash,expires_at,refresh_lease_until,refresh_token
  ) values (
    p_workspace_id,p_provider_key,p_cache_key,p_input_hash,to_timestamp(0),
    now() + make_interval(secs => greatest(5,least(p_lease_seconds,120))),p_refresh_token
  )
  on conflict (workspace_id,provider_key,cache_key) do update
    set input_hash = excluded.input_hash,
        refresh_lease_until = now() + make_interval(secs => greatest(5,least(p_lease_seconds,120))),
        refresh_token = excluded.refresh_token,
        updated_at = now()
    where public.api_cache_vault.refresh_lease_until is null
       or public.api_cache_vault.refresh_lease_until <= now()
  returning refresh_token into v_claimed;
  return v_claimed = p_refresh_token;
end;
$$;

create or replace function public.api_cache_vault_release_refresh(
  p_workspace_id uuid, p_provider_key text, p_cache_key text, p_refresh_token uuid
) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.api_cache_vault
     set refresh_lease_until = null, refresh_token = null, updated_at = now()
   where workspace_id = p_workspace_id and provider_key = p_provider_key
     and cache_key = p_cache_key and refresh_token = p_refresh_token;
$$;

create or replace function public.api_cache_vault_store(
  p_workspace_id uuid, p_provider_key text, p_cache_key text, p_input_hash text,
  p_response_payload jsonb, p_payload_hash text, p_refresh_token uuid
) returns table(value_changed boolean, unchanged_refresh_count bigint)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  insert into public.api_cache_vault as current_row (
    workspace_id,provider_key,cache_key,input_hash,response_payload,payload_hash,
    value_changed,unchanged_refresh_count,fetched_at,last_verified_at,expires_at,
    refresh_lease_until,refresh_token,updated_at
  ) values (
    p_workspace_id,p_provider_key,p_cache_key,p_input_hash,p_response_payload,p_payload_hash,
    true,0,now(),now(),now()+interval '30 days',null,null,now()
  )
  on conflict (workspace_id,provider_key,cache_key) do update set
    input_hash = excluded.input_hash,
    previous_payload = case
      when current_row.payload_hash is not null and current_row.payload_hash <> excluded.payload_hash
      then current_row.response_payload else current_row.previous_payload end,
    previous_hash = case
      when current_row.payload_hash is not null and current_row.payload_hash <> excluded.payload_hash
      then current_row.payload_hash else current_row.previous_hash end,
    value_changed = current_row.payload_hash is null or current_row.payload_hash <> excluded.payload_hash,
    unchanged_refresh_count = case
      when current_row.payload_hash = excluded.payload_hash then current_row.unchanged_refresh_count + 1
      else 0 end,
    last_unchanged_at = case
      when current_row.payload_hash = excluded.payload_hash then now() else null end,
    response_payload = excluded.response_payload,
    payload_hash = excluded.payload_hash,
    fetched_at = now(),
    last_verified_at = now(),
    expires_at = now()+interval '30 days',
    refresh_lease_until = null,
    refresh_token = null,
    updated_at = now()
  returning current_row.value_changed,current_row.unchanged_refresh_count;
end;
$$;

revoke all on function public.api_cache_vault_increment_hit(uuid,text,text) from public,anon,authenticated;
revoke all on function public.api_usage_monthly_reserve(uuid,text,bigint) from public,anon,authenticated;
revoke all on function public.api_cache_vault_claim_refresh(uuid,text,text,text,uuid,integer) from public,anon,authenticated;
revoke all on function public.api_cache_vault_release_refresh(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.api_cache_vault_store(uuid,text,text,text,jsonb,text,uuid) from public,anon,authenticated;
grant execute on function public.api_cache_vault_increment_hit(uuid,text,text) to service_role;
grant execute on function public.api_usage_monthly_reserve(uuid,text,bigint) to service_role;
grant execute on function public.api_cache_vault_claim_refresh(uuid,text,text,text,uuid,integer) to service_role;
grant execute on function public.api_cache_vault_release_refresh(uuid,text,text,uuid) to service_role;
grant execute on function public.api_cache_vault_store(uuid,text,text,text,jsonb,text,uuid) to service_role;

comment on table public.api_cache_vault is
  'Workspace-isolated, server-only 30-day cache for external tax APIs. Never expose raw provider credentials or allow browser reads.';
comment on table public.api_usage_monthly is
  'Atomic per-workspace monthly outbound API request budget; counts actual upstream reservations, not cache hits.';
comment on table public.api_cache_incidents is
  'Minimal provider incident telemetry; stores status/code only, never request payloads, tax identifiers or credentials.';

commit;
