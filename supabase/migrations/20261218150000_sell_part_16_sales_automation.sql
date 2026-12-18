-- Part 16: extend the existing workspace automation engine with sales lifecycle events.
-- Existing retries, dead-letter handling, schedules and escalation workers are reused.
-- The existing process_main_workspace_automation_events worker consumes these outbox events.
begin;

alter table public.workspace_event_outbox drop constraint if exists workspace_event_outbox_event_type_check;
alter table public.workspace_event_outbox add constraint workspace_event_outbox_event_type_check check (
 event_type = any(array[
  'invoice.created','invoice.status_changed','lead.created','lead.stage_changed','expense.created',
  'stock.low_stock','integration.webhook_received','automation.schedule_due',
  'business.task_created','business.ticket_created','business.contract_signed','business.deal_updated',
  'business.campaign_queued','business.payroll_finalized','business.import_applied',
  'sales.order_created','sales.order_confirmed','sales.order_status_changed','sales.price_approval_required',
  'sales.fulfilment_created','sales.fulfilment_status_changed','sales.fulfilment_tracking_changed',
  'sales.delivery_failed','sales.return_to_sender','sales.return_recorded',
  'sales.quote_created','sales.quote_status_changed'
 ]::text[])
);
alter table public.workspace_event_outbox drop constraint if exists workspace_event_outbox_entity_type_check;
alter table public.workspace_event_outbox add constraint workspace_event_outbox_entity_type_check check (
 entity_type = any(array[
  'invoice','lead','expense','stock_item','integration_webhook','automation_schedule','business_activity',
  'sales_order','sales_fulfilment','sales_return','quotation'
 ]::text[])
);
alter table public.workspace_automation_rules drop constraint if exists workspace_automation_rules_event_type_check;
alter table public.workspace_automation_rules add constraint workspace_automation_rules_event_type_check check (
 event_type = any(array[
  'invoice.created','invoice.status_changed','lead.created','lead.stage_changed','expense.created',
  'stock.low_stock','integration.webhook_received','automation.schedule_due',
  'business.task_created','business.ticket_created','business.contract_signed','business.deal_updated',
  'business.campaign_queued','business.payroll_finalized','business.import_applied',
  'sales.order_created','sales.order_confirmed','sales.order_status_changed','sales.price_approval_required',
  'sales.fulfilment_created','sales.fulfilment_status_changed','sales.fulfilment_tracking_changed',
  'sales.delivery_failed','sales.return_to_sender','sales.return_recorded',
  'sales.quote_created','sales.quote_status_changed'
 ]::text[])
);
create index if not exists workspace_automation_rules_workspace_event_idx
 on public.workspace_automation_rules(workspace_id,event_type,is_active,created_at);

create or replace function public.publish_main_workspace_sales_automation_event()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_new jsonb:=to_jsonb(new);v_old jsonb;v_workspace_id text;v_entity_id text;
 v_event_type text;v_entity_type text;v_payload jsonb;
begin
 if tg_op='UPDATE' then v_old:=to_jsonb(old); end if;
 v_workspace_id:=v_new->>'workspace_id';
 v_entity_id:=v_new->>'id';
 if v_workspace_id is null or v_entity_id is null then return new; end if;

 if tg_table_name='sales_orders' then
   v_entity_type:='sales_order';
   if tg_op='INSERT' then v_event_type:='sales.order_created';
   elsif v_old->>'status' is distinct from v_new->>'status' then
     v_event_type:=case when v_new->>'status'='confirmed' then 'sales.order_confirmed' else 'sales.order_status_changed' end;
   end if;
 elsif tg_table_name='sales_fulfilments' then
   v_entity_type:='sales_fulfilment';
   if tg_op='INSERT' then v_event_type:='sales.fulfilment_created';
   elsif v_old->>'delivery_state' is distinct from v_new->>'delivery_state' then
     v_event_type:=case v_new->>'delivery_state'
       when 'delivery_failed' then 'sales.delivery_failed'
       when 'return_to_sender' then 'sales.return_to_sender'
       else 'sales.fulfilment_tracking_changed' end;
   elsif v_old->>'status' is distinct from v_new->>'status' then
     v_event_type:='sales.fulfilment_status_changed';
   end if;
 elsif tg_table_name='sales_fulfilment_returns' then
   v_entity_type:='sales_return';v_event_type:='sales.return_recorded';
 elsif tg_table_name='quotations' then
   v_entity_type:='quotation';
   if tg_op='INSERT' then v_event_type:='sales.quote_created';
   elsif v_old->>'status' is distinct from v_new->>'status' then v_event_type:='sales.quote_status_changed';
   end if;
 end if;
 if v_event_type is null then return new; end if;

 v_payload:=jsonb_build_object(
   'status',v_new->>'status','stage',v_new->>'delivery_state','delivery_state',v_new->>'delivery_state',
   'client_name',v_new->>'client_name','total',v_new->>'total',
   'currency_code',v_new->>'currency_code','sales_order_id',case when v_entity_type='sales_order' then v_entity_id end,
   'fulfilment_id',case when v_entity_type='sales_fulfilment' then v_entity_id end,
   'credit_note_id',v_new->>'credit_note_id'
 );
 insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload,occurred_at)
 values(v_workspace_id,v_event_type,v_entity_type,v_entity_id,
   'sales-auto:'||tg_table_name||':'||v_entity_id||':'||v_event_type||':'||gen_random_uuid()::text,
   v_payload,coalesce(nullif(v_new->>'updated_at','')::timestamptz,
     nullif(v_new->>'created_at','')::timestamptz,clock_timestamp()));
 return new;
end;
$function$;

drop trigger if exists sales_orders_automation_outbox on public.sales_orders;
create trigger sales_orders_automation_outbox after insert or update of status on public.sales_orders
for each row execute function public.publish_main_workspace_sales_automation_event();
drop trigger if exists sales_fulfilments_automation_outbox on public.sales_fulfilments;
create trigger sales_fulfilments_automation_outbox after insert or update of status,delivery_state on public.sales_fulfilments
for each row execute function public.publish_main_workspace_sales_automation_event();
drop trigger if exists sales_fulfilment_returns_automation_outbox on public.sales_fulfilment_returns;
create trigger sales_fulfilment_returns_automation_outbox after insert on public.sales_fulfilment_returns
for each row execute function public.publish_main_workspace_sales_automation_event();
drop trigger if exists quotations_automation_outbox on public.quotations;
create trigger quotations_automation_outbox after insert or update of status on public.quotations
for each row execute function public.publish_main_workspace_sales_automation_event();

create or replace function public.main_workspace_create_sales_automation_rule(
 p_workspace_id text,p_name text,p_event_type text,p_status_equals text,p_stage_equals text,
 p_task_title text,p_task_description text,p_due_in_hours integer,p_timezone text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_id uuid;v_conditions jsonb:='{}'::jsonb;v_config jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if length(btrim(coalesce(p_name,''))) not between 2 and 100
   or p_event_type is null or p_event_type not in (
    'sales.order_created','sales.order_confirmed','sales.order_status_changed','sales.price_approval_required',
    'sales.fulfilment_created','sales.fulfilment_status_changed','sales.fulfilment_tracking_changed',
    'sales.delivery_failed','sales.return_to_sender','sales.return_recorded',
    'sales.quote_created','sales.quote_status_changed','invoice.status_changed','stock.low_stock'
   )
   or length(btrim(coalesce(p_task_title,''))) not between 2 and 160
   or length(coalesce(p_task_description,''))>2000
   or (p_due_in_hours is not null and p_due_in_hours not between 0 and 720)
   or not exists(select 1 from pg_timezone_names where name=p_timezone) then
   return jsonb_build_object('ok',false,'reason','invalid_sales_automation_rule');
 end if;
 if nullif(btrim(coalesce(p_status_equals,'')),'') is not null then
   v_conditions:=v_conditions||jsonb_build_object('status_equals',btrim(p_status_equals));
 end if;
 if nullif(btrim(coalesce(p_stage_equals,'')),'') is not null then
   v_conditions:=v_conditions||jsonb_build_object('stage_equals',btrim(p_stage_equals));
 end if;
 v_config:=jsonb_build_object('title',btrim(p_task_title),'description',coalesce(p_task_description,''));
 if p_due_in_hours is not null then v_config:=v_config||jsonb_build_object('due_in_hours',p_due_in_hours); end if;
 insert into public.workspace_automation_rules(workspace_id,name,event_type,conditions,action_type,action_config,
   timezone,is_active,created_by,trigger_type)
 values(p_workspace_id,btrim(p_name),p_event_type,v_conditions,'create_task',v_config,p_timezone,true,v_user,'event')
 returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales_automation.rule_created','workspace_automation_rule',v_id::text,
   jsonb_build_object('event_type',p_event_type,'due_in_hours',p_due_in_hours));
 return jsonb_build_object('ok',true,'rule_id',v_id);
end;
$function$;

create or replace function public.main_workspace_list_sales_automation_rules(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.id,'name',r.name,'event_type',r.event_type,'conditions',r.conditions,
   'action_config',r.action_config,'is_active',r.is_active,'created_at',r.created_at,
   'runs',(select count(*) from public.workspace_automation_runs run where run.workspace_id=r.workspace_id and run.rule_id=r.id),
   'failed_runs',(select count(*) from public.workspace_automation_runs run where run.workspace_id=r.workspace_id and run.rule_id=r.id and run.status='failed')
 ) order by r.created_at desc),'[]'::jsonb) into v_rows
 from public.workspace_automation_rules r
 where r.workspace_id=p_workspace_id and r.trigger_type='event'
   and r.event_type like 'sales.%' or (r.workspace_id=p_workspace_id and r.trigger_type='event' and r.event_type in ('invoice.status_changed','stock.low_stock'));
 return jsonb_build_object('ok',true,'rules',v_rows);
end;
$function$;

create or replace function public.main_workspace_set_sales_automation_rule_active(
 p_workspace_id text,p_rule_id uuid,p_is_active boolean
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_is_active is null then return jsonb_build_object('ok',false,'reason','invalid_rule_status'); end if;
 update public.workspace_automation_rules set is_active=p_is_active,updated_at=now()
 where workspace_id=p_workspace_id and id=p_rule_id and trigger_type='event'
   and (event_type like 'sales.%' or event_type in ('invoice.status_changed','stock.low_stock'));
 if not found then return jsonb_build_object('ok',false,'reason','automation_rule_not_found'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'sales_automation.rule_status_changed','workspace_automation_rule',p_rule_id::text,
   jsonb_build_object('is_active',p_is_active));
 return jsonb_build_object('ok',true);
end;
$function$;

revoke all on function public.main_workspace_create_sales_automation_rule(text,text,text,text,text,text,text,integer,text) from public,anon;
revoke all on function public.main_workspace_list_sales_automation_rules(text) from public,anon;
revoke all on function public.main_workspace_set_sales_automation_rule_active(text,uuid,boolean) from public,anon;
grant execute on function public.main_workspace_create_sales_automation_rule(text,text,text,text,text,text,text,integer,text) to authenticated;
grant execute on function public.main_workspace_list_sales_automation_rules(text) to authenticated;
grant execute on function public.main_workspace_set_sales_automation_rule_active(text,uuid,boolean) to authenticated;

commit;
