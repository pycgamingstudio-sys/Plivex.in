begin;
create unique index if not exists invoices_workspace_id_id_uq on public.invoices(workspace_id,id);
alter table public.workspace_support_tickets
  add column if not exists linked_invoice_id uuid,
  add column if not exists linked_order_id uuid,
  add column if not exists sla_escalated_at timestamptz;
alter table public.workspace_support_tickets drop constraint if exists workspace_support_tickets_status_check;
alter table public.workspace_support_tickets add constraint workspace_support_tickets_status_check
  check(status in ('open','in_progress','waiting','resolved','closed'));
do $$ begin
  if not exists(select 1 from pg_constraint where conname='workspace_support_ticket_invoice_fk') then
    alter table public.workspace_support_tickets add constraint workspace_support_ticket_invoice_fk
      foreign key(workspace_id,linked_invoice_id) references public.invoices(workspace_id,id) not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='workspace_support_ticket_order_fk') then
    alter table public.workspace_support_tickets add constraint workspace_support_ticket_order_fk
      foreign key(workspace_id,linked_order_id) references public.sales_orders(workspace_id,id) not valid;
  end if;
end $$;
alter table public.workspace_support_tickets validate constraint workspace_support_ticket_invoice_fk;
alter table public.workspace_support_tickets validate constraint workspace_support_ticket_order_fk;
create table if not exists public.workspace_sales_deal_stage_history(
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 pipeline_id uuid not null,
 deal_id uuid not null,
 lead_id uuid not null,
 from_stage text,
 to_stage text not null,
 probability integer not null check(probability between 0 and 100),
 actor_id uuid references auth.users(id),
 changed_at timestamptz not null default now(),
 foreign key(workspace_id,pipeline_id) references public.workspace_sales_pipelines(workspace_id,id),
 foreign key(workspace_id,lead_id) references public.leads(workspace_id,id)
);
create index if not exists workspace_sales_stage_history_recent on public.workspace_sales_deal_stage_history(workspace_id,pipeline_id,changed_at desc);
alter table public.workspace_sales_deal_stage_history enable row level security;
create policy workspace_sales_stage_history_read on public.workspace_sales_deal_stage_history for select to authenticated
 using(business_access.pipeline_permission(workspace_id,'crm.pipeline.read'));
revoke all on public.workspace_sales_deal_stage_history from public,anon,authenticated;
grant select on public.workspace_sales_deal_stage_history to authenticated;
CREATE OR REPLACE FUNCTION public.main_workspace_configure_pipeline(
 p_workspace text,p_id uuid,p_name text,p_stages jsonb,p_scoring jsonb,p_pool uuid[],p_capture boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
declare
 s jsonb;
 country text;
 prev public.workspace_sales_pipelines%rowtype;
begin
 if not business_access.pipeline_permission(p_workspace,'crm.pipeline.manage') then
  raise exception using errcode='42501',message='pipeline_access_denied';
 end if;
 if p_id is null or nullif(btrim(p_name),'') is null
  or jsonb_typeof(p_stages) is distinct from 'array'
  or jsonb_array_length(p_stages) not between 2 and 30
  or jsonb_typeof(p_scoring) is distinct from 'object'
  or p_capture is null or cardinality(coalesce(p_pool,'{}'))>100 then
  raise exception 'invalid_pipeline';
 end if;
 for s in select value from jsonb_array_elements(p_stages) loop
  if nullif(btrim(s->>'name'),'') is null or length(btrim(s->>'name'))>48
   or s->>'kind' not in ('open','won','lost')
   or coalesce(s->>'probability','') !~ '^[0-9]{1,3}$'
   or (s->>'probability')::int>100 then
   raise exception 'invalid_stage';
  end if;
  if s ? 'required_fields' and (
   jsonb_typeof(s->'required_fields') is distinct from 'array'
   or exists(select 1 from jsonb_array_elements_text(s->'required_fields') f
    where f not in ('email','phone','company','requirement','value','next_follow_up_at'))
  ) then raise exception 'invalid_stage_gate_fields'; end if;
 end loop;
 if (p_stages->0->>'kind')<>'open'
  or (select count(distinct lower(value->>'name')) from jsonb_array_elements(p_stages))<>jsonb_array_length(p_stages) then
  raise exception 'invalid_stages';
 end if;
 if exists(select 1 from jsonb_each_text(p_scoring)
  where key not in ('email','phone','company','requirement','value','followup')
   or value !~ '^[0-9]{1,2}$') then raise exception 'invalid_score_rule'; end if;
 if exists(select 1 from unnest(coalesce(p_pool,'{}')) u
  where not exists(select 1 from public.workspace_members m
   where m.workspace_id=p_workspace and m.user_id=u and m.status='active'))
  or cardinality(coalesce(p_pool,'{}'))<>(select count(distinct u) from unnest(coalesce(p_pool,'{}')) u) then
  raise exception 'invalid_assignment_pool';
 end if;
 select country_code into strict country from public.workspace_settings where workspace_id=p_workspace;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into prev from public.workspace_sales_pipelines where id=p_id for update;
 if found then
  if prev.workspace_id<>p_workspace or prev.deleted_at is not null then raise exception 'pipeline_unavailable'; end if;
  if exists(select 1 from public.workspace_sales_deals d
   where d.workspace_id=p_workspace and d.pipeline_id=p_id and d.deleted_at is null
    and not exists(
     select 1 from jsonb_array_elements(p_stages) j
     join jsonb_array_elements(prev.stages) old on old->>'name'=j->>'name'
     where j->>'name'=d.stage and j->>'kind'=old->>'kind'
    )) then raise exception 'move_existing_deals_before_removing_or_changing_stage'; end if;
  update public.workspace_sales_pipelines
   set name=btrim(p_name),stages=p_stages,scoring=p_scoring,
    assignment_pool=coalesce(p_pool,'{}'),
    capture_key=case when p_capture then coalesce(capture_key,gen_random_uuid()) end,
    updated_at=now()
   where id=p_id and workspace_id=p_workspace;
 else
  insert into public.workspace_sales_pipelines(id,workspace_id,country_code,name,stages,scoring,assignment_pool,capture_key,created_by)
   values(p_id,p_workspace,country,btrim(p_name),p_stages,p_scoring,coalesce(p_pool,'{}'),
    case when p_capture then gen_random_uuid() end,auth.uid());
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
  values(p_workspace,auth.uid(),'crm.pipeline_configured','pipeline',p_id::text);
 return p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.main_workspace_save_deal(p_workspace text, p_pipeline uuid, p_lead uuid, p_stage text, p_probability integer, p_close date, p_reason text, p_owner uuid, p_rotate boolean, p_key uuid DEFAULT gen_random_uuid())
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare pipe public.workspace_sales_pipelines%rowtype; lead public.leads%rowtype; stage jsonb; actual_owner uuid; prob int; deal uuid; fingerprint text; prior jsonb; prev_stage text;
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
 select d.stage into prev_stage from public.workspace_sales_deals d where d.workspace_id=p_workspace and d.lead_id=p_lead and d.deleted_at is null;
 if exists(select 1 from jsonb_array_elements_text(coalesce(stage->'required_fields','[]'::jsonb)) f(field)
   where case f.field
    when 'email' then nullif(btrim(lead.email),'') is null
    when 'phone' then nullif(btrim(lead.phone),'') is null
    when 'company' then nullif(btrim(lead.company),'') is null
    when 'requirement' then nullif(btrim(lead.requirement),'') is null
    when 'value' then coalesce(lead.value,0)<=0
    when 'next_follow_up_at' then lead.next_follow_up_at is null
    else true end) then raise exception 'stage_gate_required_fields_missing';
 end if;
 if stage->>'kind'='lost' and nullif(btrim(p_reason),'') is null then raise exception 'lost_reason_required'; end if;
 prob:=case stage->>'kind' when 'won' then 100 when 'lost' then 0 else coalesce(p_probability,(stage->>'probability')::int) end;
 actual_owner:=case when p_rotate then business_access.next_pipeline_owner(p_workspace,p_pipeline) else coalesce(p_owner,lead.owner_id) end;
 if p_rotate and actual_owner is null then raise exception 'no_active_assignment_pool'; end if;
 if actual_owner is not null and not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=actual_owner and status='active') then raise exception 'invalid_owner'; end if;
 insert into public.workspace_sales_deals(workspace_id,pipeline_id,lead_id,stage,probability,expected_close,lost_reason,created_by)
 values(p_workspace,p_pipeline,p_lead,p_stage,prob,p_close,case when stage->>'kind'='lost' then btrim(p_reason) end,auth.uid())
 on conflict(workspace_id,lead_id) do update set pipeline_id=excluded.pipeline_id,stage=excluded.stage,probability=excluded.probability,
 expected_close=excluded.expected_close,lost_reason=excluded.lost_reason,updated_at=now() returning id into deal;
 if prev_stage is distinct from p_stage then
  insert into public.workspace_sales_deal_stage_history(workspace_id,pipeline_id,deal_id,lead_id,from_stage,to_stage,probability,actor_id)
  values(p_workspace,p_pipeline,deal,p_lead,prev_stage,p_stage,prob,auth.uid());
 end if;
 update public.leads set owner_id=actual_owner,updated_at=now() where workspace_id=p_workspace and id=p_lead;
 insert into public.lead_activities(workspace_id,lead_id,activity_type,body,created_by) values(p_workspace,p_lead,'stage_change',pipe.name||' / '||p_stage||' ('||prob||'%)',auth.uid());
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata) values(p_workspace,auth.uid(),'crm.deal_updated','deal',deal::text,p_key,jsonb_build_object('fingerprint',fingerprint,'pipeline',p_pipeline,'lead',p_lead,'stage',p_stage,'probability',prob,'owner',actual_owner));
 return deal;
end;
$function$

CREATE OR REPLACE FUNCTION public.main_workspace_support_command(p_workspace_id text, p_action text, p_values jsonb, p_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_actor uuid:=auth.uid();
  v_manage boolean;
  v_ticket public.workspace_support_tickets%rowtype;
  v_id uuid;
  v_assignee uuid;
  v_customer uuid;
  v_priority text;
  v_status text;
  v_label text;
  v_payload jsonb;
  v_changed boolean:=false;
  v_invoice uuid;
  v_order uuid;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin','manager','employee']::app_role[])
    or not business_access.support_permission(p_workspace_id,'support.read')
    or not business_access.support_permission(p_workspace_id,'support.write') then
    return jsonb_build_object('ok',false,'reason','Support access denied');
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' or p_key is null or octet_length(p_values::text)>20000 then
    return jsonb_build_object('ok',false,'reason','Invalid support request');
  end if;
  v_manage:=business_access.support_permission(p_workspace_id,'support.manage');
  if p_action='create_ticket' then
    v_customer:=nullif(p_values->>'customer_id','')::uuid;
    if v_customer is not null and not exists(select 1 from public.clients where workspace_id=p_workspace_id and id=v_customer) then
      return jsonb_build_object('ok',false,'reason','Customer unavailable');
    end if;
    v_priority:=coalesce(p_values->>'priority','normal');
    v_payload:=jsonb_build_array(v_customer,btrim(p_values->>'subject'),v_priority,btrim(p_values->>'body'));
    insert into public.workspace_support_tickets(workspace_id,customer_id,subject,priority,channel,assignee,sla_due_at,created_by,request_key,request_payload)
      values(p_workspace_id,v_customer,btrim(p_values->>'subject'),v_priority,'manual',v_actor,
        now()+make_interval(hours=>case v_priority when 'urgent' then 4 when 'high' then 24 when 'low' then 72 else 48 end),
        v_actor,p_key,v_payload)
      on conflict(workspace_id,request_key) do nothing returning id into v_id;
    v_changed:=found;
    if not v_changed then
      select * into v_ticket from public.workspace_support_tickets where workspace_id=p_workspace_id and request_key=p_key;
      if v_ticket.created_by<>v_actor or v_ticket.request_payload is distinct from v_payload or v_ticket.deleted_at is not null then
        return jsonb_build_object('ok',false,'reason','Ticket retry changed');
      end if;
      v_id:=v_ticket.id;
    elsif nullif(btrim(p_values->>'body'),'') is not null then
      perform business_access.insert_support_message(p_workspace_id,v_id,p_key,v_actor,'staff',true,p_values->>'body');
    end if;
  elsif p_action='create_template' then
    if not v_manage then return jsonb_build_object('ok',false,'reason','Only a support manager can create templates'); end if;
    v_id:=p_key;
    insert into public.workspace_support_canned_replies(id,workspace_id,title,body,created_by)
      values(v_id,p_workspace_id,btrim(p_values->>'title'),btrim(p_values->>'body'),v_actor) on conflict(id) do nothing;
    v_changed:=found;
    if not v_changed and not exists(select 1 from public.workspace_support_canned_replies where id=v_id and workspace_id=p_workspace_id
        and created_by=v_actor and deleted_at is null and title=btrim(p_values->>'title') and body=btrim(p_values->>'body')) then
      return jsonb_build_object('ok',false,'reason','Template retry changed');
    end if;
  elsif p_action in ('set_status','set_priority','assign','reply','note','tag','link_records') then
    v_id:=(p_values->>'ticket_id')::uuid;
    select * into v_ticket from public.workspace_support_tickets where workspace_id=p_workspace_id and id=v_id and deleted_at is null
      and (created_by=v_actor or assignee=v_actor or v_manage) for update;
    if not found then return jsonb_build_object('ok',false,'reason','Ticket unavailable'); end if;
    if p_action='set_status' then
      v_status:=lower(btrim(coalesce(p_values->>'status','')));
      if v_status !~ '^(open|in_progress|waiting|resolved|closed)
      update public.workspace_support_tickets set status=v_status,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and status<>v_status;
      v_changed:=found;
    elsif p_action='link_records' then
      if not v_manage then return jsonb_build_object('ok',false,'reason','Only a support manager can link invoices or orders'); end if;
      v_invoice:=nullif(p_values->>'invoice_id','')::uuid;
      v_order:=nullif(p_values->>'order_id','')::uuid;
      if v_invoice is not null and not exists(select 1 from public.invoices where workspace_id=p_workspace_id and id=v_invoice and (v_ticket.customer_id is null or client_id=v_ticket.customer_id)) then
        return jsonb_build_object('ok',false,'reason','Invoice must belong to this workspace and the ticket customer');
      end if;
      if v_order is not null and not exists(select 1 from public.sales_orders where workspace_id=p_workspace_id and id=v_order and (v_ticket.customer_id is null or client_id=v_ticket.customer_id)) then
        return jsonb_build_object('ok',false,'reason','Order must belong to this workspace and the ticket customer');
      end if;
      update public.workspace_support_tickets set linked_invoice_id=v_invoice,linked_order_id=v_order,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and (linked_invoice_id is distinct from v_invoice or linked_order_id is distinct from v_order);
      v_changed:=found;
    elsif p_action='set_priority' then
      v_priority:=p_values->>'priority';
      if not v_manage or v_priority is null or v_priority not in ('low','normal','high','urgent') then
        return jsonb_build_object('ok',false,'reason','Only a support manager can change priority');
      end if;
      update public.workspace_support_tickets set priority=v_priority,updated_at=now(),
        sla_due_at=created_at+make_interval(hours=>case v_priority when 'urgent' then 4 when 'high' then 24 when 'low' then 72 else 48 end)
        where workspace_id=p_workspace_id and id=v_id and priority<>v_priority;
      v_changed:=found;
    elsif p_action='assign' then
      v_assignee:=nullif(p_values->>'assignee','')::uuid;
      if not v_manage or (v_assignee is not null and (
          not public.main_workspace_user_has_permission(p_workspace_id,v_assignee,'support.read')
          or not public.main_workspace_user_can_access_scope(p_workspace_id,v_assignee,'workspace','*'))) then
        return jsonb_build_object('ok',false,'reason','This assignee is unavailable');
      end if;
      update public.workspace_support_tickets set assignee=v_assignee,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and assignee is distinct from v_assignee;
      v_changed:=found;
    elsif p_action='tag' then
      if not v_manage then return jsonb_build_object('ok',false,'reason','Only a support manager can add tags'); end if;
      v_label:=lower(btrim(p_values->>'label'));
      insert into public.workspace_support_ticket_tags(workspace_id,ticket_id,label,created_by)
        values(p_workspace_id,v_id,v_label,v_actor) on conflict do nothing;
      v_changed:=found;
    else
      if p_action='reply' and v_ticket.channel<>'portal' then
        return jsonb_build_object('ok',false,'reason','This ticket has no connected customer delivery channel');
      end if;
      v_changed:=business_access.insert_support_message(p_workspace_id,v_id,p_key,v_actor,'staff',p_action='note',p_values->>'body');
      if v_changed then update public.workspace_support_tickets set updated_at=now() where workspace_id=p_workspace_id and id=v_id; end if;
    end if;
  else
    return jsonb_build_object('ok',false,'reason','Unsupported support action');
  end if;
  if v_changed and p_action not in ('reply','note') then
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
      values(p_workspace_id,v_actor,'support.'||p_action,case when p_action='create_template' then 'support_template' else 'support_ticket' end,
        v_id::text,jsonb_build_object('status',v_status,'assignee',v_assignee,'priority',v_priority));
  end if;
  return jsonb_build_object('ok',true,'id',v_id,'changed',v_changed);
exception when invalid_text_representation or check_violation or not_null_violation or invalid_parameter_value then
  return jsonb_build_object('ok',false,'reason','Check the ticket details and try again');
end;
$function$

create or replace function public.main_workspace_support_sla_sweep()
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare changed integer;
begin
 update public.workspace_support_tickets t
 set sla_escalated_at=now(),
     assignee=coalesce(t.assignee,(select m.user_id from public.workspace_members m
       where m.workspace_id=t.workspace_id and m.status='active' and m.role in ('admin','manager')
       order by case m.role when 'admin' then 0 else 1 end,m.created_at limit 1)),
     updated_at=now()
 where t.status in ('open','in_progress','waiting') and t.sla_due_at<=now() and t.sla_escalated_at is null and t.deleted_at is null;
 get diagnostics changed=row_count;
 if changed>0 then
   insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata)
   select t.workspace_id,'support.sla_escalated','support_ticket',t.id::text,jsonb_build_object('sla_due_at',t.sla_due_at,'assignee',t.assignee)
   from public.workspace_support_tickets t where t.sla_escalated_at>=now()-interval '1 minute';
 end if;
 return changed;
end $$;
revoke all on function public.main_workspace_support_sla_sweep() from public,anon,authenticated;
grant execute on function public.main_workspace_support_sla_sweep() to service_role;
select cron.schedule('plivex-support-sla-escalation','*/5 * * * *','select public.main_workspace_support_sla_sweep()');
commit; then
        return jsonb_build_object('ok',false,'reason','Choose a ticket status');
      end if;
      update public.workspace_support_tickets set status=v_status,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and status<>v_status;
      v_changed:=found;
    elsif p_action='link_records' then
      if not v_manage then return jsonb_build_object('ok',false,'reason','Only a support manager can link invoices or orders'); end if;
      v_invoice:=nullif(p_values->>'invoice_id','')::uuid;
      v_order:=nullif(p_values->>'order_id','')::uuid;
      if v_invoice is not null and not exists(select 1 from public.invoices where workspace_id=p_workspace_id and id=v_invoice and (v_ticket.customer_id is null or client_id=v_ticket.customer_id)) then
        return jsonb_build_object('ok',false,'reason','Invoice must belong to this workspace and the ticket customer');
      end if;
      if v_order is not null and not exists(select 1 from public.sales_orders where workspace_id=p_workspace_id and id=v_order and (v_ticket.customer_id is null or client_id=v_ticket.customer_id)) then
        return jsonb_build_object('ok',false,'reason','Order must belong to this workspace and the ticket customer');
      end if;
      update public.workspace_support_tickets set linked_invoice_id=v_invoice,linked_order_id=v_order,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and (linked_invoice_id is distinct from v_invoice or linked_order_id is distinct from v_order);
      v_changed:=found;
    elsif p_action='set_priority' then
      v_priority:=p_values->>'priority';
      if not v_manage or v_priority is null or v_priority not in ('low','normal','high','urgent') then
        return jsonb_build_object('ok',false,'reason','Only a support manager can change priority');
      end if;
      update public.workspace_support_tickets set priority=v_priority,updated_at=now(),
        sla_due_at=created_at+make_interval(hours=>case v_priority when 'urgent' then 4 when 'high' then 24 when 'low' then 72 else 48 end)
        where workspace_id=p_workspace_id and id=v_id and priority<>v_priority;
      v_changed:=found;
    elsif p_action='assign' then
      v_assignee:=nullif(p_values->>'assignee','')::uuid;
      if not v_manage or (v_assignee is not null and (
          not public.main_workspace_user_has_permission(p_workspace_id,v_assignee,'support.read')
          or not public.main_workspace_user_can_access_scope(p_workspace_id,v_assignee,'workspace','*'))) then
        return jsonb_build_object('ok',false,'reason','This assignee is unavailable');
      end if;
      update public.workspace_support_tickets set assignee=v_assignee,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and assignee is distinct from v_assignee;
      v_changed:=found;
    elsif p_action='tag' then
      if not v_manage then return jsonb_build_object('ok',false,'reason','Only a support manager can add tags'); end if;
      v_label:=lower(btrim(p_values->>'label'));
      insert into public.workspace_support_ticket_tags(workspace_id,ticket_id,label,created_by)
        values(p_workspace_id,v_id,v_label,v_actor) on conflict do nothing;
      v_changed:=found;
    else
      if p_action='reply' and v_ticket.channel<>'portal' then
        return jsonb_build_object('ok',false,'reason','This ticket has no connected customer delivery channel');
      end if;
      v_changed:=business_access.insert_support_message(p_workspace_id,v_id,p_key,v_actor,'staff',p_action='note',p_values->>'body');
      if v_changed then update public.workspace_support_tickets set updated_at=now() where workspace_id=p_workspace_id and id=v_id; end if;
    end if;
  else
    return jsonb_build_object('ok',false,'reason','Unsupported support action');
  end if;
  if v_changed and p_action not in ('reply','note') then
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
      values(p_workspace_id,v_actor,'support.'||p_action,case when p_action='create_template' then 'support_template' else 'support_ticket' end,
        v_id::text,jsonb_build_object('status',v_status,'assignee',v_assignee,'priority',v_priority));
  end if;
  return jsonb_build_object('ok',true,'id',v_id,'changed',v_changed);
exception when invalid_text_representation or check_violation or not_null_violation or invalid_parameter_value then
  return jsonb_build_object('ok',false,'reason','Check the ticket details and try again');
end;
$function$

create or replace function public.main_workspace_support_sla_sweep()
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare changed integer;
begin
 update public.workspace_support_tickets t
 set sla_escalated_at=now(),
     assignee=coalesce(t.assignee,(select m.user_id from public.workspace_members m
       where m.workspace_id=t.workspace_id and m.status='active' and m.role in ('admin','manager')
       order by case m.role when 'admin' then 0 else 1 end,m.created_at limit 1)),
     updated_at=now()
 where t.status in ('open','in_progress','waiting') and t.sla_due_at<=now() and t.sla_escalated_at is null and t.deleted_at is null;
 get diagnostics changed=row_count;
 if changed>0 then
   insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata)
   select t.workspace_id,'support.sla_escalated','support_ticket',t.id::text,jsonb_build_object('sla_due_at',t.sla_due_at,'assignee',t.assignee)
   from public.workspace_support_tickets t where t.sla_escalated_at>=now()-interval '1 minute';
 end if;
 return changed;
end $$;
revoke all on function public.main_workspace_support_sla_sweep() from public,anon,authenticated;
grant execute on function public.main_workspace_support_sla_sweep() to service_role;
select cron.schedule('plivex-support-sla-escalation','*/5 * * * *','select public.main_workspace_support_sla_sweep()');
commit;