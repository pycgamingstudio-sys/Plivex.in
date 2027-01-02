set local lock_timeout='3s';
alter table public.workspace_webhook_subscriptions
 drop constraint workspace_webhook_subscriptions_event_types_check,
 drop constraint workspace_webhook_subscriptions_secret_name_check,
 add constraint workspace_webhook_subscriptions_event_types_check check (
 (cardinality(event_types) between 1 and 8 and event_types <@ array['orders/create','orders/updated','products/create','products/update','inventory_levels/update','invoice.created','invoice.status_changed','lead.created','lead.stage_changed','expense.created','stock.low_stock','carrier.tracking_updated']::text[])
 or (provider_key='custom' and event_types=array['einvoice.provider_result']::text[])),
 add constraint workspace_webhook_subscriptions_secret_name_check check (
 case when event_types=array['einvoice.provider_result']::text[] then secret_name ~ '^plivex_einvoice_webhook_[a-f0-9-]{36}$'
 else secret_name is null or secret_name ~ '^plivex_webhook_[a-f0-9-]{36}$' end);
CREATE OR REPLACE FUNCTION public.main_workspace_create_webhook_subscription(p_workspace_id text, p_user_id uuid, p_provider_key text, p_label text, p_event_types text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'vault'
AS $function$
declare v_secret text;v_secret_name text;v_subscription_id uuid;
begin
 if p_user_id is distinct from auth.uid() or not exists(
  select 1 from public.workspace_members where workspace_id=p_workspace_id
   and user_id=p_user_id and status='active' and role in ('admin','manager')
 ) then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 if not public.plan_feature_allowed(p_workspace_id,'webhooks') then
  return jsonb_build_object('ok',false,'error','PLAN_FEATURE_LOCKED');
 end if;
 if p_provider_key not in ('shopify','custom') or p_label is null
  or length(btrim(p_label)) not between 2 and 100 or p_event_types is null
  or cardinality(p_event_types) not between 1 and 8
  or cardinality(p_event_types)<>(select count(distinct x) from unnest(p_event_types) x) then
  return jsonb_build_object('ok',false,'error','INVALID_WEBHOOK_SUBSCRIPTION');
 end if;
 if p_provider_key='shopify' and not (p_event_types <@ array[
  'orders/create','orders/updated','products/create','products/update','inventory_levels/update'
 ]::text[]) then return jsonb_build_object('ok',false,'error','INVALID_SHOPIFY_TOPICS'); end if;
 if p_provider_key='custom' and not (p_event_types <@ array[
  'invoice.created','invoice.status_changed','lead.created','lead.stage_changed','expense.created',
  'stock.low_stock','carrier.tracking_updated'
 ]::text[]) then return jsonb_build_object('ok',false,'error','INVALID_CUSTOM_EVENT_TYPES'); end if;
 if p_provider_key='custom' then
  v_secret:=encode(extensions.gen_random_bytes(32),'hex');
  v_secret_name:='plivex_webhook_'||gen_random_uuid()::text;
  perform vault.create_secret(v_secret,v_secret_name,'Private signing secret for Plivex workspace webhook subscription');
 end if;
 insert into public.workspace_webhook_subscriptions(workspace_id,provider_key,label,secret_name,event_types,created_by)
 values(p_workspace_id,p_provider_key,btrim(p_label),v_secret_name,p_event_types,p_user_id)
 returning id into v_subscription_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,outcome,metadata)
 values(p_workspace_id,p_user_id,'webhook.subscription_created','webhook_subscription',
  v_subscription_id::text,gen_random_uuid(),'success',
  jsonb_build_object('provider_key',p_provider_key,'event_count',cardinality(p_event_types)));
 return jsonb_build_object('ok',true,'subscription_id',v_subscription_id,'provider_key',p_provider_key,
  'event_types',p_event_types,'secret',v_secret);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.main_workspace_create_einvoice_webhook_subscription(p_workspace_id text, p_user_id uuid, p_label text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'vault'
AS $function$
declare v_secret text;v_secret_name text;v_subscription_id uuid;
begin
 if p_user_id is distinct from auth.uid() or not exists(
  select 1 from public.workspace_members where workspace_id=p_workspace_id
   and user_id=p_user_id and status='active' and role in ('admin','manager')
 ) then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 if p_label is null or length(btrim(p_label)) not between 2 and 100 then
  return jsonb_build_object('ok',false,'error','INVALID_WEBHOOK_SUBSCRIPTION');
 end if;
 v_secret:=encode(extensions.gen_random_bytes(32),'hex');
 v_secret_name:='plivex_einvoice_webhook_'||gen_random_uuid()::text;
 perform vault.create_secret(v_secret,v_secret_name,'Private signing secret for Plivex e-invoice provider callback');
 insert into public.workspace_webhook_subscriptions(workspace_id,provider_key,label,secret_name,event_types,created_by)
 values(p_workspace_id,'custom',btrim(p_label),v_secret_name,array['einvoice.provider_result']::text[],p_user_id)
 returning id into v_subscription_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,outcome,metadata)
 values(p_workspace_id,p_user_id,'webhook.subscription_created','webhook_subscription',
  v_subscription_id::text,gen_random_uuid(),'success',jsonb_build_object('provider_key','custom','event_types',array['einvoice.provider_result']));
 return jsonb_build_object('ok',true,'subscription_id',v_subscription_id,'provider_key','custom',
  'event_types',array['einvoice.provider_result'],'secret',v_secret);
end;
$function$
;

create table public.workspace_reminder_preferences (
 workspace_id text primary key references public.workspace_settings(workspace_id) on delete cascade,
 schedule text not null check (schedule in ('all','due_date','3_days_overdue','7_days_overdue','both'))
);
alter table public.workspace_reminder_preferences enable row level security;
revoke all on public.workspace_reminder_preferences from public, anon, authenticated;

create or replace function public.workspace_reminder_schedule(p_schedule text default null) returns text
language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare w text;
begin
 select workspace_id into w from public.profiles where id=auth.uid();
 if w is null or not public.has_ws_role(w,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  raise insufficient_privilege;
 end if;
 if p_schedule is not null then
  if not public.has_ws_role(w,array['admin'::app_role,'manager'::app_role]) then raise insufficient_privilege; end if;
  insert into public.workspace_reminder_preferences(workspace_id,schedule) values(w,p_schedule)
   on conflict(workspace_id) do update set schedule=excluded.schedule;
 end if;
 return coalesce((select schedule from public.workspace_reminder_preferences where workspace_id=w),'all');
end $fn$;
revoke all on function public.workspace_reminder_schedule(text) from public,anon;
grant execute on function public.workspace_reminder_schedule(text) to authenticated;

create or replace function public.apply_workspace_reminder_schedule() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare pref text;
begin
 select schedule into pref from public.workspace_reminder_preferences where workspace_id=new.workspace_id;
 if pref is null or pref='all' then return new;end if;
 if not ((pref in ('due_date','both') and new.stage='due_date')
   or (pref in ('3_days_overdue','both') and new.stage='overdue_3')
   or (pref='7_days_overdue' and new.stage='overdue_7')) then
  new.status:='cancelled';
 end if;
 return new;
end $fn$;
revoke all on function public.apply_workspace_reminder_schedule() from public,anon,authenticated;
create trigger apply_workspace_reminder_schedule before insert on public.invoice_reminder_events
 for each row when (new.status='scheduled') execute function public.apply_workspace_reminder_schedule();
CREATE OR REPLACE FUNCTION public.reschedule_invoice_reminders_on_due_date_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  next_version integer;
  recipient text;
  today_date date := (now() at time zone 'utc')::date;
begin
  if old.due_date is not distinct from new.due_date then
    return new;
  end if;

  if not coalesce(new.reminder_enabled, false)
     or lower(coalesce(new.status, '')) in ('paid', 'cancelled')
     or coalesce(new.is_draft, false)
     or new.due_date is null then
    update public.invoice_reminder_events
       set status = 'cancelled', updated_at = now()
     where invoice_id = new.id
       and workspace_id = new.workspace_id
       and status in ('scheduled', 'on_hold', 'failed');
    if new.due_date is null and coalesce(new.reminder_enabled, false) then
      update public.invoices
         set reminder_enabled = false,
             reminder_schedule_version = coalesce(reminder_schedule_version, 1) + 1,
             updated_at = now()
       where id = new.id;
    end if;
    return new;
  end if;

  select coalesce(
    (select recipient_email
       from public.invoice_reminder_events
      where invoice_id = new.id
        and workspace_id = new.workspace_id
      order by created_at desc
      limit 1),
    new.client_email
  ) into recipient;

  if coalesce(trim(recipient), '') = '' then
    update public.invoice_reminder_events
       set status = 'cancelled', updated_at = now()
     where invoice_id = new.id
       and workspace_id = new.workspace_id
       and status in ('scheduled', 'on_hold', 'failed');
    return new;
  end if;

  next_version := coalesce(new.reminder_schedule_version, 1) + 1;

  update public.invoices
     set reminder_schedule_version = next_version,
         reminder_hold = false,
         updated_at = now()
   where id = new.id;

  update public.invoice_reminder_events
     set status = 'cancelled', updated_at = now()
   where invoice_id = new.id
     and workspace_id = new.workspace_id
     and status in ('scheduled', 'on_hold', 'failed');

  insert into public.invoice_reminder_events
    (workspace_id, invoice_id, schedule_version, stage, scheduled_for, status, recipient_email)
  values
    (new.workspace_id, new.id, next_version, 'before_due_2', new.due_date - 2,
      case when new.due_date - 2 < today_date then 'cancelled' else 'scheduled' end, lower(trim(recipient))),
    (new.workspace_id, new.id, next_version, 'due_date', new.due_date,
      case when new.due_date < today_date then 'cancelled' else 'scheduled' end, lower(trim(recipient))),
    (new.workspace_id, new.id, next_version, 'overdue_3', new.due_date + 3,
      case when new.due_date + 3 < today_date then 'cancelled' else 'scheduled' end, lower(trim(recipient))),
    (new.workspace_id, new.id, next_version, 'overdue_7', new.due_date + 7,
      case when new.due_date + 7 < today_date then 'cancelled' else 'scheduled' end, lower(trim(recipient))),
    (new.workspace_id, new.id, next_version, 'overdue_15', new.due_date + 15,
      case when new.due_date + 15 < today_date then 'cancelled' else 'scheduled' end, lower(trim(recipient)));

  if new.due_date + 15 < today_date and not exists (
    select 1 from public.workspace_reminder_preferences where workspace_id=new.workspace_id and schedule<>'all'
  ) then
    update public.invoice_reminder_events
       set scheduled_for = today_date, status = 'scheduled', updated_at = now()
     where invoice_id = new.id
       and workspace_id = new.workspace_id
       and schedule_version = next_version
       and stage = 'overdue_15';
  end if;

  return new;
end;
$function$
;
