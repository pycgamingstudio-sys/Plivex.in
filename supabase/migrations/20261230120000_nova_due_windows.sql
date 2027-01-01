begin;
-- Read-only counts. Exclude null currencies rather than attributing them
-- to the workspace or treating invoice face values as outstanding balances.
create function public.nova_due_windows(p_workspace_id text, p_link uuid, p_event uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  w text;
  u uuid;
  member_role text;
  identity_result jsonb;
  currency_key text;
  result jsonb;
begin
  if p_workspace_id is not null and p_link is null and p_event is null then
    u := auth.uid();
    w := p_workspace_id;
  elsif p_workspace_id is null and p_link is not null and p_event is not null
    and auth.role() = 'service_role' then
    identity_result := public.main_workspace_wa_identity(p_link,p_event);
    if (identity_result->>'ok') is distinct from 'true' then return null; end if;
    w := identity_result #>> '{actor,workspace_id}';
    u := (identity_result #>> '{actor,user_id}')::uuid;
    if not exists(select 1 from public.nova_wa_events e
      where e.id=p_event and e.deleted_at is null and e.replied_at is null and e.kind='accepted')
    then return null; end if;
  else return null;
  end if;
  if u is null or w is null then return null; end if;
  select m.role::text into member_role from public.workspace_members m
    where m.workspace_id=w and m.user_id=u and m.status='active';
  if member_role is null or member_role not in ('admin','manager','accountant')
    or public.main_workspace_user_can_access_scope(w,u,'workspace','*') is not true or
     public.main_workspace_user_has_permission(w,u,'invoice.read') is not true
    or (p_link is not null and member_role is distinct from (identity_result #>> '{actor,role}'))
  then return null; end if;
  select currency_code into currency_key from public.workspace_settings where workspace_id=w;
  if currency_key is null or currency_key !~ '^[A-Z]{3}$' then return null; end if;
  select jsonb_build_object('currency',currency_key,'role',member_role,'asOf',current_date,
    'open',count(*),'late',count(*) filter(where due_date<current_date),
    'undated',count(*) filter(where due_date is null),
    'd7',count(*) filter(where due_date>=current_date and due_date<current_date+7),
    'd30',count(*) filter(where due_date>=current_date and due_date<current_date+30),
    'd90',count(*) filter(where due_date>=current_date and due_date<current_date+90))
    into result from public.invoices
    where workspace_id=w and currency=currency_key and not coalesce(is_draft,false)
      and lower(status) not in ('paid','draft','void','cancelled','canceled','written_off')
      and issue_date<=current_date;
  return result;
end $$;
revoke all on function public.nova_due_windows(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.nova_due_windows(text,uuid,uuid) to authenticated,service_role;
commit;
