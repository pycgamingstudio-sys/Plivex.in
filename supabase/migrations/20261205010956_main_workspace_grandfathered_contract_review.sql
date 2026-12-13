-- Operator review of existing contract records. The query never grants entitlements.
begin;

create function public.main_workspace_review_grandfathering(p_workspace_id text,p_as_of timestamptz default now())
returns jsonb language sql stable security invoker set search_path=pg_catalog,public
as $$
  with contracts as (
    select g.*,
      case when g.starts_at>p_as_of then 'scheduled'
        when g.ends_at<=p_as_of then 'expired' else 'active' end as effective_status,
      (select count(*) from public.workspace_plan_entitlement_map m
        where m.internal_plan_key=g.internal_plan_key and m.plan_version=g.plan_version and m.enabled) as enabled_features,
      exists (
        select 1 from public.workspace_grandfathered_contracts other
        where other.workspace_id=g.workspace_id and other.id<>g.id
          and tstzrange(g.starts_at,g.ends_at,'[)') && tstzrange(other.starts_at,other.ends_at,'[)')
      ) as overlapping_contract
    from public.workspace_grandfathered_contracts g
    where g.workspace_id=p_workspace_id
  ), subscription_review as (
    select s.id,s.grandfathered_contract_id,
      array_remove(array[
        case when s.grandfathered_contract_id is null then 'retired_plan_without_contract' end,
        case when s.grandfathered_contract_id is not null and g.id is null then 'contract_outside_workspace' end,
        case when g.id is not null and g.effective_status<>'active' then 'contract_'||g.effective_status end,
        case when g.id is not null and (g.internal_plan_key<>coalesce(s.internal_plan_key,s.tier::text)
              or g.plan_version<>s.plan_version) then 'plan_version_mismatch' end,
        case when g.id is not null and g.currency_code is distinct from s.currency then 'currency_mismatch' end,
        case when g.preserved_price_minor is not null and s.amount_minor_units is not null
              and g.preserved_price_minor<>s.amount_minor_units then 'price_mismatch' end
      ],null) as findings
    from public.subscriptions s
    left join contracts g on g.id=s.grandfathered_contract_id
    left join public.workspace_plan_catalogue p
      on p.internal_plan_key=coalesce(s.internal_plan_key,s.tier::text) and p.plan_version=s.plan_version
    where s.workspace_id=p_workspace_id and (s.grandfathered_contract_id is not null or p.lifecycle_status='retired')
  )
  select jsonb_build_object(
    'as_of',p_as_of,
    'contracts',coalesce((select jsonb_agg(jsonb_build_object(
      'contract_id',id,'plan_key',internal_plan_key,'plan_version',plan_version,'effective_status',effective_status,
      'enabled_features',enabled_features,'overlapping_contract',overlapping_contract
    ) order by starts_at,id) from contracts),'[]'::jsonb),
    'subscriptions',coalesce((select jsonb_agg(jsonb_build_object(
      'subscription_id',id,'contract_id',grandfathered_contract_id,'findings',findings
    ) order by id) from subscription_review),'[]'::jsonb)
  )
  where p_as_of is not null and exists (select 1 from public.workspace_settings where workspace_id=p_workspace_id);
$$;

revoke all on function public.main_workspace_review_grandfathering(text,timestamptz) from public,anon,authenticated;
grant execute on function public.main_workspace_review_grandfathering(text,timestamptz) to service_role;

commit;
