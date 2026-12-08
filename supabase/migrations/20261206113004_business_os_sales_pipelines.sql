begin;
alter table public.workspace_settings add column business_os_pipelines_enabled boolean not null default true;
insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated) values
 ('crm.pipeline.read','View sales pipelines','View pipeline stages and forecasts',array['admin','manager','employee']::app_role[],false),
 ('crm.pipeline.write','Update deals','Assign leads to stages and record forecasts',array['admin','manager']::app_role[],false),
 ('crm.pipeline.manage','Configure pipelines','Configure stages, scoring, rotation and public intake',array['admin','manager']::app_role[],true)
on conflict(permission_key) do nothing;
do $$
declare old_check text;
begin
 select pg_get_expr(conbin,conrelid) into strict old_check from pg_constraint where conrelid='public.workspace_permission_overrides'::regclass and conname='workspace_permission_overrides_permission_key_check';
 alter table public.workspace_permission_overrides drop constraint workspace_permission_overrides_permission_key_check;
 execute 'alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check check ('||old_check||' or permission_key in (''crm.pipeline.read'',''crm.pipeline.write'',''crm.pipeline.manage''))';
end;
$$;
create table public.workspace_sales_pipelines (
 id uuid primary key default gen_random_uuid(), workspace_id text not null references public.workspace_settings(workspace_id), country_code text not null,
 name text not null check(length(btrim(name)) between 1 and 80), stages jsonb not null,
 scoring jsonb not null, assignment_pool uuid[] not null default '{}', last_assignee uuid,
 capture_key uuid unique, created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), deleted_at timestamptz, unique(workspace_id,id)
);
create unique index workspace_sales_pipeline_name on public.workspace_sales_pipelines(workspace_id,lower(name)) where deleted_at is null;
create table public.workspace_sales_deals (
 id uuid primary key default gen_random_uuid(), workspace_id text not null, pipeline_id uuid not null, lead_id uuid not null,
 stage text not null, probability int not null check(probability between 0 and 100), expected_close date, lost_reason text check(length(lost_reason)<=240),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
 unique(workspace_id,lead_id),foreign key(workspace_id,pipeline_id) references public.workspace_sales_pipelines(workspace_id,id),
 foreign key(workspace_id,lead_id) references public.leads(workspace_id,id)
);
create index workspace_sales_deals_forecast on public.workspace_sales_deals(workspace_id,pipeline_id,stage,expected_close) where deleted_at is null;
create table public.workspace_sales_intake (
 id uuid primary key, workspace_id text not null,pipeline_id uuid not null,lead_id uuid not null,created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
 foreign key(workspace_id,pipeline_id) references public.workspace_sales_pipelines(workspace_id,id),
 foreign key(workspace_id,lead_id) references public.leads(workspace_id,id)
);
create index workspace_sales_intake_daily on public.workspace_sales_intake(workspace_id,created_at);
create function business_access.pipeline_permission(p_workspace text,p_key text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and p_key in ('crm.pipeline.read','crm.pipeline.write','crm.pipeline.manage')
 and exists(select 1 from public.workspace_settings where workspace_id=p_workspace and business_os_pipelines_enabled)
 and public.main_workspace_user_has_permission(p_workspace,auth.uid(),p_key)
 and public.main_workspace_user_can_access_scope(p_workspace,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.pipeline_permission(text,text) from public,anon,authenticated;
grant execute on function business_access.pipeline_permission(text,text) to authenticated;
do $$
declare tab text;
begin
 foreach tab in array array['workspace_sales_pipelines','workspace_sales_deals','workspace_sales_intake'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('create policy pipeline_read on public.%I for select to authenticated using (deleted_at is null and business_access.pipeline_permission(workspace_id,''crm.pipeline.read''))',tab);
  execute format('revoke all on table public.%I from public,anon,authenticated',tab);
  execute format('grant select on table public.%I to authenticated',tab);
 end loop;
end;
$$;
create function public.main_workspace_configure_pipeline(p_workspace text,p_id uuid,p_name text,p_stages jsonb,p_scoring jsonb,p_pool uuid[],p_capture boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare s jsonb; country text; prev public.workspace_sales_pipelines%rowtype;
begin
 if not business_access.pipeline_permission(p_workspace,'crm.pipeline.manage') then raise exception using errcode='42501',message='pipeline_access_denied'; end if;
 if p_id is null or jsonb_typeof(p_stages) is distinct from 'array' or jsonb_array_length(p_stages) not between 2 and 30
 or jsonb_typeof(p_scoring) is distinct from 'object' or p_capture is null or cardinality(p_pool)>100 then raise exception 'invalid_pipeline'; end if;
 for s in select value from jsonb_array_elements(p_stages) loop
  if s->>'name' is null or length(btrim(s->>'name')) not between 1 and 48 or s->>'kind' is null or s->>'kind' not in ('open','won','lost')
   or (s->>'probability') is null or (s->>'probability') !~ '^[0-9]{1,3}$' or (s->>'probability')::int>100 then raise exception 'invalid_stage'; end if;
 end loop;
 if (p_stages->0->>'kind')<>'open' or (select count(distinct lower(value->>'name')) from jsonb_array_elements(p_stages))<>jsonb_array_length(p_stages) then raise exception 'invalid_stages'; end if;
 if exists(select 1 from jsonb_each_text(p_scoring) where key not in ('email','phone','company','requirement','value','followup') or value !~ '^[0-9]{1,2}$') then raise exception 'invalid_score_rule'; end if;
 if exists(select 1 from unnest(p_pool) u where not exists(select 1 from public.workspace_members m where m.workspace_id=p_workspace and m.user_id=u and m.status='active'))
 or cardinality(p_pool)<>(select count(distinct u) from unnest(p_pool) u) then raise exception 'invalid_assignment_pool'; end if;
 select country_code into strict country from public.workspace_settings where workspace_id=p_workspace;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into prev from public.workspace_sales_pipelines where id=p_id for update;
 if found then
  if prev.workspace_id<>p_workspace or prev.deleted_at is not null then raise exception 'pipeline_unavailable'; end if;
  if exists(select 1 from public.workspace_sales_deals d where d.workspace_id=p_workspace and d.pipeline_id=p_id and d.deleted_at is null
   and not exists(select 1 from jsonb_array_elements(p_stages) j join jsonb_array_elements(prev.stages) old on old->>'name'=j->>'name'
    where j->>'name'=d.stage and j->>'kind'=old->>'kind')) then raise exception 'move_existing_deals_before_removing_or_changing_stage'; end if;
  update public.workspace_sales_pipelines set name=btrim(p_name),stages=p_stages,scoring=p_scoring,assignment_pool=coalesce(p_pool,'{}'),
  capture_key=case when p_capture then coalesce(capture_key,gen_random_uuid()) end,updated_at=now() where id=p_id;
 else
  insert into public.workspace_sales_pipelines(id,workspace_id,country_code,name,stages,scoring,assignment_pool,capture_key,created_by)
  values(p_id,p_workspace,country,btrim(p_name),p_stages,p_scoring,coalesce(p_pool,'{}'),case when p_capture then gen_random_uuid() end,auth.uid());
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id) values(p_workspace,auth.uid(),'crm.pipeline_configured','pipeline',p_id::text);
 return p_id;
end;
$$;
create function business_access.next_pipeline_owner(p_workspace text,p_pipeline uuid)
returns uuid language plpgsql set search_path=pg_catalog,public as $$
declare r public.workspace_sales_pipelines%rowtype; winner uuid;
begin
 select * into strict r from public.workspace_sales_pipelines where id=p_pipeline and workspace_id=p_workspace for update;
 select u into winner from unnest(r.assignment_pool) with ordinality t(u,pos) join public.workspace_members m on m.workspace_id=p_workspace and m.user_id=u and m.status='active'
 order by case when pos>coalesce(array_position(r.assignment_pool,r.last_assignee),0) then 0 else 1 end,pos limit 1;
 if winner is not null then update public.workspace_sales_pipelines set last_assignee=winner where id=p_pipeline; end if;
 return winner;
end;
$$;
revoke all on function business_access.next_pipeline_owner(text,uuid) from public,anon,authenticated;
create function public.main_workspace_save_deal(p_workspace text,p_pipeline uuid,p_lead uuid,p_stage text,p_probability int,p_close date,p_reason text,p_owner uuid,p_rotate boolean,p_key uuid default gen_random_uuid())
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare pipe public.workspace_sales_pipelines%rowtype; lead public.leads%rowtype; stage jsonb; actual_owner uuid; prob int; deal uuid; fingerprint text; prior jsonb;
begin
 if not business_access.pipeline_permission(p_workspace,'crm.pipeline.write') then raise exception using errcode='42501',message='pipeline_access_denied'; end if;
 if p_key is null then raise exception 'deal_update_key_required'; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_workspace,p_pipeline,p_lead,p_stage,p_probability,p_close,p_reason,p_owner,p_rotate)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select metadata,entity_id::uuid into prior,deal from public.workspace_audit_events where workspace_id=p_workspace and actor_id=auth.uid()
 and correlation_id=p_key and action='crm.deal_updated';
 if found then
  if prior->>'fingerprint' is distinct from fingerprint then raise exception 'deal_retry_changed'; end if;
  return deal;
 end if;
 select * into strict pipe from public.workspace_sales_pipelines where workspace_id=p_workspace and id=p_pipeline and deleted_at is null for update;
 select * into strict lead from public.leads where workspace_id=p_workspace and id=p_lead for update;
 select value into strict stage from jsonb_array_elements(pipe.stages) where value->>'name'=p_stage;
 if stage->>'kind'='lost' and nullif(btrim(p_reason),'') is null then raise exception 'lost_reason_required'; end if;
 prob:=case stage->>'kind' when 'won' then 100 when 'lost' then 0 else coalesce(p_probability,(stage->>'probability')::int) end;
 actual_owner:=case when p_rotate then business_access.next_pipeline_owner(p_workspace,p_pipeline) else coalesce(p_owner,lead.owner_id) end;
 if p_rotate and actual_owner is null then raise exception 'no_active_assignment_pool'; end if;
 if actual_owner is not null and not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=actual_owner and status='active') then raise exception 'invalid_owner'; end if;
 insert into public.workspace_sales_deals(workspace_id,pipeline_id,lead_id,stage,probability,expected_close,lost_reason,created_by)
 values(p_workspace,p_pipeline,p_lead,p_stage,prob,p_close,case when stage->>'kind'='lost' then btrim(p_reason) end,auth.uid())
 on conflict(workspace_id,lead_id) do update set pipeline_id=excluded.pipeline_id,stage=excluded.stage,probability=excluded.probability,
 expected_close=excluded.expected_close,lost_reason=excluded.lost_reason,updated_at=now() returning id into deal;
 update public.leads set owner_id=actual_owner,updated_at=now() where workspace_id=p_workspace and id=p_lead;
 insert into public.lead_activities(workspace_id,lead_id,activity_type,body,created_by) values(p_workspace,p_lead,'stage_change',pipe.name||' / '||p_stage||' ('||prob||'%)',auth.uid());
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata) values(p_workspace,auth.uid(),'crm.deal_updated','deal',deal::text,p_key,jsonb_build_object('fingerprint',fingerprint,'pipeline',p_pipeline,'lead',p_lead,'stage',p_stage,'probability',prob,'owner',actual_owner));
 return deal;
end;
$$;
revoke all on function public.main_workspace_configure_pipeline(text,uuid,text,jsonb,jsonb,uuid[],boolean),public.main_workspace_save_deal(text,uuid,uuid,text,int,date,text,uuid,boolean,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_configure_pipeline(text,uuid,text,jsonb,jsonb,uuid[],boolean),public.main_workspace_save_deal(text,uuid,uuid,text,int,date,text,uuid,boolean,uuid) to authenticated;
create function public.main_workspace_pipeline_report(p_workspace text,p_pipeline uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not business_access.pipeline_permission(p_workspace,'crm.pipeline.read') then raise exception using errcode='42501',message='pipeline_access_denied'; end if;
 with dataset as (
 select d.lead_id,l.name,l.value,l.currency_code,l.owner_id,d.pipeline_id,p.name as pipeline,d.stage,d.expected_close,d.probability,d.lost_reason,
 s->>'kind' as kind,
 least(100,coalesce((p.scoring->>'email')::int,0)*(nullif(l.email,'') is not null)::int+
 coalesce((p.scoring->>'phone')::int,0)*(nullif(l.phone,'') is not null)::int+
 coalesce((p.scoring->>'company')::int,0)*(nullif(l.company,'') is not null)::int+
 coalesce((p.scoring->>'requirement')::int,0)*(nullif(l.requirement,'') is not null)::int+
 coalesce((p.scoring->>'value')::int,0)*(l.value>0)::int+
 coalesce((p.scoring->>'followup')::int,0)*(l.next_follow_up_at is not null)::int) as score
 from public.workspace_sales_deals d join public.leads l on (d.workspace_id,d.lead_id)=(l.workspace_id,l.id)
 join public.workspace_sales_pipelines p on (p.workspace_id,p.id)=(d.workspace_id,d.pipeline_id)
 cross join lateral jsonb_array_elements(p.stages) s
 where d.workspace_id=p_workspace and (p_pipeline is null or d.pipeline_id=p_pipeline) and s->>'name'=d.stage
 ), totals as (
 select currency_code,sum(value*probability/100) filter(where kind='open') as weighted,count(*) as deals from dataset group by currency_code
 ), people as (
 select owner_id,currency_code,count(*) as deals,coalesce(sum(value*probability/100) filter(where kind='open'),0) as weighted from dataset group by owner_id,currency_code
 ), losses as (select lost_reason,count(*) as deals from dataset where kind='lost' group by lost_reason)
 select jsonb_build_object('currencies',coalesce((select jsonb_agg(to_jsonb(t)) from totals t),'[]'),
 'owners',coalesce((select jsonb_agg(to_jsonb(t)) from people t),'[]'),
 'losses',coalesce((select jsonb_agg(to_jsonb(t)) from losses t),'[]'),
 'deals',coalesce((select jsonb_agg(to_jsonb(t) order by t.probability desc,t.expected_close nulls last) from dataset t),'[]')) into result;
 return result;
end;
$$;
-- The funnel uses audited visits, so moving a deal back and forward does not count it twice.
create function public.main_workspace_pipeline_funnel(p_workspace text,p_pipeline uuid)
returns table(stage text,entered bigint,total bigint) language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not business_access.pipeline_permission(p_workspace,'crm.pipeline.read') then raise exception using errcode='42501',message='pipeline_access_denied'; end if;
 return query with visits as (
 select distinct e.metadata->>'lead' as lead,e.metadata->>'stage' as stage from public.workspace_audit_events e
 where e.workspace_id=p_workspace and e.action in ('crm.deal_updated','crm.lead_captured') and e.metadata->>'pipeline'=p_pipeline::text
 ) select s.value->>'name',(select count(*) from visits where visits.stage=s.value->>'name'),(select count(distinct lead) from visits)
 from public.workspace_sales_pipelines p cross join lateral jsonb_array_elements(p.stages) with ordinality s(value,pos)
 where p.workspace_id=p_workspace and p.id=p_pipeline and p.deleted_at is null order by s.pos;
end;
$$;
create function public.main_workspace_capture_lead(p_key uuid,p_id uuid,p_name text,p_email text,p_company text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare pipe public.workspace_sales_pipelines%rowtype; lead uuid; deal uuid; owner_id uuid; currency text; first_stage jsonb; stage_name text;
begin
 if p_id is null or nullif(btrim(p_name),'') is null or length(p_name)>160 or p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(p_company)>160 then return false; end if;
 select p.* into pipe from public.workspace_sales_pipelines p join public.workspace_settings w on w.workspace_id=p.workspace_id
 where p.capture_key=p_key and p.deleted_at is null and w.business_os_pipelines_enabled for update of p;
 if not found then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('pipeline-intake:'||pipe.workspace_id,0));
 if exists(select 1 from public.workspace_sales_intake where id=p_id and pipeline_id=pipe.id and workspace_id=pipe.workspace_id) then return true; end if;
 if (select count(*) from public.workspace_sales_intake where workspace_id=pipe.workspace_id and created_at>=now()-interval '1 hour')>=100 then return false; end if;
 select currency_code into strict currency from public.workspace_settings where workspace_id=pipe.workspace_id;
 owner_id:=business_access.next_pipeline_owner(pipe.workspace_id,pipe.id);
 first_stage:=pipe.stages->0;stage_name:=first_stage->>'name';
 insert into public.leads(workspace_id,name,email,company,source,value,stage,currency_code,owner_id)
 values(pipe.workspace_id,btrim(p_name),lower(btrim(p_email)),nullif(btrim(p_company),''),'Embedded form',0,'New Lead',currency,owner_id) returning id into lead;
 insert into public.workspace_sales_deals(workspace_id,pipeline_id,lead_id,stage,probability,created_by)
 values(pipe.workspace_id,pipe.id,lead,stage_name,(first_stage->>'probability')::int,pipe.created_by) returning id into deal;
 insert into public.workspace_sales_intake(id,workspace_id,pipeline_id,lead_id,created_by) values(p_id,pipe.workspace_id,pipe.id,lead,pipe.created_by);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(pipe.workspace_id,null,'crm.lead_captured','deal',deal::text,
 jsonb_build_object('pipeline',pipe.id,'lead',lead,'stage',stage_name,'source','public_form'));
 return true;
end;
$$;
revoke all on function public.main_workspace_pipeline_report(text,uuid),public.main_workspace_pipeline_funnel(text,uuid),public.main_workspace_capture_lead(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_pipeline_report(text,uuid),public.main_workspace_pipeline_funnel(text,uuid) to authenticated;
grant execute on function public.main_workspace_capture_lead(uuid,uuid,text,text,text) to service_role;
commit;
