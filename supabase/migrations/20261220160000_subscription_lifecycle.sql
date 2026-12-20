-- One outstanding instruction per subscription. No credentials or payment method details.
create table plivex_billing.changes (
 id uuid primary key, subscription_id uuid not null references public.subscriptions(id),
 displaced uuid references plivex_billing.changes(id), actor uuid not null, operation text not null check(operation in ('upgrade','downgrade','enable','stop')),
 from_plan text not null, target text not null, paid_until timestamptz not null,
 amount_due bigint not null check(amount_due>=0), recurring bigint not null check(recurring>0),
 state text not null check(state in ('processing','scheduled','completed','failed')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index billing_one_pending on plivex_billing.changes(subscription_id) where state in ('processing','scheduled');
create table plivex_billing.settlements (
 provider text not null, receipt text not null, subscription_id uuid not null references public.subscriptions(id),
 operation text not null, amount bigint not null, paid_until timestamptz not null, created_at timestamptz not null default now(),
 primary key(provider,receipt)
);
revoke all on plivex_billing.changes,plivex_billing.settlements from public,anon,authenticated;

-- Keep the original entitlement until the paid boundary even if collection is early.
create table plivex_billing.prepaid_access (
 subscription_id uuid primary key references public.subscriptions(id), previous_tier text not null,
 previous_plan text not null, starts_at timestamptz not null, ends_at timestamptz not null
);
revoke all on plivex_billing.prepaid_access from public,anon,authenticated;
create or replace function plivex_billing.effective(ws text) returns table(tier text,starts timestamptz,ends timestamptz,trial boolean,plan_id text)
language sql stable security definer set search_path='' as $$
 select t,st,en,tr,pid from (
 select case when s.tier::text='basic' then 'plus' else s.tier::text end t,s.started_at st,s.expires_at en,false tr,s.plan_id pid,
 case s.tier::text when 'enterprise' then 5 when 'business' then 4 when 'pro' then 3 when 'free' then 0 else 2 end rank
 from public.subscriptions s where s.workspace_id=ws and s.status::text='active' and not coalesce(s.provider_paused,false)
 and s.started_at<=now() and s.expires_at>now() and s.refunded_at is null
 union all select a.previous_tier,a.starts_at,a.ends_at,false,a.previous_plan,
 case a.previous_tier when 'business' then 4 when 'pro' then 3 else 2 end
 from plivex_billing.prepaid_access a join public.subscriptions s on s.id=a.subscription_id
 where s.workspace_id=ws and a.starts_at<=now() and a.ends_at>now() and s.status::text='active'
 and not coalesce(s.provider_paused,false) and s.refunded_at is null
 union all select 'pro',starts,ends,true,'trial',1 from plivex_billing.trials where workspace_id=ws and stopped is null and now()>=starts and now()<ends
 union all select 'free',null,null,false,'free',0
 ) result order by rank desc,en desc nulls last,pid limit 1
$$;

-- Only the authenticated Edge handler can reserve a change or apply a signed payment.
create function public.plivex_billing_transition(p_id uuid,p_action text,p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s public.subscriptions%rowtype; c plivex_billing.changes%rowtype; q jsonb;
 rid uuid:=(p_args->>'request')::uuid; actor_id uuid:=(p_args->>'actor')::uuid;
 op text:=p_args->>'operation'; ref text:=p_args->>'reference'; target_id text:=p_args->>'target';
 paid bigint:=(p_args->>'paid')::bigint; receipt_id text:=p_args->>'receipt';
 next_end timestamptz; new_start timestamptz; is_renew boolean:=p_action='renew'; provider_key text;
begin
 select * into strict s from public.subscriptions where id=p_id for update;
 if s.plan_version is distinct from 2 or s.provider is null or s.provider not in ('paddle','cashfree')
 or s.status::text<>'active' or s.refunded_at is not null or coalesce(s.provider_paused,false)
 or not public.plivex_plans_v2_enabled() then raise exception 'NOT_MANAGEABLE'; end if;
 select * into c from plivex_billing.changes where subscription_id=p_id and state in ('processing','scheduled') for update;
 if p_action='read' then return coalesce(to_jsonb(c),'{}'::jsonb); end if;
 if p_action='reserve' then
  if not exists(select 1 from public.profiles where id=actor_id and workspace_id=s.workspace_id and role::text in ('owner','admin'))
    or s.started_at>now() or s.expires_at<=now() or s.plan_id is distinct from p_args->>'from'
    or s.expires_at is distinct from (p_args->>'until')::timestamptz
    or s.provider_subscription_id is distinct from ref then raise exception 'STALE_SUBSCRIPTION'; end if;
  if c.state='scheduled' and op='stop' then
   update plivex_billing.changes set state='failed',updated_at=now() where id=c.id;
  elsif c.id is not null then raise exception 'CHANGE_PENDING'; end if;
  if op='downgrade' and ref is null then raise exception 'NOT_ENROLLED'; end if;
  if op='enable' and (s.provider<>'cashfree' or ref is not null) then raise exception 'ALREADY_ENROLLED'; end if;
  if op='stop' and ref is null then raise exception 'NOT_ENROLLED'; end if;
  q:=public.plivex_checkout_v2(s.workspace_id,target_id,s.country_code,s.provider,(p_args->>'live')::boolean);
  if q->>'period' is distinct from s.billing_period or q->>'currency' is distinct from s.currency
   or (q->>'amountMinor')::bigint is distinct from (p_args->>'recurring')::bigint
   or (op in ('enable','stop') and target_id<>s.plan_id)
   or (op='upgrade' and (q->>'amountMinor')::bigint<=s.amount_minor_units)
   or (op='downgrade' and (q->>'amountMinor')::bigint>=s.amount_minor_units)
   then raise exception 'INVALID_QUOTE'; end if;
  insert into plivex_billing.changes(id,subscription_id,actor,operation,from_plan,target,paid_until,amount_due,recurring,state,displaced)
   values(rid,p_id,actor_id,op,s.plan_id,target_id,s.expires_at,(p_args->>'due')::bigint,(q->>'amountMinor')::bigint,'processing',c.id);
 elsif p_action in ('schedule','enabled','stopped','failed') then
  if c.id is null or c.id is distinct from rid or c.state<>'processing' then raise exception 'STALE_CHANGE'; end if;
  if p_action='enabled' and c.operation='enable' and ref='pv_'||replace(rid::text,'-','') then
   update public.subscriptions set provider_subscription_id=ref,cancel_at_period_end=false,cancellation_requested_at=null,updated_at=now() where id=p_id;
  elsif p_action='stopped' and c.operation='stop' then
   update public.subscriptions set cancel_at_period_end=true,cancellation_requested_at=now(),
    provider_subscription_id=case when provider='cashfree' then null else provider_subscription_id end,updated_at=now() where id=p_id;
  elsif p_action='schedule' and c.operation='downgrade' then null;
  elsif p_action<>'failed' then raise exception 'INVALID_TRANSITION'; end if;
  update plivex_billing.changes set state=case p_action when 'failed' then 'failed' when 'schedule' then 'scheduled' else 'completed' end,updated_at=now() where id=rid;
  if p_action='failed' and c.displaced is not null then
   update plivex_billing.changes set state='scheduled',updated_at=now()
    where id=c.displaced and subscription_id=p_id and operation='downgrade';
  end if;
 elsif p_action in ('upgrade','renew') then
  if nullif(receipt_id,'') is null or paid is null or paid<0 or s.currency is distinct from p_args->>'currency'
   or ref is distinct from s.provider_subscription_id then raise exception 'PAYMENT_MISMATCH'; end if;
  if exists(select from plivex_billing.settlements where provider=s.provider and receipt=receipt_id and subscription_id=p_id and amount=paid)
    then return '{"duplicate":true}'; end if;
  if exists(select from public.payment_logs where provider=s.provider and provider_payment_id=receipt_id) then raise exception 'REUSED_RECEIPT'; end if;
  if is_renew then
   if ref is null or coalesce(s.cancel_at_period_end,false) or (c.id is not null and c.state<>'scheduled') then raise exception 'RENEWAL_BLOCKED'; end if;
   if target_id is distinct from coalesce(c.target,s.plan_id) then raise exception 'WRONG_PLAN'; end if;
   new_start:=coalesce((p_args->>'start')::timestamptz,s.expires_at);
   if new_start<s.expires_at and s.expires_at>now() and new_start>=s.expires_at-interval '2 days' then new_start:=s.expires_at; end if;
   next_end:=coalesce((p_args->>'end')::timestamptz,new_start+case s.billing_period when 'year' then interval '1 year' else interval '1 month' end);
   if abs(extract(epoch from new_start-s.expires_at))>172800 or new_start>now()+interval '2 days'
    or next_end<=now() or abs(extract(epoch from next_end-(new_start+case s.billing_period when 'year' then interval '1 year' else interval '1 month' end)))>259200
    then raise exception 'WRONG_PERIOD'; end if;
  else
   if c.id is null or c.id is distinct from rid or c.operation<>'upgrade' or c.state<>'processing' or c.target is distinct from target_id
     or c.paid_until<>s.expires_at or c.from_plan<>s.plan_id or s.expires_at<=now()
     or (s.provider='cashfree' and paid<>c.amount_due) or (s.provider='paddle' and paid>c.amount_due)
     then raise exception 'UPGRADE_MISMATCH'; end if;
   next_end:=s.expires_at; new_start:=s.started_at;
  end if;
  q:=public.plivex_checkout_v2(s.workspace_id,target_id,s.country_code,s.provider,(p_args->>'live')::boolean);
  if q->>'currency' is distinct from s.currency or q->>'period' is distinct from s.billing_period
   or (s.provider='paddle' and q->>'priceId' is distinct from p_args->>'price')
   or (is_renew and ((p_args->>'subtotal')::bigint is distinct from (q->>'amountMinor')::bigint or paid<(q->>'amountMinor')::bigint))
   then raise exception 'RECEIPT_MISMATCH'; end if;
  if is_renew and s.expires_at>now() then
   insert into plivex_billing.prepaid_access values(s.id,s.tier::text,s.plan_id,s.started_at,s.expires_at)
   on conflict(subscription_id) do update set previous_tier=excluded.previous_tier,previous_plan=excluded.previous_plan,
    starts_at=excluded.starts_at,ends_at=excluded.ends_at;
  end if;
  insert into plivex_billing.settlements(provider,receipt,subscription_id,operation,amount,paid_until)
   values(s.provider,receipt_id,s.id,p_action,paid,next_end);
  update public.subscriptions set tier=(q->>'tier')::public.plan_tier,internal_plan_key=q->>'tier',plan_id=target_id,plan=target_id,plan_name=q->>'name',
   amount_minor_units=(q->>'amountMinor')::bigint,amount_major=(q->>'amountMinor')::numeric/100,amount=(q->>'amountMinor')::bigint/100,
   amount_paise=case when s.provider='cashfree' then (q->>'amountMinor')::bigint else null end,
   started_at=new_start,expires_at=next_end,provider_payment_id=receipt_id,payment_status='success',grace_until=null,
   provider_payment_status='SUCCESS',provider_state_reconciled_at=now(),updated_at=now() where id=p_id;
  insert into public.payment_logs(user_id,user_email,workspace_id,txnid,subscription_id,provider,gateway,currency,country_code,billing_period,
   plan_id,plan_name,tier,amount,amount_minor_units,amount_major,locale_code,status,outcome,hash_verified,provider_status,gateway_status,
   provider_payment_id,raw,verified_at,message,source)
  values(s.user_id,s.user_email,s.workspace_id,receipt_id,s.id,s.provider,s.provider,s.currency,s.country_code,s.billing_period,
   target_id,q->>'name',q->>'tier',paid,paid,paid::numeric/100,s.locale_code,'success','applied',true,'SUCCESS','SUCCESS',
   receipt_id,'{}',now(),p_action,s.provider||'-webhook');
  update plivex_billing.changes set state='completed',updated_at=now() where id=c.id;
 else raise exception 'UNKNOWN_OPERATION'; end if;
 insert into plivex_billing.events(workspace_id,kind,detail,actor) values(s.workspace_id,p_action,
 jsonb_build_object('subscription',p_id,'request',coalesce(rid,c.id),'target',target_id,'paid',paid),coalesce(actor_id,c.actor));
 return '{"ok":true}'::jsonb;
end $$;
revoke all on function public.plivex_billing_transition(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.plivex_billing_transition(uuid,text,jsonb) to service_role;

create function public.plivex_change_lookup(p_request uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(c) from plivex_billing.changes c where id=p_request
$$;
revoke all on function public.plivex_change_lookup(uuid) from public,anon,authenticated;
grant execute on function public.plivex_change_lookup(uuid) to service_role;

-- A late bank debit must never race a second checkout.
create function plivex_billing.block_duplicate_renewal() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.plan_version=2 and new.status::text='created' then
  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id,843));
  if exists(select from public.subscriptions s where s.workspace_id=new.workspace_id and s.status::text='active'
   and s.provider_subscription_id is not null and not coalesce(s.cancel_at_period_end,false)
   and s.refunded_at is null and s.expires_at>now()-interval '7 days')
   then raise exception 'RENEWAL_IN_PROGRESS'; end if;
 end if;
 return new;
end $$;
revoke all on function plivex_billing.block_duplicate_renewal() from public,anon,authenticated;
create trigger v2_pending_renewal before insert on public.subscriptions for each row execute function plivex_billing.block_duplicate_renewal();
