-- Private, workspace-and-owner scoped storage for Nova conversation attachments.
begin;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'nova-attachments',
  'nova-attachments',
  false,
  8388608,
  array['image/jpeg','image/png','image/webp','application/pdf']::text[]
)
on conflict (id) do update
set public=false,
    file_size_limit=excluded.file_size_limit,
    allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists nova_attachments_select_owner on storage.objects;
create policy nova_attachments_select_owner on storage.objects
for select to authenticated
using (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
);

drop policy if exists nova_attachments_insert_owner on storage.objects;
create policy nova_attachments_insert_owner on storage.objects
for insert to authenticated
with check (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
);

drop policy if exists nova_attachments_update_owner on storage.objects;
create policy nova_attachments_update_owner on storage.objects
for update to authenticated
using (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
)
with check (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
);

drop policy if exists nova_attachments_delete_owner on storage.objects;
create policy nova_attachments_delete_owner on storage.objects
for delete to authenticated
using (
  bucket_id='nova-attachments'
  and (storage.foldername(name))[1]=(select public.current_workspace_id())
  and (storage.foldername(name))[2]=(select auth.uid())::text
);

commit;