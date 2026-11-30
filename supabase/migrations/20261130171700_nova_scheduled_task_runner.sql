-- Secure minute-sweep scheduler for Nova's allow-listed read-only business reports.
begin;

create table if not exists public.nova_scheduler_config (
  singleton boolean primary key default true check (singleton),
  secret text not null,
  created_at timestamptz not null default now()
);
alter table public.nova_scheduler_config enable row level security;
revoke all on public.nova_scheduler_config from public, anon, authenticated;
grant select on public.nova_scheduler_config to service_role;
drop policy if exists nova_scheduler_config_deny_client on public.nova_scheduler_config;
create policy nova_scheduler_config_deny_client
  on public.nova_scheduler_config for all to anon, authenticated
  using (false) with check (false);

insert into public.nova_scheduler_config(singleton,secret)
select true, encode(gen_random_bytes(32),'hex')
where not exists (select 1 from public.nova_scheduler_config where singleton=true);

grant all on public.nova_scheduled_tasks, public.nova_task_runs to service_role;

create or replace function public.claim_due_nova_scheduled_tasks(p_limit integer default 20)
returns setof public.nova_scheduled_tasks
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception using errcode='42501', message='SERVICE_ROLE_REQUIRED';
  end if;
  return query
    with due as (
      select t.id
      from public.nova_scheduled_tasks t
      where t.enabled = true
        and t.next_run_at is not null
        and t.next_run_at <= clock_timestamp()
        and t.last_status <> 'running'
      order by t.next_run_at, t.id
      limit greatest(1, least(coalesce(p_limit,20),100))
      for update skip locked
    )
    update public.nova_scheduled_tasks t
    set last_status='running',
        last_run_at=clock_timestamp(),
        updated_at=clock_timestamp()
    from due
    where t.id=due.id
    returning t.*;
end;
$function$;

revoke all on function public.claim_due_nova_scheduled_tasks(integer) from public, anon, authenticated;
grant execute on function public.claim_due_nova_scheduled_tasks(integer) to service_role;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname='plivex-nova-scheduled-runner') then
    perform cron.schedule(
      'plivex-nova-scheduled-runner',
      '* * * * *',
      $job$
        select net.http_post(
          url := 'https://sqzpaiibmfsvarrkwkvb.supabase.co/functions/v1/nova-scheduled-runner',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'x-nova-cron-secret',(select secret from public.nova_scheduler_config where singleton=true)
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        );
      $job$
    );
  end if;
end;
$cron$;

commit;