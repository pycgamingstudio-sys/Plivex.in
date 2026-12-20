-- Prepare the next entitlement version without modifying settlement or access.
create schema if not exists plivex_billing;
revoke all on schema plivex_billing from public,anon,authenticated;
create table if not exists plivex_billing.assignments (
 subscription_id text primary key, workspace_id text not null, source_tier text not null,
 target_tier text not null, paid_until timestamptz not null, assigned_at timestamptz not null default now(),
 check ((source_tier,target_tier) in (('basic','plus'),('pro','pro'),('free','free')))
);
revoke all on plivex_billing.assignments from public,anon,authenticated;
create or replace function plivex_billing.assign_active() returns void language sql security definer set search_path='' as $$
 insert into plivex_billing.assignments as a(subscription_id,workspace_id,source_tier,target_tier,paid_until)
 select id::text,workspace_id,tier::text,case tier::text when 'basic' then 'plus' else tier::text end,expires_at
 from public.subscriptions where status::text='active' and expires_at>now() and plan_version=1
 and tier::text in ('free','basic','pro') and refunded_at is null
 on conflict(subscription_id) do update set source_tier=excluded.source_tier,target_tier=excluded.target_tier,
 workspace_id=excluded.workspace_id,paid_until=excluded.paid_until,assigned_at=now()
 where (a.source_tier,a.workspace_id,a.paid_until) is distinct from (excluded.source_tier,excluded.workspace_id,excluded.paid_until)
$$;
revoke all on function plivex_billing.assign_active() from public,anon,authenticated;
select plivex_billing.assign_active();
