begin;
alter table public.workspace_settings add column business_os_financial_intelligence_enabled boolean not null default true;
create function business_access.finance_workspace_access(w text) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and exists(select 1 from public.workspace_settings where workspace_id=w and business_os_financial_intelligence_enabled)
 and public.main_workspace_user_has_permission(w,auth.uid(),'ledger.post')
 and public.main_workspace_user_can_access_scope(w,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.finance_workspace_access(text) from public,anon,authenticated;
grant execute on function business_access.finance_workspace_access(text) to authenticated;
create unique index if not exists business_os_account_workspace_key on public.accounting_accounts(workspace_id,id);
create table public.workspace_financial_budgets (
 id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings(workspace_id),
 country_code text not null,currency_code text not null,period date not null check(extract(day from period)=1),
 account_id uuid not null,amount numeric(18,4) not null check(amount>=0),created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
 foreign key(workspace_id,account_id) references public.accounting_accounts(workspace_id,id)
);
create unique index financial_budget_account_month on public.workspace_financial_budgets(workspace_id,period,account_id) where deleted_at is null;
alter table public.workspace_financial_budgets enable row level security;
create policy financial_budget_read on public.workspace_financial_budgets for select to authenticated
 using(deleted_at is null and business_access.finance_workspace_access(workspace_id));
revoke all on public.workspace_financial_budgets from public,anon,authenticated;
grant select on public.workspace_financial_budgets to authenticated;

create function public.main_workspace_save_budget(w text,p_period date,p_account uuid,p_amount numeric) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); result uuid; currency text; country text;
begin
 if actor is null or not business_access.finance_workspace_access(w) then raise exception using errcode='42501',message='budget_access_denied';end if;
 if not exists(select 1 from public.accounting_accounts where workspace_id=w and id=p_account and account_type in ('revenue','expense') and is_active)
 then raise exception 'active_income_or_expense_account_required';end if;
 select currency_code,country_code into strict currency,country from public.workspace_settings where workspace_id=w;
 insert into public.workspace_financial_budgets(workspace_id,country_code,currency_code,period,account_id,amount,created_by)
 values(w,country,currency,p_period,p_account,p_amount,actor)
 on conflict(workspace_id,period,account_id) where deleted_at is null do update
 set amount=excluded.amount,updated_at=now() where workspace_financial_budgets.amount is distinct from excluded.amount
 returning id into result;
 if result is null then
  select id into strict result from public.workspace_financial_budgets where workspace_id=w and period=p_period and account_id=p_account and deleted_at is null;
 else
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(w,actor,'finance.budget_saved','financial_budget',result::text,jsonb_build_object('period',p_period,'account',p_account,'amount',p_amount,'currency',currency));
 end if;
 return result;
end; $$;

create function public.main_workspace_budget_report(w text,p_period date) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare currency text; result jsonb;
begin
 if auth.uid() is null or not business_access.finance_workspace_access(w) then raise exception using errcode='42501',message='budget_access_denied';end if;
 if p_period is null or extract(day from p_period)<>1 then raise exception 'select_first_day_of_month';end if;
 select currency_code into strict currency from public.workspace_settings where workspace_id=w;
 with posted as (
  select a.id account_id,j.id entry_id,j.entry_number,j.entry_date,
   case when to_jsonb(j)->>'fx_snapshot_status'='captured' and to_jsonb(j)->>'functional_currency_code'=currency then
      case a.account_type when 'revenue' then (to_jsonb(l)->>'credit_functional')::numeric-(to_jsonb(l)->>'debit_functional')::numeric else (to_jsonb(l)->>'debit_functional')::numeric-(to_jsonb(l)->>'credit_functional')::numeric end
    when j.currency_code=currency then
      case a.account_type when 'revenue' then l.credit-l.debit else l.debit-l.credit end end amount
  from public.journal_entries j join public.journal_entry_lines l on l.workspace_id=j.workspace_id and l.entry_id=j.id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where j.workspace_id=w and j.status='posted' and j.entry_date>=p_period and j.entry_date<p_period+interval '1 month'
  and a.account_type in ('revenue','expense')
 ), totals as (
  select account_id,sum(amount) actual,count(*) filter(where amount is null) missing_fx,count(*) line_count
  from posted group by account_id
 ), report as (
  select a.id,a.name,a.account_type,b.amount budget,coalesce(t.actual,0) actual,
   case when b.id is not null and coalesce(t.missing_fx,0)=0 then coalesce(t.actual,0)-b.amount end variance,
   coalesce(t.missing_fx,0) missing_fx,coalesce(t.line_count,0) line_count,
   coalesce((select jsonb_agg(to_jsonb(e)) from (select entry_id,entry_number,entry_date,sum(amount) amount from posted
       where account_id=a.id group by entry_id,entry_number,entry_date order by entry_date desc,entry_id limit 20) e),'[]') entries
  from public.accounting_accounts a left join totals t on t.account_id=a.id
  left join public.workspace_financial_budgets b on b.workspace_id=w and b.account_id=a.id and b.period=p_period and b.deleted_at is null
  where a.workspace_id=w and a.account_type in ('revenue','expense') and (a.is_active or t.account_id is not null or b.id is not null)
 )
 select jsonb_build_object('currency',currency,'period',p_period,'accounts',coalesce(jsonb_agg(to_jsonb(report) order by name),'[]')) into result from report;
 return result;
end; $$;
revoke all on function public.main_workspace_save_budget(text,date,uuid,numeric),public.main_workspace_budget_report(text,date) from public,anon,authenticated;
grant execute on function public.main_workspace_save_budget(text,date,uuid,numeric),public.main_workspace_budget_report(text,date) to authenticated;

create table public.workspace_fixed_assets (
 id uuid primary key,workspace_id text not null references public.workspace_settings(workspace_id),
 country_code text not null,currency_code text not null,name text not null check(length(btrim(name)) between 1 and 150),
 acquisition_entry uuid not null, starts_on date not null check(extract(day from starts_on)=1),
 cost numeric(18,4) not null check(cost>0), residual numeric(18,4) not null check(residual>=0 and residual<cost),
 useful_months integer not null check(useful_months between 1 and 600),
 depreciation_account uuid not null, accumulated_account uuid not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
 unique(workspace_id,acquisition_entry),
 foreign key(workspace_id,depreciation_account) references public.accounting_accounts(workspace_id,id),
 foreign key(workspace_id,accumulated_account) references public.accounting_accounts(workspace_id,id)
);
create index fixed_assets_workspace_start on public.workspace_fixed_assets(workspace_id,starts_on) where deleted_at is null;
alter table public.workspace_fixed_assets enable row level security;
create policy fixed_assets_read on public.workspace_fixed_assets for select to authenticated using(deleted_at is null and business_access.finance_workspace_access(workspace_id));
revoke all on public.workspace_fixed_assets from public,anon,authenticated;
grant select on public.workspace_fixed_assets to authenticated;

create function public.main_workspace_fixed_asset(w text,action text,p_asset uuid,p_values jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); asset public.workspace_fixed_assets%rowtype; booking date; months int; entry jsonb;
 cost numeric; residual numeric; depreciation numeric; currency text; country text; acquire uuid; dr uuid; cr uuid; posted_amount numeric;
begin
 if actor is null or not business_access.finance_workspace_access(w) then raise exception using errcode='42501',message='fixed_asset_access_denied';end if;
 if p_asset is null or jsonb_typeof(p_values) is distinct from 'object' then raise exception 'invalid_asset_values';end if;
 select currency_code,country_code into strict currency,country from public.workspace_settings where workspace_id=w;
 perform pg_advisory_xact_lock(hashtextextended(w||':asset:'||p_asset,0));
 if action='register' then
  acquire:=(p_values->>'entry')::uuid;dr:=(p_values->>'expense')::uuid;cr:=(p_values->>'accumulated')::uuid;
  cost:=(p_values->>'cost')::numeric;residual:=(p_values->>'residual')::numeric;
  select sum(l.debit-l.credit) into posted_amount from public.journal_entries j join public.journal_entry_lines l on l.entry_id=j.id and l.workspace_id=j.workspace_id
    join public.accounting_accounts a on a.id=l.account_id and a.workspace_id=j.workspace_id
   where j.id=acquire and j.workspace_id=w and j.currency_code=currency and j.status='posted' and a.account_type='asset' and l.debit>0;
  if posted_amount is distinct from cost then raise exception 'asset_cost_must_match_acquisition_journal';end if;
  if not exists(select 1 from public.accounting_accounts where id=dr and workspace_id=w and account_type='expense' and is_active)
   or not exists(select 1 from public.accounting_accounts where id=cr and workspace_id=w and account_type='asset' and normal_balance='credit' and is_active)
   then raise exception 'depreciation_accounts_required';end if;
  insert into public.workspace_fixed_assets(id,workspace_id,country_code,currency_code,name,acquisition_entry,starts_on,cost,residual,useful_months,depreciation_account,accumulated_account,created_by)
  values(p_asset,w,country,currency,btrim(p_values->>'name'),acquire,(p_values->>'starts_on')::date,cost,residual,(p_values->>'months')::int,dr,cr,actor);
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id)
  values(w,actor,'finance.asset_registered','fixed_asset',p_asset::text);
  return jsonb_build_object('ok',true,'id',p_asset);
 elsif action in ('preview','draft') then
  select * into strict asset from public.workspace_fixed_assets where workspace_id=w and id=p_asset and deleted_at is null;
  booking:=(p_values->>'period')::date;
  if booking is null or extract(day from booking)<>1 or asset.currency_code<>currency then raise exception 'invalid_depreciation_period';end if;
  months:=(extract(year from booking)-extract(year from asset.starts_on))*12+extract(month from booking)-extract(month from asset.starts_on);
  if months<0 or months>=asset.useful_months then raise exception 'month_outside_useful_life';end if;
  depreciation:=round((asset.cost-asset.residual)*(months+1)/asset.useful_months,4)-round((asset.cost-asset.residual)*months/asset.useful_months,4);
  if action='preview' then return jsonb_build_object('ok',true,'amount',depreciation,'cost',asset.cost,'residual',asset.residual,'useful_months',asset.useful_months);end if;
  if depreciation=0 then raise exception 'zero_depreciation_no_entry';end if;
  entry:=public.main_workspace_create_journal_entry(w,(booking+interval '1 month - 1 day')::date,
   'Depreciation: '||asset.name,currency,jsonb_build_array(
    jsonb_build_object('account_id',asset.depreciation_account,'debit',depreciation,'memo',p_asset::text),
    jsonb_build_object('account_id',asset.accumulated_account,'credit',depreciation,'memo',p_asset::text)),
   md5('depreciation:'||p_asset::text||':'||booking::text)::uuid);
  return entry;
 end if;
 raise exception 'unknown_fixed_asset_action';
end; $$;
revoke all on function public.main_workspace_fixed_asset(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_fixed_asset(text,text,uuid,jsonb) to authenticated;

create table public.workspace_expense_claims (
 id uuid primary key,workspace_id text not null references public.workspace_settings(workspace_id),
 country_code text not null,currency_code text not null,description text not null check(length(btrim(description)) between 3 and 500),
 expense_date date not null, amount numeric(18,4) not null check(amount>0),
 status text not null default 'submitted' check(status in ('submitted','approved','rejected')),
 decided_by uuid references auth.users(id),decision_note text check(length(decision_note)<=500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz
);
create index workspace_expense_claims_queue on public.workspace_expense_claims(workspace_id,status,created_at desc) where deleted_at is null;
alter table public.workspace_expense_claims enable row level security;
create policy expense_claim_read on public.workspace_expense_claims for select to authenticated using(deleted_at is null and
 (business_access.finance_workspace_access(workspace_id) or (created_by=auth.uid() and exists(
  select 1 from public.workspace_members m where m.workspace_id=workspace_expense_claims.workspace_id and m.user_id=auth.uid() and m.status='active'))));
revoke all on public.workspace_expense_claims from public,anon,authenticated;
grant select on public.workspace_expense_claims to authenticated;
create function public.main_workspace_expense_claim(w text,action text,p_claim uuid,values_in jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); c public.workspace_expense_claims%rowtype; currency text; country text; next_status text; note text;
begin
 if actor is null or not exists(select 1 from public.workspace_members where workspace_id=w and user_id=actor and status='active')
 then raise exception using errcode='42501',message='claim_access_denied';end if;
 if p_claim is null or jsonb_typeof(values_in) is distinct from 'object' then raise exception 'invalid_claim';end if;
 select currency_code,country_code into strict currency,country from public.workspace_settings where workspace_id=w and business_os_financial_intelligence_enabled;
 perform pg_advisory_xact_lock(hashtextextended(w||':claim:'||p_claim,0));
 select * into c from public.workspace_expense_claims where id=p_claim and workspace_id=w and deleted_at is null for update;
 if action='submit' then
  next_status:='submitted';
  if c.id is not null then
   if (c.created_by,c.description,c.expense_date,c.amount) is distinct from
      (actor,btrim(values_in->>'description'),(values_in->>'date')::date,(values_in->>'amount')::numeric)
     then raise exception 'claim_retry_changed';end if;
   return jsonb_build_object('ok',true,'status',c.status);
  end if;
  if (values_in->>'date')::date>current_date then raise exception 'future_expense_date';end if;
  insert into public.workspace_expense_claims(id,workspace_id,country_code,currency_code,description,expense_date,amount,created_by)
  values(p_claim,w,country,currency,btrim(values_in->>'description'),(values_in->>'date')::date,(values_in->>'amount')::numeric,actor);
 elsif action='decide' then
  if not business_access.finance_workspace_access(w) or c.id is null or c.created_by=actor
  then raise exception using errcode='42501',message='independent_claim_reviewer_required';end if;
  next_status:=values_in->>'status';note:=nullif(btrim(values_in->>'note'),'');
  if next_status is null or next_status not in ('approved','rejected') or (next_status='rejected' and note is null)
  then raise exception 'invalid_claim_decision';end if;
  if c.status=next_status and c.decided_by=actor and c.decision_note is not distinct from note then
   return jsonb_build_object('ok',true,'status',c.status);
  end if;
  if c.status<>'submitted' then raise exception 'claim_already_reviewed';end if;
  update public.workspace_expense_claims set status=next_status,decided_by=actor,decision_note=note,updated_at=now() where id=p_claim;
 else raise exception 'unknown_claim_action';
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(w,actor,'finance.claim_'||next_status,'expense_claim',p_claim::text,jsonb_build_object('status',next_status));
 return jsonb_build_object('ok',true,'status',next_status);
end; $$;
revoke all on function public.main_workspace_expense_claim(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_expense_claim(text,text,uuid,jsonb) to authenticated;

create function public.main_workspace_profitability(w text,p_period date,p_group text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare gw uuid; result jsonb;
begin
 if auth.uid() is null or not business_access.finance_workspace_access(w)
 or not public.main_workspace_user_has_permission(w,auth.uid(),'invoice.read')
 then raise exception using errcode='42501',message='profitability_access_denied';end if;
 if p_period is null or extract(day from p_period)<>1 or p_group is null or p_group not in ('product','customer') then raise exception 'invalid_profitability_filter';end if;
 select legacy_global_workspace_id into strict gw from public.workspace_settings where workspace_id=w;
 if gw is null then return jsonb_build_object('rows','[]'::jsonb,'eligible',0,'examined',0,'source_journals','[]'::jsonb);end if;
 with invoices as (
   select i.id,i.client_id,i.currency_code from global.invoices i where i.workspace_id=gw
    and i.issue_date>=p_period and i.issue_date<p_period+interval '1 month' and i.status not in ('draft','cancelled')
 ), journal as (
   select j.source_id,j.currency_code,count(distinct j.id) filter(where j.source_type='invoice_issued') issued_entries,
   count(distinct j.id) filter(where j.source_type='inventory_cogs') cogs_entries,
   sum(l.credit_minor-l.debit_minor) filter(where j.source_type='invoice_issued' and a.account_type='revenue') revenue,
   sum(l.debit_minor-l.credit_minor) filter(where j.source_type='inventory_cogs' and a.account_type='expense') cogs,
   array_agg(distinct j.id) entries
   from invoices i join global.journal_entries j on j.workspace_id=gw and j.source_id=i.id and j.currency_code=i.currency_code
   join global.journal_entry_lines l on l.workspace_id=gw and l.journal_entry_id=j.id
   join global.accounting_accounts a on a.workspace_id=gw and a.id=l.account_id
   where j.status='posted' and j.source_type in ('invoice_issued','inventory_cogs')
   group by j.source_id,j.currency_code
 ), line_values as (
   select l.invoice_id,l.product_id,sum(l.line_total_minor-l.tax_minor) revenue,sum(l.quantity) quantity
   from global.invoice_items l join invoices i on i.id=l.invoice_id
   where l.workspace_id=gw group by l.invoice_id,l.product_id
 ), cost_values as (
   select a.invoice_id,a.product_id,sum(a.quantity) quantity,sum(a.extended_cost_minor) cogs,
   bool_and(a.valuation_status='valued' and a.extended_cost_minor is not null and a.currency_code=i.currency_code) matched_currency
   from global.invoice_stock_allocations a join invoices i on i.id=a.invoice_id
   where a.workspace_id=gw group by a.invoice_id,a.product_id
 ), compared as (
   select coalesce(l.invoice_id,c.invoice_id) invoice_id,coalesce(l.product_id,c.product_id) product_id,
   l.revenue,c.cogs,(l.product_id is not null and c.product_id is not null and l.quantity=c.quantity and c.matched_currency) covered
   from line_values l full join cost_values c on c.invoice_id=l.invoice_id and c.product_id=l.product_id
 ), matched as (
   select p.invoice_id from compared p join journal j on j.source_id=p.invoice_id
   where j.issued_entries=1 and j.cogs_entries=1
   group by p.invoice_id,j.revenue,j.cogs
   having bool_and(coalesce(p.covered,false)) and sum(p.revenue)=j.revenue and sum(p.cogs)=j.cogs
 ), represented as (
   select case p_group when 'product' then coalesce(prod.name,'Product') else coalesce(client.name,'Unassigned customer') end label,
   case p_group when 'product' then v.product_id else i.client_id end group_id,
   i.currency_code,v.revenue,v.cogs,i.id invoice_id,j.entries
   from matched ok join invoices i on i.id=ok.invoice_id join compared v on v.invoice_id=i.id
   join journal j on j.source_id=i.id
   left join global.products prod on prod.workspace_id=gw and prod.id=v.product_id
   left join global.clients client on client.workspace_id=gw and client.id=i.client_id
 ), groups as (
   select group_id,label,currency_code,sum(revenue) revenue_minor,sum(cogs) cogs_minor,sum(revenue-cogs) margin_minor,count(distinct invoice_id) invoices,
   to_jsonb((array_agg(distinct invoice_id))[1:10]) sample_invoice_ids
   from represented group by group_id,label,currency_code order by label limit 100
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(g)) from groups g),'[]'),
  'eligible',(select count(*) from matched),'examined',(select count(*) from invoices),
  'source_journals',coalesce((select jsonb_agg(to_jsonb(e)) from
   (select j.source_id invoice_id,j.entries from journal j join matched m on m.invoice_id=j.source_id limit 30) e),'[]')) into result;
 return result;
end; $$;
revoke all on function public.main_workspace_profitability(text,date,text) from public,anon,authenticated;
grant execute on function public.main_workspace_profitability(text,date,text) to authenticated;
commit;
