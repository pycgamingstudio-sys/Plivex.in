begin;
-- A projection keeps the existing text Main Workspace ID and its constrained
-- country/currency pair authoritative even during country changes.
create view public.workspaces with (security_invoker=true) as
select s.workspace_id id, coalesce(b.name,s.workspace_id) name,
 s.country_code,s.currency_code,coalesce(b.tax_registration_status,'unknown') tax_regime_status,
 exists(select 1 from global.tax_rule_versions r where r.country_code=s.country_code
   and r.currency_code=s.currency_code and r.status='verified' and r.effective_from<=current_date
   and (r.effective_to is null or r.effective_to>=current_date)) is_verified,
 s.created_at,s.updated_at
from public.workspace_settings s left join public.business_profile b on b.workspace_id=s.workspace_id
where (s.country_code,s.currency_code) in (('IN','INR'),('US','USD'),('CA','CAD'),('GB','GBP'),('AU','AUD'),('AE','AED'),('SG','SGD'));
revoke all on public.workspaces from public,anon,authenticated;
grant select on public.workspaces to service_role;

alter table public.api_cache_vault
 drop constraint api_cache_vault_provider_key_check,
 add constraint api_cache_vault_provider_key_check check(provider_key in ('taxautomator','avatcado','rel_tax','canada_sales_tax','avatcado_validation','local')),
 add column id uuid not null default gen_random_uuid() unique,
 add column provider text generated always as (provider_key) stored,
 add column domain text check(domain in ('rate','calculation','validation')),
 add column country_code text check(country_code in ('IN','US','GB','AE','CA','AU','SG')),
 add column main_workspace_id text,
 add constraint vault_scope check(main_workspace_id is null or (domain is not null and country_code is not null)),
 alter column value_changed set default true,
 add unique(cache_key);
-- Legacy keys include workspace ID. Do not guess country/domain for old payloads.
create function public.increment_cache_hit(p_cache_key text) returns boolean
language plpgsql set search_path='' as $$
begin
 update public.api_cache_vault set hit_count=hit_count+1,last_accessed_at=now(),updated_at=now()
 where cache_key=p_cache_key and expires_at>now() and response_payload is not null;
 return found;
end $$;

-- Reserve a lease only for the exact version read. Recheck under the row lock.
create function public.tax_vault_claim(p_workspace text,p_provider text,p_key text,p_country text,p_domain text,p_token uuid,p_seen timestamptz,p_force boolean)
returns boolean language plpgsql set search_path='' as $$
begin
 insert into public.api_cache_vault as v(workspace_id,main_workspace_id,provider_key,cache_key,input_hash,country_code,domain,refresh_token,refresh_lease_until)
 values(case when p_workspace ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then p_workspace::uuid else md5(p_workspace)::uuid end,
 p_workspace,p_provider,p_key,p_key,p_country,p_domain,p_token,now()+interval '45 seconds')
 on conflict(cache_key) do update set refresh_token=p_token,refresh_lease_until=excluded.refresh_lease_until
 where v.main_workspace_id=p_workspace and v.provider_key=p_provider and v.domain=p_domain and v.country_code=p_country
 and v.fetched_at is not distinct from p_seen and (p_force or v.expires_at<=now())
 and (v.refresh_lease_until is null or v.refresh_lease_until<=now());
 return found;
end $$;

-- Use a provider-wide bucket alongside historical per-workspace accounting.
alter table public.api_usage_monthly
 drop constraint api_usage_monthly_provider_key_check,
 add constraint api_usage_monthly_provider_key_check check(provider_key in ('taxautomator','avatcado','rel_tax','canada_sales_tax','avatcado_validation')),
 add column id uuid not null default gen_random_uuid() unique,
 add column provider text generated always as (case when workspace_id='00000000-0000-0000-0000-000000000000' then provider_key else provider_key||'/'||workspace_id::text end) stored,
 add column month_bucket text generated always as (extract(year from month_start)::int::text||'-'||lpad(extract(month from month_start)::int::text,2,'0')) stored,
 add column call_count integer generated always as (request_count::integer) stored,
 add column quota_cap integer generated always as (quota_limit::integer) stored,
 add column soft_warn_pct integer not null default 80 check(soft_warn_pct between 1 and 100),
 add column window_start timestamptz, add column window_calls integer not null default 0,
 add unique(provider,month_bucket);
insert into public.api_usage_monthly(workspace_id,provider_key,month_start,request_count,quota_limit)
select '00000000-0000-0000-0000-000000000000',provider_key,month_start,sum(request_count),
 case provider_key when 'taxautomator' then 10000 when 'avatcado' then 100000 else 10000 end
from public.api_usage_monthly where provider_key in ('taxautomator','avatcado','rel_tax')
group by provider_key,month_start;

create function public.increment_api_usage(p_provider text,p_month_bucket text,p_quota_cap integer)
returns table(allowed boolean,quota_remaining integer,soft_warning boolean,reason text)
language plpgsql set search_path='' as $$
declare
 cap integer := case p_provider when 'taxautomator' then 10000 when 'avatcado_validation' then 500 when 'avatcado' then 100000 when 'rel_tax' then 10000 end;
 bucket date := date_trunc('month',now() at time zone 'UTC')::date;
 u public.api_usage_monthly;
begin
 if cap is null or p_quota_cap is null or p_quota_cap<1 or p_month_bucket is distinct from to_char(bucket,'YYYY-MM') then raise exception 'INVALID_BUDGET'; end if;
 cap:=least(cap,p_quota_cap);
 insert into public.api_usage_monthly(workspace_id,provider_key,month_start,quota_limit)
 values('00000000-0000-0000-0000-000000000000',p_provider,bucket,cap) on conflict do nothing;
 select * into strict u from public.api_usage_monthly where provider=p_provider and month_bucket=p_month_bucket for update;
 cap:=least(cap,u.quota_cap);
 if u.window_start is null or u.window_start<=now()-interval '1 minute' then u.window_start:=now(); u.window_calls:=0; end if;
 if u.call_count>=cap then reason:='QUOTA_EXHAUSTED';
 elsif u.window_calls >= (case when p_provider like 'avatcado%' then 5 when p_provider='rel_tax' then 30 else 60 end) then reason:='RATE_LIMITED';
 else
 update public.api_usage_monthly set request_count=request_count+1,quota_limit=cap,updated_at=now(),
 window_start=u.window_start,window_calls=u.window_calls+1 where id=u.id returning * into u;
 end if;
 allowed:=reason is null;
 quota_remaining:=greatest(0,cap-u.call_count);
 soft_warning:=u.call_count::bigint*100>=cap::bigint*u.soft_warn_pct;
 return next;
end $$;

create table public.audit_logs(
 id uuid primary key default gen_random_uuid(), workspace_id text, domain text check(domain in ('rate','calculation','validation')),
 country_code text check(country_code in ('IN','US','GB','AE','CA','AU','SG')),
 cache_key text check(cache_key ~ '^[a-f0-9]{64}$'), provider text,
 source_type text check(source_type in ('CACHE_HIT','UPSTREAM_FRESH','LOCAL_RULE','FALLBACK_STALE')),
 cache_status text not null,degraded boolean not null,quota_remaining integer,latency_ms integer not null check(latency_ms>=0),
 metadata jsonb not null default '{}' check(jsonb_typeof(metadata)='object' and metadata - array['stale_reason','error','value_changed','soft_warning']::text[]='{}'),
 created_at timestamptz not null default now()
);
create index audit_workspace_time on public.audit_logs(workspace_id,created_at desc);
alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from public,anon,authenticated,service_role;
grant insert,select on public.audit_logs to service_role;
create function public.tax_audit_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'APPEND_ONLY'; end $$;
create trigger tax_audit_immutable before update or delete or truncate on public.audit_logs for each statement execute function public.tax_audit_immutable();
revoke all on function public.increment_cache_hit(text),public.increment_api_usage(text,text,integer),public.tax_vault_claim(text,text,text,text,text,uuid,timestamptz,boolean),public.tax_audit_immutable() from public,anon,authenticated;
grant execute on function public.increment_cache_hit(text),public.increment_api_usage(text,text,integer),public.tax_vault_claim(text,text,text,text,text,uuid,timestamptz,boolean) to service_role;
commit;
