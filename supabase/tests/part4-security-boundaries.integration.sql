-- Part 4 security boundary regression: service-only tables and definer RPCs.
begin;
do $test$
declare
  r record;
  v_relation text;
  v_policy_count integer;
  v_privilege text;
  v_definer_count integer;
  v_unsafe_count integer;
  v_unsafe_names text;
  v_scope_names text;
  v_checked integer:=0;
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
    v_relation:=format('%I.%I',r.schema_name,r.table_name);
    if to_regclass(v_relation) is null then continue; end if;
    v_checked:=v_checked+1;
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=r.schema_name and c.relname=r.table_name and c.relrowsecurity
    ) then raise exception 'RLS disabled on %',v_relation; end if;
    select count(*) into v_policy_count
    from pg_policy p
    where p.polrelid=to_regclass(v_relation)
      and p.polname='plivex_deny_api_roles'
      and p.polcmd='*'
      and p.polroles @> array[
        (select oid from pg_roles where rolname='anon'),
        (select oid from pg_roles where rolname='authenticated')
      ]::oid[]
      and pg_get_expr(p.polqual,p.polrelid)='false'
      and pg_get_expr(p.polwithcheck,p.polrelid)='false';
    if v_policy_count<>1 then raise exception 'Missing deny-all API policy on %',v_relation; end if;
    foreach v_privilege in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
      if has_table_privilege('anon',v_relation,v_privilege)
        or has_table_privilege('authenticated',v_relation,v_privilege) then
        raise exception 'API role retains % on %',v_privilege,v_relation;
      end if;
    end loop;
    if not has_table_privilege('service_role',v_relation,'SELECT') then
      raise exception 'Service role lost SELECT on %',v_relation;
    end if;
  end loop;

  if has_function_privilege('authenticated','global.has_branch_access(uuid,uuid,uuid)','EXECUTE') is not true
    or has_function_privilege('anon','global.has_branch_access(uuid,uuid,uuid)','EXECUTE')
    or position('auth.uid()' in lower(pg_get_functiondef('global.has_branch_access(uuid,uuid,uuid)'::regprocedure)))=0
    or position('auth.jwt()' in lower(pg_get_functiondef('global.has_branch_access(uuid,uuid,uuid)'::regprocedure)))=0 then
    raise exception 'Branch access helper must remain RLS-callable but bind authenticated identity';
  end if;
  if has_function_privilege('authenticated','public.post_main_workspace_invoice_journal()','EXECUTE')
    or has_function_privilege('anon','public.post_main_workspace_invoice_journal()','EXECUTE')
    or not has_function_privilege('service_role','public.post_main_workspace_invoice_journal()','EXECUTE') then
    raise exception 'Invoice journal trigger helper must not be exposed as an API RPC';
  end if;

  select count(*),count(*) filter(where
    position('auth.uid()' in lower(pg_get_functiondef(p.oid)))=0
    or coalesce(array_to_string(p.proconfig,','),'') not ilike '%search_path=%'
    or has_function_privilege('anon',p.oid,'EXECUTE')
  )
  into v_definer_count,v_unsafe_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','global') and p.prosecdef
    and has_function_privilege('authenticated',p.oid,'EXECUTE');
  select string_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')', '; ' order by n.nspname,p.proname)
  into v_unsafe_names
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','global') and p.prosecdef
    and has_function_privilege('authenticated',p.oid,'EXECUTE')
    and (position('auth.uid()' in lower(pg_get_functiondef(p.oid)))=0
      or coalesce(array_to_string(p.proconfig,','),'') not ilike '%search_path=%'
      or has_function_privilege('anon',p.oid,'EXECUTE'));
  if v_definer_count=0 or v_unsafe_count>0 then
    raise exception 'Authenticated SECURITY DEFINER baseline failed: total %, unsafe %, functions %',
      v_definer_count,v_unsafe_count,coalesce(v_unsafe_names,'<none>');
  end if;

  select count(*) into v_unsafe_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','global') and p.prosecdef
    and has_function_privilege('authenticated',p.oid,'EXECUTE')
    and pg_get_function_identity_arguments(p.oid) ilike '%workspace_id%'
    and lower(pg_get_functiondef(p.oid)) not like '%has_ws_role(%'
    and lower(pg_get_functiondef(p.oid)) not like '%main_workspace_user_has_permission(%'
    and lower(pg_get_functiondef(p.oid)) not like '%global.is_workspace_member(%'
    and lower(pg_get_functiondef(p.oid)) not like '%global.is_workspace_admin(%'
    and lower(pg_get_functiondef(p.oid)) not like '%workspace_members%'
    and lower(pg_get_functiondef(p.oid)) not like '%profiles%'
    and lower(pg_get_functiondef(p.oid)) not like '%customer_portal_access%'
    and not (
      p.proname='global_manage_quotation'
      and lower(pg_get_functiondef(p.oid)) like '%p_user_id is distinct from auth.uid()%'
      and lower(pg_get_functiondef(p.oid)) like '%public.global_manage_quotation(%'
    );
  select string_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')', '; ' order by n.nspname,p.proname)
  into v_scope_names
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','global') and p.prosecdef
    and has_function_privilege('authenticated',p.oid,'EXECUTE')
    and pg_get_function_identity_arguments(p.oid) ilike '%workspace_id%'
    and lower(pg_get_functiondef(p.oid)) not like '%has_ws_role(%'
    and lower(pg_get_functiondef(p.oid)) not like '%main_workspace_user_has_permission(%'
    and lower(pg_get_functiondef(p.oid)) not like '%global.is_workspace_member(%'
    and lower(pg_get_functiondef(p.oid)) not like '%global.is_workspace_admin(%'
    and lower(pg_get_functiondef(p.oid)) not like '%workspace_members%'
    and lower(pg_get_functiondef(p.oid)) not like '%profiles%'
    and lower(pg_get_functiondef(p.oid)) not like '%customer_portal_access%'
    and not (
      p.proname='global_manage_quotation'
      and lower(pg_get_functiondef(p.oid)) like '%p_user_id is distinct from auth.uid()%'
      and lower(pg_get_functiondef(p.oid)) like '%public.global_manage_quotation(%'
    );
  if v_unsafe_count>0 then
    raise exception 'Found % authenticated SECURITY DEFINER workspace RPCs without a recognised scope guard: %',
      v_unsafe_count,coalesce(v_scope_names,'<none>');
  end if;
end
$test$;
rollback;
