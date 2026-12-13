begin;
alter table public.workspace_settings add column business_os_owner_brief_enabled boolean not null default true;
create function public.main_workspace_owner_brief(w text) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); as_of date; cash jsonb; aging jsonb; forecast jsonb; overdue jsonb; tasks jsonb; tickets jsonb;
 stock jsonb; payroll jsonb; alerts jsonb:='[]'; extra jsonb;
begin
 if actor is null or not public.main_workspace_user_has_permission(w,actor,'workspace.configure')
 or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') then raise exception using errcode='42501',message='brief_access_denied';end if;
 select (now() at time zone case country_code when 'IN' then 'Asia/Kolkata' when 'US' then 'America/New_York'
 when 'GB' then 'Europe/London' when 'AE' then 'Asia/Dubai' when 'CA' then 'America/Toronto'
 when 'AU' then 'Australia/Sydney' when 'SG' then 'Asia/Singapore' end)::date
 into strict as_of from public.workspace_settings where workspace_id=w and business_os_owner_brief_enabled;
 if public.main_workspace_user_has_permission(w,actor,'ledger.post') then
  cash:=public.main_workspace_cash_flow_statement(w,date_trunc('month',as_of)::date,as_of);
 end if;
 if public.main_workspace_user_has_permission(w,actor,'invoice.read') then
  aging:=public.main_workspace_party_balance_aging(w,as_of);
  if aging->>'ok'='true' then
   select coalesce(jsonb_object_agg(currency,total),'{}') into overdue from (
    select c->>'currency_code' currency,sum(coalesce((c->>'overdue_1_30_minor')::numeric,0)+coalesce((c->>'overdue_31_60_minor')::numeric,0)
     +coalesce((c->>'overdue_61_90_minor')::numeric,0)+coalesce((c->>'overdue_91_plus_minor')::numeric,0)) total
    from jsonb_array_elements(aging->'accounts_receivable') c group by c->>'currency_code') a;
  end if;
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into extra from (
   select id,number,'Issued invoice has no due date' reason from public.invoices
   where workspace_id=w and not is_draft and lower(status) not in ('draft','cancelled','void','paid') and due_date is null
   order by issue_date desc limit 5) t;
  alerts:=alerts||extra;
 end if;
 if public.main_workspace_user_has_permission(w,actor,'ledger.post') then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into extra from (
   select e.id,e.vendor as number,'expense' category,'Expense shares the same vendor, date, amount and currency as another expense' reason
   from public.expenses e where e.workspace_id=w and e.date>=as_of-30 and nullif(btrim(e.vendor),'') is not null and exists(
     select 1 from public.expenses d where d.workspace_id=w and d.id<>e.id and lower(btrim(d.vendor))=lower(btrim(e.vendor))
     and d.date=e.date and d.amount=e.amount and d.currency_code=e.currency_code)
   order by e.date desc,e.id limit 5) t;
  alerts:=alerts||extra;
 end if;
 if business_access.business_task_permission(w,'tasks.manage') then
  select to_jsonb(count(*)) into tasks from public.workspace_tasks where workspace_id=w and due_date<as_of and status<>'done' and deleted_at is null;
 end if;
 if business_access.support_permission(w,'support.manage') then
  select jsonb_build_object('open',count(*),'late',count(*) filter(where sla_due_at<now())) into tickets from public.workspace_support_tickets
   where workspace_id=w and status<>'resolved' and deleted_at is null;
 end if;
 if public.has_ws_role(w,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
  select to_jsonb(count(*)) into stock from public.stock where workspace_id=w and quantity<=low_stock;
 end if;
 if business_access.pipeline_permission(w,'crm.pipeline.read') then
  forecast:=public.main_workspace_pipeline_report(w)->'currencies';
 end if;
 if business_access.hr_permission(w,'hr.manage') then
  select to_jsonb(count(*)) into payroll from public.workspace_hr_payroll_runs where workspace_id=w and period<=as_of
   and status<>'finalized' and deleted_at is null;
 end if;
 return jsonb_build_object('day',as_of,'cash',case when cash->>'ok'='true' then jsonb_build_object('closing_cash',cash->'closing_cash','currency',cash->'currency_code') end,
 'overdue_invoices_minor',overdue,'tasks',tasks,'tickets',tickets,'stock',stock,'payroll',payroll,'forecast',forecast,'alerts',alerts);
end; $$;
revoke all on function public.main_workspace_owner_brief(text) from public,anon,authenticated;
grant execute on function public.main_workspace_owner_brief(text) to authenticated;
commit;
