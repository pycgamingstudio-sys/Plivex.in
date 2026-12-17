begin;
create table if not exists public.workspace_marketing_automation_rules(
 id uuid primary key default gen_random_uuid(),workspace_id text not null,campaign_id uuid not null,
 trigger_type text not null check(trigger_type in ('lead_created','deal_won','invoice_overdue')),
 enabled boolean not null default true,created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(workspace_id,id),
 foreign key(workspace_id,campaign_id) references public.workspace_marketing_campaigns(workspace_id,id)
);
create table if not exists public.workspace_marketing_automation_events(
 id uuid primary key default gen_random_uuid(),workspace_id text not null,rule_id uuid not null,
 event_type text not null,source_entity_id text not null,payload jsonb not null default '{}'::jsonb,
 status text not null default 'pending_review' check(status in ('pending_review','processed','skipped')),
 created_at timestamptz not null default now(),unique(workspace_id,rule_id,source_entity_id),
 foreign key(workspace_id,rule_id) references public.workspace_marketing_automation_rules(workspace_id,id)
);
create index if not exists marketing_automation_events_recent on public.workspace_marketing_automation_events(workspace_id,created_at desc);
alter table public.workspace_marketing_automation_rules enable row level security;
alter table public.workspace_marketing_automation_events enable row level security;
create policy marketing_automation_rules_read on public.workspace_marketing_automation_rules for select to authenticated using(business_access.marketing_access(workspace_id));
create policy marketing_automation_events_read on public.workspace_marketing_automation_events for select to authenticated using(business_access.marketing_access(workspace_id));
revoke all on public.workspace_marketing_automation_rules,public.workspace_marketing_automation_events from public,anon,authenticated;
grant select on public.workspace_marketing_automation_rules,public.workspace_marketing_automation_events to authenticated;
create or replace function public.main_workspace_marketing_capture_event(p_workspace text,p_type text,p_entity text,payload jsonb default '{}'::jsonb)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare inserted_count integer;
begin
 if p_type not in ('lead_created','deal_won','invoice_overdue') or nullif(p_entity,'') is null then return 0; end if;
 insert into public.workspace_marketing_automation_events(workspace_id,rule_id,event_type,source_entity_id,payload)
 select r.workspace_id,r.id,p_type,p_entity,coalesce(payload,'{}'::jsonb)
 from public.workspace_marketing_automation_rules r
 join public.workspace_marketing_campaigns c on c.workspace_id=r.workspace_id and c.id=r.campaign_id
 where r.workspace_id=p_workspace and r.trigger_type=p_type and r.enabled and c.status='draft' and c.deleted_at is null
 on conflict(workspace_id,rule_id,source_entity_id) do nothing;
 get diagnostics inserted_count=row_count;
 return inserted_count;
end $$;
revoke all on function public.main_workspace_marketing_capture_event(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_marketing_capture_event(text,text,text,jsonb) to service_role;
create or replace function public.main_workspace_marketing_on_lead_created()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform public.main_workspace_marketing_capture_event(new.workspace_id,'lead_created',new.id::text,
  jsonb_build_object('lead_id',new.id,'source',new.source));
 return new;
end $$;
create or replace function public.main_workspace_marketing_on_deal_won()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare won boolean;
begin
 if tg_op='UPDATE' and new.stage is not distinct from old.stage then return new; end if;
 select exists(select 1 from public.workspace_sales_pipelines p cross join lateral jsonb_array_elements(p.stages) s
  where p.workspace_id=new.workspace_id and p.id=new.pipeline_id and s->>'name'=new.stage and s->>'kind'='won') into won;
 if won then perform public.main_workspace_marketing_capture_event(new.workspace_id,'deal_won',new.id::text,
  jsonb_build_object('deal_id',new.id,'lead_id',new.lead_id,'stage',new.stage)); end if;
 return new;
end $$;
create or replace function public.main_workspace_marketing_sweep_overdue_invoices()
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare inserted_count integer:=0; r record; n integer;
begin
 for r in select i.workspace_id,i.id,i.client_id,i.number,i.due_date from public.invoices i
  where i.due_date<current_date and lower(coalesce(i.status,'')) not in ('draft','paid','cancelled','void')
 loop
  n:=public.main_workspace_marketing_capture_event(r.workspace_id,'invoice_overdue',r.id::text,
   jsonb_build_object('invoice_id',r.id,'client_id',r.client_id,'invoice_number',r.number,'due_date',r.due_date));
  inserted_count:=inserted_count+n;
 end loop;
 return inserted_count;
end $$;
revoke all on function public.main_workspace_marketing_sweep_overdue_invoices() from public,anon,authenticated;
grant execute on function public.main_workspace_marketing_sweep_overdue_invoices() to service_role;
drop trigger if exists marketing_lead_created on public.leads;
create trigger marketing_lead_created after insert on public.leads for each row execute function public.main_workspace_marketing_on_lead_created();
drop trigger if exists marketing_deal_won on public.workspace_sales_deals;
create trigger marketing_deal_won after insert or update on public.workspace_sales_deals for each row execute function public.main_workspace_marketing_on_deal_won();
select cron.schedule('plivex-marketing-invoice-overdue-events','15 * * * *','select public.main_workspace_marketing_sweep_overdue_invoices()');
create unique index if not exists marketing_provider_id_unique on public.workspace_marketing_messages(provider_id) where provider_id is not null;
create or replace function public.main_workspace_marketing_bounce(p_provider_id text,p_reason text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $
declare m public.workspace_marketing_messages%rowtype;
begin
 if nullif(btrim(p_provider_id),'') is null then return false; end if;
 select * into m from public.workspace_marketing_messages where provider_id=p_provider_id and deleted_at is null for update;
 if not found then return false; end if;
 update public.workspace_marketing_messages set status='failed',updated_at=now() where workspace_id=m.workspace_id and id=m.id;
 update public.workspace_marketing_consents set granted=false,evidence='Provider suppression: '||left(coalesce(nullif(btrim(p_reason),''),'bounce or complaint'),900),updated_at=now()
  where workspace_id=m.workspace_id and id=m.consent_id;
 update public.workspace_marketing_messages set status='suppressed',updated_at=now()
  where workspace_id=m.workspace_id and consent_id=m.consent_id and status='queued';
 insert into public.workspace_marketing_events(workspace_id,country_code,message_id,event_type,variant_id,created_by)
  values(m.workspace_id,m.country_code,m.id,case when p_reason='email.complained' then 'complained' else 'bounced' end,m.variant_id,m.created_by);
 insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata)
  values(m.workspace_id,'marketing.provider_suppressed','campaign_message',m.id::text,jsonb_build_object('reason',left(coalesce(p_reason,''),200)));
 return true;
end $;
revoke all on function public.main_workspace_marketing_bounce(text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_marketing_bounce(text,text) to service_role;
CREATE OR REPLACE FUNCTION public.global_customer_portal_list_all()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'global'
AS $function$
declare v_user uuid:=auth.uid();v_workspaces jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
   return jsonb_build_object('ok',false,'reason','verified_email_required');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'workspace_id',a.workspace_id,'client_id',a.client_id,
   'workspace_name',coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name),
   'documents',public.global_customer_portal_list(a.workspace_id)
 ) order by coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name)),'[]'::jsonb)
 into v_workspaces
 from (select distinct workspace_id,client_id from global.customer_portal_access
   where user_id=v_user and revoked_at is null) a
 join global.workspaces w on w.id=a.workspace_id
 left join global.business_profiles bp on bp.workspace_id=w.id;
 return jsonb_build_object('ok',true,'workspaces',v_workspaces);
end;
$function$

CREATE OR REPLACE FUNCTION public.global_customer_portal_respond_to_quotation(p_workspace_id uuid, p_quotation_id uuid, p_response text, p_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'global'
AS $function$
declare v_user uuid:=auth.uid(); v_client_id uuid; v_quote global.quotations%rowtype;
 v_new_status text;
begin
 if v_user is null or p_workspace_id is null or p_quotation_id is null
   or p_response not in ('accept','reject') or length(coalesce(p_message,''))>2000 then
  return jsonb_build_object('ok',false,'reason','invalid_response');
 end if;
 if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
   return jsonb_build_object('ok',false,'reason','verified_email_required');
 end if;
 select client_id into v_client_id from global.customer_portal_access
 where workspace_id=p_workspace_id and user_id=v_user and revoked_at is null limit 1;
 if v_client_id is null then return jsonb_build_object('ok',false,'reason','customer_access_not_granted'); end if;
 select * into v_quote from global.quotations where workspace_id=p_workspace_id and id=p_quotation_id
  and client_id=v_client_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','quotation_not_found'); end if;
 if v_quote.status<>'sent' then return jsonb_build_object('ok',false,'reason','quotation_not_open'); end if;
 if v_quote.valid_until is not null and v_quote.valid_until<current_date then
  update global.quotations set status='expired',updated_at=now() where workspace_id=p_workspace_id and id=p_quotation_id;
  return jsonb_build_object('ok',false,'reason','quotation_expired');
 end if;
 v_new_status:=case when p_response='accept' then 'accepted' else 'rejected' end;
 update global.quotations set status=v_new_status,updated_at=now()
 where workspace_id=p_workspace_id and id=p_quotation_id and status='sent';
 if not found then return jsonb_build_object('ok',false,'reason','quotation_not_open'); end if;
 insert into global.customer_portal_events(workspace_id,client_id,quotation_id,actor_user_id,event_type,message)
 values(p_workspace_id,v_client_id,p_quotation_id,v_user,
  case when p_response='accept' then 'quotation_accepted' else 'quotation_rejected' end,nullif(trim(p_message),''));
 return jsonb_build_object('ok',true,'status',v_new_status,'responded_at',now());
end;
$function$

commit;