-- Durable, workspace-scoped operational insight feed and scheduled refresh.
begin;

create table if not exists public.workspace_business_insights (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  signal_key text not null check (length(signal_key) between 1 and 80),
  insight_type text not null check (insight_type in ('low_stock','overdue_invoices','overdue_purchase_orders','overdue_followups','overdue_tasks','expired_inventory','expiring_inventory','unusual_expenses','falling_sales')),
  severity text not null check (severity in ('high','medium','low')),
  title text not null check (length(title) between 1 and 160),
  summary text not null check (length(summary) between 1 and 2000),
  recommendation text not null check (length(recommendation) between 1 and 1000),
  signal_count integer not null default 1 check (signal_count between 0 and 1000000),
  currency_code text check (currency_code is null or currency_code ~ '^[A-Z]{3}$'),
  amount numeric(20,4),
  baseline numeric(20,4),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
  detected_on date not null,
  status text not null default 'open' check (status in ('open','acknowledged','resolved')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,signal_key)
);
create index if not exists workspace_business_insights_feed_idx
  on public.workspace_business_insights(workspace_id,status,last_seen_at desc);
create index if not exists workspace_business_insights_retention_idx
  on public.workspace_business_insights(resolved_at) where status='resolved';

alter table public.workspace_business_insights enable row level security;
revoke all on public.workspace_business_insights from public,anon,authenticated;
grant all on public.workspace_business_insights to service_role;
drop policy if exists workspace_business_insights_deny_client_access on public.workspace_business_insights;
create policy workspace_business_insights_deny_client_access
  on public.workspace_business_insights for all to anon,authenticated using(false) with check(false);

create or replace function public.persist_workspace_business_insights(
  p_workspace_id text,p_as_of date,p_insights jsonb,p_coverage_limited boolean default false
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_item jsonb; v_key text; v_type text; v_written integer:=0; v_resolved integer:=0;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
 if p_workspace_id is null or length(p_workspace_id) not between 1 and 200 or p_as_of is null
   or p_insights is null or jsonb_typeof(p_insights)<>'array' or jsonb_array_length(p_insights)>50 then
   raise exception 'invalid_insight_batch' using errcode='22023';
 end if;
 for v_item in select value from jsonb_array_elements(p_insights) loop
   v_key:=left(btrim(coalesce(v_item->>'id','')),80);
   v_type:=coalesce(v_item->>'type','');
   if v_key='' or v_type not in ('low_stock','overdue_invoices','overdue_purchase_orders','overdue_followups','overdue_tasks','expired_inventory','expiring_inventory','unusual_expenses','falling_sales')
     or v_item->>'severity' not in ('high','medium','low')
     or length(coalesce(v_item->>'title','')) not between 1 and 160
     or length(coalesce(v_item->>'summary','')) not between 1 and 2000
     or length(coalesce(v_item->>'recommendation','')) not between 1 and 1000 then
     raise exception 'invalid_insight_record' using errcode='22023';
   end if;
   insert into public.workspace_business_insights(
     workspace_id,signal_key,insight_type,severity,title,summary,recommendation,signal_count,
     currency_code,amount,baseline,details,detected_on,status,first_seen_at,last_seen_at,
     acknowledged_by,acknowledged_at,resolved_at,updated_at
   ) values(
     p_workspace_id,v_key,v_type,v_item->>'severity',v_item->>'title',v_item->>'summary',
     v_item->>'recommendation',greatest(0,least(1000000,coalesce((v_item->>'count')::integer,1))),
     nullif(upper(v_item->>'currency'),''),
     case when (v_item->>'amount') ~ '^-?[0-9]+(\.[0-9]+)?$' then (v_item->>'amount')::numeric else null end,
     case when (v_item->>'baseline') ~ '^-?[0-9]+(\.[0-9]+)?$' then (v_item->>'baseline')::numeric else null end,
     jsonb_build_object('action',left(coalesce(v_item->>'action',''),120)),
     p_as_of,'open',now(),now(),null,null,null,now()
   )
   on conflict(workspace_id,signal_key) do update set
     insight_type=excluded.insight_type,severity=excluded.severity,title=excluded.title,
     summary=excluded.summary,recommendation=excluded.recommendation,signal_count=excluded.signal_count,
     currency_code=excluded.currency_code,amount=excluded.amount,baseline=excluded.baseline,
     details=excluded.details,detected_on=excluded.detected_on,last_seen_at=now(),
     status=case when workspace_business_insights.status='resolved' then 'open' else workspace_business_insights.status end,
     acknowledged_by=case when workspace_business_insights.status='resolved' then null else workspace_business_insights.acknowledged_by end,
     acknowledged_at=case when workspace_business_insights.status='resolved' then null else workspace_business_insights.acknowledged_at end,
     resolved_at=null,updated_at=now();
   v_written:=v_written+1;
 end loop;
 if not p_coverage_limited then
   update public.workspace_business_insights b set status='resolved',resolved_at=now(),updated_at=now()
   where b.workspace_id=p_workspace_id and b.status in ('open','acknowledged')
     and not exists(select 1 from jsonb_array_elements(p_insights) x where x->>'id'=b.signal_key);
   get diagnostics v_resolved=row_count;
 end if;
 delete from public.workspace_business_insights
 where status='resolved' and resolved_at<now()-interval '90 days';
 return jsonb_build_object('ok',true,'active_written',v_written,'resolved',v_resolved,'coverage_limited',p_coverage_limited);
end; $function$;

create or replace function public.main_workspace_list_business_insights(p_workspace_id text,p_limit integer default 30)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid(); v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',id,'signal_key',signal_key,'type',insight_type,'severity',severity,'title',title,
   'summary',summary,'recommendation',recommendation,'count',signal_count,'currency',currency_code,
   'amount',amount,'baseline',baseline,'status',status,'detected_on',detected_on,
   'first_seen_at',first_seen_at,'last_seen_at',last_seen_at,'acknowledged_at',acknowledged_at
 ) order by case severity when 'high' then 0 when 'medium' then 1 else 2 end,last_seen_at desc),'[]'::jsonb)
 into v_rows from (
   select * from public.workspace_business_insights
   where workspace_id=p_workspace_id and status<>'resolved'
   order by last_seen_at desc limit greatest(1,least(coalesce(p_limit,30),100))
 ) q;
 return jsonb_build_object('ok',true,'insights',v_rows);
end; $function$;

create or replace function public.main_workspace_acknowledge_business_insight(p_workspace_id text,p_insight_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid(); v_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 update public.workspace_business_insights set status='acknowledged',acknowledged_by=v_user,
   acknowledged_at=now(),updated_at=now()
 where id=p_insight_id and workspace_id=p_workspace_id and status='open'
 returning id into v_id;
 if v_id is null then return jsonb_build_object('ok',false,'reason','insight_not_open_or_not_found'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'bi.insight_acknowledged','business_insight',v_id::text,'{}'::jsonb);
 return jsonb_build_object('ok',true,'insight_id',v_id);
end; $function$;

revoke all on function public.persist_workspace_business_insights(text,date,jsonb,boolean) from public,anon,authenticated;
revoke all on function public.main_workspace_list_business_insights(text,integer) from public,anon;
revoke all on function public.main_workspace_acknowledge_business_insight(text,uuid) from public,anon;
grant execute on function public.persist_workspace_business_insights(text,date,jsonb,boolean) to service_role;
grant execute on function public.main_workspace_list_business_insights(text,integer) to authenticated;
grant execute on function public.main_workspace_acknowledge_business_insight(text,uuid) to authenticated;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create table if not exists public.workspace_business_insights_cron_config(
 singleton boolean primary key default true check(singleton),secret text not null,created_at timestamptz not null default now()
);
alter table public.workspace_business_insights_cron_config enable row level security;
revoke all on public.workspace_business_insights_cron_config from public,anon,authenticated;
grant select on public.workspace_business_insights_cron_config to service_role;
drop policy if exists workspace_business_insights_cron_config_deny_client on public.workspace_business_insights_cron_config;
create policy workspace_business_insights_cron_config_deny_client
 on public.workspace_business_insights_cron_config for all to anon,authenticated using(false) with check(false);

do $cron_secret$
declare v_secret text;
begin
 if not exists(select 1 from public.workspace_business_insights_cron_config where singleton=true) then
   v_secret:=encode(gen_random_bytes(32),'hex');
   insert into public.workspace_business_insights_cron_config(singleton,secret) values(true,v_secret);
   perform vault.create_secret(v_secret,'plivex_workspace_business_insights_cron','Private authentication token for scheduled Main Workspace business insight refresh');
 end if;
end $cron_secret$;

do $cron_schedule$
begin
 if not exists(select 1 from cron.job where jobname='plivex-workspace-business-insights-sweep') then
   perform cron.schedule('plivex-workspace-business-insights-sweep','15 */6 * * *',$job$
     select net.http_post(
       url := 'https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/sweep-workspace-business-insights',
       headers := jsonb_build_object('Content-Type','application/json',
         'x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='plivex_workspace_business_insights_cron')),
       body := '{}'::jsonb,timeout_milliseconds := 120000
     );
   $job$);
 end if;
end $cron_schedule$;

commit;
