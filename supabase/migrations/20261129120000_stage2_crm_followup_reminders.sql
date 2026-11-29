-- Stage 2: internal CRM follow-up reminders with opt-out, versioning and single-claim delivery.
begin;

alter table public.lead_activities
  add column if not exists reminder_opt_out boolean not null default false,
  add column if not exists reminder_schedule_version integer not null default 1
    check(reminder_schedule_version>0);

create table if not exists public.crm_followup_reminder_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 activity_id uuid not null references public.lead_activities(id) on delete cascade,
 schedule_version integer not null check(schedule_version>0),
 recipient_user_id uuid not null references auth.users(id) on delete cascade,
 scheduled_for timestamptz not null,
 status text not null default 'scheduled' check(status in ('scheduled','sending','sent','cancelled','failed')),
 attempt_count integer not null default 0 check(attempt_count between 0 and 1),
 failure_reason text,
 sent_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(activity_id,schedule_version)
);
create index if not exists crm_followup_reminder_due_idx
 on public.crm_followup_reminder_events(status,scheduled_for) where status='scheduled';
create index if not exists crm_followup_reminder_workspace_idx
 on public.crm_followup_reminder_events(workspace_id,created_at desc);

alter table public.crm_followup_reminder_events enable row level security;
drop policy if exists crm_followup_reminder_events_read on public.crm_followup_reminder_events;
create policy crm_followup_reminder_events_read on public.crm_followup_reminder_events
 for select to authenticated
 using(public.has_ws_role(workspace_id,array['admin'::app_role,'manager'::app_role,'employee'::app_role]));
revoke insert,update,delete on public.crm_followup_reminder_events from anon,authenticated;
grant select on public.crm_followup_reminder_events to authenticated;
grant all on public.crm_followup_reminder_events to service_role;

create or replace function public.main_workspace_bump_crm_followup_reminder_version()
returns trigger language plpgsql set search_path=pg_catalog,public as $function$
begin
 if tg_op='UPDATE' and (
   new.due_at is distinct from old.due_at or
   new.completed_at is distinct from old.completed_at or
   new.reminder_opt_out is distinct from old.reminder_opt_out or
   new.lead_id is distinct from old.lead_id
 ) then
   new.reminder_schedule_version:=old.reminder_schedule_version+1;
 end if;
 return new;
end;$function$;

create or replace function public.main_workspace_sync_crm_followup_reminder()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_recipient uuid;
begin
 if tg_op='UPDATE' then
  update public.crm_followup_reminder_events set status='cancelled',updated_at=now()
   where activity_id=new.id and status in ('scheduled','sending');
 end if;
 if new.due_at is null or new.completed_at is not null or new.reminder_opt_out then
  return new;
 end if;
 select coalesce(l.owner_id,new.created_by) into v_recipient
  from public.leads l where l.workspace_id=new.workspace_id and l.id=new.lead_id;
 if v_recipient is null or not exists(
  select 1 from public.profiles p where p.id=v_recipient and p.workspace_id=new.workspace_id and p.email is not null
 ) then
  v_recipient:=new.created_by;
 end if;
 if exists(select 1 from public.profiles p where p.id=v_recipient and p.workspace_id=new.workspace_id and p.email is not null) then
  insert into public.crm_followup_reminder_events(
   workspace_id,activity_id,schedule_version,recipient_user_id,scheduled_for
  ) values(new.workspace_id,new.id,new.reminder_schedule_version,v_recipient,new.due_at)
  on conflict(activity_id,schedule_version) do nothing;
 end if;
 return new;
end;$function$;

drop trigger if exists crm_followup_reminder_version on public.lead_activities;
create trigger crm_followup_reminder_version before update on public.lead_activities
 for each row execute function public.main_workspace_bump_crm_followup_reminder_version();
drop trigger if exists crm_followup_reminder_sync on public.lead_activities;
create trigger crm_followup_reminder_sync after insert or update on public.lead_activities
 for each row execute function public.main_workspace_sync_crm_followup_reminder();

create table if not exists public.crm_followup_reminder_cron_config(
 singleton boolean primary key default true check(singleton),
 secret text not null,
 created_at timestamptz not null default now()
);
alter table public.crm_followup_reminder_cron_config enable row level security;
revoke all on public.crm_followup_reminder_cron_config from anon,authenticated;
grant select on public.crm_followup_reminder_cron_config to service_role;
do $$
declare v_secret text;
begin
 if not exists(select 1 from public.crm_followup_reminder_cron_config where singleton=true) then
  v_secret:=encode(gen_random_bytes(32),'hex');
  insert into public.crm_followup_reminder_cron_config(singleton,secret) values(true,v_secret);
  perform vault.create_secret(v_secret,'plivex_crm_followup_cron','Private authentication token for the Plivex CRM follow-up reminder scheduler');
 end if;
end $$;
select cron.schedule(
 'plivex-crm-followup-reminder-sweep',
 '15 3 * * *',
 $job$
 select net.http_post(
  url:='https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/sweep-crm-followups',
  headers:=jsonb_build_object('Content-Type','application/json',
   'x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='plivex_crm_followup_cron')),
  body:='{}'::jsonb,timeout_milliseconds:=10000
 );
 $job$
);

revoke all on function public.main_workspace_bump_crm_followup_reminder_version() from public,anon,authenticated;
revoke all on function public.main_workspace_sync_crm_followup_reminder() from public,anon,authenticated;
commit;
