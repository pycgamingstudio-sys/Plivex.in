-- Read-only worker health for a single workspace. No payload or customer data is returned.
begin;

create function public.main_workspace_queue_health(
  p_workspace_id text,p_overdue_before timestamptz default now()-interval '15 minutes'
) returns jsonb language sql stable security invoker set search_path=pg_catalog,public
as $$
  with queue_states as (
    select 'webhooks' as queue,status,next_attempt_at
    from public.workspace_webhook_events
    where workspace_id=p_workspace_id and status in ('pending','retrying','dead_letter')
    union all
    select 'automation',processing_status,next_attempt_at
    from public.workspace_event_outbox
    where workspace_id=p_workspace_id and processing_status in ('pending','retrying','dead_letter')
  ), summaries as (
    select q.name,
      count(qs.queue) filter(where qs.status='pending') as pending,
      count(qs.queue) filter(where qs.status='retrying') as retrying,
      count(qs.queue) filter(where qs.status='dead_letter') as dead_letters,
      count(qs.queue) filter(where qs.status in ('pending','retrying') and qs.next_attempt_at<=p_overdue_before) as overdue,
      min(qs.next_attempt_at) filter(where qs.status in ('pending','retrying')) as next_attempt_at
    from (values ('webhooks'),('automation')) q(name)
    left join queue_states qs on qs.queue=q.name
    group by q.name
  )
  select jsonb_build_object('overdue_before',p_overdue_before,'queues',(
    select jsonb_object_agg(name,to_jsonb(summaries)-'name') from summaries
  ))
  where p_overdue_before is not null and p_overdue_before<=now()
    and exists(select 1 from public.workspace_settings where workspace_id=p_workspace_id);
$$;

revoke all on function public.main_workspace_queue_health(text,timestamptz) from public,anon,authenticated;
grant execute on function public.main_workspace_queue_health(text,timestamptz) to service_role;

commit;
