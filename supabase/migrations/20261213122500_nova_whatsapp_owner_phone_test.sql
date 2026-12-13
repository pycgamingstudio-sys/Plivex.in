begin;

-- Allow an audited, expiring phone test for the sole active Basic workspace
-- owner. The grant uses the existing service-only entitlement override API.
create or replace function public.main_workspace_wa_entitled(w text)
returns boolean language sql stable security invoker set search_path=pg_catalog,public as $$
 with invite as (
  select o.enabled, o.reason, o.approved_by, o.starts_at, o.expires_at
  from public.workspace_entitlement_overrides o
  where o.workspace_id=w and o.feature_key='nova.whatsapp'
    and o.starts_at<=now() and (o.expires_at is null or o.expires_at>now())
  order by o.created_at desc, o.id desc limit 1
 )
 select public.main_workspace_has_entitlement(w,'nova.whatsapp') and exists (
  select 1 from invite i where i.enabled and (
   (
    i.reason is distinct from 'Nova WhatsApp owner phone test'
    and (
     exists(select 1 from public.subscriptions s join public.workspace_plan_entitlement_map m
      on m.internal_plan_key=coalesce(s.internal_plan_key,s.tier::text) and m.plan_version=s.plan_version
      where s.workspace_id=w and m.feature_key='nova.whatsapp' and m.enabled and not s.provider_paused
       and s.status::text in ('active','trial') and ((s.expires_at is null or s.expires_at>now()) or s.grace_until>now())
       and (s.started_at is null or s.started_at<=now()))
     or exists(select 1 from public.workspace_grandfathered_contracts g join public.workspace_plan_entitlement_map m
      on m.internal_plan_key=g.internal_plan_key and m.plan_version=g.plan_version
      where g.workspace_id=w and m.feature_key='nova.whatsapp' and m.enabled and g.starts_at<=now()
       and (g.ends_at is null or g.ends_at>now()))
    )
   ) or (
    i.reason='Nova WhatsApp owner phone test'
    and i.expires_at<=i.starts_at+interval '24 hours'
    and exists(select 1 from public.workspace_members m
     where m.workspace_id=w and m.user_id=i.approved_by and m.owner_id=m.user_id
      and m.status='active' and m.role='admin')
    and not exists(select 1 from public.workspace_members m
     where m.workspace_id=w and m.user_id<>i.approved_by and m.status='active')
    and exists(select 1 from public.subscriptions s
     where s.workspace_id=w and coalesce(s.internal_plan_key,s.tier::text)='basic'
      and not s.provider_paused and s.status::text in ('active','trial')
      and (s.expires_at is null or s.expires_at>now())
      and (s.started_at is null or s.started_at<=now()))
   )
  )
 );
$$;
revoke all on function public.main_workspace_wa_entitled(text) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_entitled(text) to service_role;

commit;
