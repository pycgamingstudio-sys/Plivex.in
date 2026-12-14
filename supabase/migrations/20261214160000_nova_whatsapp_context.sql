begin;

-- Bounded, read-only context for WhatsApp Nova. Identity, event freshness,
-- membership, entitlement, workspace scope and task permission are rechecked
-- on every call; no client-provided workspace or actor identifiers are accepted.
create function public.main_workspace_wa_context(link_key uuid,event_key uuid)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  l public.nova_wa_links%rowtype;
  task_context jsonb := jsonb_build_object('available',false,'open_count',0,'overdue_count',0,'items','[]'::jsonb);
begin
  select x.* into l
  from public.nova_wa_links x
  join public.nova_wa_events e
    on e.id=event_key
   and e.sender_hash=x.sender_hash
   and e.workspace_id=x.workspace_id
   and e.created_by=x.created_by
   and e.kind='accepted'
   and e.counted
   and e.created_at>now()-interval '5 minutes'
  join public.workspace_members m
    on m.workspace_id=x.workspace_id
   and m.user_id=x.created_by
   and m.status='active'
  where x.id=link_key and x.state='linked' and x.expires_at>now()
  for share of x,e,m;

  if not found
    or not public.main_workspace_wa_entitled(l.workspace_id)
    or not public.main_workspace_user_can_access_scope(l.workspace_id,l.created_by,'workspace','*') then
    return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
  end if;

  if public.main_workspace_user_has_permission(l.workspace_id,l.created_by,'tasks.read')
    and exists(select 1 from public.workspace_settings w where w.workspace_id=l.workspace_id and w.business_os_tasks_enabled) then
    with task_rows as (
      select t.title,t.due_date,t.status,t.created_at
      from public.workspace_tasks t
      where t.workspace_id=l.workspace_id and t.assignee=l.created_by
        and t.status<>'done' and t.deleted_at is null and t.linked_entity_id is null
      order by t.due_date asc nulls last,t.created_at desc
      limit 20
    ),
    task_totals as (
      select count(*)::integer as open_count,
        count(*) filter(where due_date<current_date)::integer as overdue_count
      from public.workspace_tasks
      where workspace_id=l.workspace_id and assignee=l.created_by
        and status<>'done' and deleted_at is null and linked_entity_id is null
    )
    select jsonb_build_object(
      'available',true,
      'open_count',task_totals.open_count,
      'overdue_count',task_totals.overdue_count,
      'items',coalesce((select jsonb_agg(jsonb_build_object(
        'title',left(task_rows.title,160),
        'due_date',task_rows.due_date,
        'status',task_rows.status
      ) order by task_rows.due_date asc nulls last,task_rows.created_at desc) from task_rows),'[]'::jsonb),
      'items_limited',task_totals.open_count>20
    ) into task_context
    from task_totals;
  end if;

  return jsonb_build_object('ok',true,'context',jsonb_build_object('tasks',task_context));
end
$$;

revoke all on function public.main_workspace_wa_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_context(uuid,uuid) to service_role;

commit;
