begin;

-- Staff support screens read through authenticated PostgREST queries. Keep
-- writes behind main_workspace_support_command and customer portal writes
-- behind main_workspace_support_portal.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='workspace_support_tickets'
      and policyname='workspace_support_tickets_staff_read'
  ) then
    create policy workspace_support_tickets_staff_read
      on public.workspace_support_tickets
      for select to authenticated
      using (business_access.support_permission(workspace_id,'support.read'));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='workspace_support_messages'
      and policyname='workspace_support_messages_staff_read'
  ) then
    create policy workspace_support_messages_staff_read
      on public.workspace_support_messages
      for select to authenticated
      using (
        not is_internal or business_access.support_permission(workspace_id,'support.read')
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='workspace_support_ticket_tags'
      and policyname='workspace_support_ticket_tags_staff_read'
  ) then
    create policy workspace_support_ticket_tags_staff_read
      on public.workspace_support_ticket_tags
      for select to authenticated
      using (business_access.support_permission(workspace_id,'support.read'));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='workspace_support_canned_replies'
      and policyname='workspace_support_canned_replies_staff_read'
  ) then
    create policy workspace_support_canned_replies_staff_read
      on public.workspace_support_canned_replies
      for select to authenticated
      using (business_access.support_permission(workspace_id,'support.read'));
  end if;
end
$$;

commit;
