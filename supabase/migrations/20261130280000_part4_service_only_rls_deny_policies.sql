-- Part 4: explicitly deny direct Data API access to service-only tables.
-- The affected relations were verified to have no anon/authenticated table
-- privileges and to be accessed through server-side functions/workers only.
-- Preserve existing service_role privileges and SECURITY DEFINER workflows.
begin;

do $migration$
declare
  r record;
  v_policy text := 'plivex_deny_api_roles';
begin
  for r in
    select * from (values
      ('global','approval_request_steps'),
      ('global','invoice_number_sequences'),
      ('global','invoice_share_links'),
      ('global','invoice_share_rate_limits'),
      ('global','platform_roles'),
      ('global','quotation_items'),
      ('global','quotations'),
      ('global','supplier_onboarding_profiles'),
      ('global','supplier_portal_invites'),
      ('global','workspace_country_change_events'),
      ('global','workspace_permission_delegations'),
      ('private','country_reset_events'),
      ('private','country_reset_state'),
      ('public','invoice_share_links'),
      ('public','invoice_share_rate_limits'),
      ('public','nova_request_metrics'),
      ('public','nova_slo_alert_events'),
      ('public','workspace_invoice_number_sequences')
    ) as x(schema_name, table_name)
  loop
    if to_regclass(format('%I.%I',r.schema_name,r.table_name)) is null then
      -- Historical replay snapshots may not contain every production-only
      -- relation; harden it automatically whenever it exists.
      continue;
    end if;
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=r.schema_name and c.relname=r.table_name and c.relrowsecurity
    ) then
      raise exception 'RLS must remain enabled on %.%',r.schema_name,r.table_name;
    end if;
    execute format('revoke all privileges on table %I.%I from public, anon, authenticated',
      r.schema_name,r.table_name);
    if not exists (
      select 1 from pg_policies
      where schemaname=r.schema_name and tablename=r.table_name and policyname=v_policy
    ) then
      execute format(
        'create policy %I on %I.%I for all to anon, authenticated using (false) with check (false)',
        v_policy,r.schema_name,r.table_name
      );
    end if;
  end loop;
end
$migration$;

-- The branch-scope helper is used by RLS policies, so authenticated must retain
-- EXECUTE; however it must never trust a caller-supplied user_id. Only a signed
-- service-role JWT may select a different user for trusted server workflows.
create or replace function global.has_branch_access(
  p_workspace_id uuid,p_branch_id uuid,p_user_id uuid default auth.uid()
) returns boolean
language sql stable security definer
set search_path=pg_catalog,global
as $function$
  select exists(
    select 1 from global.workspace_members wm
    where wm.workspace_id=p_workspace_id
      and wm.user_id=case
        when coalesce(auth.jwt()->>'role','')='service_role' then p_user_id
        else auth.uid()
      end
      and wm.status='active'
      and (
        p_branch_id is null
        or (
          exists(select 1 from global.workspace_branches b
            where b.workspace_id=p_workspace_id and b.id=p_branch_id and b.status='active')
          and (
            wm.role in ('owner','admin')
            or exists(select 1 from global.workspace_branch_members bm
              where bm.workspace_id=p_workspace_id and bm.branch_id=p_branch_id
                and bm.user_id=wm.user_id and bm.status='active')
          )
        )
      )
  );
$function$;

-- This function is invoked only by the invoice trigger. Browser RPC execution
-- is unnecessary and must not be exposed as a standalone endpoint.
revoke all on function public.post_main_workspace_invoice_journal() from public,anon,authenticated;
grant execute on function public.post_main_workspace_invoice_journal() to service_role;

commit;
