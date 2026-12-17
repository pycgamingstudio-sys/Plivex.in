begin;

create table if not exists public.workspace_cashflow_scenarios (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 name text not null check(length(btrim(name)) between 2 and 80),
 receivables_adjustment_pct numeric(7,2) not null default 0 check(receivables_adjustment_pct between -100 and 300),
 payables_adjustment_pct numeric(7,2) not null default 0 check(payables_adjustment_pct between -100 and 300),
 expenses_adjustment_pct numeric(7,2) not null default 0 check(expenses_adjustment_pct between -100 and 300),
 created_by uuid not null references auth.users(id) on delete restrict,
 updated_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id)
);
create unique index if not exists workspace_cashflow_scenarios_name
 on public.workspace_cashflow_scenarios(workspace_id,lower(name));

create table if not exists public.workspace_cashflow_targets (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 month date not null check(extract(day from month)=1),
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 target_net numeric(20,4) not null,
 created_by uuid not null references auth.users(id) on delete restrict,
 updated_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,month,currency_code),
 unique(workspace_id,id)
);
create index if not exists workspace_cashflow_targets_period
 on public.workspace_cashflow_targets(workspace_id,month,currency_code);

alter table public.workspace_cashflow_scenarios enable row level security;
alter table public.workspace_cashflow_targets enable row level security;
revoke all on public.workspace_cashflow_scenarios,public.workspace_cashflow_targets from public,anon,authenticated;
grant all on public.workspace_cashflow_scenarios,public.workspace_cashflow_targets to service_role;

create or replace function public.main_workspace_forecast_plan(
 p_workspace_id text,
 p_action text,
 p_values jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
 v_actor uuid:=auth.uid();
 v_workspace uuid;
 v_global_role text;
 v_public_access boolean;
 v_global_access boolean;
 v_id uuid;
 v_name text;
 v_scenarios jsonb;
 v_targets jsonb;
begin
 if v_actor is null or p_workspace_id is null then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_workspace_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{4}-[0-9a-f]{12}
 if jsonb_typeof(coalesce(p_values,'{}'::jsonb)) is distinct from 'object' then
   return jsonb_build_object('ok',false,'reason','invalid_values');
 end if;

 if p_action='list' then
   select coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'name',name,'receivables_adjustment_pct',receivables_adjustment_pct,
     'payables_adjustment_pct',payables_adjustment_pct,'expenses_adjustment_pct',expenses_adjustment_pct,
     'created_at',created_at,'updated_at',updated_at
   ) order by lower(name)),'[]'::jsonb) into v_scenarios
   from public.workspace_cashflow_scenarios where workspace_id=p_workspace_id;
   select coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'month',month,'currency_code',currency_code,'target_net',target_net,
     'created_at',created_at,'updated_at',updated_at
   ) order by month,currency_code),'[]'::jsonb) into v_targets
   from public.workspace_cashflow_targets where workspace_id=p_workspace_id;
   return jsonb_build_object('ok',true,'scenarios',v_scenarios,'targets',v_targets);

 elsif p_action='save_scenario' then
   v_name:=btrim(coalesce(p_values->>'name',''));
   if length(v_name) not between 2 and 80
     or coalesce((p_values->>'receivables_adjustment_pct')::numeric,0) not between -100 and 300
     or coalesce((p_values->>'payables_adjustment_pct')::numeric,0) not between -100 and 300
     or coalesce((p_values->>'expenses_adjustment_pct')::numeric,0) not between -100 and 300 then
     return jsonb_build_object('ok',false,'reason','invalid_scenario');
   end if;
   if nullif(p_values->>'id','') is null then
     insert into public.workspace_cashflow_scenarios(
       workspace_id,name,receivables_adjustment_pct,payables_adjustment_pct,expenses_adjustment_pct,created_by,updated_by
     ) values(
       p_workspace_id,v_name,coalesce((p_values->>'receivables_adjustment_pct')::numeric,0),
       coalesce((p_values->>'payables_adjustment_pct')::numeric,0),
       coalesce((p_values->>'expenses_adjustment_pct')::numeric,0),v_actor,v_actor
     ) returning id into v_id;
   else
     update public.workspace_cashflow_scenarios set name=v_name,
       receivables_adjustment_pct=coalesce((p_values->>'receivables_adjustment_pct')::numeric,0),
       payables_adjustment_pct=coalesce((p_values->>'payables_adjustment_pct')::numeric,0),
       expenses_adjustment_pct=coalesce((p_values->>'expenses_adjustment_pct')::numeric,0),
       updated_by=v_actor,updated_at=now()
     where workspace_id=p_workspace_id and id=(p_values->>'id')::uuid returning id into v_id;
     if v_id is null then return jsonb_build_object('ok',false,'reason','scenario_not_found'); end if;
   end if;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(p_workspace_id,v_actor,'forecast.scenario_saved','cashflow_scenario',v_id::text,
     jsonb_build_object('name',v_name,'receivables_adjustment_pct',coalesce((p_values->>'receivables_adjustment_pct')::numeric,0),
       'payables_adjustment_pct',coalesce((p_values->>'payables_adjustment_pct')::numeric,0),
       'expenses_adjustment_pct',coalesce((p_values->>'expenses_adjustment_pct')::numeric,0)));
   return jsonb_build_object('ok',true,'id',v_id);

 elsif p_action='delete_scenario' then
   delete from public.workspace_cashflow_scenarios where workspace_id=p_workspace_id and id=(p_values->>'id')::uuid returning id into v_id;
   if v_id is null then return jsonb_build_object('ok',false,'reason','scenario_not_found'); end if;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
   values(p_workspace_id,v_actor,'forecast.scenario_deleted','cashflow_scenario',v_id::text);
   return jsonb_build_object('ok',true,'id',v_id);

 elsif p_action='save_target' then
   if p_values->>'month' is null
     or extract(day from (p_values->>'month')::date)<>1
     or upper(coalesce(p_values->>'currency_code','')) !~ '^[A-Z]{3}$'
     or coalesce(p_values->>'target_net','') !~ '^-?[0-9]{1,16}([.][0-9]{1,4})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_target');
   end if;
   insert into public.workspace_cashflow_targets(workspace_id,month,currency_code,target_net,created_by,updated_by)
   values(p_workspace_id,(p_values->>'month')::date,upper(p_values->>'currency_code'),
     (p_values->>'target_net')::numeric,v_actor,v_actor)
   on conflict(workspace_id,month,currency_code) do update set
     target_net=excluded.target_net,updated_by=v_actor,updated_at=now()
   returning id into v_id;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(p_workspace_id,v_actor,'forecast.target_saved','cashflow_target',v_id::text,
     jsonb_build_object('month',p_values->>'month','currency_code',upper(p_values->>'currency_code'),'target_net',p_values->>'target_net'));
   return jsonb_build_object('ok',true,'id',v_id);
 else
   return jsonb_build_object('ok',false,'reason','unknown_action');
 end if;
exception
 when invalid_text_representation or numeric_value_out_of_range or check_violation or unique_violation then
   return jsonb_build_object('ok',false,'reason','invalid_forecast_plan');
end;
$function$;

revoke all on function public.main_workspace_forecast_plan(text,text,jsonb) from public,anon;
grant execute on function public.main_workspace_forecast_plan(text,text,jsonb) to authenticated;

commit;
 then
   v_workspace:=p_workspace_id::uuid;
   select wm.role::text into v_global_role
   from global.workspace_members wm
   where wm.workspace_id=v_workspace and wm.user_id=v_actor and wm.status='active';
 end if;
 v_global_access:=coalesce(v_global_role in ('owner','admin','manager','accountant'),false);
 v_public_access:=coalesce(public.has_ws_role(
   p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'accountant'::public.app_role]
 ),false);
 if (v_global_role is not null and not v_global_access) or not (v_global_access or v_public_access) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if jsonb_typeof(coalesce(p_values,'{}'::jsonb)) is distinct from 'object' then
   return jsonb_build_object('ok',false,'reason','invalid_values');
 end if;

 if p_action='list' then
   select coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'name',name,'receivables_adjustment_pct',receivables_adjustment_pct,
     'payables_adjustment_pct',payables_adjustment_pct,'expenses_adjustment_pct',expenses_adjustment_pct,
     'created_at',created_at,'updated_at',updated_at
   ) order by lower(name)),'[]'::jsonb) into v_scenarios
   from public.workspace_cashflow_scenarios where workspace_id=p_workspace_id;
   select coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'month',month,'currency_code',currency_code,'target_net',target_net,
     'created_at',created_at,'updated_at',updated_at
   ) order by month,currency_code),'[]'::jsonb) into v_targets
   from public.workspace_cashflow_targets where workspace_id=p_workspace_id;
   return jsonb_build_object('ok',true,'scenarios',v_scenarios,'targets',v_targets);

 elsif p_action='save_scenario' then
   v_name:=btrim(coalesce(p_values->>'name',''));
   if length(v_name) not between 2 and 80
     or coalesce((p_values->>'receivables_adjustment_pct')::numeric,0) not between -100 and 300
     or coalesce((p_values->>'payables_adjustment_pct')::numeric,0) not between -100 and 300
     or coalesce((p_values->>'expenses_adjustment_pct')::numeric,0) not between -100 and 300 then
     return jsonb_build_object('ok',false,'reason','invalid_scenario');
   end if;
   if nullif(p_values->>'id','') is null then
     insert into public.workspace_cashflow_scenarios(
       workspace_id,name,receivables_adjustment_pct,payables_adjustment_pct,expenses_adjustment_pct,created_by,updated_by
     ) values(
       p_workspace_id,v_name,coalesce((p_values->>'receivables_adjustment_pct')::numeric,0),
       coalesce((p_values->>'payables_adjustment_pct')::numeric,0),
       coalesce((p_values->>'expenses_adjustment_pct')::numeric,0),v_actor,v_actor
     ) returning id into v_id;
   else
     update public.workspace_cashflow_scenarios set name=v_name,
       receivables_adjustment_pct=coalesce((p_values->>'receivables_adjustment_pct')::numeric,0),
       payables_adjustment_pct=coalesce((p_values->>'payables_adjustment_pct')::numeric,0),
       expenses_adjustment_pct=coalesce((p_values->>'expenses_adjustment_pct')::numeric,0),
       updated_by=v_actor,updated_at=now()
     where workspace_id=p_workspace_id and id=(p_values->>'id')::uuid returning id into v_id;
     if v_id is null then return jsonb_build_object('ok',false,'reason','scenario_not_found'); end if;
   end if;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(p_workspace_id,v_actor,'forecast.scenario_saved','cashflow_scenario',v_id::text,
     jsonb_build_object('name',v_name,'receivables_adjustment_pct',coalesce((p_values->>'receivables_adjustment_pct')::numeric,0),
       'payables_adjustment_pct',coalesce((p_values->>'payables_adjustment_pct')::numeric,0),
       'expenses_adjustment_pct',coalesce((p_values->>'expenses_adjustment_pct')::numeric,0)));
   return jsonb_build_object('ok',true,'id',v_id);

 elsif p_action='delete_scenario' then
   delete from public.workspace_cashflow_scenarios where workspace_id=p_workspace_id and id=(p_values->>'id')::uuid returning id into v_id;
   if v_id is null then return jsonb_build_object('ok',false,'reason','scenario_not_found'); end if;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
   values(p_workspace_id,v_actor,'forecast.scenario_deleted','cashflow_scenario',v_id::text);
   return jsonb_build_object('ok',true,'id',v_id);

 elsif p_action='save_target' then
   if p_values->>'month' is null
     or extract(day from (p_values->>'month')::date)<>1
     or upper(coalesce(p_values->>'currency_code','')) !~ '^[A-Z]{3}$'
     or coalesce(p_values->>'target_net','') !~ '^-?[0-9]{1,16}([.][0-9]{1,4})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_target');
   end if;
   insert into public.workspace_cashflow_targets(workspace_id,month,currency_code,target_net,created_by,updated_by)
   values(p_workspace_id,(p_values->>'month')::date,upper(p_values->>'currency_code'),
     (p_values->>'target_net')::numeric,v_actor,v_actor)
   on conflict(workspace_id,month,currency_code) do update set
     target_net=excluded.target_net,updated_by=v_actor,updated_at=now()
   returning id into v_id;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(p_workspace_id,v_actor,'forecast.target_saved','cashflow_target',v_id::text,
     jsonb_build_object('month',p_values->>'month','currency_code',upper(p_values->>'currency_code'),'target_net',p_values->>'target_net'));
   return jsonb_build_object('ok',true,'id',v_id);
 else
   return jsonb_build_object('ok',false,'reason','unknown_action');
 end if;
exception
 when invalid_text_representation or numeric_value_out_of_range or check_violation or unique_violation then
   return jsonb_build_object('ok',false,'reason','invalid_forecast_plan');
end;
$function$;

revoke all on function public.main_workspace_forecast_plan(text,text,jsonb) from public,anon;
grant execute on function public.main_workspace_forecast_plan(text,text,jsonb) to authenticated;

commit;
