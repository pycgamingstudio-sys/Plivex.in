begin;

create table if not exists public.workspace_treasury_forecast_runs(
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
 period_start date not null,
 period_end date not null,
 currency_code text,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(workspace_id,id),
 check(period_end>=period_start)
);
alter table public.workspace_treasury_forecast_runs enable row level security;
revoke all on public.workspace_treasury_forecast_runs from public,anon,authenticated;
grant all on public.workspace_treasury_forecast_runs to service_role;
create index if not exists workspace_treasury_forecast_runs_period_idx
 on public.workspace_treasury_forecast_runs(workspace_id,period_start,period_end,created_at desc);

create or replace function public.main_workspace_run_treasury_forecast(
 p_workspace_id text,p_from date,p_to date,p_currency_code text default null,p_mode text default 'preview'
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();
 v_from date;
 v_to date;
 v_currency text:=nullif(upper(btrim(p_currency_code)),'');
 v_bank jsonb;
 v_bank_positions jsonb:='[]'::jsonb;
 v_fx_positions jsonb:='[]'::jsonb;
 v_fx_events jsonb:='[]'::jsonb;
 v_invoice_events jsonb:='[]'::jsonb;
 v_expense_events jsonb:='[]'::jsonb;
 v_po_events jsonb:='[]'::jsonb;
 v_claim_events jsonb:='[]'::jsonb;
 v_source_events jsonb:='[]'::jsonb;
 v_forecast jsonb:='[]'::jsonb;
 v_snapshot jsonb;
 v_run_id uuid;
 v_workspace_currency text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_from is null or p_to is null or p_from<>date_trunc('month',p_from)::date
   or p_to<>(date_trunc('month',p_to)+interval '1 month - 1 day')::date
   or p_to<p_from or p_to>(p_from+interval '12 months - 1 day')::date
   or p_mode is null or p_mode not in ('preview','run')
   or (v_currency is not null and v_currency !~ '^[A-Z]{3}$') then
  return jsonb_build_object('ok',false,'reason','invalid_forecast_range_or_currency');
 end if;
 v_from:=p_from;v_to:=p_to;
 select currency_code into v_workspace_currency from public.workspace_settings where workspace_id=p_workspace_id;
 if v_workspace_currency is null then return jsonb_build_object('ok',false,'reason','workspace_currency_missing');end if;

 select coalesce(jsonb_agg(jsonb_build_object(
   'id',b.id,'bank_name',b.bank_name,'account_name',b.account_name,'account_last4',b.account_last4,
   'currency_code',upper(b.currency_code),'opening_balance',b.opening_balance,
   'current_balance',b.opening_balance+coalesce(sum(l.debit-l.credit),0)
 ) order by b.bank_name,b.account_name),'[]'::jsonb)
 into v_bank_positions
 from public.workspace_bank_accounts b
 left join public.journal_entries j on j.workspace_id=b.workspace_id and j.status='posted' and j.currency_code=b.currency_code
 left join public.journal_entry_lines l on l.workspace_id=j.workspace_id and l.entry_id=j.id and l.account_id=b.chart_account_id
 where b.workspace_id=p_workspace_id and b.is_active
 group by b.id;

 select coalesce(jsonb_agg(jsonb_build_object(
   'id',p.id,'asset_type',p.asset_type,'reference',p.reference,'foreign_currency',p.foreign_currency,
   'functional_currency',p.functional_currency,'opening_foreign_minor',p.opening_foreign_minor,
   'opening_carrying_minor',p.opening_carrying_minor,'opened_on',p.opened_on
 ) order by p.opened_on,p.reference),'[]'::jsonb)
 into v_fx_positions
 from public.workspace_fx_asset_positions p
 where p.workspace_id=p_workspace_id and (v_currency is null or p.functional_currency=v_currency or p.foreign_currency=v_currency);

 select coalesce(jsonb_agg(jsonb_build_object(
   'type','receivable','date',coalesce(i.due_date,i.issue_date+30),'currency',upper(i.currency),
   'reference',coalesce(i.number,i.id::text),'amount',greatest(0,i.total-coalesce(paid.amount,0)),
   'status',i.status
 ) order by coalesce(i.due_date,i.issue_date+30),i.number),'[]'::jsonb)
 into v_invoice_events
 from public.invoices i
 left join lateral(select sum(p.amount) amount from public.main_workspace_invoice_payments p
   where p.workspace_id=p_workspace_id and p.invoice_id=i.id) paid on true
 where i.workspace_id=p_workspace_id and not i.is_draft
  and lower(coalesce(i.status,'')) not in ('draft','cancelled','canceled','void','paid','written_off')
  and coalesce(i.due_date,i.issue_date+30)<=v_to
  and greatest(0,i.total-coalesce(paid.amount,0))>0
  and (v_currency is null or upper(i.currency)=v_currency);

 select coalesce(jsonb_agg(jsonb_build_object(
   'type','expense','date',e.date,'currency',upper(e.currency_code),
   'reference',e.id::text,'amount',e.amount,'status',e.status
 ) order by e.date,e.id),'[]'::jsonb)
 into v_expense_events
 from public.expenses e
 where e.workspace_id=p_workspace_id and e.date between v_from and v_to
  and lower(coalesce(e.status,'')) not in ('draft','cancelled','canceled','void')
  and (v_currency is null or upper(e.currency_code)=v_currency);

 select coalesce(jsonb_agg(jsonb_build_object(
   'type','approved_expense_claim','date',greatest(c.expense_date,v_from),'currency',upper(c.currency_code),
   'reference',c.description,'amount',c.amount,'status',c.status
 ) order by c.expense_date,c.id),'[]'::jsonb)
 into v_claim_events
 from public.workspace_expense_claims c
 where c.workspace_id=p_workspace_id and c.status='approved' and c.reimbursed_at is null
  and (v_currency is null or upper(c.currency_code)=v_currency);

 select coalesce(jsonb_agg(jsonb_build_object(
   'type','fx_asset_event','date',e.event_date,'reference',p.reference,'event_type',e.event_type,
   'currency',p.functional_currency,'snapshot',e.snapshot
 ) order by e.event_date,e.created_at),'[]'::jsonb)
 into v_fx_events
 from public.workspace_fx_asset_events e
 join public.workspace_fx_asset_positions p on p.workspace_id=e.workspace_id and p.id=e.position_id
 where e.workspace_id=p_workspace_id and e.event_date between v_from and v_to
  and (v_currency is null or p.functional_currency=v_currency or p.foreign_currency=v_currency);

 -- Procurement is an optional module in this release train. When its tables
 -- are present, include outstanding ordered quantities as source payables.
 if to_regclass('public.purchase_orders') is not null and to_regclass('public.purchase_order_items') is not null then
  execute $sql$
   select coalesce(jsonb_agg(jsonb_build_object(
    'type','purchase_order','date',coalesce(po.expected_date,$1),'currency',upper(coalesce(to_jsonb(po)->>'currency_code',$2)),
    'reference',coalesce(po.supplier_name,'Purchase order'),'amount',sum(greatest(0,poi.quantity_ordered-coalesce(poi.quantity_received,0))*poi.unit_cost),
    'status',po.status
   ) order by coalesce(po.expected_date,$1),po.id),'[]'::jsonb)
   from public.purchase_orders po
   join public.purchase_order_items poi on poi.workspace_id=po.workspace_id and poi.purchase_order_id=po.id
   where po.workspace_id=$3 and po.status in ('ordered','partially_received')
    and coalesce(po.expected_date,$1)<=$4
    and greatest(0,poi.quantity_ordered-coalesce(poi.quantity_received,0))>0
    and ($5 is null or upper(coalesce(to_jsonb(po)->>'currency_code',$2))=$5)
   group by po.id,po.expected_date,po.supplier_name,po.status,coalesce(to_jsonb(po)->>'currency_code',$2)
  $sql$ into v_po_events using v_from,v_workspace_currency,p_workspace_id,v_to,v_currency;
 end if;

 v_source_events:=coalesce(v_invoice_events,'[]'::jsonb)||coalesce(v_expense_events,'[]'::jsonb)
  ||coalesce(v_po_events,'[]'::jsonb)||coalesce(v_claim_events,'[]'::jsonb)||coalesce(v_fx_events,'[]'::jsonb);

 with months as(
  select generate_series(date_trunc('month',v_from)::date,date_trunc('month',v_to)::date,interval '1 month')::date as month_start
 ), receipts as(
  select date_trunc('month',greatest(coalesce(i.due_date,i.issue_date+30),v_from))::date month_start,
   upper(i.currency) currency,sum(greatest(0,i.total-coalesce(paid.amount,0))) amount
  from public.invoices i
  left join lateral(select sum(p.amount) amount from public.main_workspace_invoice_payments p
   where p.workspace_id=p_workspace_id and p.invoice_id=i.id) paid on true
  where i.workspace_id=p_workspace_id and not i.is_draft
   and lower(coalesce(i.status,'')) not in ('draft','cancelled','canceled','void','paid','written_off')
   and coalesce(i.due_date,i.issue_date+30)<=v_to
   and greatest(0,i.total-coalesce(paid.amount,0))>0
   and (v_currency is null or upper(i.currency)=v_currency)
  group by 1,2
 ), expense_average as(
  select upper(e.currency_code) currency,round(sum(e.amount)/3,4) amount,count(*) sample_count
  from public.expenses e
  where e.workspace_id=p_workspace_id and e.date>=v_from-interval '3 months' and e.date<v_from
   and lower(coalesce(e.status,'')) not in ('draft','cancelled','canceled','void')
   and (v_currency is null or upper(e.currency_code)=v_currency)
  group by 1
 ), po_payables as(
  select (item->>'date')::date due_date,upper(item->>'currency') currency,sum((item->>'amount')::numeric) amount
  from jsonb_array_elements(coalesce(v_po_events,'[]'::jsonb)) as po_item(item)
  group by 1,2
 ), claim_payables as(
  select date_trunc('month',greatest(c.expense_date,v_from))::date month_start,upper(c.currency_code) currency,sum(c.amount) amount
  from public.workspace_expense_claims c
  where c.workspace_id=p_workspace_id and c.status='approved' and c.reimbursed_at is null
   and (v_currency is null or upper(c.currency_code)=v_currency)
  group by 1,2
 ), payables as(
  select date_trunc('month',due_date)::date month_start,currency,sum(amount) amount from po_payables group by 1,2
  union all
  select month_start,currency,amount from claim_payables
 ), payables_monthly as(
  select month_start,currency,sum(amount) amount from payables group by 1,2
 ), bank_totals as(
  select upper(position->>'currency_code') currency,sum((position->>'current_balance')::numeric) amount
  from jsonb_array_elements(coalesce(v_bank_positions,'[]'::jsonb)) as bank_position(position)
  group by upper(position->>'currency_code')
 ), currencies as(
  select currency from receipts
  union select currency from expense_average
  union select currency from payables_monthly
  union select currency from bank_totals
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'month',m.month_start,'currency',c.currency,
  'current_bank_position',b.amount,
  'projected_closing_position',case when b.amount is null or e.amount is null then null else b.amount+coalesce(r.amount,0)-coalesce(p.amount,0)-e.amount end,
  'expected_receivables',coalesce(r.amount,0),
  'expected_payables',coalesce(p.amount,0),
  'projected_expenses',e.amount,
  'projected_net',case when e.amount is null then null else coalesce(r.amount,0)-coalesce(p.amount,0)-e.amount end,
  'expense_sample_count',coalesce(e.sample_count,0)
 ) order by m.month_start,c.currency),'[]'::jsonb)
 into v_forecast
 from months m cross join currencies c
 left join receipts r on r.month_start=m.month_start and r.currency=c.currency
 left join payables_monthly p on p.month_start=m.month_start and p.currency=c.currency
 left join expense_average e on e.currency=c.currency
 left join bank_totals b on b.currency=c.currency;

 v_snapshot:=jsonb_build_object(
  'period_start',v_from,'period_end',v_to,'currency_filter',v_currency,
  'bank_positions',v_bank_positions,'fx_positions',v_fx_positions,
  'source_events',v_source_events,'forecast',v_forecast,
  'method','Open receivables net of logged invoice payments, outstanding ordered PO quantities when Procurement is enabled, approved unreimbursed claims, and trailing three-month expense averages. Currency totals remain separate; missing expense history remains unavailable.'
 );
 if p_mode='run' then
  insert into public.workspace_treasury_forecast_runs(workspace_id,period_start,period_end,currency_code,snapshot,created_by)
  values(p_workspace_id,v_from,v_to,v_currency,v_snapshot,v_user) returning id into v_run_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'finance.treasury_forecast_run','treasury_forecast',v_run_id::text,
   jsonb_build_object('period_start',v_from,'period_end',v_to,'currency_code',v_currency));
 end if;
 return jsonb_build_object('ok',true,'mode',p_mode,'run_id',v_run_id,'bank_positions',v_bank_positions,
  'fx_positions',v_fx_positions,'source_events',v_source_events,'forecast',v_forecast,
  'method',v_snapshot->>'method');
end;
$function$;

revoke all on function public.main_workspace_run_treasury_forecast(text,date,date,text,text) from public,anon;
grant execute on function public.main_workspace_run_treasury_forecast(text,date,date,text,text) to authenticated;

commit;
