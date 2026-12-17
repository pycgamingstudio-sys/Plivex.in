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
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$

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
end $$;
revoke all on function public.main_workspace_marketing_bounce(text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_marketing_bounce(text,text) to service_role;
CREATE OR REPLACE FUNCTION public.global_customer_portal_list(p_workspace_id uuid, p_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'global'
AS $function$
declare v_user uuid:=auth.uid(); v_invoices jsonb; v_quotations jsonb;
begin
 if v_user is null or p_workspace_id is null or p_client_id is null then
   return jsonb_build_object('ok',false,'reason','unauthenticated');
 end if;
 if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
   return jsonb_build_object('ok',false,'reason','verified_email_required');
 end if;
 if not exists(select 1 from global.customer_portal_access a
   join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
   join auth.users u on u.id=a.user_id
   where a.workspace_id=p_workspace_id and a.client_id=p_client_id and a.user_id=v_user
     and a.revoked_at is null and u.email_confirmed_at is not null
     and lower(btrim(c.email))=lower(btrim(u.email))) then
   return jsonb_build_object('ok',false,'reason','customer_access_not_granted');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',i.id,'invoice_number',i.invoice_number,'status',i.status,'currency_code',i.currency_code,
   'issue_date',i.issue_date,'due_date',i.due_date,'subtotal_minor',i.subtotal_minor,
   'discount_minor',i.discount_minor,'tax_minor',i.tax_minor,'total_minor',i.total_minor,
   'amount_paid_minor',i.amount_paid_minor,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('description',ii.description,'quantity',ii.quantity,
     'unit_price_minor',ii.unit_price_minor,'discount_minor',ii.discount_minor,'tax_minor',ii.tax_minor,
     'line_total_minor',ii.line_total_minor) order by ii.sort_order),'[]'::jsonb)
     from global.invoice_items ii where ii.workspace_id=i.workspace_id and ii.invoice_id=i.id)
 ) order by i.issue_date desc),'[]'::jsonb)
 into v_invoices from global.invoices i
 where i.workspace_id=p_workspace_id and i.client_id=p_client_id and i.status in ('issued','partially_paid','paid','overdue');
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id,'quotation_number',q.quotation_number,'status',q.status,'currency_code',q.currency_code,
   'issue_date',q.issue_date,'valid_until',q.valid_until,'subtotal_minor',q.subtotal_minor,
   'discount_minor',q.discount_minor,'total_minor',q.total_minor,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('description',qi.description,'quantity',qi.quantity,
     'unit_price_minor',qi.unit_price_minor,'discount_minor',qi.discount_minor,'line_total_minor',qi.line_total_minor)
     order by qi.sort_order),'[]'::jsonb) from global.quotation_items qi
     where qi.workspace_id=q.workspace_id and qi.quotation_id=q.id)
 ) order by q.issue_date desc),'[]'::jsonb)
 into v_quotations from global.quotations q
 where q.workspace_id=p_workspace_id and q.client_id=p_client_id and q.status in ('sent','accepted','rejected','expired');
 return jsonb_build_object('ok',true,'invoices',v_invoices,'quotations',v_quotations);
end;
$function$;
revoke all on function public.global_customer_portal_list(uuid,uuid) from public,anon;
grant execute on function public.global_customer_portal_list(uuid,uuid) to authenticated;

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
   'documents',public.global_customer_portal_list(a.workspace_id,a.client_id)
 ) order by coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name)),'[]'::jsonb)
 into v_workspaces
 from (
   select distinct a.workspace_id,a.client_id from global.customer_portal_access a
   join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
   join auth.users u on u.id=a.user_id
   where a.user_id=v_user and a.revoked_at is null and u.email_confirmed_at is not null
     and lower(btrim(c.email))=lower(btrim(u.email))
 ) a
 join global.workspaces w on w.id=a.workspace_id
 left join global.business_profiles bp on bp.workspace_id=w.id;
 return jsonb_build_object('ok',true,'workspaces',v_workspaces);
end;
$function$;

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
   or p_response is null or p_response not in ('accept','reject') or length(coalesce(p_message,''))>2000 then
  return jsonb_build_object('ok',false,'reason','invalid_response');
 end if;
 if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
   return jsonb_build_object('ok',false,'reason','verified_email_required');
 end if;
 select a.client_id into v_client_id from global.customer_portal_access a
 where a.workspace_id=p_workspace_id and a.user_id=v_user and a.revoked_at is null
   and exists(select 1 from global.clients c join auth.users u on u.id=v_user
     where c.workspace_id=a.workspace_id and c.id=a.client_id
       and lower(btrim(c.email))=lower(btrim(u.email)))
   and exists(select 1 from global.quotations q where q.workspace_id=a.workspace_id
     and q.id=p_quotation_id and q.client_id=a.client_id)
 order by a.granted_at desc limit 1;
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
$function$;

CREATE OR REPLACE FUNCTION public.global_customer_portal_list(p_workspace_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'global'
AS $function$
declare v_user uuid:=auth.uid(); v_client_id uuid; v_invoices jsonb; v_quotations jsonb;
begin
 if v_user is null or p_workspace_id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
   return jsonb_build_object('ok',false,'reason','verified_email_required');
 end if;
 select a.client_id into v_client_id from global.customer_portal_access a
 join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
 join auth.users u on u.id=a.user_id
 where a.workspace_id=p_workspace_id and a.user_id=v_user and a.revoked_at is null
   and u.email_confirmed_at is not null and lower(btrim(c.email))=lower(btrim(u.email))
 order by a.granted_at desc limit 1;
 if v_client_id is null then return jsonb_build_object('ok',false,'reason','customer_access_not_granted'); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',i.id,'invoice_number',i.invoice_number,'status',i.status,'currency_code',i.currency_code,
   'issue_date',i.issue_date,'due_date',i.due_date,'subtotal_minor',i.subtotal_minor,
   'discount_minor',i.discount_minor,'tax_minor',i.tax_minor,'total_minor',i.total_minor,
   'amount_paid_minor',i.amount_paid_minor,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('description',ii.description,'quantity',ii.quantity,
     'unit_price_minor',ii.unit_price_minor,'discount_minor',ii.discount_minor,'tax_minor',ii.tax_minor,
     'line_total_minor',ii.line_total_minor) order by ii.sort_order),'[]'::jsonb)
     from global.invoice_items ii where ii.workspace_id=i.workspace_id and ii.invoice_id=i.id)
 ) order by i.issue_date desc),'[]'::jsonb)
 into v_invoices from global.invoices i
 where i.workspace_id=p_workspace_id and i.client_id=v_client_id and i.status in ('issued','partially_paid','paid','overdue');
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id,'quotation_number',q.quotation_number,'status',q.status,'currency_code',q.currency_code,
   'issue_date',q.issue_date,'valid_until',q.valid_until,'subtotal_minor',q.subtotal_minor,
   'discount_minor',q.discount_minor,'total_minor',q.total_minor,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('description',qi.description,'quantity',qi.quantity,
     'unit_price_minor',qi.unit_price_minor,'discount_minor',qi.discount_minor,'line_total_minor',qi.line_total_minor)
     order by qi.sort_order),'[]'::jsonb) from global.quotation_items qi
     where qi.workspace_id=q.workspace_id and qi.quotation_id=q.id)
 ) order by q.issue_date desc),'[]'::jsonb)
 into v_quotations from global.quotations q
 where q.workspace_id=p_workspace_id and q.client_id=v_client_id and q.status in ('sent','accepted','rejected','expired');
 return jsonb_build_object('ok',true,'invoices',v_invoices,'quotations',v_quotations);
end;
$function$;

CREATE OR REPLACE FUNCTION public.main_workspace_support_portal(p_portal_workspace uuid, p_client uuid, p_action text, p_values jsonb, p_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_actor uuid:=auth.uid();
  v_workspace text;
  v_id uuid;
  v_ticket public.workspace_support_tickets%rowtype;
  v_payload jsonb;
  v_list jsonb;
begin
  if v_actor is null or not exists(select 1 from auth.users where id=v_actor and email_confirmed_at is not null)
    or not exists(select 1 from global.customer_portal_access
    where workspace_id=p_portal_workspace and client_id=p_client and user_id=v_actor and revoked_at is null for share) then
    return jsonb_build_object('ok',false,'reason','Customer portal access denied');
  end if;
  -- Two identity stores can have the same email. Only a verified portal grant
  -- identifies the customer. Never match or link a staff CRM row by email.
  select workspace_id into v_workspace from public.workspace_settings where business_os_support_enabled and
    (legacy_global_workspace_id=p_portal_workspace or (legacy_global_workspace_id is null and workspace_id=p_portal_workspace::text))
    order by (legacy_global_workspace_id is not null) desc limit 1;
  if v_workspace is null then return jsonb_build_object('ok',false,'reason','Support is unavailable for this business'); end if;
  if p_action='list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'subject',t.subject,'status',t.status,'created_at',t.created_at) order by t.created_at desc),'[]')
    into v_list from (select id,subject,status,created_at from public.workspace_support_tickets
      where workspace_id=v_workspace and portal_workspace_id=p_portal_workspace and portal_client_id=p_client
        and channel='portal' and deleted_at is null order by created_at desc,id limit 100) t;
    return jsonb_build_object('ok',true,'tickets',v_list);
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' or octet_length(p_values::text)>20000 then
    return jsonb_build_object('ok',false,'reason','Invalid support request');
  end if;
  if p_action='create' then
    if p_key is null or coalesce(length(btrim(p_values->>'body')),0) not between 1 and 6000 then
      return jsonb_build_object('ok',false,'reason','Add a message before sending');
    end if;
    v_payload:=jsonb_build_array(p_portal_workspace,p_client,btrim(p_values->>'subject'),btrim(p_values->>'body'));
    perform pg_advisory_xact_lock(hashtextextended(v_workspace||':portal-support:'||v_actor::text,0));
    select * into v_ticket from public.workspace_support_tickets where workspace_id=v_workspace and request_key=p_key;
    if found then
      if v_ticket.created_by<>v_actor or v_ticket.request_payload is distinct from v_payload or v_ticket.deleted_at is not null then
        return jsonb_build_object('ok',false,'reason','Ticket retry changed');
      end if;
      return jsonb_build_object('ok',true,'id',v_ticket.id,'duplicate',true);
    end if;
    if (select count(*) from public.workspace_support_tickets where workspace_id=v_workspace and channel='portal'
        and created_by=v_actor and created_at>=now()-interval '1 day')>=20 then
      return jsonb_build_object('ok',false,'reason','Daily ticket limit reached');
    end if;
    insert into public.workspace_support_tickets(workspace_id,portal_workspace_id,portal_client_id,subject,channel,
      sla_due_at,created_by,request_key,request_payload)
    values(v_workspace,p_portal_workspace,p_client,btrim(p_values->>'subject'),'portal',now()+interval '48 hours',v_actor,p_key,v_payload)
    returning id into v_id;
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
      values(v_workspace,v_actor,'support.portal_ticket_created','support_ticket',v_id::text);
    perform business_access.insert_support_message(v_workspace,v_id,p_key,v_actor,'customer',false,p_values->>'body');
    return jsonb_build_object('ok',true,'id',v_id);
  end if;
  if p_action is null or p_action not in ('thread','reply') then
    return jsonb_build_object('ok',false,'reason','Unsupported portal action');
  end if;
  select * into v_ticket from public.workspace_support_tickets where workspace_id=v_workspace and id=(p_values->>'ticket_id')::uuid
    and portal_workspace_id=p_portal_workspace and portal_client_id=p_client and channel='portal' and deleted_at is null for update;
  if not found then return jsonb_build_object('ok',false,'reason','Ticket unavailable'); end if;
  if p_action='reply' then
    if p_key is null or v_ticket.status='resolved' then return jsonb_build_object('ok',false,'reason','This ticket cannot accept a reply'); end if;
    if business_access.insert_support_message(v_workspace,v_ticket.id,p_key,v_actor,'customer',false,p_values->>'body') then
      update public.workspace_support_tickets set status='open',updated_at=now() where workspace_id=v_workspace and id=v_ticket.id;
    end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'body',m.body,'sender_type',m.sender_type,'created_at',m.created_at)
    order by m.created_at,m.id),'[]') into v_list
  from (select id,body,sender_type,created_at from public.workspace_support_messages
    where workspace_id=v_workspace and ticket_id=v_ticket.id and not is_internal and deleted_at is null
    order by created_at desc,id limit 200) m;
  return jsonb_build_object('ok',true,'messages',v_list);
exception when invalid_text_representation or check_violation or not_null_violation or invalid_parameter_value or unique_violation then
  return jsonb_build_object('ok',false,'reason','Check the ticket details and try again');
end;
$function$;

commit;