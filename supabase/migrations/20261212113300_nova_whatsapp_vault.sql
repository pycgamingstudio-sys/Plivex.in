begin;
create function public.main_workspace_wa_vault(w text,actor uuid,draft uuid,object_path text default null,byte_count int default null,digest text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.nova_wa_drafts%rowtype; doc uuid; filename text;
begin
 if not public.main_workspace_user_has_permission(w,actor,'document.upload')
 or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*')
 or not public.main_workspace_has_entitlement(w,'nova.whatsapp') then
   return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
 end if;
 select * into d from public.nova_wa_drafts
  where id=draft and workspace_id=w and created_by=actor and kind='document' and state='review'
  and deleted_at is null and expires_at>now() and media_source_id ~ '^[0-9]{4,40}$'
  and media_mime in ('image/jpeg','image/png','application/pdf') for update;
 if not found then return jsonb_build_object('ok',false,'error','DRAFT_UNAVAILABLE'); end if;
 if d.vault_document_id is not null then
   return jsonb_build_object('ok',true,'document_id',d.vault_document_id,'created',false);
 end if;
 if object_path is null then return jsonb_build_object('ok',true,'media_id',d.media_source_id,'mime',d.media_mime); end if;
 if left(object_path,length(w)+9)<>w||'/nova-wa/' or digest is null or digest !~ '^[a-f0-9]{64}$'
   or byte_count is null or byte_count not between 1 and 4194304 then
   return jsonb_build_object('ok',false,'error','INVALID_MEDIA');
 end if;
 filename:='WhatsApp document.'||case d.media_mime when 'application/pdf' then 'pdf' when 'image/png' then 'png' else 'jpg' end;
 insert into public.workspace_documents(workspace_id,storage_path,file_name,mime_type,size_bytes,sha256,category,created_by)
 values(w,object_path,filename,d.media_mime,byte_count,digest,'other',actor) returning id into doc;
 update public.nova_wa_drafts set vault_document_id=doc,updated_at=now() where id=d.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
 values(w,actor,'nova.whatsapp_file_saved','workspace_document',doc::text);
 return jsonb_build_object('ok',true,'document_id',doc,'created',true);
end $$;
revoke all on function public.main_workspace_wa_vault(text,uuid,uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_vault(text,uuid,uuid,text,int,text) to service_role;
commit;
