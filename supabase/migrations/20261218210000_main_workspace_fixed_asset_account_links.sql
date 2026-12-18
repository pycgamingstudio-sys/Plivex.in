begin;

alter table public.workspace_fixed_assets
  add column if not exists asset_account uuid,
  add column if not exists purchase_order_id uuid;

do $constraints$
begin
  if not exists(select 1 from pg_constraint where conname='workspace_fixed_assets_asset_account_fk') then
    alter table public.workspace_fixed_assets add constraint workspace_fixed_assets_asset_account_fk
      foreign key(workspace_id,asset_account) references public.accounting_accounts(workspace_id,id);
  end if;
  -- Purchase order FK is installed by the procurement release; keep the UUID link optional here.
end
$constraints$;

create index if not exists workspace_fixed_assets_purchase_order_idx
  on public.workspace_fixed_assets(workspace_id,purchase_order_id) where purchase_order_id is not null;

create or replace function public.main_workspace_fixed_asset(w text,action text,p_asset uuid,p_values jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 actor uuid:=auth.uid(); asset public.workspace_fixed_assets%rowtype; booking date; months int; entry jsonb;
 cost numeric; residual numeric; depreciation numeric; currency text; country text;
 acquire uuid; asset_acct uuid; dr uuid; cr uuid; po uuid; posted_amount numeric; po_received boolean;
begin
 if actor is null or not business_access.finance_workspace_access(w) then
  raise exception using errcode='42501',message='fixed_asset_access_denied';
 end if;
 if p_asset is null or jsonb_typeof(p_values) is distinct from 'object' then raise exception 'invalid_asset_values';end if;
 select currency_code,country_code into strict currency,country from public.workspace_settings where workspace_id=w;
 perform pg_advisory_xact_lock(hashtextextended(w||':asset:'||p_asset,0));
 if action='register' then
  acquire:=(p_values->>'entry')::uuid;
  asset_acct:=(p_values->>'asset')::uuid;
  dr:=(p_values->>'expense')::uuid;
  cr:=(p_values->>'accumulated')::uuid;
  po:=nullif(p_values->>'purchase_order_id','')::uuid;
  cost:=(p_values->>'cost')::numeric;
  residual:=(p_values->>'residual')::numeric;
  select sum(l.debit-l.credit) into posted_amount
  from public.journal_entries j
  join public.journal_entry_lines l on l.entry_id=j.id and l.workspace_id=j.workspace_id
  join public.accounting_accounts a on a.id=l.account_id and a.workspace_id=j.workspace_id
  where j.id=acquire and j.workspace_id=w and j.currency_code=currency and j.status='posted'
    and a.account_type='asset' and a.normal_balance='debit' and l.account_id=asset_acct and l.debit>0;
  if posted_amount is distinct from cost then raise exception 'asset_cost_must_match_selected_acquisition_account_journal';end if;
  if not exists(select 1 from public.accounting_accounts where id=asset_acct and workspace_id=w and account_type='asset' and normal_balance='debit' and is_active)
   or not exists(select 1 from public.accounting_accounts where id=dr and workspace_id=w and account_type='expense' and is_active)
   or not exists(select 1 from public.accounting_accounts where id=cr and workspace_id=w and account_type='asset' and normal_balance='credit' and is_active)
  then raise exception 'asset_and_depreciation_accounts_required';end if;
  if po is not null then
    if to_regclass('public.purchase_orders') is null then raise exception 'asset_purchase_order_module_unavailable';end if;
    execute 'select exists(select 1 from public.purchase_orders where workspace_id=$1 and id=$2 and status=''received'')'
      into po_received using w,po;
    if not coalesce(po_received,false) then raise exception 'asset_purchase_order_must_be_received';end if;
  end if;
  insert into public.workspace_fixed_assets(
   id,workspace_id,country_code,currency_code,name,acquisition_entry,asset_account,purchase_order_id,
   starts_on,cost,residual,useful_months,depreciation_account,accumulated_account,created_by
  ) values(
   p_asset,w,country,currency,btrim(p_values->>'name'),acquire,asset_acct,po,
   (p_values->>'starts_on')::date,cost,residual,(p_values->>'months')::int,dr,cr,actor
  );
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(w,actor,'finance.asset_registered','fixed_asset',p_asset::text,jsonb_build_object('asset_account',asset_acct,'purchase_order_id',po,'acquisition_entry',acquire));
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

commit;
