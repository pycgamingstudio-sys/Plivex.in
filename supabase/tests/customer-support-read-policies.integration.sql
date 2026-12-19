-- Customer support read-policy contract. Run after migrations in the
-- disposable PostgreSQL integration database.
do $$
declare
  expected text[] := array[
    'workspace_support_tickets_staff_read',
    'workspace_support_messages_staff_read',
    'workspace_support_ticket_tags_staff_read',
    'workspace_support_canned_replies_staff_read'
  ];
  found_count integer;
begin
  select count(*) into found_count
  from pg_policies
  where schemaname='public'
    and policyname = any(expected)
    and cmd='SELECT'
    and 'authenticated'=any(roles);

  if found_count <> cardinality(expected) then
    raise exception 'Customer support staff read policies missing: expected %, found %',
      cardinality(expected), found_count;
  end if;

  if not (
    select relrowsecurity from pg_class
    where oid='public.workspace_support_tickets'::regclass
  ) then
    raise exception 'Support ticket RLS must remain enabled';
  end if;

  if has_table_privilege('authenticated','public.workspace_support_tickets','INSERT')
    or has_table_privilege('authenticated','public.workspace_support_tickets','UPDATE')
    or has_table_privilege('authenticated','public.workspace_support_tickets','DELETE') then
    raise exception 'Authenticated direct ticket writes must remain revoked';
  end if;
end
$$;
