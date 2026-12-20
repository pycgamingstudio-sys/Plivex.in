-- Inert until release after notification, sandbox and provider checks.
create schema plivex_billing;
revoke all on schema plivex_billing from public,anon,authenticated;
create table plivex_billing.release (
 version smallint primary key check(version=2), catalog jsonb not null,
 enabled boolean not null default false, launched_at timestamptz, check(not enabled or launched_at is not null)
);
insert into plivex_billing.release(version,catalog) values (2,$catalog${
 "tiers": [
  "free",
  "plus",
  "pro",
  "business",
  "enterprise"
 ],
 "names": [
  "Free",
  "Plus",
  "Pro",
  "Business",
  "Enterprise"
 ],
 "markets": {
  "IN": [
   "INR",
   499,
   1299,
   2999,
   7999,
   149
  ],
  "US": [
   "USD",
   15,
   35,
   79,
   249,
   5
  ],
  "GB": [
   "GBP",
   12,
   29,
   65,
   199,
   4
  ],
  "AE": [
   "USD",
   15,
   35,
   79,
   899,
   19
  ],
  "CA": [
   "CAD",
   20,
   48,
   109,
   339,
   7
  ],
  "AU": [
   "AUD",
   23,
   53,
   119,
   379,
   8
  ],
  "SG": [
   "SGD",
   20,
   47,
   105,
   329,
   7
  ]
 },
 "limits": {
  "team_members": [
   1,
   3,
   5,
   15,
   -1
  ],
  "accountants": [
   1,
   1,
   2,
   5,
   -1
  ],
  "documents": [
   30,
   300,
   1500,
   10000,
   null
  ],
  "clients": [
   50,
   -1,
   -1,
   -1,
   -1
  ],
  "stock": [
   50,
   -1,
   -1,
   -1,
   -1
  ],
  "warehouses": [
   0,
   1,
   3,
   10,
   -1
  ],
  "entities": [
   1,
   1,
   1,
   3,
   -1
  ],
  "employees": [
   0,
   0,
   0,
   25,
   null
  ],
  "nova": [
   20,
   300,
   1500,
   6000,
   null
  ],
  "ocr": [
   5,
   30,
   200,
   1000,
   null
  ],
  "signatures": [
   0,
   0,
   20,
   100,
   null
  ],
  "emails": [
   0,
   0,
   2000,
   10000,
   null
  ],
  "rules": [
   0,
   0,
   10,
   50,
   null
  ],
  "runs": [
   0,
   0,
   2000,
   20000,
   null
  ],
  "storageGB": [
   0.5,
   5,
   25,
   100,
   null
  ],
  "views": [
   2,
   5,
   20,
   -1,
   -1
  ],
  "reports": [
   0,
   3,
   10,
   -1,
   -1
  ],
  "recurring": [
   0,
   5,
   50,
   -1,
   -1
  ],
  "templates": [
   2,
   5,
   -1,
   -1,
   -1
  ],
  "csvRows": [
   100,
   -1,
   -1,
   -1,
   -1
  ],
  "pins": [
   6,
   6,
   6,
   6,
   6
  ]
 },
 "minimum": {
  "invoice.issue": 0,
  "invoices": 0,
  "quotations": 0,
  "quote.convert": 0,
  "download_pdf": 0,
  "save": 0,
  "print": 0,
  "secure_link": 0,
  "whatsapp_share": 0,
  "phone.sms": 0,
  "phone.email": 0,
  "payment_reminders": 0,
  "reminders": 0,
  "crm": 0,
  "catalog": 0,
  "expenses": 0,
  "stock": 0,
  "money.summary": 0,
  "invoice.tax": 0,
  "reports": 0,
  "sales.outstanding": 0,
  "nova": 0,
  "ocr": 0,
  "vault": 0,
  "imports": 0,
  "docs": 0,
  "profile": 0,
  "settings": 0,
  "billing": 0,
  "security": 0,
  "two_factor": 0,
  "activity": 0,
  "audit.view": 0,
  "owner": 0,
  "help": 0,
  "peopleWork": 0,
  "integrations": 0,
  "base_currency": 0,
  "workspace_currency": 0,
  "data.export": 0,
  "signed.view": 0,
  "sent.pay": 0,
  "links.open": 0,
  "payroll.history": 0,
  "dark_mode": 0,
  "languages": 0,
  "nova.sparkle": 0,
  "accountant": 0,
  "orders": 1,
  "challans": 1,
  "notes": 1,
  "recurring": 1,
  "remove_footer": 1,
  "reminders.auto": 1,
  "payment.links": 1,
  "portal": 1,
  "leads": 1,
  "lead_pipeline": 1,
  "suppliers": 1,
  "purchases": 1,
  "inventory.variants": 1,
  "inventory.barcodes": 1,
  "inventory.alerts": 1,
  "inventoryWorkspace": 1,
  "books": 1,
  "banking": 1,
  "payments": 1,
  "taxSummary": 1,
  "gst": 1,
  "gstr1_export": 1,
  "gstr3b": 1,
  "team": 1,
  "team_management": 1,
  "tasks": 1,
  "reports.collections": 1,
  "reports.custom": 1,
  "usage": 1,
  "brief": 1,
  "signals": 1,
  "email": 1,
  "premium_designs": 2,
  "custom_logo": 2,
  "whatsapp.receipts": 2,
  "whatsapp.reminders": 2,
  "portal.support": 2,
  "contracts": 2,
  "signature": 2,
  "crm.pipelines": 2,
  "pipelines": 2,
  "crm.scoring": 2,
  "crm.forecast": 2,
  "crm.forms": 2,
  "campaigns": 2,
  "tickets": 2,
  "purchaseOrders": 2,
  "receipts": 2,
  "banking.rules": 2,
  "multi_currency": 2,
  "finance": 2,
  "gst.itc": 2,
  "gst.calendar": 2,
  "gst.qrmp": 2,
  "tds": 2,
  "einvoice": 2,
  "eway": 2,
  "taxRules": 2,
  "approvals": 2,
  "tasks.team": 2,
  "brief.delivery": 2,
  "nova.queue": 2,
  "nova.whatsapp": 2,
  "whatsapp": 2,
  "automations": 2,
  "imports.formats": 2,
  "templates.custom": 3,
  "crm.assignment": 3,
  "campaigns.whatsapp": 3,
  "tickets.intake": 3,
  "tickets.automation": 3,
  "suppliers.portal": 3,
  "serial": 3,
  "inventory.forecast": 3,
  "banking.approvals": 3,
  "budgets": 3,
  "profitability": 3,
  "entities": 3,
  "enterprise.consolidation": 3,
  "claims": 3,
  "einvoice.bulk": 3,
  "roles.custom": 3,
  "roles.branch": 3,
  "enterprise.approvals": 3,
  "projects": 3,
  "hr": 3,
  "payroll": 3,
  "analytics": 3,
  "nova.agents": 3,
  "nova.scheduled": 3,
  "imports.assisted": 3,
  "api": 3,
  "api.requests": 3,
  "webhooks": 3,
  "mcp": 3,
  "shopify": 3,
  "stores": 3,
  "security.enforce": 3,
  "google.sso": 3,
  "enterprise.audit_export": 3,
  "enterprise.security_setup": 3,
  "policies": 3,
  "backups": 3,
  "markets": 3,
  "enterprise": 3,
  "saml": 4,
  "oidc": 4,
  "sandbox": 4
 },
 "monthly": [
  "documents",
  "nova",
  "ocr",
  "signatures",
  "emails",
  "runs"
 ],
 "indiaOnly": [
  "gst",
  "gstr1_export",
  "gstr3b",
  "gst.itc",
  "gst.calendar",
  "gst.qrmp",
  "tds",
  "einvoice",
  "einvoice.bulk",
  "eway"
 ],
 "roadmap": [
  "einvoice",
  "einvoice.bulk",
  "eway",
  "saml",
  "oidc",
  "bank.feeds",
  "foreign.returns"
 ],
 "beta": [
  "tds",
  "payroll",
  "gstr1_export",
  "nova.whatsapp",
  "whatsapp",
  "ocr"
 ],
 "audit": [
  "30 days",
  "90 days",
  "1 year",
  "3 years",
  "Contract"
 ],
 "support": [
  "Help center",
  "Email · 48 h",
  "Email and chat · 24 h",
  "Priority and phone · 8 h",
  "Dedicated manager and SLA"
 ],
 "packs": [
  "Seat",
  "Payroll employee",
  "Entity",
  "Warehouse",
  "Storage",
  "Nova",
  "OCR",
  "Assisted migration"
 ]
}$catalog$::jsonb);
create table plivex_billing.events (
 id bigint generated always as identity primary key, workspace_id text, kind text not null,
 detail jsonb not null, actor uuid default auth.uid(), created_at timestamptz default now()
);
create table plivex_billing.allowances (
 workspace_id text, resource text, max_count numeric not null check(max_count>=-1),
 reason text not null check(length(btrim(reason))>0), until_at timestamptz, primary key(workspace_id,resource)
);
create function plivex_billing.log_allowance() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into plivex_billing.events(workspace_id,kind,detail) values(coalesce(new.workspace_id,old.workspace_id),'allowance',jsonb_build_object('before',to_jsonb(old),'after',to_jsonb(new)));
 return null;
end $$;
create trigger audit_allowance after insert or update or delete on plivex_billing.allowances for each row execute function plivex_billing.log_allowance();
create table plivex_billing.trials (
 workspace_id text primary key, starts timestamptz not null, ends timestamptz not null, stopped timestamptz, check(ends=starts+interval '336 hours')
);
create table plivex_billing.migration_log (
 subscription_id text primary key, workspace_id text not null, old_key text, old_version integer,
 new_key text not null, migrated_at timestamptz not null, reversed_at timestamptz
);
create table plivex_billing.notices (
 workspace_id text primary key, delivered_at timestamptz not null, delivery_ref text not null check(length(delivery_ref)>0)
);
create table plivex_billing.meters (
 workspace_id text, resource text, bucket date, used bigint not null check(used>=0), primary key(workspace_id,resource,bucket)
);
create table plivex_billing.receipts (
 workspace_id text, resource text, request_key text, units bigint not null, bucket date not null, primary key(workspace_id,resource,request_key)
);
revoke all on all tables in schema plivex_billing from public,anon,authenticated;
create function public.plivex_plans_v2_enabled() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from plivex_billing.release where version=2),false)
$$;
grant execute on function public.plivex_plans_v2_enabled() to anon,authenticated,service_role;
insert into public.workspace_plan_catalogue(internal_plan_key,plan_version,display_name,lifecycle_status,effective_from)
select tier,2,initcap(tier),'draft',now() from plivex_billing.release r cross join lateral jsonb_array_elements_text(r.catalog->'tiers') tier;
insert into public.workspace_entitlement_definitions(feature_key,description,unit_name,metered)
select key,replace(key,'.',' '),'action',false from plivex_billing.release r cross join lateral jsonb_object_keys(r.catalog->'minimum') key
on conflict(feature_key) do nothing;
insert into public.workspace_plan_entitlement_map(internal_plan_key,plan_version,feature_key,enabled)
select tier,2,f.key,ord-1>=f.value::int and not (r.catalog->'roadmap' ? f.key)
from plivex_billing.release r cross join lateral jsonb_array_elements_text(r.catalog->'tiers') with ordinality a(tier,ord)
cross join lateral jsonb_each_text(r.catalog->'minimum') f;

create function plivex_billing.release_plans(p_enable boolean) returns void language plpgsql security definer set search_path='' as $$
declare active boolean;
begin
 select enabled into active from plivex_billing.release where version=2 for update;
 if active=p_enable then return; end if;
 lock table public.subscriptions in share row exclusive mode;
 if p_enable then
  if exists(select 1 from public.subscriptions s where s.status::text='active' and s.expires_at>now()
    and s.plan_version<>2 and not exists(select 1 from plivex_billing.notices n where n.workspace_id=s.workspace_id and n.delivered_at<now()))
  then raise exception 'PRE_MIGRATION_NOTICES_REQUIRED'; end if;
  insert into plivex_billing.migration_log(subscription_id,workspace_id,old_key,old_version,new_key,migrated_at)
  select s.id::text,s.workspace_id,s.internal_plan_key,s.plan_version,
   case when s.tier::text='basic' then 'plus' else s.tier::text end,now()
  from public.subscriptions s where s.status::text='active' and s.expires_at>now() and s.plan_version<>2
  on conflict(subscription_id) do update set migrated_at=now(), reversed_at=null where plivex_billing.migration_log.reversed_at is not null;
  update public.subscriptions s set internal_plan_key=m.new_key,plan_version=2
    from plivex_billing.migration_log m where s.id::text=m.subscription_id and m.reversed_at is null and s.plan_version<>2;
 else
  if exists(select 1 from public.subscriptions s where s.plan_version=2 and s.status::text in ('created','active')
     and not exists(select 1 from plivex_billing.migration_log m where m.subscription_id=s.id::text))
  then raise exception 'RECONCILE_NEW_V2_ORDERS_BEFORE_ROLLBACK'; end if;
  update public.subscriptions s set internal_plan_key=m.old_key,plan_version=m.old_version
    from plivex_billing.migration_log m where s.id::text=m.subscription_id and m.reversed_at is null and s.plan_version=2 and s.internal_plan_key=m.new_key;
  update plivex_billing.migration_log set reversed_at=now() where reversed_at is null;
 end if;
 update public.workspace_plan_catalogue set lifecycle_status=case when p_enable then 'active' else 'draft' end where plan_version=2;
 update plivex_billing.release set enabled=p_enable,launched_at=case when p_enable then now() else launched_at end;
 insert into plivex_billing.events(kind,detail) values('release',jsonb_build_object('enabled',p_enable));
end $$;
create function plivex_billing.begin_trial() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if public.plivex_plans_v2_enabled() and not exists(select 1 from public.subscriptions where workspace_id=new.workspace_id)
 and not exists(select 1 from public.profiles p where p.workspace_id=new.workspace_id and p.created_at<(select launched_at from plivex_billing.release)) then
   insert into plivex_billing.trials values(new.workspace_id,now(),now()+interval '336 hours',null) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger v2_trial after insert on public.workspace_settings for each row execute function plivex_billing.begin_trial();
create function plivex_billing.stop_trial() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status::text='active' and new.tier::text<>'free' then
  update plivex_billing.trials set stopped=now() where workspace_id=new.workspace_id and stopped is null;
 end if;
 return new;
end $$;
create trigger v2_trial_paid after insert or update of status on public.subscriptions for each row execute function plivex_billing.stop_trial();
create function plivex_billing.effective(ws text) returns table(tier text,starts timestamptz,ends timestamptz,trial boolean,plan_id text)
language sql stable security definer set search_path='' as $$
 select t,st,en,tr,pid from (
 select case when s.tier::text='basic' then 'plus' else s.tier::text end t,s.started_at st,s.expires_at en,false tr,s.plan_id pid,
 case s.tier::text when 'enterprise' then 5 when 'business' then 4 when 'pro' then 3 when 'free' then 0 else 2 end rank
 from public.subscriptions s where s.workspace_id=ws and s.status::text='active' and not coalesce(s.provider_paused,false)
 and s.started_at<=now() and s.expires_at>now() and s.refunded_at is null
 union all select 'pro',starts,ends,true,'trial',1 from plivex_billing.trials where workspace_id=ws and stopped is null and now()>=starts and now()<ends
 union all select 'free',null,null,false,'free',0
 ) result order by rank desc,en desc nulls last,pid limit 1
$$;
create function plivex_billing.features(ws text,tier_key text) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(m.feature_key,case
 when m.feature_key in ('data.export','signed.view','sent.pay','links.open','audit.view','download_pdf','payroll.history') then true
 when r.catalog->'roadmap' ? m.feature_key then false
 when r.catalog->'indiaOnly' ? m.feature_key and c.country_code is distinct from 'IN' then false
 when m.feature_key='payroll' and coalesce(c.country_code,'') not in ('IN','AE') then false
 else coalesce(o.enabled,m.enabled) end),'{}')
 from public.workspace_plan_entitlement_map m cross join plivex_billing.release r
 left join public.workspace_settings c on c.workspace_id=ws
 left join lateral (select enabled from public.workspace_entitlement_overrides x where x.workspace_id=ws and x.feature_key=m.feature_key and x.starts_at<=now()
 and (x.expires_at is null or x.expires_at>now()) order by x.created_at desc limit 1) o on true
 where m.plan_version=2 and m.internal_plan_key=tier_key
$$;
create function plivex_billing.limits(ws text,tier_key text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_object_agg(l.key,coalesce(a.max_count,(l.value->>(ord-1)::int)::numeric,0))
 from plivex_billing.release r cross join lateral jsonb_array_elements_text(r.catalog->'tiers') with ordinality t(name,ord)
 cross join lateral jsonb_each(r.catalog->'limits') l left join plivex_billing.allowances a
 on a.workspace_id=ws and a.resource=l.key and (a.until_at is null or a.until_at>now())
 where t.name=tier_key
$$;
revoke all on all functions in schema plivex_billing from public,anon,authenticated;
