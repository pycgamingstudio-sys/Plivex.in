-- Plus preparation, per-country reviewed payroll and shared monthly receipts.
update plivex_billing.release set catalog=jsonb_set(jsonb_set(jsonb_set(
 jsonb_set(catalog,'{minimum,einvoice}','1'),'{minimum,eway}','1'),
 '{roadmap}',(catalog->'roadmap')-'einvoice'-'eway'),
 '{beta}','["einvoice","eway"]'::jsonb || (catalog->'beta')) where version=2;
update public.workspace_plan_entitlement_map set enabled=internal_plan_key in ('plus','pro','business','enterprise')
 where plan_version=2 and feature_key in ('einvoice','eway');
create or replace function plivex_billing.features(ws text,tier_key text) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(m.feature_key,case
 when m.feature_key in ('data.export','signed.view','sent.pay','links.open','audit.view','download_pdf','payroll.history') then true
 when r.catalog->'roadmap' ? m.feature_key then false
 when r.catalog->'indiaOnly' ? m.feature_key and c.country_code is distinct from 'IN' then false
 when m.feature_key='payroll' and coalesce(c.country_code,'') not in ('IN','AE','US','GB','CA','AU','SG') then false
 else coalesce(o.enabled,m.enabled) end),'{}')
 from public.workspace_plan_entitlement_map m cross join plivex_billing.release r
 left join public.workspace_settings c on c.workspace_id=ws
 left join lateral (select enabled from public.workspace_entitlement_overrides x where x.workspace_id=ws and x.feature_key=m.feature_key and x.starts_at<=now()
 and (x.expires_at is null or x.expires_at>now()) order by x.created_at desc limit 1) o on true
 where m.plan_version=2 and m.internal_plan_key=tier_key
$$;

-- A workspace can select a more specific IANA timezone in multi-zone countries.
alter table public.workspace_settings add column billing_timezone text;
create function plivex_billing.zone(ws text) returns text language sql stable security definer set search_path='' as $$
 select coalesce((select coalesce(s.billing_timezone, case s.country_code when 'IN' then 'Asia/Kolkata'
 when 'US' then 'America/New_York' when 'CA' then 'America/Toronto' when 'GB' then 'Europe/London'
 when 'AU' then 'Australia/Sydney' when 'AE' then 'Asia/Dubai' when 'SG' then 'Asia/Singapore' end)
 from public.workspace_settings s where s.workspace_id=ws),'UTC')
$$;
create function plivex_billing.document_month(ws text, ts timestamptz default now()) returns date
 language sql stable security definer set search_path='' as $$
 select date_trunc('month',ts at time zone plivex_billing.zone(ws))::date
$$;
create function plivex_billing.issued(row_data jsonb) returns boolean language sql immutable set search_path='' as $$
 select not coalesce((row_data->>'is_draft')::boolean,false)
 and lower(trim(coalesce(row_data->>'status',''))) not in ('draft','pending_approval','awaiting_approval','rejected')
$$;
create function plivex_billing.issue_document() returns trigger language plpgsql security definer set search_path='' as $$
declare ws text:=new.workspace_id; b date; used_now bigint;
begin
 if not public.plivex_plans_v2_enabled() then return new; end if;
 if tg_op='UPDATE' and (old.workspace_id is distinct from ws or old.id is distinct from new.id) then raise exception 'DOCUMENT_IDENTITY_CHANGED'; end if;
 if not plivex_billing.issued(to_jsonb(new)) then return new; end if;
 if tg_op='UPDATE' and plivex_billing.issued(to_jsonb(old)) then return new; end if;
 if not public.plan_feature_allowed(ws,tg_argv[0]) then raise exception 'PLAN_FEATURE_LOCKED|%',tg_argv[0]; end if;
 b:=plivex_billing.document_month(ws);
 perform pg_advisory_xact_lock(hashtextextended(ws,842));
 insert into plivex_billing.receipts values(ws,'documents',tg_table_name||':'||new.id,1,b) on conflict do nothing;
 if not found then return new; end if;
 insert into plivex_billing.meters values(ws,'documents',b,1)
 on conflict(workspace_id,resource,bucket) do update set used=plivex_billing.meters.used+1 returning used into used_now;
 perform plivex_billing.check_capacity(ws,'documents',1,used_now-1);
 return new;
end $$;
do $$
declare t text; feature text;
begin
 for t,feature in select * from (values ('invoices','invoices'),('quotations','quotations'),('sales_orders','orders'),
 ('purchase_orders','purchaseOrders'),('credit_debit_notes','notes'),('delivery_challans','challans')) a loop
 execute format('drop trigger zz_plivex_plan_v2 on public.%I',t);
 execute format('create trigger zz_plivex_plan_v2 before insert on public.%I for each row execute function plivex_billing.guard(%L,%L)',t,feature,'');
 execute format('create trigger v3_document after insert or update on public.%I for each row execute function plivex_billing.issue_document(%L)',t,feature);
 execute format($seed$insert into plivex_billing.receipts
 select workspace_id,'documents',%L||':'||id,1,plivex_billing.document_month(workspace_id,created_at)
 from public.%I d where workspace_id is not null and created_at is not null and plivex_billing.issued(to_jsonb(d))
 on conflict do nothing$seed$,t,t);
 end loop;
 insert into plivex_billing.meters select workspace_id,resource,bucket,sum(units) from plivex_billing.receipts where resource='documents'
 group by workspace_id,resource,bucket on conflict(workspace_id,resource,bucket) do update set used=excluded.used;
end $$;
create or replace function plivex_billing.usage(ws text) returns jsonb language plpgsql security definer set search_path='' as $$
declare cycle date:=public.workspace_cycle_start(ws); result jsonb; docs bigint:=0; n bigint; t text; k text;
begin
 select coalesce(jsonb_object_agg(resource,used),'{}') into result from plivex_billing.meters where workspace_id=ws and bucket=cycle;
 select coalesce(sum(used),0) into docs from plivex_billing.meters
 where workspace_id=ws and resource='documents' and bucket=plivex_billing.document_month(ws);
 for t,k in select * from (values ('clients','clients'),('stock','stock'),('warehouses','warehouses'),('workspace_hr_employees','employees'),
 ('workspace_custom_reports','reports'),('workspace_automation_rules','rules'),('recurring_invoice_schedules','recurring')) a loop
  execute format('select count(*) from public.%I where workspace_id=$1 %s',t,case k when 'employees' then 'and deleted_at is null and employment_status<>''terminated''' when 'rules' then 'and is_active' when 'recurring' then 'and status::text=''active''' else '' end) into n using ws;
  result:=result||jsonb_build_object(k,n);
 end loop;
 return jsonb_build_object('storageGB',(select coalesce(sum(size_bytes),0)/1000000000::numeric from public.workspace_documents where workspace_id=ws),'nova',0,'emails',0,'ocr',0,'runs',0,'signatures',0)||result||jsonb_build_object('documents',docs,'invoices',docs,'quotations',docs,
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
 'documentResetsAt',(plivex_billing.document_month(p_workspace_id)+interval '1 month') at time zone plivex_billing.zone(p_workspace_id),
 'resetsAt',(public.workspace_cycle_start(p_workspace_id)+interval '1 month') at time zone 'Asia/Kolkata');
end $$;

revoke all on function plivex_billing.zone(text),plivex_billing.document_month(text,timestamptz),
 plivex_billing.issued(jsonb),plivex_billing.issue_document() from public,anon,authenticated;
-- Preserve v1 rollback without checking every unrelated counter on v2 inserts.
do $$
declare original text; marker text:='  -- Serialize all business writes';
begin
 if to_regprocedure('public.guard_workspace_over_limit_write()') is not null then
  original:=pg_get_functiondef('public.guard_workspace_over_limit_write()'::regprocedure);
  if position(marker in original)=0 then raise exception 'Unexpected v1 quota guard'; end if;
  execute replace(original,marker,'  if public.plivex_plans_v2_enabled() then return new; end if;'||chr(10)||marker);
 end if;
end $$;

create function plivex_billing.protect_zone() returns trigger language plpgsql set search_path='' as $$
begin
 if new.billing_timezone is not null and not exists(select 1 from pg_timezone_names where name=new.billing_timezone)
 then raise exception 'INVALID_BILLING_ZONE'; end if;
 if tg_op='UPDATE' and new.billing_timezone is distinct from old.billing_timezone and current_user not in ('postgres','service_role')
 then raise exception 'BILLING_ZONE_CHANGE_REQUIRES_REVIEW'; end if;
 return new;
end $$;
create trigger protect_billing_zone before insert or update of billing_timezone on public.workspace_settings
 for each row execute function plivex_billing.protect_zone();

-- Keep the existing stock ledger and manager check. A negative balance is
-- exceptional even for an unlimited item catalogue.
create function plivex_billing.stock_exception() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.quantity<0 and (tg_op='INSERT' or new.quantity<old.quantity) then
  if not exists(select 1 from public.workspace_settings where workspace_id=new.workspace_id and allow_negative_stock)
  then raise exception 'insufficient_stock' using errcode='23514'; end if;
  insert into plivex_billing.events(workspace_id,kind,detail)
  values(new.workspace_id,'negative_stock',jsonb_build_object('item',new.id,'quantity',new.quantity));
 end if;
 return new;
end $$;
revoke all on function plivex_billing.stock_exception() from public,anon,authenticated;
create trigger audit_negative_stock after insert or update of quantity on public.stock
 for each row execute function plivex_billing.stock_exception();
