-- Country and prices come from the server. Only the Edge service may resolve a provider ID.
create function public.plivex_checkout_v2(p_workspace text,p_plan text,p_country text,p_provider text,p_live boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare market jsonb; idx_json jsonb; currency text; tier text; cycle text; price_key text; provider_id text; amount bigint; idx integer;
begin
 if not public.plivex_plans_v2_enabled() or p_plan is null or p_plan !~ '^v2_(plus|pro|business)_(monthly|yearly)$'
 or p_live is null or p_country is null or p_provider is distinct from (case when p_country='IN' then 'cashfree' else 'paddle' end)
 then raise exception 'CHECKOUT_UNAVAILABLE'; end if;
 tier:=split_part(p_plan,'_',2); cycle:=split_part(p_plan,'_',3);
 select catalog->'markets'->p_country, (catalog->'tiers')::jsonb into market,idx_json from plivex_billing.release;
 currency:=market->>0;
 if currency is null or not exists(select 1 from public.workspace_settings where workspace_id=p_workspace and country_code=p_country
 and currency_code=case when p_country='AE' then 'AED' else currency end) then raise exception 'BILLING_COUNTRY_MISMATCH'; end if;
 select ord::integer-1 into idx from jsonb_array_elements_text(idx_json) with ordinality a(t,ord) where t=tier;
 amount:=(market->>idx)::bigint*(case when cycle='yearly' then 1000 else 100 end);
 if amount is null or amount<=0 then raise exception 'PRICE_UNAVAILABLE'; end if;
 if p_provider='paddle' then
  price_key:=p_country||'_'||upper(tier)||'_'||upper(cycle);
  execute 'select decrypted_secret::jsonb ->> $1 from vault.decrypted_secrets where name=$2' into provider_id
   using price_key,case when p_live then 'PLIVEX_PADDLE_PRICES_V2' else 'PLIVEX_PADDLE_PRICES_V2_SANDBOX' end;
  if provider_id is null or provider_id !~ '^pri_[a-z0-9]{26}$' then raise exception 'MISSING_PADDLE_PRICE'; end if;
 end if;
 return jsonb_build_object('id',p_plan,'name',initcap(tier)||' '||initcap(cycle),'tier',tier,
 'amountMinor',amount,'currency',currency,'period',case when cycle='monthly' then 'month' else 'year' end,'priceId',provider_id);
end $$;
revoke all on function public.plivex_checkout_v2(text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.plivex_checkout_v2(text,text,text,text,boolean) to service_role;

create function plivex_billing.order_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status::text<>'created' or new.provider not in ('cashfree','paddle') then return new; end if;
 if not public.plivex_plans_v2_enabled() then
  if new.plan_version=2 or new.plan_id like 'v2_%' then raise exception 'PLANS_NOT_RELEASED'; end if;
  return new;
 end if;
 if new.plan_version<>2 or new.plan_id is distinct from 'v2_'||new.tier::text||'_'||new.billing_period||'ly'
 or new.internal_plan_key is distinct from new.tier::text then raise exception 'STALE_CHECKOUT'; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.workspace_id,843));
 if exists(select 1 from public.subscriptions s where s.workspace_id=new.workspace_id and
   ((s.status::text='active' and s.expires_at>now() and s.tier::text<>'free') or
   (s.status::text='created' and s.created_at>now()-interval '30 minutes'))) then
  raise exception 'EXISTING_SUBSCRIPTION_OR_OPEN_CHECKOUT';
 end if;
 return new;
end $$;
revoke all on function plivex_billing.order_guard() from public,anon,authenticated;
create trigger v2_order_guard before insert on public.subscriptions for each row execute function plivex_billing.order_guard();

-- Expand the existing locked receipt functions without bypassing their signature,
-- currency, amount, event deduplication or paid-period checks.
do $$
declare proc record; original text; pattern text:='v_order.plan_id NOT IN (''basic_monthly'',''pro_monthly'',''basic_yearly'',''enterprise_yearly'')'; n int:=0;
begin
 for proc in select oid from pg_proc where pronamespace='public'::regnamespace and proname in ('apply_paddle_subscription_payment','apply_cashfree_subscription_payment') loop
  original:=pg_get_functiondef(proc.oid);
  if position(pattern in original)=0 then raise exception 'Unrecognized payment contract'; end if;
  execute replace(original,pattern,'('||pattern||' AND NOT (v_order.plan_version=2 AND v_order.plan_id ~ ''^v2_(plus|pro|business)_(monthly|yearly)$'' AND v_order.plan_id = ''v2_''||v_order.tier::text||''_''||v_order.billing_period||''ly''))');
  n:=n+1;
 end loop;
 if n<>2 then raise exception 'Missing receipt handlers'; end if;
end $$;

-- Keep the order's entitlement version on provider confirmation and renewals.
-- Reverting it to 1 makes Plus and Business fail the catalogue foreign key.
do $$
declare
 handler regprocedure:='public.apply_paddle_subscription_webhook_event(text,text,timestamptz,uuid,text,text,text,bigint,bigint,text,text,jsonb,text)'::regprocedure;
 original text:=pg_get_functiondef(handler);
 assignment text:='internal_plan_key=coalesce(internal_plan_key,tier::text),plan_version=1,updated_at=now()';
begin
 if position(assignment in original)=0 then raise exception 'Unrecognized Paddle event handler'; end if;
 execute replace(original,assignment,'internal_plan_key=coalesce(internal_plan_key,tier::text),updated_at=now()');
end $$;
