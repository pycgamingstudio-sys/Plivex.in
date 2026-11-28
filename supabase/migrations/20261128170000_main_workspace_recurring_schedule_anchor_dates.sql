-- Preserve recurring invoice anchors, country/tax snapshots and idempotent schedule state.
begin;

-- Recurring generation creates review-only drafts; the invoice status check must permit Draft.
alter table public.invoices drop constraint if exists invoices_status_check;
alter table public.invoices add constraint invoices_status_check
 check(status in ('Draft','Pending','Paid','Cancelled'));

alter table public.recurring_invoice_schedules
 add column if not exists anchor_day_of_month smallint,
 add column if not exists anchor_month smallint;
update public.recurring_invoice_schedules
 set anchor_day_of_month=extract(day from next_run_on)::smallint
 where anchor_day_of_month is null;
update public.recurring_invoice_schedules
 set anchor_month=extract(month from next_run_on)::smallint
 where anchor_month is null;
alter table public.recurring_invoice_schedules
 alter column anchor_day_of_month set not null,
 alter column anchor_month set not null;
alter table public.recurring_invoice_schedules
 add constraint recurring_invoice_anchor_day_check check(anchor_day_of_month between 1 and 31),
 add constraint recurring_invoice_anchor_month_check check(anchor_month between 1 and 12);

create or replace function public.set_recurring_invoice_anchor_dates()
returns trigger
language plpgsql
set search_path=pg_catalog,public
as $function$
begin
 new.anchor_day_of_month:=extract(day from new.next_run_on)::smallint;
 new.anchor_month:=extract(month from new.next_run_on)::smallint;
 return new;
end;
$function$;
revoke all on function public.set_recurring_invoice_anchor_dates() from public,anon,authenticated;
drop trigger if exists recurring_invoice_anchor_dates_before_insert on public.recurring_invoice_schedules;
create trigger recurring_invoice_anchor_dates_before_insert
 before insert on public.recurring_invoice_schedules
 for each row execute function public.set_recurring_invoice_anchor_dates();

create or replace function public.main_workspace_next_recurring_date(
 p_current date,p_frequency text,p_interval_count integer,p_anchor_day integer,p_anchor_month integer
) returns date
language plpgsql immutable
set search_path=pg_catalog,public
as $function$
declare v_target date;v_year integer;v_month integer;v_last_day integer;
begin
 if p_current is null or p_interval_count is null or p_interval_count not between 1 and 12
  or p_anchor_day is null or p_anchor_day not between 1 and 31
  or p_anchor_month is null or p_anchor_month not between 1 and 12 then
  raise exception 'invalid_recurring_schedule_date';
 end if;
 if p_frequency='daily' then return p_current+p_interval_count; end if;
 if p_frequency='weekly' then return p_current+(7*p_interval_count); end if;
 if p_frequency='monthly' then
  v_target:=(date_trunc('month',p_current)+make_interval(months=>p_interval_count))::date;
  v_year:=extract(year from v_target)::integer;
  v_month:=extract(month from v_target)::integer;
 elsif p_frequency='yearly' then
  v_year:=extract(year from p_current)::integer+p_interval_count;
  v_month:=p_anchor_month;
 else
  raise exception 'invalid_recurring_frequency';
 end if;
 v_last_day:=extract(day from (make_date(v_year,v_month,1)+interval '1 month - 1 day'))::integer;
 return make_date(v_year,v_month,least(p_anchor_day,v_last_day));
end;
$function$;

create or replace function public.main_workspace_generate_recurring_invoice_drafts()
returns integer
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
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
     status=case when end_on is not null and v_next>end_on then 'completed' else 'active' end,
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
   set next_run_on=v_next,last_generated_at=now(),
    status=case when end_on is not null and v_next>end_on then 'completed' else 'active' end,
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
$function$;

-- Idempotent schedule creation: ambiguous client retries must not create duplicate schedules.
alter table public.recurring_invoice_schedules
 add column if not exists creation_idempotency_key uuid,
 add column if not exists creation_fingerprint text;
alter table public.recurring_invoice_schedules
 add constraint recurring_invoice_creation_fingerprint_check
 check(creation_fingerprint is null or creation_fingerprint ~ '^[0-9a-f]{64}$');
create unique index if not exists recurring_invoice_schedule_idempotency_idx
 on public.recurring_invoice_schedules(workspace_id,creation_idempotency_key)
 where creation_idempotency_key is not null;

drop function if exists public.main_workspace_create_recurring_invoice_schedule(text,uuid,text,integer,date,date);
create function public.main_workspace_create_recurring_invoice_schedule(
 p_workspace_id text,p_source_invoice_id uuid,p_frequency text,p_interval_count integer,
 p_next_run_on date,p_end_on date,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();
 v_invoice public.invoices%rowtype;
 v_schedule public.recurring_invoice_schedules%rowtype;
 v_country text;
 v_currency text;
 v_invoice_country text;
 v_fingerprint text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_idempotency_key is null or p_frequency is null or p_interval_count is null
  or p_frequency not in ('daily','weekly','monthly','yearly')
  or p_interval_count not between 1 and 12 or p_next_run_on is null
  or p_next_run_on<current_date or (p_end_on is not null and p_end_on<p_next_run_on) then
  return jsonb_build_object('ok',false,'reason','invalid_schedule');
 end if;

 v_fingerprint:=encode(pg_catalog.sha256(convert_to(jsonb_build_object(
  'source_invoice_id',p_source_invoice_id,'frequency',p_frequency,
  'interval_count',p_interval_count,'next_run_on',p_next_run_on,'end_on',p_end_on
 )::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(
  p_workspace_id||':recurring:'||p_idempotency_key::text,0
 ));
 select * into v_schedule from public.recurring_invoice_schedules
  where workspace_id=p_workspace_id and creation_idempotency_key=p_idempotency_key
  for update;
 if found then
  if v_schedule.creation_fingerprint is distinct from v_fingerprint then
   return jsonb_build_object('ok',false,'reason','idempotency_conflict');
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'schedule_id',v_schedule.id);
 end if;

 select country_code,currency_code into v_country,v_currency
  from public.workspace_settings where workspace_id=p_workspace_id;
 if v_country is null or v_currency !~ '^[A-Z]{3}$' then
  return jsonb_build_object('ok',false,'reason','workspace_country_currency_not_ready');
 end if;

 select * into v_invoice from public.invoices
  where workspace_id=p_workspace_id and id=p_source_invoice_id
  for share;
 if not found or v_invoice.is_draft or lower(v_invoice.status) in ('draft','cancelled','void') then
  return jsonb_build_object('ok',false,'reason','source_invoice_not_issued');
 end if;
 if v_invoice.currency is distinct from v_currency then
  return jsonb_build_object('ok',false,'reason','source_invoice_currency_mismatch');
 end if;
 v_invoice_country:=coalesce(
  nullif(v_invoice.invoice_snapshot->>'workspaceCountryCode',''),
  nullif(v_invoice.invoice_snapshot->'globalTax'->>'countryCode','')
 );
 if v_invoice_country is not null and upper(v_invoice_country) is distinct from v_country then
  return jsonb_build_object('ok',false,'reason','source_invoice_country_mismatch');
 end if;

 insert into public.recurring_invoice_schedules(
  workspace_id,source_invoice_id,frequency,interval_count,next_run_on,end_on,created_by,
  source_country_code,source_currency_code,creation_idempotency_key,creation_fingerprint
 ) values (
  p_workspace_id,p_source_invoice_id,p_frequency,p_interval_count,p_next_run_on,p_end_on,v_user,
  v_country,v_currency,p_idempotency_key,v_fingerprint
 ) returning * into v_schedule;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'recurring_invoice.schedule_created','recurring_invoice_schedule',v_schedule.id::text,
  jsonb_build_object('source_invoice_id',p_source_invoice_id,'frequency',p_frequency,
   'interval_count',p_interval_count,'country_code',v_country,'currency_code',v_currency));
 return jsonb_build_object('ok',true,'schedule_id',v_schedule.id);
end;
$function$;
revoke all on function public.main_workspace_create_recurring_invoice_schedule(text,uuid,text,integer,date,date,uuid) from public,anon;
grant execute on function public.main_workspace_create_recurring_invoice_schedule(text,uuid,text,integer,date,date,uuid) to authenticated;

-- Terminal recurring schedules cannot be revived; retries of the same transition are harmless.
create or replace function public.main_workspace_recurring_schedule_set_status(
 p_workspace_id text,p_schedule_id uuid,p_status text
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_current_status text;v_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_status is null or p_status not in ('active','paused','cancelled') then
  return jsonb_build_object('ok',false,'reason','invalid_status');
 end if;
 select status into v_current_status from public.recurring_invoice_schedules
  where workspace_id=p_workspace_id and id=p_schedule_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','schedule_not_found'); end if;
 if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
 if v_current_status in ('completed','cancelled') then
  return jsonb_build_object('ok',false,'reason','schedule_terminal');
 end if;
 if not ((v_current_status='active' and p_status in ('paused','cancelled'))
      or (v_current_status='paused' and p_status in ('active','cancelled'))) then
  return jsonb_build_object('ok',false,'reason','invalid_status_transition');
 end if;
 update public.recurring_invoice_schedules set status=p_status,updated_at=now()
  where workspace_id=p_workspace_id and id=p_schedule_id returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'recurring_invoice.schedule_'||p_status,'recurring_invoice_schedule',v_id::text,
  jsonb_build_object('previous_status',v_current_status,'status',p_status));
 return jsonb_build_object('ok',true);
end;
$function$;
revoke all on function public.main_workspace_recurring_schedule_set_status(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_recurring_schedule_set_status(text,uuid,text) to authenticated;

revoke all on function public.main_workspace_next_recurring_date(date,text,integer,integer,integer) from public,anon,authenticated;
revoke all on function public.main_workspace_generate_recurring_invoice_drafts() from public,anon,authenticated;
grant execute on function public.main_workspace_generate_recurring_invoice_drafts() to service_role;

commit;
