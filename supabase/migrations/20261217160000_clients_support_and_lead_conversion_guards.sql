begin;

-- Clients have an explicit lifecycle state; existing records remain active.
alter table public.clients
  add column if not exists status text not null default 'active';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.clients'::regclass
      and conname='clients_status_check'
  ) then
    alter table public.clients
      add constraint clients_status_check check (status in ('active','inactive'));
  end if;
end;
$$;

-- The support UI reads tickets through the workspace-scoped RLS policy.
-- The missing table-level SELECT grant caused PostgREST 403/permission errors
-- even though the support_tickets_read policy already existed.
grant select on public.workspace_support_tickets to authenticated;

create or replace function public.main_workspace_convert_lead_to_client(
  p_workspace_id text,
  p_lead_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_lead public.leads%rowtype;
  v_client_id uuid;
  v_email text;
  v_phone text;
  v_match_count integer:=0;
  v_won_stage text;
  v_lost_stage text;
  v_lock_key text;
  v_lock_keys text[]:=array[]::text[];
  v_linked_lead_id uuid;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'employee'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select * into v_lead
  from public.leads
  where workspace_id=p_workspace_id and id=p_lead_id
  for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','lead_not_found');
  end if;

  if not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    and v_lead.owner_id is distinct from v_user then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  if v_lead.client_id is not null then
    return jsonb_build_object(
      'ok',true,'client_id',v_lead.client_id,'duplicate',true,
      'linked_existing',true,'client_linked',true
    );
  end if;

  select name into v_won_stage
  from public.workspace_crm_stages
  where workspace_id=p_workspace_id and is_active and is_won
  order by position,name limit 1;
  select name into v_lost_stage
  from public.workspace_crm_stages
  where workspace_id=p_workspace_id and is_active and is_lost
  order by position,name limit 1;
  v_won_stage:=coalesce(v_won_stage,'Won');

  if lower(coalesce(v_lead.stage,''))=lower(coalesce(v_lost_stage,'Lost')) then
    return jsonb_build_object('ok',false,'reason','lost_lead_cannot_convert');
  end if;
  if length(btrim(coalesce(v_lead.name,'')))<1 then
    return jsonb_build_object('ok',false,'reason','lead_name_required');
  end if;

  v_email:=nullif(lower(btrim(coalesce(v_lead.email,''))),'');
  v_phone:=nullif(regexp_replace(coalesce(v_lead.phone,''),'[^0-9]','','g'),'');
  if v_phone is not null and length(v_phone)<7 then v_phone:=null; end if;

  if v_email is not null then
    v_lock_keys:=array_append(v_lock_keys,p_workspace_id||':client-email:'||v_email);
  end if;
  if v_phone is not null then
    v_lock_keys:=array_append(v_lock_keys,p_workspace_id||':client-phone:'||v_phone);
  end if;
  if cardinality(v_lock_keys)=0 then
    v_lock_keys:=array_append(v_lock_keys,p_workspace_id||':lead-convert:'||p_lead_id::text);
  end if;

  -- Stable ordering prevents crossed-email/phone conversion deadlocks.
  for v_lock_key in select unnest(v_lock_keys) order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended(v_lock_key,0));
  end loop;

  select count(distinct c.id)::integer into v_match_count
  from public.clients c
  where c.workspace_id=p_workspace_id
    and (
      (v_email is not null and lower(btrim(coalesce(c.email,'')))=v_email)
      or (v_phone is not null and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=v_phone)
    );

  if v_match_count>1 then
    return jsonb_build_object(
      'ok',false,'reason','duplicate_client_conflict','candidate_count',v_match_count
    );
  elsif v_match_count=1 then
    select c.id into v_client_id
    from public.clients c
    where c.workspace_id=p_workspace_id
      and (
        (v_email is not null and lower(btrim(coalesce(c.email,'')))=v_email)
        or (v_phone is not null and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=v_phone)
      )
    order by c.created_at,c.id limit 1
    for update;

    -- A client can be linked to only one lead by leads_ws_client_id_uq.
    -- Reuse that client without attempting a second unique link.
    select l.id into v_linked_lead_id
    from public.leads l
    where l.workspace_id=p_workspace_id
      and l.client_id=v_client_id
      and l.id<>p_lead_id
    order by l.created_at,l.id
    limit 1
    for update;

    if v_linked_lead_id is not null then
      update public.leads
      set stage=v_won_stage,updated_at=now()
      where workspace_id=p_workspace_id and id=p_lead_id;

      insert into public.lead_activities(
        workspace_id,lead_id,activity_type,body,created_by
      ) values (
        p_workspace_id,p_lead_id,'note',
        'Lead converted. Existing client '||v_client_id::text||
        ' is already linked to lead '||v_linked_lead_id::text||
        '; no duplicate client link was created.',
        v_user
      );

      return jsonb_build_object(
        'ok',true,'client_id',v_client_id,'duplicate',true,
        'linked_existing',true,'client_linked',false,
        'already_linked_to_lead_id',v_linked_lead_id,'won_stage',v_won_stage
      );
    end if;

    update public.leads
    set client_id=v_client_id,stage=v_won_stage,updated_at=now()
    where workspace_id=p_workspace_id and id=p_lead_id;

    insert into public.lead_activities(
      workspace_id,lead_id,activity_type,body,created_by
    ) values (
      p_workspace_id,p_lead_id,'note',
      'Lead linked to existing client '||v_client_id::text,
      v_user
    );

    return jsonb_build_object(
      'ok',true,'client_id',v_client_id,'duplicate',true,
      'linked_existing',true,'client_linked',true,'won_stage',v_won_stage
    );
  end if;

  begin
    insert into public.clients(workspace_id,name,company,email,phone)
    values (
      p_workspace_id,btrim(v_lead.name),
      nullif(btrim(coalesce(v_lead.company,'')),''),
      nullif(btrim(coalesce(v_lead.email,'')),''),
      nullif(btrim(coalesce(v_lead.phone,'')),'')
    )
    returning id into v_client_id;
  exception when unique_violation then
    return jsonb_build_object('ok',false,'reason','duplicate_client_conflict');
  end;

  begin
    update public.leads
    set client_id=v_client_id,stage=v_won_stage,updated_at=now()
    where workspace_id=p_workspace_id and id=p_lead_id;
  exception when unique_violation then
    delete from public.clients c
    where c.workspace_id=p_workspace_id and c.id=v_client_id
      and not exists(
        select 1 from public.leads l
        where l.workspace_id=p_workspace_id and l.client_id=v_client_id
      );
    return jsonb_build_object(
      'ok',false,'reason','client_already_linked_to_another_lead'
    );
  end;

  insert into public.lead_activities(
    workspace_id,lead_id,activity_type,body,created_by
  ) values (
    p_workspace_id,p_lead_id,'note',
    'Lead converted to client '||v_client_id::text,
    v_user
  );

  return jsonb_build_object(
    'ok',true,'client_id',v_client_id,'duplicate',false,
    'linked_existing',false,'client_linked',true,'won_stage',v_won_stage
  );
end;
$function$;

revoke all on function public.main_workspace_convert_lead_to_client(text,uuid)
  from public,anon;
grant execute on function public.main_workspace_convert_lead_to_client(text,uuid)
  to authenticated;


-- Contract approval policies must explicitly permit the contract.send action.
alter table public.workspace_approval_policies
  drop constraint if exists workspace_approval_policies_action_type_check;
alter table public.workspace_approval_policies
  add constraint workspace_approval_policies_action_type_check
  check (action_type = any (array[
    'expense.create','expense.update','invoice.issue','invoice.payment.record',
    'journal.post','bank.credit.allocate','bank.debit.allocate','contract.send'
  ]));

-- Sales-order and delivery-challan commercial/dispatch details.
alter table public.sales_orders
  add column if not exists billing_address text,
  add column if not exists shipping_address text;
alter table public.delivery_challans
  add column if not exists delivery_address text,
  add column if not exists transporter_name text,
  add column if not exists transporter_id text,
  add column if not exists vehicle_number text,
  add column if not exists tracking_reference text;

-- Finite recurring schedules can end after a configured number of cycles.
alter table public.recurring_invoice_schedules
  add column if not exists total_cycles integer,
  add column if not exists cycles_completed integer not null default 0;
do $$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.recurring_invoice_schedules'::regclass and conname='recurring_invoice_schedules_total_cycles_check') then
    alter table public.recurring_invoice_schedules
      add constraint recurring_invoice_schedules_total_cycles_check
      check (total_cycles is null or total_cycles between 1 and 1200);
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.recurring_invoice_schedules'::regclass and conname='recurring_invoice_schedules_cycles_completed_check') then
    alter table public.recurring_invoice_schedules
      add constraint recurring_invoice_schedules_cycles_completed_check
      check (cycles_completed >= 0 and (total_cycles is null or cycles_completed <= total_cycles));
  end if;
end;
$$;

create or replace function public.main_workspace_set_sales_order_addresses(
  p_workspace_id text,p_sales_order_id uuid,p_billing_address text,p_shipping_address text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_user uuid:=auth.uid(); v_updated uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_sales_order_id is null or length(coalesce(p_billing_address,''))>2000 or length(coalesce(p_shipping_address,''))>2000 then
    return jsonb_build_object('ok',false,'reason','invalid_order_addresses');
  end if;
  update public.sales_orders set billing_address=nullif(btrim(p_billing_address),''),shipping_address=nullif(btrim(p_shipping_address),''),updated_at=now()
   where workspace_id=p_workspace_id and id=p_sales_order_id and status='draft' returning id into v_updated;
  if v_updated is null then return jsonb_build_object('ok',false,'reason','draft_sales_order_unavailable'); end if;
  return jsonb_build_object('ok',true,'sales_order_id',v_updated);
end $$;
revoke all on function public.main_workspace_set_sales_order_addresses(text,uuid,text,text) from public,anon;
grant execute on function public.main_workspace_set_sales_order_addresses(text,uuid,text,text) to authenticated;

create or replace function public.main_workspace_set_delivery_challan_dispatch_details(
  p_workspace_id text,p_challan_id uuid,p_delivery_address text,p_transporter_name text,
  p_transporter_id text,p_vehicle_number text,p_tracking_reference text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_user uuid:=auth.uid(); v_updated uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_challan_id is null or nullif(btrim(p_delivery_address),'') is null or length(p_delivery_address)>2000
    or length(coalesce(p_transporter_name,''))>160 or length(coalesce(p_transporter_id,''))>100
    or length(coalesce(p_vehicle_number,''))>80 or length(coalesce(p_tracking_reference,''))>160 then
    return jsonb_build_object('ok',false,'reason','invalid_dispatch_details');
  end if;
  update public.delivery_challans set delivery_address=btrim(p_delivery_address),
    transporter_name=nullif(btrim(p_transporter_name),''),transporter_id=nullif(btrim(p_transporter_id),''),
    vehicle_number=nullif(btrim(p_vehicle_number),''),tracking_reference=nullif(btrim(p_tracking_reference),''),
    updated_at=now()
   where workspace_id=p_workspace_id and id=p_challan_id and status='draft' returning id into v_updated;
  if v_updated is null then return jsonb_build_object('ok',false,'reason','draft_challan_unavailable'); end if;
  return jsonb_build_object('ok',true,'delivery_challan_id',v_updated);
end $$;
revoke all on function public.main_workspace_set_delivery_challan_dispatch_details(text,uuid,text,text,text,text,text) from public,anon;
grant execute on function public.main_workspace_set_delivery_challan_dispatch_details(text,uuid,text,text,text,text,text) to authenticated;

create or replace function public.main_workspace_list_stock_availability(p_workspace_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_user uuid:=auth.uid(); v_items jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'name',s.name,'warehouse_id',s.warehouse_id,'unit',s.unit,
    'on_hand',s.quantity,'reserved',coalesce(r.reserved,0),
    'available',greatest(s.quantity-coalesce(r.reserved,0),0)
  ) order by s.name,s.id),'[]'::jsonb)
  into v_items
  from public.stock s
  left join lateral (
    select sum(greatest(rs.quantity-rs.fulfilled_quantity,0)) as reserved
    from public.inventory_stock_reservations rs
    where rs.workspace_id=p_workspace_id and rs.stock_id=s.id and rs.status='reserved'
      and (rs.expires_at is null or rs.expires_at>now())
  ) r on true
  where s.workspace_id=p_workspace_id;
  return jsonb_build_object('ok',true,'items',v_items);
end $$;
revoke all on function public.main_workspace_list_stock_availability(text) from public,anon;
grant execute on function public.main_workspace_list_stock_availability(text) to authenticated;

-- Backward-compatible overload: the existing recurring schedule validator remains the source of truth.
create or replace function public.main_workspace_create_recurring_invoice_schedule(
  p_workspace_id text,p_source_invoice_id uuid,p_frequency text,p_interval_count integer,
  p_next_run_on date,p_end_on date,p_idempotency_key uuid,p_total_cycles integer
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_result jsonb; v_schedule_id uuid; v_existing_cycles integer;
begin
  if p_total_cycles is not null and p_total_cycles not between 1 and 1200 then
    return jsonb_build_object('ok',false,'reason','invalid_cycle_count');
  end if;
  v_result:=public.main_workspace_create_recurring_invoice_schedule(
    p_workspace_id,p_source_invoice_id,p_frequency,p_interval_count,p_next_run_on,
    case when p_total_cycles is not null then null else p_end_on end,p_idempotency_key
  );
  if coalesce((v_result->>'ok')::boolean,false)=false then return v_result; end if;
  v_schedule_id:=(v_result->>'schedule_id')::uuid;
  select total_cycles into v_existing_cycles from public.recurring_invoice_schedules
   where workspace_id=p_workspace_id and id=v_schedule_id and created_by=auth.uid() for update;
  if not found then return jsonb_build_object('ok',false,'reason','schedule_unavailable'); end if;
  if coalesce((v_result->>'duplicate')::boolean,false) and v_existing_cycles is distinct from p_total_cycles then
    return jsonb_build_object('ok',false,'reason','idempotency_conflict');
  end if;
  update public.recurring_invoice_schedules set total_cycles=p_total_cycles,
    end_on=case when p_total_cycles is not null then null else p_end_on end,
    status=case when p_total_cycles is not null and cycles_completed>=p_total_cycles then 'completed' else status end,
    updated_at=now()
   where workspace_id=p_workspace_id and id=v_schedule_id and created_by=auth.uid();
  return v_result;
end $$;
revoke all on function public.main_workspace_create_recurring_invoice_schedule(text,uuid,text,integer,date,date,uuid,integer) from public,anon;
grant execute on function public.main_workspace_create_recurring_invoice_schedule(text,uuid,text,integer,date,date,uuid,integer) to authenticated;


CREATE OR REPLACE FUNCTION public.main_workspace_list_sales_documents(p_workspace_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_rows jsonb;v_challans jsonb;v_notes jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',so.id,'order_number',so.order_number,'client_name',so.client_name,'currency_code',so.currency_code,'status',so.status,'order_date',so.order_date,'expected_date',so.expected_date,'billing_address',so.billing_address,'shipping_address',so.shipping_address,'subtotal',so.subtotal,'tax_total',so.tax_total,'total',so.total,'created_at',so.created_at,'items',(select coalesce(jsonb_agg(jsonb_build_object(
  'id',si.id,'stock_id',si.stock_id,'description',si.description,'quantity',si.quantity,'unit_price',si.unit_price,'tax_rate',si.tax_rate,'line_subtotal',si.line_subtotal,'line_tax',si.line_tax,'line_total',si.line_total,
  'delivered_quantity',coalesce((select sum(dci.quantity) from public.delivery_challan_items dci join public.delivery_challans dc
    on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
    where dci.workspace_id=p_workspace_id and dc.workspace_id=p_workspace_id and dci.sales_order_item_id=si.id and dc.status in ('dispatched','received')),0),
  'reserved_quantity',coalesce((select sum(dci.quantity) from public.delivery_challan_items dci join public.delivery_challans dc
    on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
    where dci.workspace_id=p_workspace_id and dc.workspace_id=p_workspace_id and dci.sales_order_item_id=si.id and dc.status in ('draft','dispatched','received')),0)
 ) order by si.id),'[]'::jsonb) from public.sales_order_items si where si.workspace_id=p_workspace_id and si.sales_order_id=so.id)) order by so.created_at desc),'[]'::jsonb)
 into v_rows from public.sales_orders so where so.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',dc.id,'challan_number',dc.challan_number,'sales_order_id',dc.sales_order_id,'client_name',dc.client_name,'dispatch_date',dc.dispatch_date,'delivery_address',dc.delivery_address,'transporter_name',dc.transporter_name,'transporter_id',dc.transporter_id,'vehicle_number',dc.vehicle_number,'tracking_reference',dc.tracking_reference,'status',dc.status,'created_at',dc.created_at,'items',(select coalesce(jsonb_agg(jsonb_build_object('description',dci.description,'quantity',dci.quantity) order by dci.id),'[]'::jsonb) from public.delivery_challan_items dci where dci.workspace_id=p_workspace_id and dci.delivery_challan_id=dc.id)) order by dc.created_at desc),'[]'::jsonb)
 into v_challans from public.delivery_challans dc where dc.workspace_id=p_workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'note_number',n.note_number,'invoice_id',n.invoice_id,'invoice_number',i.number,'note_type',n.note_type,'reason',n.reason,'amount',n.amount,'currency_code',n.currency_code,'status',n.status,'created_at',n.created_at) order by n.created_at desc),'[]'::jsonb)
 into v_notes from public.credit_debit_notes n join public.invoices i on i.workspace_id=n.workspace_id and i.id=n.invoice_id where n.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'sales_orders',v_rows,'delivery_challans',v_challans,'credit_debit_notes',v_notes);
end; $function$

CREATE OR REPLACE FUNCTION public.main_workspace_list_recurring_invoice_schedules(p_workspace_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid(); v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'source_invoice_id',s.source_invoice_id,'invoice_number',i.number,'frequency',s.frequency,'interval_count',s.interval_count,'next_run_on',s.next_run_on,'end_on',s.end_on,'total_cycles',s.total_cycles,'cycles_completed',s.cycles_completed,'source_currency_code',s.source_currency_code,'created_at',s.created_at,'status',s.status,'last_generated_at',s.last_generated_at,'created_at',s.created_at) order by s.created_at desc),'[]'::jsonb)
 into v_rows from public.recurring_invoice_schedules s join public.invoices i on i.id=s.source_invoice_id where s.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'schedules',v_rows);
end; $function$

CREATE OR REPLACE FUNCTION public.main_workspace_generate_recurring_invoice_drafts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_schedule public.recurring_invoice_schedules%rowtype;
 v_source public.invoices%rowtype;
 v_new_id uuid;
 v_number text;
 v_due date;
 v_next date;
 v_snapshot jsonb;
 v_count integer:=0;
 v_country text;
 v_currency text;
 v_source_country text;
begin
 for v_schedule in
  select * from public.recurring_invoice_schedules
  where status='active' and next_run_on<=current_date
  order by next_run_on
  for update skip locked
 loop
  if v_schedule.end_on is not null and v_schedule.next_run_on>v_schedule.end_on then
   update public.recurring_invoice_schedules set status='completed',updated_at=now()
    where id=v_schedule.id;
   continue;
  end if;

  select country_code,currency_code into v_country,v_currency
   from public.workspace_settings where workspace_id=v_schedule.workspace_id;
  if v_country is distinct from v_schedule.source_country_code
    or v_currency is distinct from v_schedule.source_currency_code then
   update public.recurring_invoice_schedules set status='paused',updated_at=now()
    where id=v_schedule.id;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(v_schedule.workspace_id,null,'recurring_invoice.schedule_paused_country_changed',
    'recurring_invoice_schedule',v_schedule.id::text,
    jsonb_build_object('source_country_code',v_schedule.source_country_code,
     'current_country_code',v_country,'source_currency_code',v_schedule.source_currency_code,
     'current_currency_code',v_currency));
   continue;
  end if;

  if exists(select 1 from public.recurring_invoice_generations
    where schedule_id=v_schedule.id and occurrence_date=v_schedule.next_run_on) then
   v_next:=public.main_workspace_next_recurring_date(
    v_schedule.next_run_on,v_schedule.frequency,v_schedule.interval_count,
    v_schedule.anchor_day_of_month,v_schedule.anchor_month
   );
   update public.recurring_invoice_schedules
    set next_run_on=v_next,
     cycles_completed=(select count(*)::integer from public.recurring_invoice_generations where schedule_id=v_schedule.id),
     status=case when (total_cycles is not null and (select count(*) from public.recurring_invoice_generations where schedule_id=v_schedule.id)>=total_cycles) or (end_on is not null and v_next>end_on) then 'completed' else 'active' end,
     updated_at=now()
    where id=v_schedule.id;
   continue;
  end if;

  select * into v_source from public.invoices
   where workspace_id=v_schedule.workspace_id and id=v_schedule.source_invoice_id;
  if not found then
   update public.recurring_invoice_schedules set status='paused',updated_at=now()
    where id=v_schedule.id;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(v_schedule.workspace_id,null,'recurring_invoice.schedule_paused_source_invoice_unavailable',
    'recurring_invoice_schedule',v_schedule.id::text,
    jsonb_build_object('source_invoice_id',v_schedule.source_invoice_id,'reason','source_invoice_missing'));
   continue;
  end if;

  v_source_country:=coalesce(
   nullif(v_source.invoice_snapshot->>'workspaceCountryCode',''),
   nullif(v_source.invoice_snapshot->'globalTax'->>'countryCode','')
  );
  if v_source.currency is distinct from v_schedule.source_currency_code
    or v_source.is_draft or lower(v_source.status) in ('draft','cancelled','void')
    or (v_source_country is not null and upper(v_source_country) is distinct from v_schedule.source_country_code) then
   update public.recurring_invoice_schedules set status='paused',updated_at=now()
    where id=v_schedule.id;
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   values(v_schedule.workspace_id,null,'recurring_invoice.schedule_paused_source_invoice_unavailable',
    'recurring_invoice_schedule',v_schedule.id::text,
    jsonb_build_object('source_invoice_id',v_schedule.source_invoice_id,'source_status',v_source.status,
     'source_currency_code',v_source.currency,'expected_currency_code',v_schedule.source_currency_code,
     'source_country_code',v_source_country,'expected_country_code',v_schedule.source_country_code));
   continue;
  end if;

  v_due:=case when v_source.due_date is null then null
    else v_schedule.next_run_on+greatest(0,v_source.due_date-v_source.issue_date) end;
  v_new_id:=gen_random_uuid();
  v_number:=public.next_invoice_number(v_schedule.workspace_id);
  v_snapshot:=coalesce(v_source.invoice_snapshot,'{}'::jsonb)||jsonb_build_object(
   'issueDate',v_schedule.next_run_on,'dueDate',v_due,
   'recurringSourceInvoiceId',v_source.id,'draftGeneratedAt',now(),
   'workspaceCountryCode',v_schedule.source_country_code,
   'sourceCurrencyCode',v_schedule.source_currency_code
  );

  insert into public.invoices(
   id,workspace_id,created_by,number,client_name,client_email,business_name,
   issue_date,due_date,currency,tax_mode,tax_rate,discount_type,discount,notes,terms,
   status,is_draft,subtotal,tax_value,cgst,sgst,igst,total,stock_applied,client_id,invoice_snapshot
  ) values (
   v_new_id,v_schedule.workspace_id,v_schedule.created_by,v_number,
   v_source.client_name,v_source.client_email,v_source.business_name,
   v_schedule.next_run_on,v_due,v_source.currency,v_source.tax_mode,v_source.tax_rate,
   v_source.discount_type,v_source.discount,v_source.notes,v_source.terms,
   'Draft',true,v_source.subtotal,v_source.tax_value,v_source.cgst,v_source.sgst,
   v_source.igst,v_source.total,false,v_source.client_id,v_snapshot
  );

  insert into public.invoice_items(
   invoice_id,description,quantity,rate,gst_rate,hsn_sac_code,unit_code
  )
  select v_new_id,description,quantity,rate,gst_rate,hsn_sac_code,unit_code
   from public.invoice_items where invoice_id=v_source.id;

  insert into public.recurring_invoice_generations(
   workspace_id,schedule_id,occurrence_date,generated_invoice_id
  ) values(v_schedule.workspace_id,v_schedule.id,v_schedule.next_run_on,v_new_id);

  v_next:=public.main_workspace_next_recurring_date(
   v_schedule.next_run_on,v_schedule.frequency,v_schedule.interval_count,
   v_schedule.anchor_day_of_month,v_schedule.anchor_month
  );
  update public.recurring_invoice_schedules
   set next_run_on=v_next,last_generated_at=now(),cycles_completed=cycles_completed+1,
    status=case when (total_cycles is not null and cycles_completed+1>=total_cycles) or (end_on is not null and v_next>end_on) then 'completed' else 'active' end,
    updated_at=now()
   where id=v_schedule.id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(v_schedule.workspace_id,null,'recurring_invoice.draft_generated','invoice',v_new_id::text,
   jsonb_build_object('schedule_id',v_schedule.id,'source_invoice_id',v_source.id,
    'occurrence_date',v_schedule.next_run_on,'invoice_number',v_number));
  v_count:=v_count+1;
 end loop;
 return v_count;
end;
$function$

CREATE OR REPLACE FUNCTION public.main_workspace_set_sales_document_status(p_workspace_id text, p_document_type text, p_document_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_found uuid;v_amount numeric;v_invoice uuid;v_credited numeric;v_sales_order uuid;v_current_status text;v_note_type text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_document_type='sales_order' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','sales_order_manager_required');
 end if;
 if p_document_type='delivery_challan' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
  return jsonb_build_object('ok',false,'reason','challan_permission_required');
 end if;
 if p_document_type='credit_debit_note' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','credit_note_permission_required');
 end if;
 -- Lock the order before inspecting fulfilment or changing its state. Challan
 -- transitions take the same order-first lock to serialize dispatch vs cancel.
 if p_document_type='sales_order' and p_status in ('confirmed','cancelled','fulfilled') then
  select status into v_current_status from public.sales_orders where workspace_id=p_workspace_id and id=p_document_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','sales_order_not_found'); end if;
  if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
 end if;
 if p_document_type='sales_order' and p_status='fulfilled' and exists(
  select 1 from public.sales_order_items soi
  where soi.workspace_id=p_workspace_id and soi.sales_order_id=p_document_id
    and coalesce((select sum(dci.quantity) from public.delivery_challan_items dci
      join public.delivery_challans dc on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
      where dci.workspace_id=p_workspace_id and dci.sales_order_item_id=soi.id and dc.status in ('dispatched','received')),0)<soi.quantity
 ) then return jsonb_build_object('ok',false,'reason','fulfillment_incomplete'); end if;
 if p_document_type='sales_order' and p_status='cancelled' and exists(
  select 1 from public.delivery_challans dc where dc.workspace_id=p_workspace_id
   and dc.sales_order_id=p_document_id and dc.status in ('dispatched','received')
 ) then return jsonb_build_object('ok',false,'reason','shipped_order_cannot_be_cancelled'); end if;
 if p_document_type='sales_order' and p_status in ('confirmed','cancelled','fulfilled') then
  update public.sales_orders set status=p_status,updated_at=now() where workspace_id=p_workspace_id and id=p_document_id and ((p_status='confirmed' and status='draft') or (p_status='cancelled' and status in ('draft','confirmed','partially_fulfilled')) or (p_status='fulfilled' and status='partially_fulfilled')) returning id into v_found;
  if v_found is not null and p_status='cancelled' then
   with cancelled_challans as (
    update public.delivery_challans set status='cancelled',updated_at=now()
    where workspace_id=p_workspace_id and sales_order_id=p_document_id and status='draft'
    returning id
   )
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   select p_workspace_id,v_user,'delivery_challan.cancelled','delivery_challan',id::text,
    jsonb_build_object('reason','sales_order_cancelled') from cancelled_challans;
  end if;
 elsif p_document_type='delivery_challan' and p_status in ('dispatched','received','cancelled') then
  select sales_order_id,status into v_sales_order,v_current_status from public.delivery_challans
   where workspace_id=p_workspace_id and id=p_document_id;
  if v_sales_order is null then return jsonb_build_object('ok',false,'reason','delivery_challan_not_found'); end if;
  if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
  if p_status='dispatched' and not exists(
   select 1 from public.delivery_challans dc where dc.workspace_id=p_workspace_id and dc.id=p_document_id
    and nullif(btrim(dc.delivery_address),'') is not null
  ) then return jsonb_build_object('ok',false,'reason','delivery_address_required'); end if;
  if p_status='dispatched' then
   perform 1 from public.sales_orders where workspace_id=p_workspace_id and id=v_sales_order
    and status in ('confirmed','partially_fulfilled') for update;
  else
   perform 1 from public.sales_orders where workspace_id=p_workspace_id and id=v_sales_order
    and status in ('confirmed','partially_fulfilled','fulfilled') for update;
  end if;
  if not found then return jsonb_build_object('ok',false,'reason','sales_order_not_dispatchable'); end if;
  update public.delivery_challans set status=p_status,updated_at=now()
   where workspace_id=p_workspace_id and id=p_document_id
    and ((p_status='dispatched' and status='draft') or (p_status='received' and status='dispatched') or (p_status='cancelled' and status='draft'))
   returning id,sales_order_id into v_found,v_sales_order;
  if v_sales_order is not null then
   update public.sales_orders so set status=case
    when exists(select 1 from public.delivery_challans dc join public.delivery_challan_items dci
      on dci.workspace_id=dc.workspace_id and dci.delivery_challan_id=dc.id
      where dc.workspace_id=p_workspace_id and dc.sales_order_id=v_sales_order and dc.status in ('dispatched','received'))
     and not exists(select 1 from public.sales_order_items soi
      where soi.workspace_id=p_workspace_id and soi.sales_order_id=v_sales_order
       and coalesce((select sum(dci.quantity) from public.delivery_challan_items dci
        join public.delivery_challans dc on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
        where dci.workspace_id=p_workspace_id and dci.sales_order_item_id=soi.id and dc.status in ('dispatched','received')),0)<soi.quantity)
     then 'fulfilled'
    when exists(select 1 from public.delivery_challans dc join public.delivery_challan_items dci
      on dci.workspace_id=dc.workspace_id and dci.delivery_challan_id=dc.id
      where dc.workspace_id=p_workspace_id and dc.sales_order_id=v_sales_order and dc.status in ('dispatched','received'))
     then 'partially_fulfilled'
    else 'confirmed' end,updated_at=now()
   where so.workspace_id=p_workspace_id and so.id=v_sales_order and so.status in ('confirmed','partially_fulfilled','fulfilled');
  end if;
 elsif p_document_type='credit_debit_note' and p_status in ('issued','cancelled') then
  select invoice_id,amount,status,note_type into v_invoice,v_amount,v_current_status,v_note_type
   from public.credit_debit_notes where workspace_id=p_workspace_id and id=p_document_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','document_not_found_or_transition_invalid'); end if;
  if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
  if v_current_status<>'draft' then return jsonb_build_object('ok',false,'reason','document_not_found_or_transition_invalid'); end if;
  if v_note_type='credit' and p_status='issued' then
   select total into v_credited from public.invoices where workspace_id=p_workspace_id and id=v_invoice for update;
   if (select coalesce(sum(amount),0) from public.credit_debit_notes where workspace_id=p_workspace_id and invoice_id=v_invoice and note_type='credit' and status='issued')+v_amount>v_credited then return jsonb_build_object('ok',false,'reason','credit_exceeds_remaining_invoice_total'); end if;
  end if;
  update public.credit_debit_notes set status=p_status,updated_at=now() where workspace_id=p_workspace_id and id=p_document_id and status='draft' returning id into v_found;
 else return jsonb_build_object('ok',false,'reason','invalid_transition'); end if;
 if v_found is null then return jsonb_build_object('ok',false,'reason','document_not_found_or_transition_invalid'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(p_workspace_id,v_user,p_document_type||'.'||p_status,p_document_type,v_found::text,jsonb_build_object('status',p_status));
 return jsonb_build_object('ok',true);
end; $function$

commit;
