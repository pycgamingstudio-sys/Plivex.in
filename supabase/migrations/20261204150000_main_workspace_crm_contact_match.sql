begin;

create index if not exists leads_workspace_email_normalized_idx
  on public.leads(workspace_id, (lower(btrim(email))))
  where email is not null;

create index if not exists leads_workspace_phone_normalized_idx
  on public.leads(workspace_id, (regexp_replace(phone,'[^0-9]','','g')))
  where phone is not null;

create or replace function public.main_workspace_find_lead_contact_matches(
  p_workspace_id text,
  p_email text,
  p_phone text,
  p_exclude_id uuid default null
) returns table(id uuid, name text, stage text)
language sql
stable
security invoker
set search_path=pg_catalog,public
as $$
  select l.id,l.name::text,l.stage::text
  from public.leads l
  cross join (
    select nullif(lower(btrim(p_email)),'') as email,
           nullif(regexp_replace(p_phone,'[^0-9]','','g'),'') as phone
  ) contact
  where l.workspace_id=p_workspace_id
    and auth.uid() is not null
    and public.has_ws_role(p_workspace_id,array['admin'::public.app_role,'manager'::public.app_role,'employee'::public.app_role])
    and (p_exclude_id is null or l.id<>p_exclude_id)
    and (
      (l.email is not null and lower(btrim(l.email))=contact.email)
      or (l.phone is not null and regexp_replace(l.phone,'[^0-9]','','g')=contact.phone)
    )
  order by l.created_at desc,l.id
  limit 5;
$$;

revoke all on function public.main_workspace_find_lead_contact_matches(text,text,text,uuid) from public,anon;
grant execute on function public.main_workspace_find_lead_contact_matches(text,text,text,uuid) to authenticated;

commit;
