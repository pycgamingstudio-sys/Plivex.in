-- Re-check active workspace membership for every Nova read/write path.
begin;

drop policy if exists nova_projects_update_owner_or_admin on public.nova_projects;
create policy nova_projects_update_owner_or_admin on public.nova_projects
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (created_by = (select auth.uid()) or (select public.has_ws_role(workspace_id, array['admin']::public.app_role[])))
)
with check (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (created_by = (select auth.uid()) or (select public.has_ws_role(workspace_id, array['admin']::public.app_role[])))
);
drop policy if exists nova_projects_delete_owner_or_admin on public.nova_projects;
create policy nova_projects_delete_owner_or_admin on public.nova_projects
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (created_by = (select auth.uid()) or (select public.has_ws_role(workspace_id, array['admin']::public.app_role[])))
);

drop policy if exists nova_conversations_update_owner on public.nova_conversations;
create policy nova_conversations_update_owner on public.nova_conversations
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
)
with check (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_conversations_delete_owner on public.nova_conversations;
create policy nova_conversations_delete_owner on public.nova_conversations
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);

drop policy if exists nova_messages_read_conversation_owner on public.nova_messages;
create policy nova_messages_read_conversation_owner on public.nova_messages
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists nova_messages_insert_conversation_owner on public.nova_messages;
create policy nova_messages_insert_conversation_owner on public.nova_messages
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists nova_messages_update_conversation_owner on public.nova_messages;
create policy nova_messages_update_conversation_owner on public.nova_messages
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
)
with check (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);
drop policy if exists nova_messages_delete_conversation_owner on public.nova_messages;
create policy nova_messages_delete_conversation_owner on public.nova_messages
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and user_id = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and exists (
    select 1 from public.nova_conversations c
    where c.id = conversation_id and c.workspace_id = nova_messages.workspace_id
      and c.user_id = (select auth.uid())
  )
);

drop policy if exists nova_memories_read_scope on public.nova_memories;
create policy nova_memories_read_scope on public.nova_memories
for select to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (
    (scope = 'personal' and created_by = (select auth.uid()))
    or scope in ('workspace','project')
  )
);
drop policy if exists nova_memories_insert_scope on public.nova_memories;
create policy nova_memories_insert_scope on public.nova_memories
for insert to authenticated
with check (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (
    scope = 'personal'
    or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin','manager']::public.app_role[])))
    or (scope = 'project' and (select public.has_ws_role(workspace_id, array['admin','manager','employee']::public.app_role[])))
  )
);
drop policy if exists nova_memories_update_owner on public.nova_memories;
create policy nova_memories_update_owner on public.nova_memories
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (created_by = (select auth.uid()) or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin']::public.app_role[]))))
)
with check (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (created_by = (select auth.uid()) or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin']::public.app_role[]))))
);
drop policy if exists nova_memories_delete_owner on public.nova_memories;
create policy nova_memories_delete_owner on public.nova_memories
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
  and (created_by = (select auth.uid()) or (scope = 'workspace' and (select public.has_ws_role(workspace_id, array['admin']::public.app_role[]))))
);

drop policy if exists nova_scheduled_tasks_update_owner on public.nova_scheduled_tasks;
create policy nova_scheduled_tasks_update_owner on public.nova_scheduled_tasks
for update to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
)
with check (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_scheduled_tasks_delete_owner on public.nova_scheduled_tasks;
create policy nova_scheduled_tasks_delete_owner on public.nova_scheduled_tasks
for delete to authenticated
using (
  workspace_id = (select public.current_workspace_id())
  and created_by = (select auth.uid())
  and (select public.has_ws_role(workspace_id, array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);

drop policy if exists nova_attachments_select_owner on storage.objects;
create policy nova_attachments_select_owner on storage.objects
for select to authenticated
using (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and (select public.has_ws_role((storage.foldername(name))[1], array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_attachments_insert_owner on storage.objects;
create policy nova_attachments_insert_owner on storage.objects
for insert to authenticated
with check (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and (select public.has_ws_role((storage.foldername(name))[1], array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_attachments_update_owner on storage.objects;
create policy nova_attachments_update_owner on storage.objects
for update to authenticated
using (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and (select public.has_ws_role((storage.foldername(name))[1], array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
)
with check (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and (select public.has_ws_role((storage.foldername(name))[1], array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);
drop policy if exists nova_attachments_delete_owner on storage.objects;
create policy nova_attachments_delete_owner on storage.objects
for delete to authenticated
using (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and (select public.has_ws_role((storage.foldername(name))[1], array['admin','manager','employee','accountant','storekeeper']::public.app_role[]))
);

commit;