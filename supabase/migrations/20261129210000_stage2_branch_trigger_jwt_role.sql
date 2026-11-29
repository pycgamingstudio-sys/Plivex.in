-- Use the Supabase-signed JWT role claim for the branch assignment trigger.
begin;

create or replace function global.enforce_branch_assignment()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,global
as $function$
begin
  if new.branch_id is null then
    return new;
  end if;

  -- The role claim is a Supabase-signed JWT claim, not user-editable metadata.
  if (auth.jwt() ->> 'role') = 'service_role' then
    return new;
  end if;

  if not global.has_branch_access(new.workspace_id,new.branch_id,auth.uid()) then
    raise exception using errcode='42501',message='branch_access_denied';
  end if;

  return new;
end;
$function$;

revoke all on function global.enforce_branch_assignment() from public,anon,authenticated;

commit;
