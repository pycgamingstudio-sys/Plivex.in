begin;

-- Explicit opt-in on an immutable document version. Existing files remain private.
alter table public.workspace_documents add column supplier_portal_recipient_id uuid;
create index workspace_documents_portal_recipient_idx
 on public.workspace_documents(supplier_portal_recipient_id,created_at desc,id)
 where supplier_portal_recipient_id is not null and archived_at is null;

create function business_access.supplier_portal_document_contacts(p_workspace text,p_supplier text)
returns table(recipient_id uuid) language sql stable security invoker set search_path=pg_catalog,public
as $$
 select u.id
 from auth.users u
 join public.suppliers s on lower(s.contact_email)=lower(u.email)
 where s.workspace_id=p_workspace and s.id::text=p_supplier and s.status='approved'
 and u.email_confirmed_at is not null
 union
 select u.id
 from public.workspace_settings w
 join global.suppliers s on s.workspace_id::text=coalesce(w.legacy_global_workspace_id::text,w.workspace_id) and s.id::text=p_supplier
 join global.supplier_onboarding_profiles p on (p.workspace_id,p.supplier_id)=(s.workspace_id,s.id)
 join auth.users u on u.email_confirmed_at is not null and lower(u.email)=lower(p.email) and lower(u.email)=lower(s.email)
 where w.workspace_id=p_workspace and p.status='approved';
$$;
revoke all on function business_access.supplier_portal_document_contacts(text,text) from public,anon,authenticated;

create function public.main_workspace_set_supplier_document_share(
 p_workspace text,p_document uuid,p_actor uuid,p_share boolean
) returns uuid language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
 v_doc public.workspace_documents%rowtype;
 v_recipients uuid[];
 v_recipient uuid;
begin
 if p_actor is null or p_share is null
   or not exists(select 1 from public.workspace_members m where m.workspace_id=p_workspace and m.user_id=p_actor and m.status='active' and m.role in ('admin','manager'))
   or not public.main_workspace_user_has_permission(p_workspace,p_actor,'document.export') then
  raise exception 'Supplier document share denied' using errcode='42501';
 end if;
 select * into v_doc from public.workspace_documents
 where workspace_id=p_workspace and id=p_document and scope_type='supplier' for update;
 if not found or not public.main_workspace_user_can_access_scope(p_workspace,p_actor,'supplier',v_doc.scope_id) then
  raise exception 'Supplier document share denied' using errcode='42501';
 end if;
 if p_share then
  if v_doc.archived_at is not null or v_doc.malware_scan_status in ('infected','pending','error') then
   raise exception 'This file is archived or its scan is not cleared' using errcode='22023';
  end if;
  select array_agg(c.recipient_id) into v_recipients
  from business_access.supplier_portal_document_contacts(p_workspace,v_doc.scope_id) c;
  if coalesce(cardinality(v_recipients),0)<>1 then
   raise exception 'An approved supplier with one verified account is required' using errcode='22023';
  end if;
  v_recipient:=v_recipients[1];
 end if;
 if v_doc.supplier_portal_recipient_id is distinct from v_recipient then
  update public.workspace_documents set supplier_portal_recipient_id=v_recipient,updated_at=now()
  where workspace_id=p_workspace and id=p_document;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
  values(p_workspace,p_actor,case when p_share then 'document.supplier_shared' else 'document.supplier_share_revoked' end,
    'workspace_document',p_document::text,jsonb_build_object('supplier_id',v_doc.scope_id),gen_random_uuid());
 end if;
 return v_recipient;
end;
$$;

create function business_access.supplier_portal_document_rows(p_recipient uuid)
returns table(id uuid,workspace_id text,workspace_name text,file_name text,storage_path text,version_number integer,created_at timestamptz)
language sql stable security invoker set search_path=pg_catalog,public
as $$
 select d.id,d.workspace_id,coalesce(nullif(btrim(b.name),''),g.name,'Supplier workspace'),d.file_name,d.storage_path,d.version_number,d.created_at
 from public.workspace_documents d
 join public.workspace_settings w on w.workspace_id=d.workspace_id
 left join global.workspaces g on g.id::text=coalesce(w.legacy_global_workspace_id::text,w.workspace_id)
 left join public.business_profile b on b.workspace_id=w.workspace_id
 where d.supplier_portal_recipient_id=p_recipient and d.scope_type='supplier'
  and d.archived_at is null and d.malware_scan_status not in ('infected','pending','error')
  and exists(select 1 from business_access.supplier_portal_document_contacts(d.workspace_id,d.scope_id) c where c.recipient_id=p_recipient);
$$;

create function public.main_workspace_supplier_portal_documents()
returns table(id uuid,workspace_name text,file_name text,version_number integer,created_at timestamptz)
language sql stable security definer set search_path=pg_catalog,public
as $$
 select d.id,d.workspace_name,d.file_name,d.version_number,d.created_at
 from business_access.supplier_portal_document_rows(auth.uid()) d
 order by d.created_at desc,d.id limit 100;
$$;

create function public.main_workspace_supplier_portal_document_download(p_actor uuid,p_document uuid)
returns table(workspace_id text,file_name text,storage_path text)
language sql stable security definer set search_path=pg_catalog,public
as $$
 select d.workspace_id,d.file_name,d.storage_path
 from business_access.supplier_portal_document_rows(p_actor) d where d.id=p_document;
$$;

revoke all on function public.main_workspace_set_supplier_document_share(text,uuid,uuid,boolean),
 business_access.supplier_portal_document_rows(uuid),public.main_workspace_supplier_portal_document_download(uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.main_workspace_set_supplier_document_share(text,uuid,uuid,boolean),
 public.main_workspace_supplier_portal_document_download(uuid,uuid) to service_role;
revoke all on function public.main_workspace_supplier_portal_documents() from public,anon,authenticated;
grant execute on function public.main_workspace_supplier_portal_documents() to authenticated;

commit;
