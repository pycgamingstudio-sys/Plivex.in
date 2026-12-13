begin;

-- The audit table stays service-only. Read access uses existing Team permission
-- and full-workspace scope because audit rows may relate to several branches.
create function public.main_workspace_read_audit(
  p_workspace_id text,
  p_before_at timestamptz default null,
  p_before_id uuid default null
) returns setof public.workspace_audit_events
language plpgsql stable security definer
set search_path=pg_catalog,public
as $$
begin
  if auth.uid() is null
  or not public.main_workspace_user_has_permission(p_workspace_id,auth.uid(),'audit.read')
  or not public.main_workspace_user_can_access_scope(p_workspace_id,auth.uid(),'workspace','*') then
    raise exception using errcode='42501',message='Audit access denied';
  end if;
  if (p_before_at is null)<>(p_before_id is null) then
    raise exception using errcode='22023',message='Invalid audit page';
  end if;
  return query
    select e.* from public.workspace_audit_events e
    where e.workspace_id=p_workspace_id
      and (p_before_at is null or (e.occurred_at,e.id)<(p_before_at,p_before_id))
    order by e.occurred_at desc,e.id desc
    limit 50;
end;
$$;
revoke all on function public.main_workspace_read_audit(text,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_read_audit(text,timestamptz,uuid) to authenticated;
create index workspace_audit_events_pagination_idx on public.workspace_audit_events(workspace_id,occurred_at desc,id desc);

-- These tables already deny client rows because RLS is on and they have
-- no policies. Make the current server-only boundary explicit without
-- granting any privileges or changing access for service roles.
do $$
declare
  target text;
  relation regclass;
begin
  foreach target in array array[
    'global.customer_portal_access','global.customer_portal_events',
    'global.purchase_bill_match_reviews','global.purchase_bill_order_links','global.purchase_match_policies',
    'global.purchase_return_items','global.purchase_returns',
    'global.supplier_payment_destination_requests','global.supplier_payment_destinations',
    'public.assistant_usage','public.crm_followup_reminder_cron_config','public.invite_codes',
    'public.invoice_counters','public.plan_rejections','public.usage_counters',
    'public.workspace_compliance_provider_connections','public.workspace_einvoice_records',
    'public.workspace_eway_bill_records','public.workspace_permission_catalog','public.workspace_tds_entries'
  ] loop
    relation:=to_regclass(target);
    if relation is not null
      and exists(select 1 from pg_class where oid=relation and relrowsecurity)
      and not exists(select 1 from pg_policy where polrelid=relation)
    then
      execute format('create policy explicit_server_only on %s for all to anon,authenticated using (false) with check (false)',relation);
    end if;
  end loop;
end;
$$;

commit;
