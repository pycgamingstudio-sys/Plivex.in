-- Stage 2 security correction: administrators may bypass branch membership,
-- but never the active-branch boundary itself.
begin;

create or replace function global.has_branch_access(
  p_workspace_id uuid,
  p_branch_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,global
as $function$
  select exists (
    select 1
    from global.workspace_members wm
    where wm.workspace_id=p_workspace_id
      and wm.user_id=p_user_id
      and wm.status='active'
      and (
        p_branch_id is null
        or (
          exists (
            select 1
            from global.workspace_branches b
            where b.workspace_id=p_workspace_id
              and b.id=p_branch_id
              and b.status='active'
          )
          and (
            wm.role in ('owner','admin')
            or exists (
              select 1
              from global.workspace_branch_members bm
              where bm.workspace_id=p_workspace_id
                and bm.branch_id=p_branch_id
                and bm.user_id=p_user_id
                and bm.status='active'
            )
          )
        )
      )
  );
$function$;

revoke all on function global.has_branch_access(uuid,uuid,uuid) from public,anon;
grant execute on function global.has_branch_access(uuid,uuid,uuid) to authenticated,service_role;

commit;
