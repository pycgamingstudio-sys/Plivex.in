begin;

-- Pipeline: stage-level required fields are optional, workspace-configurable gates.
create unique index if not exists workspace_sales_deals_workspace_id_uidx
  on public.workspace_sales_deals(workspace_id,id);

create table if not exists public.workspace_sales_deal_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  deal_id uuid not null,
  pipeline_id uuid not null,
  lead_id uuid not null,
  from_stage text,
  to_stage text not null,
  from_probability integer,
  to_probability integer not null,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now(),
  foreign key(workspace_id,deal_id) references public.workspace_sales_deals(workspace_id,id),
  foreign key(workspace_id,pipeline_id) references public.workspace_sales_pipelines(workspace_id,id),
  foreign key(workspace_id,lead_id) references public.leads(workspace_id,id)
);
create index if not exists workspace_sales_deal_history_recent
  on public.workspace_sales_deal_history(workspace_id,pipeline_id,changed_at desc);
alter table public.workspace_sales_deal_history enable row level security;
revoke all on public.workspace_sales_deal_history from public,anon,authenticated;
grant select on public.workspace_sales_deal_history to authenticated;
create policy pipeline_history_read on public.workspace_sales_deal_history
  for select to authenticated using(business_access.pipeline_permission(workspace_id,'crm.pipeline.read'));

create or replace function business_access.validate_pipeline_stage_gate()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  stage_config jsonb;
  lead_record public.leads%rowtype;
  required_field text;
  field_value text;
begin
  select p.stages into strict stage_config
  from public.workspace_sales_pipelines p
  where p.workspace_id=new.workspace_id and p.id=new.pipeline_id and p.deleted_at is null;
  select * into strict lead_record from public.leads
  where workspace_id=new.workspace_id and id=new.lead_id;

  select value into strict stage_config
  from jsonb_array_elements(stage_config) where value->>'name'=new.stage;

  if stage_config->>'kind'='won' and new.probability<>100 then
    raise exception using errcode='23514',message='pipeline_won_probability_must_be_100';
  end if;
  if stage_config->>'kind'='lost' and (new.probability<>0 or nullif(btrim(new.lost_reason),'') is null) then
    raise exception using errcode='23514',message='pipeline_lost_requires_reason_and_zero_probability';
  end if;
  if stage_config ? 'required_fields' then
    if jsonb_typeof(stage_config->'required_fields') is distinct from 'array' then
      raise exception using errcode='23514',message='pipeline_stage_required_fields_must_be_array';
    end if;
    for required_field in select jsonb_array_elements_text(stage_config->'required_fields') loop
      field_value:=case required_field
        when 'name' then lead_record.name
        when 'email' then lead_record.email
        when 'phone' then lead_record.phone
        when 'company' then lead_record.company
        when 'requirement' then lead_record.requirement
        when 'value' then case when lead_record.value>0 then lead_record.value::text else null end
        when 'next_follow_up_at' then lead_record.next_follow_up_at::text
        else null end;
      if required_field not in ('name','email','phone','company','requirement','value','next_follow_up_at') then
        raise exception using errcode='23514',message='pipeline_stage_required_field_unknown';
      end if;
      if nullif(btrim(field_value),'') is null then
        raise exception using errcode='23514',message='pipeline_stage_requires_'||required_field;
      end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function business_access.validate_pipeline_stage_gate() from public,anon,authenticated;
drop trigger if exists workspace_sales_deal_stage_gate on public.workspace_sales_deals;
create trigger workspace_sales_deal_stage_gate
  before insert or update of pipeline_id,lead_id,stage,probability,lost_reason
  on public.workspace_sales_deals
  for each row execute function business_access.validate_pipeline_stage_gate();

create or replace function business_access.capture_pipeline_stage_history()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' then
    insert into public.workspace_sales_deal_history(workspace_id,deal_id,pipeline_id,lead_id,to_stage,to_probability,changed_by)
    values(new.workspace_id,new.id,new.pipeline_id,new.lead_id,new.stage,new.probability,auth.uid());
  elsif old.stage is distinct from new.stage or old.probability is distinct from new.probability
    or old.pipeline_id is distinct from new.pipeline_id then
    insert into public.workspace_sales_deal_history(workspace_id,deal_id,pipeline_id,lead_id,from_stage,to_stage,from_probability,to_probability,changed_by)
    values(new.workspace_id,new.id,new.pipeline_id,new.lead_id,old.stage,new.stage,old.probability,new.probability,auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function business_access.capture_pipeline_stage_history() from public,anon,authenticated;
drop trigger if exists workspace_sales_deal_history_capture on public.workspace_sales_deals;
create trigger workspace_sales_deal_history_capture
  after insert or update of pipeline_id,stage,probability on public.workspace_sales_deals
  for each row execute function business_access.capture_pipeline_stage_history();

create or replace function public.main_workspace_pipeline_history(p_workspace text,p_pipeline uuid,p_limit integer default 50)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare result jsonb;
begin
  if auth.uid() is null or not business_access.pipeline_permission(p_workspace,'crm.pipeline.read') then
    raise exception using errcode='42501',message='pipeline_access_denied';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',h.id,'deal_id',h.deal_id,'lead_id',h.lead_id,'from_stage',h.from_stage,'to_stage',h.to_stage,
    'from_probability',h.from_probability,'to_probability',h.to_probability,'changed_by',h.changed_by,'changed_at',h.changed_at,
    'lead_name',l.name
  ) order by h.changed_at desc),'[]'::jsonb) into result
  from (
    select * from public.workspace_sales_deal_history
    where workspace_id=p_workspace and pipeline_id=p_pipeline
    order by changed_at desc limit greatest(1,least(coalesce(p_limit,50),200))
  ) h
  join public.leads l on l.workspace_id=h.workspace_id and l.id=h.lead_id;
  return result;
end;
$$;
revoke all on function public.main_workspace_pipeline_history(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.main_workspace_pipeline_history(text,uuid,integer) to authenticated;

create or replace function public.main_workspace_pipeline_risk(p_workspace text,p_pipeline uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare result jsonb;
begin
  if auth.uid() is null or not business_access.pipeline_permission(p_workspace,'crm.pipeline.read') then
    raise exception using errcode='42501',message='pipeline_access_denied';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'lead_id',d.lead_id,'name',l.name,'stage',d.stage,'currency_code',l.currency_code,'value',l.value,
    'expected_close',d.expected_close,'updated_at',d.updated_at,
    'days_stagnant',greatest(0,floor(extract(epoch from (now()-d.updated_at))/86400)::integer),
    'risk_reason',case when d.expected_close<current_date and d.updated_at<now()-interval '14 days' then 'overdue_and_stagnant'
      when d.expected_close<current_date then 'overdue' else 'stagnant' end
  ) order by d.expected_close nulls last,d.updated_at),'[]'::jsonb) into result
  from public.workspace_sales_deals d
  join public.workspace_sales_pipelines p on p.workspace_id=d.workspace_id and p.id=d.pipeline_id
  join public.leads l on l.workspace_id=d.workspace_id and l.id=d.lead_id
  cross join lateral jsonb_array_elements(p.stages) stage
  where d.workspace_id=p_workspace and (p_pipeline is null or d.pipeline_id=p_pipeline)
    and d.deleted_at is null and p.deleted_at is null and stage.value->>'name'=d.stage
    and stage.value->>'kind'='open'
    and (d.expected_close<current_date or d.updated_at<now()-interval '14 days');
  return result;
end;
$$;
revoke all on function public.main_workspace_pipeline_risk(text,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_pipeline_risk(text,uuid) to authenticated;

-- Support: persist the complete lifecycle, links and escalation metadata.
alter table public.workspace_support_tickets
  drop constraint if exists workspace_support_tickets_status_check;
alter table public.workspace_support_tickets
  add constraint workspace_support_tickets_status_check
  check(status in ('open','in_progress','waiting_customer','resolved','closed'));
alter table public.workspace_support_tickets
  add column if not exists linked_invoice_id uuid,
  add column if not exists linked_order_id uuid,
  add column if not exists sla_escalated_at timestamptz,
  add column if not exists sla_escalation_level integer not null default 0 check(sla_escalation_level between 0 and 3);

create or replace function public.main_workspace_support_transition(
  p_workspace text,p_ticket uuid,p_status text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); ticket public.workspace_support_tickets%rowtype; manager boolean;
begin
  if actor is null or not business_access.support_permission(p_workspace,'support.read')
    or not business_access.support_permission(p_workspace,'support.write') then
    return jsonb_build_object('ok',false,'reason','Support access denied');
  end if;
  if p_status not in ('open','in_progress','waiting_customer','resolved','closed') then
    return jsonb_build_object('ok',false,'reason','Choose a valid ticket status');
  end if;
  manager:=business_access.support_permission(p_workspace,'support.manage');
  select * into ticket from public.workspace_support_tickets
    where workspace_id=p_workspace and id=p_ticket and deleted_at is null
      and (created_by=actor or assignee=actor or manager) for update;
  if not found then return jsonb_build_object('ok',false,'reason','Ticket unavailable'); end if;
  if ticket.status='closed' and p_status<>'closed' and not manager then
    return jsonb_build_object('ok',false,'reason','Only a support manager can reopen a closed ticket');
  end if;
  if ticket.status is distinct from p_status then
    update public.workspace_support_tickets set status=p_status,updated_at=now()
      where workspace_id=p_workspace and id=p_ticket;
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
      values(p_workspace,actor,'support.status_changed','support_ticket',p_ticket::text,
        jsonb_build_object('from',ticket.status,'to',p_status));
  end if;
  return jsonb_build_object('ok',true,'id',p_ticket,'status',p_status);
end;
$$;
revoke all on function public.main_workspace_support_transition(text,uuid,text) from public,anon,authenticated;
grant execute on function public.main_workspace_support_transition(text,uuid,text) to authenticated;

create or replace function public.main_workspace_support_link_record(
  p_workspace text,p_ticket uuid,p_type text,p_record uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); ticket public.workspace_support_tickets%rowtype;
begin
  if actor is null or not business_access.support_permission(p_workspace,'support.manage') then
    return jsonb_build_object('ok',false,'reason','Only a support manager can link records');
  end if;
  select * into ticket from public.workspace_support_tickets
    where workspace_id=p_workspace and id=p_ticket and deleted_at is null for update;
  if not found then return jsonb_build_object('ok',false,'reason','Ticket unavailable'); end if;
  if p_type='customer' then
    if not exists(select 1 from public.clients where workspace_id=p_workspace and id=p_record) then
      return jsonb_build_object('ok',false,'reason','Customer unavailable in this workspace');
    end if;
    update public.workspace_support_tickets set customer_id=p_record,linked_invoice_id=null,linked_order_id=null,updated_at=now()
      where workspace_id=p_workspace and id=p_ticket;
  elsif p_type='invoice' then
    if not exists(select 1 from public.invoices where workspace_id=p_workspace and id=p_record
      and (ticket.customer_id is null or client_id=ticket.customer_id)) then
      return jsonb_build_object('ok',false,'reason','Invoice is unavailable or belongs to another customer');
    end if;
    update public.workspace_support_tickets set linked_invoice_id=p_record,linked_order_id=null,updated_at=now()
      where workspace_id=p_workspace and id=p_ticket;
  elsif p_type='order' then
    if not exists(select 1 from public.sales_orders where workspace_id=p_workspace and id=p_record
      and (ticket.customer_id is null or client_id=ticket.customer_id)) then
      return jsonb_build_object('ok',false,'reason','Order is unavailable or belongs to another customer');
    end if;
    update public.workspace_support_tickets set linked_order_id=p_record,linked_invoice_id=null,updated_at=now()
      where workspace_id=p_workspace and id=p_ticket;
  else
    return jsonb_build_object('ok',false,'reason','Choose a customer, invoice or order');
  end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace,actor,'support.record_linked','support_ticket',p_ticket::text,jsonb_build_object('type',p_type,'record_id',p_record));
  return jsonb_build_object('ok',true,'id',p_ticket,'type',p_type,'record_id',p_record);
end;
$$;
revoke all on function public.main_workspace_support_link_record(text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_support_link_record(text,uuid,text,uuid) to authenticated;

create or replace function public.main_workspace_support_escalate_due()
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare ticket record; total integer:=0; next_priority text;
begin
  for ticket in
    select id,workspace_id,priority from public.workspace_support_tickets
    where deleted_at is null and status not in ('resolved','closed')
      and sla_due_at<=now() and sla_escalated_at is null
    for update
  loop
    next_priority:=case ticket.priority when 'urgent' then 'urgent' when 'high' then 'urgent' else 'high' end;
    update public.workspace_support_tickets set priority=next_priority,sla_escalated_at=now(),
      sla_escalation_level=greatest(sla_escalation_level,1),updated_at=now()
    where workspace_id=ticket.workspace_id and id=ticket.id;
    insert into public.workspace_audit_events(workspace_id,action,entity_type,entity_id,metadata)
      values(ticket.workspace_id,'support.sla_escalated','support_ticket',ticket.id::text,
        jsonb_build_object('from_priority',ticket.priority,'to_priority',next_priority,'escalation_level',1));
    total:=total+1;
  end loop;
  return total;
end;
$$;
revoke all on function public.main_workspace_support_escalate_due() from public,anon,authenticated;
grant execute on function public.main_workspace_support_escalate_due() to service_role;

create or replace function business_access.block_customer_reply_to_closed_ticket()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.sender_type='customer' and exists(
    select 1 from public.workspace_support_tickets t
    where t.workspace_id=new.workspace_id and t.id=new.ticket_id and t.status in ('resolved','closed')
  ) then
    raise exception using errcode='23514',message='ticket_closed_for_customer_replies';
  end if;
  return new;
end;
$$;
revoke all on function business_access.block_customer_reply_to_closed_ticket() from public,anon,authenticated;
drop trigger if exists workspace_support_customer_reply_status on public.workspace_support_messages;
create trigger workspace_support_customer_reply_status
  before insert on public.workspace_support_messages
  for each row execute function business_access.block_customer_reply_to_closed_ticket();

select cron.schedule('plivex-support-sla-escalation','*/15 * * * *','select public.main_workspace_support_escalate_due();');

commit;
