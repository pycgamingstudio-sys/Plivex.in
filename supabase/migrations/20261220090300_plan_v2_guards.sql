-- All grants remain on the existing public access functions. Store pre-cutover
-- definitions privately so an inactive release preserves the running contract.
do $$
declare f regprocedure; body text;
begin
 foreach f in array array['public.get_access_status(text)'::regprocedure,'public.current_plan(text)'::regprocedure,
 'public.plan_feature_allowed(text,text)'::regprocedure,'public.main_workspace_has_entitlement(text,text)'::regprocedure] loop
  body:=pg_get_functiondef(f);
  execute replace(body,'FUNCTION public.','FUNCTION plivex_billing.prior_');
 end loop;
end $$;

create or replace function public.current_plan(p_workspace_id text) returns text language sql stable security definer set search_path='' as $$
 select case when public.plivex_plans_v2_enabled() then (select tier from plivex_billing.effective(p_workspace_id))
 else plivex_billing.prior_current_plan(p_workspace_id) end
$$;
create or replace function public.plan_feature_allowed(p_workspace_id text,p_feature text) returns boolean language sql stable security definer set search_path='' as $$
 select case when public.plivex_plans_v2_enabled() then
 coalesce((plivex_billing.features(p_workspace_id,public.current_plan(p_workspace_id))->>p_feature)::boolean,false)
 else plivex_billing.prior_plan_feature_allowed(p_workspace_id,p_feature) end
$$;
create or replace function public.main_workspace_has_entitlement(p_workspace_id text,p_feature_key text) returns boolean language sql security definer set search_path='' as $$
 select case when public.plivex_plans_v2_enabled() then public.plan_feature_allowed(p_workspace_id,p_feature_key)
 else plivex_billing.prior_main_workspace_has_entitlement(p_workspace_id,p_feature_key) end
$$;

create function plivex_billing.usage(ws text) returns jsonb language plpgsql security definer set search_path='' as $$
declare cycle date:=public.workspace_cycle_start(ws); result jsonb; docs bigint:=0; n bigint; t text; k text;
begin
 select coalesce(jsonb_object_agg(resource,used),'{}') into result from plivex_billing.meters where workspace_id=ws and bucket=cycle;
 foreach t in array array['invoices','quotations','sales_orders','purchase_orders','credit_debit_notes'] loop
  execute format('select count(*) from public.%I where workspace_id=$1 and created_at>=($2::timestamp at time zone ''Asia/Kolkata'') and created_at<(($2+interval ''1 month'') at time zone ''Asia/Kolkata'')',t) into n using ws,cycle;
  docs:=docs+n;
 end loop;
 for t,k in select * from (values ('clients','clients'),('stock','stock'),('warehouses','warehouses'),('workspace_hr_employees','employees'),
 ('workspace_custom_reports','reports'),('workspace_automation_rules','rules'),('recurring_invoice_schedules','recurring')) a loop
  execute format('select count(*) from public.%I where workspace_id=$1 %s',t,case k when 'rules' then 'and is_active' when 'recurring' then 'and status::text=''active''' else '' end) into n using ws;
  result:=result||jsonb_build_object(k,n);
 end loop;
 return jsonb_build_object('nova',0,'emails',0,'ocr',0,'runs',0,'signatures',0)||result||jsonb_build_object('documents',docs,'invoices',docs,'quotations',docs,
 'team_members',1+count(*) filter(where role::text<>'accountant'),'accountants',count(*) filter(where role::text='accountant'))
 from public.workspace_members where workspace_id=ws and status::text in ('invited','accepted','active') and (user_id is null or user_id is distinct from owner_id);
end $$;

create or replace function public.get_access_status(p_workspace_id text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s record; l jsonb;
begin
 if not public.plivex_plans_v2_enabled() then return plivex_billing.prior_get_access_status(p_workspace_id); end if;
 if auth.role() is distinct from 'service_role' and not exists(select 1 from public.profiles where id=auth.uid() and workspace_id=p_workspace_id)
 then raise exception 'WORKSPACE_ACCESS_DENIED' using errcode='42501'; end if;
 select * into s from plivex_billing.effective(p_workspace_id);
 l:=plivex_billing.limits(p_workspace_id,s.tier);
 return jsonb_build_object('planVersion',2,'countryCode',(select country_code from public.workspace_settings where workspace_id=p_workspace_id),'plan',s.tier,'planName',initcap(s.tier),'planId',s.plan_id,'startedAt',s.starts,'expiresAt',s.ends,
 'trialActive',s.trial,'features',plivex_billing.features(p_workspace_id,s.tier),'usage',plivex_billing.usage(p_workspace_id),
 'limits',l||jsonb_build_object('invoices',l->'documents','quotations',l->'documents'),
 'resetsAt',(public.workspace_cycle_start(p_workspace_id)+interval '1 month') at time zone 'Asia/Kolkata');
end $$;

create function plivex_billing.check_capacity(ws text,resource_key text,amount bigint,used bigint) returns void
language plpgsql security definer set search_path='' as $$
declare cap numeric; is_monthly boolean;
begin
 cap:=(plivex_billing.limits(ws,public.current_plan(ws))->>resource_key)::numeric;
 select catalog->'monthly' ? resource_key into is_monthly from plivex_billing.release;
 if cap is null or amount is null or amount<=0 or used is null or used<0 then raise exception 'INVALID_METER'; end if;
 if cap<>-1 and used+amount>floor(cap*(case when is_monthly then 1.10 else 1 end)) then
 raise exception 'PLAN_LIMIT_REACHED|%|%|%',resource_key,used,cap; end if;
end $$;

create function public.plivex_consume_v2(ws text,resource_key text,amount bigint,request_key text) returns bigint
language plpgsql security definer set search_path='' as $$
declare bucket_start date; previous bigint; current_usage bigint;
begin
 if not public.plivex_plans_v2_enabled() or resource_key not in ('nova','ocr','emails','runs','signatures')
 or nullif(trim(ws),'') is null or nullif(trim(request_key),'') is null or length(request_key)>180 then raise exception 'INVALID_METER'; end if;
 perform pg_advisory_xact_lock(hashtextextended(ws,842));
 bucket_start:=public.workspace_cycle_start(ws);
 select units into previous from plivex_billing.receipts r where r.workspace_id=ws and r.resource=resource_key and r.request_key=plivex_consume_v2.request_key;
 select coalesce(sum(used),0) into current_usage from plivex_billing.meters where workspace_id=ws and resource=resource_key and bucket=bucket_start;
 if previous is not null then
  if previous<>amount then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  return current_usage;
 end if;
 perform plivex_billing.check_capacity(ws,resource_key,amount,current_usage);
 insert into plivex_billing.receipts values(ws,resource_key,request_key,amount,bucket_start);
 insert into plivex_billing.meters values(ws,resource_key,bucket_start,amount)
 on conflict(workspace_id,resource,bucket) do update set used=plivex_billing.meters.used+excluded.used;
 return current_usage+amount;
end $$;
revoke all on function public.plivex_consume_v2(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.plivex_consume_v2(text,text,bigint,text) to service_role;

create function plivex_billing.guard() returns trigger language plpgsql security definer set search_path='' as $$
declare ws text:=new.workspace_id; k text:=tg_argv[0]; resource_key text:=tg_argv[1]; used bigint;
begin
 if not public.plivex_plans_v2_enabled() then return new; end if;
 if ws is null then raise exception 'WORKSPACE_REQUIRED'; end if;
 if tg_table_name='workspace_members' then
  if new.user_id is not distinct from new.owner_id or new.status::text not in ('invited','accepted','active') then return new; end if;
  if tg_op='UPDATE' and old.role=new.role and old.status::text in ('invited','accepted','active') then return new; end if;
  if new.role::text='accountant' then resource_key:='accountants'; k:='accountant'; end if;
 end if;
 if not public.plan_feature_allowed(ws,k) then raise exception 'PLAN_FEATURE_LOCKED|%',k; end if;
 if resource_key='' then return new; end if;
 if resource_key in ('signatures','runs') then perform public.plivex_consume_v2(ws,resource_key,1,new.id::text); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(ws,842));
 used:=(plivex_billing.usage(ws)->>resource_key)::bigint;
 perform plivex_billing.check_capacity(ws,resource_key,1,used);
 return new;
end $$;
-- The original trigger still resolves identity, assignment and deduplication.
do $$
declare body text; t text; k text; meter text; marker text:='  v_plan := public.current_plan(v_ws);';
begin
 body:=pg_get_functiondef('public.enforce_plan_limit()'::regprocedure);
 if position(marker in body)=0 then raise exception 'Unexpected plan limit function'; end if;
 execute replace(body,marker,$replace$
  if public.plivex_plans_v2_enabled() then
    if TG_TABLE_NAME='invoices' and upper(coalesce(to_jsonb(new)->>'currency',''))<>(select currency_code from public.workspace_settings where workspace_id=v_ws)
       and not public.plan_feature_allowed(v_ws,'multi_currency') then raise exception 'PLAN_FEATURE_LOCKED|multi_currency'; end if;
    v_client_id:=to_jsonb(new)->>'client_id';
    if nullif(v_client_id,'') is not null then
      execute format('select exists(select 1 from public.%I where workspace_id=$1 and client_id=$2)',TG_TABLE_NAME) into v_dup using v_ws,v_client_id::uuid;
      if v_dup then return null; end if;
    end if;
    return new;
  end if;
$replace$||marker);
 for t,k,meter in select * from (values
 ('invoices','invoices','documents'),('quotations','quotations','documents'),('sales_orders','orders','documents'),
 ('purchase_orders','purchaseOrders','documents'),('credit_debit_notes','notes','documents'),('delivery_challans','challans',''),
 ('warehouse_bins','inventoryWorkspace',''),('warehouses','inventoryWorkspace','warehouses'),('stock_transfers','inventoryWorkspace',''),
 ('stock','stock','stock'),('clients','crm','clients'),('leads','leads',''),('workspace_members','team','team_members'),
 ('workspace_custom_reports','reports.custom','reports'),('workspace_hr_employees','hr','employees'),('workspace_hr_payroll_runs','payroll',''),
 ('workspace_expense_claims','claims',''),('workspace_tasks','tasks',''),('workspace_approval_requests','approvals',''),
 ('workspace_automation_rules','automations','rules'),('workspace_automation_runs','automations','runs'),
 ('workspace_contracts','contracts',''),('workspace_contract_signature_requests','signature','signatures'),
 ('workspace_marketing_campaigns','campaigns',''),('workspace_support_tickets','tickets',''),
 ('inventory_serial_units','serial',''),('supplier_purchase_bills','purchases',''),('purchase_receipts','receipts',''),
 ('public_api_keys','api',''),('recurring_invoice_schedules','recurring','recurring')) mappings loop
  execute format('create trigger zz_plivex_plan_v2 before %s on public.%I for each row execute function plivex_billing.guard(%L,%L)',
   case when t='workspace_members' then 'insert or update of role,status' else 'insert' end,t,k,meter);
 end loop;
end $$;
revoke all on all functions in schema plivex_billing from public,anon,authenticated;
