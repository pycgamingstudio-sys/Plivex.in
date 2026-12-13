begin;

alter table public.workspace_settings add column business_os_support_enabled boolean not null default true;

insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated) values
 ('support.read','View support tickets','Read support work assigned to you',array['admin','manager','employee']::app_role[],false),
 ('support.write','Work on support tickets','Create tickets and follow up with customers',array['admin','manager','employee']::app_role[],false),
 ('support.manage','Manage support','Assign tickets or manage tags and canned replies',array['admin','manager']::app_role[],true)
on conflict(permission_key) do nothing;
do $$
declare v_check text;
begin
  select pg_get_expr(conbin,conrelid) into strict v_check from pg_constraint
    where conrelid='public.workspace_permission_overrides'::regclass and conname='workspace_permission_overrides_permission_key_check';
  alter table public.workspace_permission_overrides drop constraint workspace_permission_overrides_permission_key_check;
  execute 'alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check check ('
    ||v_check||' or permission_key in (''support.read'',''support.write'',''support.manage''))';
end;
$$;

create table public.workspace_support_tickets (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  customer_id uuid,
  portal_workspace_id uuid,
  portal_client_id uuid,
  subject text not null check(length(btrim(subject)) between 1 and 160),
  status text not null default 'open' check(status in ('open','waiting','resolved')),
  priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
  channel text not null check(channel in ('manual','portal','email','whatsapp')),
  assignee uuid references auth.users(id),
  sla_due_at timestamptz not null,
  created_by uuid not null references auth.users(id),
  request_key uuid not null,
  request_payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique(workspace_id,id),
  unique(workspace_id,request_key),
  check((portal_workspace_id is null)=(portal_client_id is null))
);
create index workspace_support_active_sla on public.workspace_support_tickets(workspace_id,sla_due_at)
  where deleted_at is null and status<>'resolved';
create index workspace_support_by_customer on public.workspace_support_tickets(workspace_id,customer_id,created_at) where deleted_at is null;
create index workspace_support_by_assignee on public.workspace_support_tickets(workspace_id,assignee,created_at) where deleted_at is null;
create index workspace_support_portal_lookup on public.workspace_support_tickets(portal_workspace_id,portal_client_id,created_at) where deleted_at is null;

create table public.workspace_support_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  ticket_id uuid not null,
  body text not null check(length(btrim(body)) between 1 and 6000),
  sender_type text not null check(sender_type in ('customer','staff')),
  is_internal boolean not null default false,
  request_key uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,ticket_id) references public.workspace_support_tickets(workspace_id,id),
  unique(workspace_id,ticket_id,request_key),
  check(sender_type='staff' or not is_internal)
);
create index workspace_support_ticket_thread on public.workspace_support_messages(workspace_id,ticket_id,created_at) where deleted_at is null;

create table public.workspace_support_ticket_tags (
  workspace_id text not null,
  ticket_id uuid not null,
  label text not null check(length(btrim(label)) between 1 and 48),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key(workspace_id,ticket_id) references public.workspace_support_tickets(workspace_id,id),
  primary key(workspace_id,ticket_id,label)
);
create table public.workspace_support_canned_replies (
  id uuid primary key,
  workspace_id text not null references public.workspace_settings(workspace_id),
  title text not null check(length(btrim(title)) between 1 and 120),
  body text not null check(length(btrim(body)) between 1 and 6000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index workspace_support_reply_lookup on public.workspace_support_canned_replies(workspace_id,title) where deleted_at is null;

create function business_access.support_permission(p_workspace text,p_permission text)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select auth.uid() is not null and p_permission in ('support.read','support.write','support.manage')
   and exists(select 1 from public.workspace_settings where workspace_id=p_workspace and business_os_support_enabled)
   and public.main_workspace_user_has_permission(p_workspace,auth.uid(),p_permission)
   and public.main_workspace_user_can_access_scope(p_workspace,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.support_permission(text,text) from public,anon,authenticated;
grant execute on function business_access.support_permission(text,text) to authenticated;

alter table public.workspace_support_tickets enable row level security;
alter table public.workspace_support_messages enable row level security;
alter table public.workspace_support_ticket_tags enable row level security;
alter table public.workspace_support_canned_replies enable row level security;
revoke all on public.workspace_support_tickets,public.workspace_support_messages,
  public.workspace_support_ticket_tags,public.workspace_support_canned_replies from public,anon,authenticated;
grant select(id,workspace_id,customer_id,subject,status,priority,channel,assignee,sla_due_at,created_by,created_at,updated_at,deleted_at)
  on public.workspace_support_tickets to authenticated;
grant select on public.workspace_support_messages,public.workspace_support_ticket_tags,public.workspace_support_canned_replies to authenticated;
create policy support_tickets_read on public.workspace_support_tickets for select to authenticated using(
  deleted_at is null and business_access.support_permission(workspace_id,'support.read')
  and (assignee=(select auth.uid()) or created_by=(select auth.uid()) or business_access.support_permission(workspace_id,'support.manage'))
);
create policy support_messages_read on public.workspace_support_messages for select to authenticated using(
  deleted_at is null and exists(select 1 from public.workspace_support_tickets t
    where t.workspace_id=workspace_support_messages.workspace_id and t.id=workspace_support_messages.ticket_id)
);
create policy support_tags_read on public.workspace_support_ticket_tags for select to authenticated using(
  deleted_at is null and exists(select 1 from public.workspace_support_tickets t
    where t.workspace_id=workspace_support_ticket_tags.workspace_id and t.id=workspace_support_ticket_tags.ticket_id)
);
create policy support_templates_read on public.workspace_support_canned_replies for select to authenticated using(
  deleted_at is null and business_access.support_permission(workspace_id,'support.read')
);

-- Staff and customer commands share this private insert routine. The public
-- entrypoints authorize the actor and lock their permitted source first.
create function business_access.insert_support_message(
  p_workspace text,p_ticket uuid,p_key uuid,p_actor uuid,p_sender text,p_internal boolean,p_body text
) returns boolean language plpgsql security invoker set search_path=pg_catalog,public
as $$
declare v_existing public.workspace_support_messages%rowtype;
begin
  insert into public.workspace_support_messages(workspace_id,ticket_id,request_key,created_by,sender_type,is_internal,body)
    values(p_workspace,p_ticket,p_key,p_actor,p_sender,p_internal,btrim(p_body)) on conflict(workspace_id,ticket_id,request_key) do nothing;
  if found then
    insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
      values(p_workspace,p_actor,'support.message_added','support_ticket',p_ticket::text,
        jsonb_build_object('sender_type',p_sender,'internal',p_internal));
    return true;
  end if;
  select * into v_existing from public.workspace_support_messages
    where workspace_id=p_workspace and ticket_id=p_ticket and request_key=p_key;
  if v_existing.created_by<>p_actor or v_existing.sender_type<>p_sender or v_existing.deleted_at is not null
    or v_existing.is_internal<>p_internal or v_existing.body is distinct from btrim(p_body) then
    raise exception using errcode='22023',message='Message retry changed';
  end if;
  return false;
end;
$$;
revoke all on function business_access.insert_support_message(text,uuid,uuid,uuid,text,boolean,text) from public,anon,authenticated;

create function public.main_workspace_support_command(p_workspace_id text,p_action text,p_values jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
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
  elsif p_action in ('set_status','set_priority','assign','reply','note','tag') then
    v_id:=(p_values->>'ticket_id')::uuid;
    select * into v_ticket from public.workspace_support_tickets where workspace_id=p_workspace_id and id=v_id and deleted_at is null
      and (created_by=v_actor or assignee=v_actor or v_manage) for update;
    if not found then return jsonb_build_object('ok',false,'reason','Ticket unavailable'); end if;
    if p_action='set_status' then
      v_status:=p_values->>'status';
      if v_status is null or v_status not in ('open','waiting','resolved') then
        return jsonb_build_object('ok',false,'reason','Choose a ticket status');
      end if;
      update public.workspace_support_tickets set status=v_status,updated_at=now()
        where workspace_id=p_workspace_id and id=v_id and status<>v_status;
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
$$;
revoke all on function public.main_workspace_support_command(text,text,jsonb,uuid) from public,anon;
grant execute on function public.main_workspace_support_command(text,text,jsonb,uuid) to authenticated;

create function public.main_workspace_support_portal(
  p_portal_workspace uuid,p_client uuid,p_action text,p_values jsonb,p_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_workspace text;
  v_id uuid;
  v_ticket public.workspace_support_tickets%rowtype;
  v_payload jsonb;
  v_list jsonb;
begin
  if v_actor is null or not exists(select 1 from global.customer_portal_access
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
$$;
revoke all on function public.main_workspace_support_portal(uuid,uuid,text,jsonb,uuid) from public,anon;
grant execute on function public.main_workspace_support_portal(uuid,uuid,text,jsonb,uuid) to authenticated;

create function public.main_workspace_support_customer_history(p_workspace_id text,p_ticket_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_ticket public.workspace_support_tickets%rowtype;
  v_ledger uuid;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin','manager','employee']::app_role[])
    or not business_access.support_permission(p_workspace_id,'support.read') then
    return jsonb_build_object('ok',false,'reason','Support access denied');
  end if;
  select * into v_ticket from public.workspace_support_tickets where workspace_id=p_workspace_id and id=p_ticket_id and deleted_at is null
    and (created_by=v_actor or assignee=v_actor or business_access.support_permission(p_workspace_id,'support.manage'));
  if not found or v_ticket.portal_workspace_id is null then return jsonb_build_object('ok',true,'invoices','[]'::jsonb,'orders','[]'::jsonb); end if;
  v_ledger:=public.main_workspace_linked_ledger_id(p_workspace_id,v_actor);
  if v_ledger is distinct from v_ticket.portal_workspace_id then
    return jsonb_build_object('ok',true,'invoices','[]'::jsonb,'orders','[]'::jsonb);
  end if;
  return jsonb_build_object('ok',true,
    'customer',(select jsonb_build_object('name',name) from global.clients where workspace_id=v_ledger and id=v_ticket.portal_client_id),
    'invoices',coalesce((select jsonb_agg(to_jsonb(i) order by issue_date desc) from (select invoice_number as number,status,issue_date
      from global.invoices where workspace_id=v_ledger and client_id=v_ticket.portal_client_id and status<>'draft'
        and global.has_branch_access(v_ledger,branch_id,v_actor) order by issue_date desc limit 10) i),'[]'),
    'orders',coalesce((select jsonb_agg(to_jsonb(o) order by order_date desc) from (select order_number,status,order_date
      from global.sales_orders where workspace_id=v_ledger and client_id=v_ticket.portal_client_id and status<>'draft'
        and global.has_branch_access(v_ledger,branch_id,v_actor) order by order_date desc limit 10) o),'[]'));
end;
$$;
revoke all on function public.main_workspace_support_customer_history(text,uuid) from public,anon;
grant execute on function public.main_workspace_support_customer_history(text,uuid) to authenticated;

create or replace function business_access.business_task_link_visible(p_workspace text,p_type text,p_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select case
   when p_type is null then p_id is null
   when not business_access.business_task_permission(p_workspace,'tasks.read') then false
   when p_type='ticket' then business_access.support_permission(p_workspace,'support.read') and exists(
     select 1 from public.workspace_support_tickets where workspace_id=p_workspace and id=p_id and deleted_at is null
       and (assignee=auth.uid() or created_by=auth.uid() or business_access.support_permission(p_workspace,'support.manage')))
   when not public.has_ws_role(p_workspace,array['admin','manager','accountant','employee']::app_role[]) then false
   when p_type='invoice' then exists(select 1 from public.invoices where workspace_id=p_workspace and id=p_id)
   when p_type='customer' then exists(select 1 from public.clients where workspace_id=p_workspace and id=p_id)
   when p_type='lead' then exists(select 1 from public.leads where workspace_id=p_workspace and id=p_id)
   else false end;
$$;

commit;
