begin;
alter table public.workspace_settings add column nova_daily_token_budget integer check(nova_daily_token_budget between 1000 and 100000000);
create table public.workspace_nova_model_usage (
 workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 day date not null, reserved_tokens bigint not null check(reserved_tokens>=0),created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
 primary key(workspace_id,day)
);
alter table public.workspace_nova_model_usage enable row level security;
create policy service_only_nova_usage on public.workspace_nova_model_usage for all to anon,authenticated using(false) with check(false);
revoke all on public.workspace_nova_model_usage from public,anon,authenticated;
create function public.main_workspace_nova_reserve(w text,actor uuid,estimate integer) returns boolean language plpgsql
security definer set search_path=pg_catalog,public as $$
declare ceiling int; cc text; allocated bigint;
begin
 if estimate is null or estimate<=0 or estimate>20000000 or actor is null then return false;end if;
 select nova_daily_token_budget,country_code into ceiling,cc from public.workspace_settings where workspace_id=w for share;
 if ceiling is null then return true;end if;
 if not exists(select 1 from public.workspace_members where workspace_id=w and user_id=actor and status='active')
 then return false;end if;
 if estimate>ceiling then return false;end if;
 insert into public.workspace_nova_model_usage(workspace_id,country_code,day,reserved_tokens,created_by)
 values(w,cc,(now() at time zone 'UTC')::date,estimate,actor)
 on conflict(workspace_id,day) do update set reserved_tokens=workspace_nova_model_usage.reserved_tokens+excluded.reserved_tokens,updated_at=now()
 where workspace_nova_model_usage.reserved_tokens+excluded.reserved_tokens<=ceiling
 returning reserved_tokens into allocated;
 return allocated is not null;
end; $$;
revoke all on function public.main_workspace_nova_reserve(text,uuid,int) from public,anon,authenticated;
grant execute on function public.main_workspace_nova_reserve(text,uuid,int) to service_role;

create function public.main_workspace_nova_budget(w text,daily_tokens integer default null,save boolean default false) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid();ceiling int; used bigint;
begin
 if actor is null or not public.main_workspace_user_has_permission(w,actor,'workspace.configure')
 or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') then raise exception using errcode='42501',message='nova_budget_access_denied';end if;
 if save then
  update public.workspace_settings set nova_daily_token_budget=daily_tokens where workspace_id=w returning nova_daily_token_budget into ceiling;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(w,actor,'nova.budget_updated','workspace',w,jsonb_build_object('budget',daily_tokens));
 else
  select nova_daily_token_budget into strict ceiling from public.workspace_settings where workspace_id=w;
 end if;
 select reserved_tokens into used from public.workspace_nova_model_usage where workspace_id=w and day=(now() at time zone 'UTC')::date;
 return jsonb_build_object('daily_tokens',ceiling,'reserved',coalesce(used,0));
end; $$;
revoke all on function public.main_workspace_nova_budget(text,int,boolean) from public,anon,authenticated;
grant execute on function public.main_workspace_nova_budget(text,int,boolean) to authenticated;

create function public.main_workspace_nova_whatsapp_tasks(w text,sender text,message_key text) returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid; matches int; total int; audit_key uuid;
begin
 if sender is null or sender !~ '^[1-9][0-9]{7,14}$' or length(message_key) not between 6 and 220 then return null;end if;
 select count(*),(array_agg(u.id))[1] into matches,actor from auth.users u
 join public.workspace_members m on m.user_id=u.id and m.workspace_id=w and m.status='active'
 where u.phone_confirmed_at is not null and ltrim(u.phone,'+')=sender;
 if matches<>1 or not exists(select 1 from public.workspace_settings where workspace_id=w and business_os_tasks_enabled)
 or not public.main_workspace_user_has_permission(w,actor,'tasks.read') or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*')
 then return null;end if;
 audit_key:=md5('whatsapp-nova:'||w||':'||message_key)::uuid;
 perform pg_advisory_xact_lock(hashtextextended(audit_key::text,0));
 if exists(select 1 from public.workspace_audit_events where workspace_id=w and correlation_id=audit_key and action='nova.whatsapp_task_read') then return null;end if;
 select count(*) into total from public.workspace_tasks where workspace_id=w and assignee=actor and status<>'done' and deleted_at is null
  and linked_entity_id is null;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id)
 values(w,actor,'nova.whatsapp_task_read','workspace',w,audit_key);
 return total;
end; $$;
revoke all on function public.main_workspace_nova_whatsapp_tasks(text,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_nova_whatsapp_tasks(text,text,text) to service_role;
commit;
