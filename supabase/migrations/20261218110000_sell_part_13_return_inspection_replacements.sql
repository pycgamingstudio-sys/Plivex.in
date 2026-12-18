-- Part 13: durable return-line evidence, inspection dispositions and linked replacement fulfilment.
begin;

create unique index if not exists sales_fulfilment_returns_workspace_id_uidx
  on public.sales_fulfilment_returns(workspace_id,id);
alter table public.sales_fulfilment_returns
  add column if not exists rma_number text;
update public.sales_fulfilment_returns
set rma_number='RMA-'||upper(substr(id::text,1,8))
where rma_number is null;
alter table public.sales_fulfilment_returns
  alter column rma_number set default ('RMA-'||upper(substr(gen_random_uuid()::text,1,8))),
  alter column rma_number set not null;
create unique index if not exists sales_fulfilment_returns_rma_number_uidx
  on public.sales_fulfilment_returns(workspace_id,rma_number);
create unique index if not exists sales_fulfilment_lines_workspace_id_uidx
  on public.sales_fulfilment_lines(workspace_id,id);

create table if not exists public.sales_fulfilment_return_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  fulfilment_id uuid not null,
  fulfilment_line_id uuid not null,
  stock_id uuid not null,
  returned_quantity numeric(20,6) not null check(returned_quantity>0),
  created_at timestamptz not null default now(),
  unique(workspace_id,id),
  unique(workspace_id,return_id,fulfilment_line_id),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,fulfilment_id) references public.sales_fulfilments(workspace_id,id) on delete restrict,
  foreign key(workspace_id,fulfilment_line_id) references public.sales_fulfilment_lines(workspace_id,id) on delete restrict,
  foreign key(workspace_id,stock_id) references public.stock(workspace_id,id) on delete restrict
);

-- Backfill return-line evidence from the immutable audit payload for returns recorded before this migration.
insert into public.sales_fulfilment_return_lines(
 workspace_id,return_id,fulfilment_id,fulfilment_line_id,stock_id,returned_quantity
)
select r.workspace_id,r.id,r.fulfilment_id,l.id,l.stock_id,(x.value->>'quantity')::numeric
from public.sales_fulfilment_returns r
join public.workspace_audit_events e
  on e.workspace_id=r.workspace_id and e.action='fulfilment.customer_return'
 and e.metadata->>'return_id'=r.id::text
cross join lateral jsonb_array_elements(
 case when jsonb_typeof(e.metadata->'items')='array' then e.metadata->'items' else '[]'::jsonb end
) x(value)
join public.sales_fulfilment_lines l
  on l.workspace_id=r.workspace_id and l.fulfilment_id=r.fulfilment_id
 and l.id=case when coalesce(x.value->>'line_id','') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}
on conflict(workspace_id,return_id,fulfilment_line_id) do nothing;

create table if not exists public.sales_return_line_inspections (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  return_line_id uuid not null,
  saleable_quantity numeric(20,6) not null default 0 check(saleable_quantity>=0),
  quarantine_quantity numeric(20,6) not null default 0 check(quarantine_quantity>=0),
  write_off_quantity numeric(20,6) not null default 0 check(write_off_quantity>=0),
  quarantine_reservation_id uuid references public.inventory_stock_reservations(id) on delete restrict,
  write_off_movement_id uuid references public.inventory_stock_movements(id) on delete restrict,
  notes text not null,
  inspected_by uuid not null references auth.users(id) on delete restrict,
  inspected_at timestamptz not null default now(),
  unique(workspace_id,return_line_id),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,return_line_id) references public.sales_fulfilment_return_lines(workspace_id,id) on delete restrict
);

create table if not exists public.sales_return_replacements (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  fulfilment_id uuid not null,
  idempotency_key uuid not null,
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,return_id),
  unique(workspace_id,idempotency_key),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,fulfilment_id) references public.sales_fulfilments(workspace_id,id) on delete restrict
);

alter table public.sales_fulfilment_return_lines enable row level security;
alter table public.sales_return_line_inspections enable row level security;
alter table public.sales_return_replacements enable row level security;
revoke all on public.sales_fulfilment_return_lines,public.sales_return_line_inspections,public.sales_return_replacements from public,anon,authenticated;
grant all on public.sales_fulfilment_return_lines,public.sales_return_line_inspections,public.sales_return_replacements to service_role;
create policy sales_fulfilment_return_lines_deny_client on public.sales_fulfilment_return_lines for all to anon,authenticated using(false) with check(false);
create policy sales_return_line_inspections_deny_client on public.sales_return_line_inspections for all to anon,authenticated using(false) with check(false);
create policy sales_return_replacements_deny_client on public.sales_return_replacements for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_record_fulfilment_return(
  p_workspace_id text,p_fulfilment_id uuid,p_credit_note_number text,p_items jsonb,
  p_tax_amount numeric,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $$
declare
  v_user uuid := auth.uid();
  v_fingerprint text;
  v_return public.sales_fulfilment_returns%rowtype;
  v_note public.credit_debit_notes%rowtype;
  v_invoice public.invoices%rowtype;
  v_header public.sales_fulfilments%rowtype;
  v_line public.sales_fulfilment_lines%rowtype;
  v_item jsonb;
  v_items jsonb;
  v_quantity numeric;
  v_entry_id uuid;
  v_original_tax numeric;
  v_original_revenue numeric;
  v_returned_tax numeric;
  v_returned_revenue numeric;
  v_receivable_account uuid;
  v_revenue_account uuid;
  v_tax_account uuid;
  v_result jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    or not public.main_workspace_user_has_permission(p_workspace_id,v_user,'ledger.post')
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_user,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_idempotency_key is null or p_tax_amount is null or not (p_tax_amount between 0 and 9999999999999999)
    or p_tax_amount<>round(p_tax_amount,2) or coalesce(length(btrim(p_credit_note_number)),0) not between 1 and 100
    or coalesce(length(btrim(p_reason)),0) not between 5 and 500 or jsonb_typeof(p_items) is distinct from 'array' then
    return jsonb_build_object('ok',false,'reason','invalid_customer_return');
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 or exists (
    select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'line_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(x->>'quantity','') !~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
  ) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  select jsonb_agg(jsonb_build_object('line_id',(x->>'line_id')::uuid,'quantity',trim_scale((x->>'quantity')::numeric))
    order by (x->>'line_id')::uuid) into v_items from jsonb_array_elements(p_items) x;
  if jsonb_array_length(v_items)<>(select count(distinct x->>'line_id') from jsonb_array_elements(v_items) x)
    or exists (select 1 from jsonb_array_elements(v_items) x where (x->>'quantity')::numeric<=0) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_fulfilment_id,btrim(p_credit_note_number),v_items,
    trim_scale(p_tax_amount),btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':fulfilment-return:'||p_idempotency_key::text,0));
  select * into v_return from public.sales_fulfilment_returns
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_return.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'return_id',v_return.id,'journal_id',v_return.journal_id);
  end if;

  select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and note_number=btrim(p_credit_note_number)
    and note_type='credit' and status='issued' for share;
  if not found or v_note.amount<=0 or v_note.amount<>round(v_note.amount,2) or p_tax_amount>v_note.amount then
    return jsonb_build_object('ok',false,'reason','issued_credit_note_required');
  end if;
  select * into v_invoice from public.invoices where workspace_id=p_workspace_id and id=v_note.invoice_id
    and fulfilment_id=p_fulfilment_id and not is_draft and lower(status) not in ('draft','cancelled','void') for update;
  if not found or v_invoice.currency is distinct from v_note.currency_code then
    return jsonb_build_object('ok',false,'reason','credit_note_invoice_not_linked');
  end if;
  if exists (select 1 from public.sales_fulfilment_returns where workspace_id=p_workspace_id and credit_note_id=v_note.id) then
    return jsonb_build_object('ok',false,'reason','credit_note_already_returned');
  end if;
  select * into v_header from public.sales_fulfilments where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
  if not found or v_header.status not in ('delivered','closed') then
    return jsonb_build_object('ok',false,'reason','fulfilment_not_delivered');
  end if;

  -- Use the original posted accounts and amounts, including historical chart versions.
  select
    max(a.id::text) filter(where a.code='1100' and l.debit>0)::uuid,
    max(a.id::text) filter(where a.code='4000' and l.credit>0)::uuid,
    max(a.id::text) filter(where a.code='2100' and l.credit>0)::uuid,
    coalesce(sum(l.credit) filter(where a.code='4000'),0),
    coalesce(sum(l.credit) filter(where a.code='2100'),0)
  into v_receivable_account,v_revenue_account,v_tax_account,v_original_revenue,v_original_tax
  from public.journal_entries j
  join public.journal_entry_lines l on l.workspace_id=j.workspace_id and l.entry_id=j.id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where j.workspace_id=p_workspace_id and j.source_type='invoice_issued' and j.source_id=v_invoice.id::text and j.status='posted';
  select coalesce(sum(r.tax_amount),0),coalesce(sum(n.amount-r.tax_amount),0)
    into v_returned_tax,v_returned_revenue
  from public.sales_fulfilment_returns r join public.credit_debit_notes n on n.id=r.credit_note_id
  where r.workspace_id=p_workspace_id and n.invoice_id=v_invoice.id;
  if v_receivable_account is null or v_returned_tax+p_tax_amount>v_original_tax
    or v_returned_revenue+v_note.amount-p_tax_amount>v_original_revenue then
    return jsonb_build_object('ok',false,'reason','credit_exceeds_original_tax_or_revenue');
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_quantity:=(v_item->>'quantity')::numeric;
    select * into v_line from public.sales_fulfilment_lines where workspace_id=p_workspace_id
      and fulfilment_id=p_fulfilment_id and id=(v_item->>'line_id')::uuid;
    if not found or v_line.returned_quantity+v_quantity>v_line.delivered_quantity then
      return jsonb_build_object('ok',false,'reason','return_exceeds_delivered_quantity');
    end if;
  end loop;

  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,
    source_type,source_id,status,idempotency_key,request_fingerprint,created_by)
  values(p_workspace_id,'RETURN-'||v_note.id,current_date,'Customer return · '||v_note.note_number,
    v_note.currency_code,'customer_return',v_note.id::text,'draft',md5('fulfilment-return-journal:'||v_note.id)::uuid,
    v_fingerprint,v_user)
  returning id into v_entry_id;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    select p_workspace_id,v_entry_id,account_id,debit,credit
    from (values (v_receivable_account,0::numeric,v_note.amount),
      (v_revenue_account,v_note.amount-p_tax_amount,0::numeric),
      (v_tax_account,p_tax_amount,0::numeric)) lines(account_id,debit,credit)
    where debit>0 or credit>0;
  v_result:=public.main_workspace_post_journal_entry(p_workspace_id,v_entry_id);
  if v_result->>'ok' is distinct from 'true' then
    raise exception using errcode='23514',message='customer_return_journal_failed',detail=v_result->>'reason';
  end if;
  insert into public.sales_fulfilment_returns(workspace_id,fulfilment_id,credit_note_id,journal_id,
    idempotency_key,request_fingerprint,tax_amount,reason,created_by)
  values(p_workspace_id,p_fulfilment_id,v_note.id,v_entry_id,p_idempotency_key,v_fingerprint,
    p_tax_amount,btrim(p_reason),v_user) returning * into v_return;

  for v_line in select l.* from public.sales_fulfilment_lines l
    join jsonb_array_elements(v_items) x on l.id=(x->>'line_id')::uuid
    where l.workspace_id=p_workspace_id and l.fulfilment_id=p_fulfilment_id order by l.stock_id
  loop
    select (x->>'quantity')::numeric into v_quantity from jsonb_array_elements(v_items) x where (x->>'line_id')::uuid=v_line.id;
    insert into public.sales_fulfilment_return_lines(workspace_id,return_id,fulfilment_id,fulfilment_line_id,stock_id,returned_quantity)
    values(p_workspace_id,v_return.id,p_fulfilment_id,v_line.id,v_line.stock_id,v_quantity);
    perform 1 from public.stock where workspace_id=p_workspace_id and id=v_line.stock_id and warehouse_id=v_header.warehouse_id for update;
    if not found then raise exception using errcode='23514',message='return_stock_location_mismatch'; end if;
    v_result:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'customer_return',
      v_quantity,btrim(p_reason),'sales_fulfilment_return',v_return.id::text,transaction_timestamp(),
      md5('fulfilment-return-stock:'||v_return.id||':'||v_line.id)::uuid);
    if v_result->>'ok' is distinct from 'true' then
      raise exception using errcode='23514',message='customer_return_restock_failed',detail=v_result->>'reason';
    end if;
    update public.sales_fulfilment_lines set returned_quantity=returned_quantity+v_quantity,updated_at=now()
      where workspace_id=p_workspace_id and id=v_line.id;
  end loop;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'fulfilment.customer_return','sales_fulfilment',p_fulfilment_id::text,
      jsonb_build_object('return_id',v_return.id,'credit_note_id',v_note.id,'journal_id',v_entry_id,'items',v_items));
  return jsonb_build_object('ok',true,'return_id',v_return.id,'journal_id',v_entry_id);
end;
$$;



create or replace function public.main_workspace_inspect_fulfilment_return_line(
 p_workspace_id text,p_return_line_id uuid,p_saleable_quantity numeric,
 p_quarantine_quantity numeric,p_write_off_quantity numeric,p_notes text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_line public.sales_fulfilment_return_lines%rowtype;
 v_existing public.sales_return_line_inspections%rowtype;v_total numeric;
 v_res jsonb;v_reservation_id uuid;v_movement_id uuid;v_inspection_id uuid;v_available numeric;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_saleable_quantity is null or p_quarantine_quantity is null or p_write_off_quantity is null
    or least(p_saleable_quantity,p_quarantine_quantity,p_write_off_quantity)<0
    or greatest(p_saleable_quantity,p_quarantine_quantity,p_write_off_quantity)>1000000000000
    or p_saleable_quantity<>round(p_saleable_quantity,6)
    or p_quarantine_quantity<>round(p_quarantine_quantity,6)
    or p_write_off_quantity<>round(p_write_off_quantity,6)
    or length(btrim(coalesce(p_notes,'')))<3 or length(p_notes)>500 then
   return jsonb_build_object('ok',false,'reason','invalid_return_inspection');
 end if;
 select * into v_line from public.sales_fulfilment_return_lines
 where workspace_id=p_workspace_id and id=p_return_line_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','return_line_not_found'); end if;
 v_total:=p_saleable_quantity+p_quarantine_quantity+p_write_off_quantity;
 if v_total<>v_line.returned_quantity then
   return jsonb_build_object('ok',false,'reason','inspection_quantity_must_match_returned_quantity');
 end if;
 select * into v_existing from public.sales_return_line_inspections
 where workspace_id=p_workspace_id and return_line_id=p_return_line_id;
 if found then return jsonb_build_object('ok',false,'reason','return_line_already_inspected'); end if;
 select quantity into v_available from public.stock
 where workspace_id=p_workspace_id and id=v_line.stock_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','return_stock_not_found'); end if;
 select v_available-coalesce(sum(quantity-fulfilled_quantity),0) into v_available
 from public.inventory_stock_reservations
 where workspace_id=p_workspace_id and stock_id=v_line.stock_id
   and status='reserved' and (expires_at is null or expires_at>now());
 if v_available<p_quarantine_quantity+p_write_off_quantity then
   return jsonb_build_object('ok',false,'reason','insufficient_unreserved_return_stock');
 end if;
 if p_quarantine_quantity>0 then
   v_res:=public.main_workspace_reserve_stock(p_workspace_id,v_line.stock_id,p_quarantine_quantity,
     'return_quarantine',p_return_line_id::text,md5('return-quarantine:'||p_return_line_id)::uuid);
   if coalesce((v_res->>'ok')::boolean,false)=false then
     return jsonb_build_object('ok',false,'reason',coalesce(v_res->>'reason','quarantine_reservation_failed'));
   end if;
   v_reservation_id:=(v_res->>'reservation_id')::uuid;
 end if;
 if p_write_off_quantity>0 then
   v_res:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'write_off',
     -p_write_off_quantity,'Customer return inspection write-off: '||btrim(p_notes),
     'sales_return_inspection',p_return_line_id::text,transaction_timestamp(),
     md5('return-writeoff:'||p_return_line_id)::uuid);
   if coalesce((v_res->>'ok')::boolean,false)=false then
     return jsonb_build_object('ok',false,'reason',coalesce(v_res->>'reason','write_off_failed'));
   end if;
   v_movement_id:=(v_res->>'movement_id')::uuid;
 end if;
 insert into public.sales_return_line_inspections(workspace_id,return_id,return_line_id,
   saleable_quantity,quarantine_quantity,write_off_quantity,quarantine_reservation_id,
   write_off_movement_id,notes,inspected_by)
 values(p_workspace_id,v_line.return_id,p_return_line_id,p_saleable_quantity,p_quarantine_quantity,
   p_write_off_quantity,v_reservation_id,v_movement_id,btrim(p_notes),v_user)
 returning id into v_inspection_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.return_inspected','sales_fulfilment_return_line',
   p_return_line_id::text,jsonb_build_object('inspection_id',v_inspection_id,
   'saleable_quantity',p_saleable_quantity,'quarantine_quantity',p_quarantine_quantity,
   'write_off_quantity',p_write_off_quantity,'notes',btrim(p_notes)));
 return jsonb_build_object('ok',true,'inspection_id',v_inspection_id,
   'quarantine_reservation_id',v_reservation_id,'write_off_movement_id',v_movement_id);
end;
$function$;

create or replace function public.main_workspace_create_return_replacement(
 p_workspace_id text,p_return_id uuid,p_warehouse_id uuid,p_lines jsonb,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_return public.sales_fulfilment_returns%rowtype;
 v_note public.credit_debit_notes%rowtype;v_existing public.sales_return_replacements%rowtype;
 v_result jsonb;v_fulfilment_id uuid;v_replacement_id uuid;v_fingerprint text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_return_id is null or p_warehouse_id is null or p_idempotency_key is null
   or p_lines is null or jsonb_typeof(p_lines) is distinct from 'array' then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_request');
 end if;
 if jsonb_array_length(p_lines) not between 1 and 100 then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_request');
 end if;
 v_fingerprint:=md5(jsonb_build_array(p_return_id,p_warehouse_id,p_lines)::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':return-replacement:'||p_return_id::text,0));
 select * into v_existing from public.sales_return_replacements where workspace_id=p_workspace_id and return_id=p_return_id;
 if found then
   if v_existing.idempotency_key=p_idempotency_key and v_existing.request_fingerprint<>v_fingerprint then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'duplicate',true,'replacement_id',v_existing.id,'fulfilment_id',v_existing.fulfilment_id);
 end if;
 select * into v_return from public.sales_fulfilment_returns where workspace_id=p_workspace_id and id=p_return_id;
 if not found then return jsonb_build_object('ok',false,'reason','return_not_found'); end if;
 if exists(select 1 from public.sales_fulfilment_return_lines l
   left join public.sales_return_line_inspections i on i.workspace_id=l.workspace_id and i.return_line_id=l.id
   where l.workspace_id=p_workspace_id and l.return_id=p_return_id and i.id is null) then
   return jsonb_build_object('ok',false,'reason','return_inspection_incomplete');
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_lines) x(value)
   where coalesce(x.value->>'stock_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or case when coalesce(x.value->>'quantity','') ~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
           then (x.value->>'quantity')::numeric<=0 else true end
 ) or (select count(*) from jsonb_array_elements(p_lines))
      <> (select count(distinct value->>'stock_id') from jsonb_array_elements(p_lines)) then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_lines');
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_lines) x(value)
   left join (
     select stock_id,sum(returned_quantity) as returned_quantity
     from public.sales_fulfilment_return_lines
     where workspace_id=p_workspace_id and return_id=p_return_id
     group by stock_id
   ) returned on returned.stock_id=(x.value->>'stock_id')::uuid
   where returned.stock_id is null
      or (x.value->>'quantity')::numeric>returned.returned_quantity
 ) then
   return jsonb_build_object('ok',false,'reason','replacement_exceeds_returned_quantity');
 end if;
 select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and id=v_return.credit_note_id;
 if not found then return jsonb_build_object('ok',false,'reason','credit_note_not_found'); end if;
 v_result:=public.main_workspace_create_fulfilment(p_workspace_id,p_warehouse_id,'manual_order',
   'replacement:'||p_return_id::text,p_lines,p_idempotency_key,
   'Replacement for customer return '||p_return_id::text);
 if coalesce((v_result->>'ok')::boolean,false)=false then
   return jsonb_build_object('ok',false,'reason',coalesce(v_result->>'reason','replacement_fulfilment_failed'));
 end if;
 v_fulfilment_id:=(v_result->>'fulfilment_id')::uuid;
 insert into public.sales_return_replacements(workspace_id,return_id,invoice_id,fulfilment_id,idempotency_key,request_fingerprint,created_by)
 values(p_workspace_id,p_return_id,v_note.invoice_id,v_fulfilment_id,p_idempotency_key,v_fingerprint,v_user)
 returning id into v_replacement_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.return_replacement_created','sales_fulfilment_return',
   p_return_id::text,jsonb_build_object('replacement_id',v_replacement_id,
   'fulfilment_id',v_fulfilment_id,'invoice_id',v_note.invoice_id));
 return jsonb_build_object('ok',true,'replacement_id',v_replacement_id,
   'fulfilment_id',v_fulfilment_id,'invoice_id',v_note.invoice_id,'status',v_result->>'status');
end;
$function$;

create or replace function public.main_workspace_list_fulfilment_returns(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'return_id',r.id,'rma_number',r.rma_number,'fulfilment_id',r.fulfilment_id,'credit_note_id',r.credit_note_id,
   'replacement',(select jsonb_build_object('id',rr.id,'fulfilment_id',rr.fulfilment_id)
     from public.sales_return_replacements rr where rr.workspace_id=r.workspace_id and rr.return_id=r.id),
   'credit_note_number',n.note_number,'reason',r.reason,'created_at',r.created_at,
   'lines',(select coalesce(jsonb_agg(jsonb_build_object(
     'return_line_id',rl.id,'fulfilment_line_id',rl.fulfilment_line_id,'stock_id',rl.stock_id,
     'stock_name',s.name,'returned_quantity',rl.returned_quantity,
     'inspection',case when i.id is null then null else jsonb_build_object(
       'saleable_quantity',i.saleable_quantity,'quarantine_quantity',i.quarantine_quantity,
       'write_off_quantity',i.write_off_quantity,'notes',i.notes,'inspected_at',i.inspected_at) end
   ) order by rl.created_at),'[]'::jsonb)
   from public.sales_fulfilment_return_lines rl
   join public.stock s on s.workspace_id=rl.workspace_id and s.id=rl.stock_id
   left join public.sales_return_line_inspections i on i.workspace_id=rl.workspace_id and i.return_line_id=rl.id
   where rl.workspace_id=r.workspace_id and rl.return_id=r.id)
 ) order by r.created_at desc),'[]'::jsonb) into v_rows
 from public.sales_fulfilment_returns r
 join public.credit_debit_notes n on n.workspace_id=r.workspace_id and n.id=r.credit_note_id
 where r.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'returns',v_rows);
end;
$function$;

revoke all on function public.main_workspace_inspect_fulfilment_return_line(text,uuid,numeric,numeric,numeric,text) from public,anon;
revoke all on function public.main_workspace_create_return_replacement(text,uuid,uuid,jsonb,uuid) from public,anon;
revoke all on function public.main_workspace_list_fulfilment_returns(text) from public,anon;
grant execute on function public.main_workspace_inspect_fulfilment_return_line(text,uuid,numeric,numeric,numeric,text) to authenticated;
grant execute on function public.main_workspace_create_return_replacement(text,uuid,uuid,jsonb,uuid) to authenticated;
grant execute on function public.main_workspace_list_fulfilment_returns(text) to authenticated;

commit;

               then (x.value->>'line_id')::uuid else null end
where case when coalesce(x.value->>'quantity','') ~ '^[0-9]{1,14}(\.[0-9]{1,6})?
on conflict(workspace_id,return_id,fulfilment_line_id) do nothing;

create table if not exists public.sales_return_line_inspections (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  return_line_id uuid not null,
  saleable_quantity numeric(20,6) not null default 0 check(saleable_quantity>=0),
  quarantine_quantity numeric(20,6) not null default 0 check(quarantine_quantity>=0),
  write_off_quantity numeric(20,6) not null default 0 check(write_off_quantity>=0),
  quarantine_reservation_id uuid references public.inventory_stock_reservations(id) on delete restrict,
  write_off_movement_id uuid references public.inventory_stock_movements(id) on delete restrict,
  notes text not null,
  inspected_by uuid not null references auth.users(id) on delete restrict,
  inspected_at timestamptz not null default now(),
  unique(workspace_id,return_line_id),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,return_line_id) references public.sales_fulfilment_return_lines(workspace_id,id) on delete restrict
);

create table if not exists public.sales_return_replacements (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  fulfilment_id uuid not null,
  idempotency_key uuid not null,
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,return_id),
  unique(workspace_id,idempotency_key),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,fulfilment_id) references public.sales_fulfilments(workspace_id,id) on delete restrict
);

alter table public.sales_fulfilment_return_lines enable row level security;
alter table public.sales_return_line_inspections enable row level security;
alter table public.sales_return_replacements enable row level security;
revoke all on public.sales_fulfilment_return_lines,public.sales_return_line_inspections,public.sales_return_replacements from public,anon,authenticated;
grant all on public.sales_fulfilment_return_lines,public.sales_return_line_inspections,public.sales_return_replacements to service_role;
create policy sales_fulfilment_return_lines_deny_client on public.sales_fulfilment_return_lines for all to anon,authenticated using(false) with check(false);
create policy sales_return_line_inspections_deny_client on public.sales_return_line_inspections for all to anon,authenticated using(false) with check(false);
create policy sales_return_replacements_deny_client on public.sales_return_replacements for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_record_fulfilment_return(
  p_workspace_id text,p_fulfilment_id uuid,p_credit_note_number text,p_items jsonb,
  p_tax_amount numeric,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $$
declare
  v_user uuid := auth.uid();
  v_fingerprint text;
  v_return public.sales_fulfilment_returns%rowtype;
  v_note public.credit_debit_notes%rowtype;
  v_invoice public.invoices%rowtype;
  v_header public.sales_fulfilments%rowtype;
  v_line public.sales_fulfilment_lines%rowtype;
  v_item jsonb;
  v_items jsonb;
  v_quantity numeric;
  v_entry_id uuid;
  v_original_tax numeric;
  v_original_revenue numeric;
  v_returned_tax numeric;
  v_returned_revenue numeric;
  v_receivable_account uuid;
  v_revenue_account uuid;
  v_tax_account uuid;
  v_result jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    or not public.main_workspace_user_has_permission(p_workspace_id,v_user,'ledger.post')
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_user,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_idempotency_key is null or p_tax_amount is null or not (p_tax_amount between 0 and 9999999999999999)
    or p_tax_amount<>round(p_tax_amount,2) or coalesce(length(btrim(p_credit_note_number)),0) not between 1 and 100
    or coalesce(length(btrim(p_reason)),0) not between 5 and 500 or jsonb_typeof(p_items) is distinct from 'array' then
    return jsonb_build_object('ok',false,'reason','invalid_customer_return');
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 or exists (
    select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'line_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(x->>'quantity','') !~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
  ) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  select jsonb_agg(jsonb_build_object('line_id',(x->>'line_id')::uuid,'quantity',trim_scale((x->>'quantity')::numeric))
    order by (x->>'line_id')::uuid) into v_items from jsonb_array_elements(p_items) x;
  if jsonb_array_length(v_items)<>(select count(distinct x->>'line_id') from jsonb_array_elements(v_items) x)
    or exists (select 1 from jsonb_array_elements(v_items) x where (x->>'quantity')::numeric<=0) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_fulfilment_id,btrim(p_credit_note_number),v_items,
    trim_scale(p_tax_amount),btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':fulfilment-return:'||p_idempotency_key::text,0));
  select * into v_return from public.sales_fulfilment_returns
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_return.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'return_id',v_return.id,'journal_id',v_return.journal_id);
  end if;

  select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and note_number=btrim(p_credit_note_number)
    and note_type='credit' and status='issued' for share;
  if not found or v_note.amount<=0 or v_note.amount<>round(v_note.amount,2) or p_tax_amount>v_note.amount then
    return jsonb_build_object('ok',false,'reason','issued_credit_note_required');
  end if;
  select * into v_invoice from public.invoices where workspace_id=p_workspace_id and id=v_note.invoice_id
    and fulfilment_id=p_fulfilment_id and not is_draft and lower(status) not in ('draft','cancelled','void') for update;
  if not found or v_invoice.currency is distinct from v_note.currency_code then
    return jsonb_build_object('ok',false,'reason','credit_note_invoice_not_linked');
  end if;
  if exists (select 1 from public.sales_fulfilment_returns where workspace_id=p_workspace_id and credit_note_id=v_note.id) then
    return jsonb_build_object('ok',false,'reason','credit_note_already_returned');
  end if;
  select * into v_header from public.sales_fulfilments where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
  if not found or v_header.status not in ('delivered','closed') then
    return jsonb_build_object('ok',false,'reason','fulfilment_not_delivered');
  end if;

  -- Use the original posted accounts and amounts, including historical chart versions.
  select
    max(a.id::text) filter(where a.code='1100' and l.debit>0)::uuid,
    max(a.id::text) filter(where a.code='4000' and l.credit>0)::uuid,
    max(a.id::text) filter(where a.code='2100' and l.credit>0)::uuid,
    coalesce(sum(l.credit) filter(where a.code='4000'),0),
    coalesce(sum(l.credit) filter(where a.code='2100'),0)
  into v_receivable_account,v_revenue_account,v_tax_account,v_original_revenue,v_original_tax
  from public.journal_entries j
  join public.journal_entry_lines l on l.workspace_id=j.workspace_id and l.entry_id=j.id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where j.workspace_id=p_workspace_id and j.source_type='invoice_issued' and j.source_id=v_invoice.id::text and j.status='posted';
  select coalesce(sum(r.tax_amount),0),coalesce(sum(n.amount-r.tax_amount),0)
    into v_returned_tax,v_returned_revenue
  from public.sales_fulfilment_returns r join public.credit_debit_notes n on n.id=r.credit_note_id
  where r.workspace_id=p_workspace_id and n.invoice_id=v_invoice.id;
  if v_receivable_account is null or v_returned_tax+p_tax_amount>v_original_tax
    or v_returned_revenue+v_note.amount-p_tax_amount>v_original_revenue then
    return jsonb_build_object('ok',false,'reason','credit_exceeds_original_tax_or_revenue');
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_quantity:=(v_item->>'quantity')::numeric;
    select * into v_line from public.sales_fulfilment_lines where workspace_id=p_workspace_id
      and fulfilment_id=p_fulfilment_id and id=(v_item->>'line_id')::uuid;
    if not found or v_line.returned_quantity+v_quantity>v_line.delivered_quantity then
      return jsonb_build_object('ok',false,'reason','return_exceeds_delivered_quantity');
    end if;
  end loop;

  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,
    source_type,source_id,status,idempotency_key,request_fingerprint,created_by)
  values(p_workspace_id,'RETURN-'||v_note.id,current_date,'Customer return · '||v_note.note_number,
    v_note.currency_code,'customer_return',v_note.id::text,'draft',md5('fulfilment-return-journal:'||v_note.id)::uuid,
    v_fingerprint,v_user)
  returning id into v_entry_id;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    select p_workspace_id,v_entry_id,account_id,debit,credit
    from (values (v_receivable_account,0::numeric,v_note.amount),
      (v_revenue_account,v_note.amount-p_tax_amount,0::numeric),
      (v_tax_account,p_tax_amount,0::numeric)) lines(account_id,debit,credit)
    where debit>0 or credit>0;
  v_result:=public.main_workspace_post_journal_entry(p_workspace_id,v_entry_id);
  if v_result->>'ok' is distinct from 'true' then
    raise exception using errcode='23514',message='customer_return_journal_failed',detail=v_result->>'reason';
  end if;
  insert into public.sales_fulfilment_returns(workspace_id,fulfilment_id,credit_note_id,journal_id,
    idempotency_key,request_fingerprint,tax_amount,reason,created_by)
  values(p_workspace_id,p_fulfilment_id,v_note.id,v_entry_id,p_idempotency_key,v_fingerprint,
    p_tax_amount,btrim(p_reason),v_user) returning * into v_return;

  for v_line in select l.* from public.sales_fulfilment_lines l
    join jsonb_array_elements(v_items) x on l.id=(x->>'line_id')::uuid
    where l.workspace_id=p_workspace_id and l.fulfilment_id=p_fulfilment_id order by l.stock_id
  loop
    select (x->>'quantity')::numeric into v_quantity from jsonb_array_elements(v_items) x where (x->>'line_id')::uuid=v_line.id;
    insert into public.sales_fulfilment_return_lines(workspace_id,return_id,fulfilment_id,fulfilment_line_id,stock_id,returned_quantity)
    values(p_workspace_id,v_return.id,p_fulfilment_id,v_line.id,v_line.stock_id,v_quantity);
    perform 1 from public.stock where workspace_id=p_workspace_id and id=v_line.stock_id and warehouse_id=v_header.warehouse_id for update;
    if not found then raise exception using errcode='23514',message='return_stock_location_mismatch'; end if;
    v_result:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'customer_return',
      v_quantity,btrim(p_reason),'sales_fulfilment_return',v_return.id::text,transaction_timestamp(),
      md5('fulfilment-return-stock:'||v_return.id||':'||v_line.id)::uuid);
    if v_result->>'ok' is distinct from 'true' then
      raise exception using errcode='23514',message='customer_return_restock_failed',detail=v_result->>'reason';
    end if;
    update public.sales_fulfilment_lines set returned_quantity=returned_quantity+v_quantity,updated_at=now()
      where workspace_id=p_workspace_id and id=v_line.id;
  end loop;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'fulfilment.customer_return','sales_fulfilment',p_fulfilment_id::text,
      jsonb_build_object('return_id',v_return.id,'credit_note_id',v_note.id,'journal_id',v_entry_id,'items',v_items));
  return jsonb_build_object('ok',true,'return_id',v_return.id,'journal_id',v_entry_id);
end;
$$;



create or replace function public.main_workspace_inspect_fulfilment_return_line(
 p_workspace_id text,p_return_line_id uuid,p_saleable_quantity numeric,
 p_quarantine_quantity numeric,p_write_off_quantity numeric,p_notes text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_line public.sales_fulfilment_return_lines%rowtype;
 v_existing public.sales_return_line_inspections%rowtype;v_total numeric;
 v_res jsonb;v_reservation_id uuid;v_movement_id uuid;v_inspection_id uuid;v_available numeric;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_saleable_quantity is null or p_quarantine_quantity is null or p_write_off_quantity is null
    or least(p_saleable_quantity,p_quarantine_quantity,p_write_off_quantity)<0
    or greatest(p_saleable_quantity,p_quarantine_quantity,p_write_off_quantity)>1000000000000
    or p_saleable_quantity<>round(p_saleable_quantity,6)
    or p_quarantine_quantity<>round(p_quarantine_quantity,6)
    or p_write_off_quantity<>round(p_write_off_quantity,6)
    or length(btrim(coalesce(p_notes,'')))<3 or length(p_notes)>500 then
   return jsonb_build_object('ok',false,'reason','invalid_return_inspection');
 end if;
 select * into v_line from public.sales_fulfilment_return_lines
 where workspace_id=p_workspace_id and id=p_return_line_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','return_line_not_found'); end if;
 v_total:=p_saleable_quantity+p_quarantine_quantity+p_write_off_quantity;
 if v_total<>v_line.returned_quantity then
   return jsonb_build_object('ok',false,'reason','inspection_quantity_must_match_returned_quantity');
 end if;
 select * into v_existing from public.sales_return_line_inspections
 where workspace_id=p_workspace_id and return_line_id=p_return_line_id;
 if found then return jsonb_build_object('ok',false,'reason','return_line_already_inspected'); end if;
 select quantity into v_available from public.stock
 where workspace_id=p_workspace_id and id=v_line.stock_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','return_stock_not_found'); end if;
 select v_available-coalesce(sum(quantity-fulfilled_quantity),0) into v_available
 from public.inventory_stock_reservations
 where workspace_id=p_workspace_id and stock_id=v_line.stock_id
   and status='reserved' and (expires_at is null or expires_at>now());
 if v_available<p_quarantine_quantity+p_write_off_quantity then
   return jsonb_build_object('ok',false,'reason','insufficient_unreserved_return_stock');
 end if;
 if p_quarantine_quantity>0 then
   v_res:=public.main_workspace_reserve_stock(p_workspace_id,v_line.stock_id,p_quarantine_quantity,
     'return_quarantine',p_return_line_id::text,md5('return-quarantine:'||p_return_line_id)::uuid);
   if coalesce((v_res->>'ok')::boolean,false)=false then
     return jsonb_build_object('ok',false,'reason',coalesce(v_res->>'reason','quarantine_reservation_failed'));
   end if;
   v_reservation_id:=(v_res->>'reservation_id')::uuid;
 end if;
 if p_write_off_quantity>0 then
   v_res:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'write_off',
     -p_write_off_quantity,'Customer return inspection write-off: '||btrim(p_notes),
     'sales_return_inspection',p_return_line_id::text,transaction_timestamp(),
     md5('return-writeoff:'||p_return_line_id)::uuid);
   if coalesce((v_res->>'ok')::boolean,false)=false then
     return jsonb_build_object('ok',false,'reason',coalesce(v_res->>'reason','write_off_failed'));
   end if;
   v_movement_id:=(v_res->>'movement_id')::uuid;
 end if;
 insert into public.sales_return_line_inspections(workspace_id,return_id,return_line_id,
   saleable_quantity,quarantine_quantity,write_off_quantity,quarantine_reservation_id,
   write_off_movement_id,notes,inspected_by)
 values(p_workspace_id,v_line.return_id,p_return_line_id,p_saleable_quantity,p_quarantine_quantity,
   p_write_off_quantity,v_reservation_id,v_movement_id,btrim(p_notes),v_user)
 returning id into v_inspection_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.return_inspected','sales_fulfilment_return_line',
   p_return_line_id::text,jsonb_build_object('inspection_id',v_inspection_id,
   'saleable_quantity',p_saleable_quantity,'quarantine_quantity',p_quarantine_quantity,
   'write_off_quantity',p_write_off_quantity,'notes',btrim(p_notes)));
 return jsonb_build_object('ok',true,'inspection_id',v_inspection_id,
   'quarantine_reservation_id',v_reservation_id,'write_off_movement_id',v_movement_id);
end;
$function$;

create or replace function public.main_workspace_create_return_replacement(
 p_workspace_id text,p_return_id uuid,p_warehouse_id uuid,p_lines jsonb,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_return public.sales_fulfilment_returns%rowtype;
 v_note public.credit_debit_notes%rowtype;v_existing public.sales_return_replacements%rowtype;
 v_result jsonb;v_fulfilment_id uuid;v_replacement_id uuid;v_fingerprint text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_return_id is null or p_warehouse_id is null or p_idempotency_key is null
   or p_lines is null or jsonb_typeof(p_lines) is distinct from 'array' then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_request');
 end if;
 if jsonb_array_length(p_lines) not between 1 and 100 then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_request');
 end if;
 v_fingerprint:=md5(jsonb_build_array(p_return_id,p_warehouse_id,p_lines)::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':return-replacement:'||p_return_id::text,0));
 select * into v_existing from public.sales_return_replacements where workspace_id=p_workspace_id and return_id=p_return_id;
 if found then
   if v_existing.idempotency_key=p_idempotency_key and v_existing.request_fingerprint<>v_fingerprint then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'duplicate',true,'replacement_id',v_existing.id,'fulfilment_id',v_existing.fulfilment_id);
 end if;
 select * into v_return from public.sales_fulfilment_returns where workspace_id=p_workspace_id and id=p_return_id;
 if not found then return jsonb_build_object('ok',false,'reason','return_not_found'); end if;
 if exists(select 1 from public.sales_fulfilment_return_lines l
   left join public.sales_return_line_inspections i on i.workspace_id=l.workspace_id and i.return_line_id=l.id
   where l.workspace_id=p_workspace_id and l.return_id=p_return_id and i.id is null) then
   return jsonb_build_object('ok',false,'reason','return_inspection_incomplete');
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_lines) x(value)
   where coalesce(x.value->>'stock_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or case when coalesce(x.value->>'quantity','') ~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
           then (x.value->>'quantity')::numeric<=0 else true end
 ) or (select count(*) from jsonb_array_elements(p_lines))
      <> (select count(distinct value->>'stock_id') from jsonb_array_elements(p_lines)) then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_lines');
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_lines) x(value)
   left join (
     select stock_id,sum(returned_quantity) as returned_quantity
     from public.sales_fulfilment_return_lines
     where workspace_id=p_workspace_id and return_id=p_return_id
     group by stock_id
   ) returned on returned.stock_id=(x.value->>'stock_id')::uuid
   where returned.stock_id is null
      or (x.value->>'quantity')::numeric>returned.returned_quantity
 ) then
   return jsonb_build_object('ok',false,'reason','replacement_exceeds_returned_quantity');
 end if;
 select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and id=v_return.credit_note_id;
 if not found then return jsonb_build_object('ok',false,'reason','credit_note_not_found'); end if;
 v_result:=public.main_workspace_create_fulfilment(p_workspace_id,p_warehouse_id,'manual_order',
   'replacement:'||p_return_id::text,p_lines,p_idempotency_key,
   'Replacement for customer return '||p_return_id::text);
 if coalesce((v_result->>'ok')::boolean,false)=false then
   return jsonb_build_object('ok',false,'reason',coalesce(v_result->>'reason','replacement_fulfilment_failed'));
 end if;
 v_fulfilment_id:=(v_result->>'fulfilment_id')::uuid;
 insert into public.sales_return_replacements(workspace_id,return_id,invoice_id,fulfilment_id,idempotency_key,request_fingerprint,created_by)
 values(p_workspace_id,p_return_id,v_note.invoice_id,v_fulfilment_id,p_idempotency_key,v_fingerprint,v_user)
 returning id into v_replacement_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.return_replacement_created','sales_fulfilment_return',
   p_return_id::text,jsonb_build_object('replacement_id',v_replacement_id,
   'fulfilment_id',v_fulfilment_id,'invoice_id',v_note.invoice_id));
 return jsonb_build_object('ok',true,'replacement_id',v_replacement_id,
   'fulfilment_id',v_fulfilment_id,'invoice_id',v_note.invoice_id,'status',v_result->>'status');
end;
$function$;

create or replace function public.main_workspace_list_fulfilment_returns(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'return_id',r.id,'rma_number',r.rma_number,'fulfilment_id',r.fulfilment_id,'credit_note_id',r.credit_note_id,
   'replacement',(select jsonb_build_object('id',rr.id,'fulfilment_id',rr.fulfilment_id)
     from public.sales_return_replacements rr where rr.workspace_id=r.workspace_id and rr.return_id=r.id),
   'credit_note_number',n.note_number,'reason',r.reason,'created_at',r.created_at,
   'lines',(select coalesce(jsonb_agg(jsonb_build_object(
     'return_line_id',rl.id,'fulfilment_line_id',rl.fulfilment_line_id,'stock_id',rl.stock_id,
     'stock_name',s.name,'returned_quantity',rl.returned_quantity,
     'inspection',case when i.id is null then null else jsonb_build_object(
       'saleable_quantity',i.saleable_quantity,'quarantine_quantity',i.quarantine_quantity,
       'write_off_quantity',i.write_off_quantity,'notes',i.notes,'inspected_at',i.inspected_at) end
   ) order by rl.created_at),'[]'::jsonb)
   from public.sales_fulfilment_return_lines rl
   join public.stock s on s.workspace_id=rl.workspace_id and s.id=rl.stock_id
   left join public.sales_return_line_inspections i on i.workspace_id=rl.workspace_id and i.return_line_id=rl.id
   where rl.workspace_id=r.workspace_id and rl.return_id=r.id)
 ) order by r.created_at desc),'[]'::jsonb) into v_rows
 from public.sales_fulfilment_returns r
 join public.credit_debit_notes n on n.workspace_id=r.workspace_id and n.id=r.credit_note_id
 where r.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'returns',v_rows);
end;
$function$;

revoke all on function public.main_workspace_inspect_fulfilment_return_line(text,uuid,numeric,numeric,numeric,text) from public,anon;
revoke all on function public.main_workspace_create_return_replacement(text,uuid,uuid,jsonb,uuid) from public,anon;
revoke all on function public.main_workspace_list_fulfilment_returns(text) from public,anon;
grant execute on function public.main_workspace_inspect_fulfilment_return_line(text,uuid,numeric,numeric,numeric,text) to authenticated;
grant execute on function public.main_workspace_create_return_replacement(text,uuid,uuid,jsonb,uuid) to authenticated;
grant execute on function public.main_workspace_list_fulfilment_returns(text) to authenticated;

commit;

           then (x.value->>'quantity')::numeric>0 else false end
on conflict(workspace_id,return_id,fulfilment_line_id) do nothing;

create table if not exists public.sales_return_line_inspections (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  return_line_id uuid not null,
  saleable_quantity numeric(20,6) not null default 0 check(saleable_quantity>=0),
  quarantine_quantity numeric(20,6) not null default 0 check(quarantine_quantity>=0),
  write_off_quantity numeric(20,6) not null default 0 check(write_off_quantity>=0),
  quarantine_reservation_id uuid references public.inventory_stock_reservations(id) on delete restrict,
  write_off_movement_id uuid references public.inventory_stock_movements(id) on delete restrict,
  notes text not null,
  inspected_by uuid not null references auth.users(id) on delete restrict,
  inspected_at timestamptz not null default now(),
  unique(workspace_id,return_line_id),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,return_line_id) references public.sales_fulfilment_return_lines(workspace_id,id) on delete restrict
);

create table if not exists public.sales_return_replacements (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  return_id uuid not null,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  fulfilment_id uuid not null,
  idempotency_key uuid not null,
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,return_id),
  unique(workspace_id,idempotency_key),
  foreign key(workspace_id,return_id) references public.sales_fulfilment_returns(workspace_id,id) on delete restrict,
  foreign key(workspace_id,fulfilment_id) references public.sales_fulfilments(workspace_id,id) on delete restrict
);

alter table public.sales_fulfilment_return_lines enable row level security;
alter table public.sales_return_line_inspections enable row level security;
alter table public.sales_return_replacements enable row level security;
revoke all on public.sales_fulfilment_return_lines,public.sales_return_line_inspections,public.sales_return_replacements from public,anon,authenticated;
grant all on public.sales_fulfilment_return_lines,public.sales_return_line_inspections,public.sales_return_replacements to service_role;
create policy sales_fulfilment_return_lines_deny_client on public.sales_fulfilment_return_lines for all to anon,authenticated using(false) with check(false);
create policy sales_return_line_inspections_deny_client on public.sales_return_line_inspections for all to anon,authenticated using(false) with check(false);
create policy sales_return_replacements_deny_client on public.sales_return_replacements for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_record_fulfilment_return(
  p_workspace_id text,p_fulfilment_id uuid,p_credit_note_number text,p_items jsonb,
  p_tax_amount numeric,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $$
declare
  v_user uuid := auth.uid();
  v_fingerprint text;
  v_return public.sales_fulfilment_returns%rowtype;
  v_note public.credit_debit_notes%rowtype;
  v_invoice public.invoices%rowtype;
  v_header public.sales_fulfilments%rowtype;
  v_line public.sales_fulfilment_lines%rowtype;
  v_item jsonb;
  v_items jsonb;
  v_quantity numeric;
  v_entry_id uuid;
  v_original_tax numeric;
  v_original_revenue numeric;
  v_returned_tax numeric;
  v_returned_revenue numeric;
  v_receivable_account uuid;
  v_revenue_account uuid;
  v_tax_account uuid;
  v_result jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role])
    or not public.main_workspace_user_has_permission(p_workspace_id,v_user,'ledger.post')
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_user,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_idempotency_key is null or p_tax_amount is null or not (p_tax_amount between 0 and 9999999999999999)
    or p_tax_amount<>round(p_tax_amount,2) or coalesce(length(btrim(p_credit_note_number)),0) not between 1 and 100
    or coalesce(length(btrim(p_reason)),0) not between 5 and 500 or jsonb_typeof(p_items) is distinct from 'array' then
    return jsonb_build_object('ok',false,'reason','invalid_customer_return');
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 or exists (
    select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'line_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(x->>'quantity','') !~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
  ) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  select jsonb_agg(jsonb_build_object('line_id',(x->>'line_id')::uuid,'quantity',trim_scale((x->>'quantity')::numeric))
    order by (x->>'line_id')::uuid) into v_items from jsonb_array_elements(p_items) x;
  if jsonb_array_length(v_items)<>(select count(distinct x->>'line_id') from jsonb_array_elements(v_items) x)
    or exists (select 1 from jsonb_array_elements(v_items) x where (x->>'quantity')::numeric<=0) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  v_fingerprint:=md5(jsonb_build_array(p_fulfilment_id,btrim(p_credit_note_number),v_items,
    trim_scale(p_tax_amount),btrim(p_reason))::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':fulfilment-return:'||p_idempotency_key::text,0));
  select * into v_return from public.sales_fulfilment_returns
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key;
  if found then
    if v_return.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'return_id',v_return.id,'journal_id',v_return.journal_id);
  end if;

  select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and note_number=btrim(p_credit_note_number)
    and note_type='credit' and status='issued' for share;
  if not found or v_note.amount<=0 or v_note.amount<>round(v_note.amount,2) or p_tax_amount>v_note.amount then
    return jsonb_build_object('ok',false,'reason','issued_credit_note_required');
  end if;
  select * into v_invoice from public.invoices where workspace_id=p_workspace_id and id=v_note.invoice_id
    and fulfilment_id=p_fulfilment_id and not is_draft and lower(status) not in ('draft','cancelled','void') for update;
  if not found or v_invoice.currency is distinct from v_note.currency_code then
    return jsonb_build_object('ok',false,'reason','credit_note_invoice_not_linked');
  end if;
  if exists (select 1 from public.sales_fulfilment_returns where workspace_id=p_workspace_id and credit_note_id=v_note.id) then
    return jsonb_build_object('ok',false,'reason','credit_note_already_returned');
  end if;
  select * into v_header from public.sales_fulfilments where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
  if not found or v_header.status not in ('delivered','closed') then
    return jsonb_build_object('ok',false,'reason','fulfilment_not_delivered');
  end if;

  -- Use the original posted accounts and amounts, including historical chart versions.
  select
    max(a.id::text) filter(where a.code='1100' and l.debit>0)::uuid,
    max(a.id::text) filter(where a.code='4000' and l.credit>0)::uuid,
    max(a.id::text) filter(where a.code='2100' and l.credit>0)::uuid,
    coalesce(sum(l.credit) filter(where a.code='4000'),0),
    coalesce(sum(l.credit) filter(where a.code='2100'),0)
  into v_receivable_account,v_revenue_account,v_tax_account,v_original_revenue,v_original_tax
  from public.journal_entries j
  join public.journal_entry_lines l on l.workspace_id=j.workspace_id and l.entry_id=j.id
  join public.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
  where j.workspace_id=p_workspace_id and j.source_type='invoice_issued' and j.source_id=v_invoice.id::text and j.status='posted';
  select coalesce(sum(r.tax_amount),0),coalesce(sum(n.amount-r.tax_amount),0)
    into v_returned_tax,v_returned_revenue
  from public.sales_fulfilment_returns r join public.credit_debit_notes n on n.id=r.credit_note_id
  where r.workspace_id=p_workspace_id and n.invoice_id=v_invoice.id;
  if v_receivable_account is null or v_returned_tax+p_tax_amount>v_original_tax
    or v_returned_revenue+v_note.amount-p_tax_amount>v_original_revenue then
    return jsonb_build_object('ok',false,'reason','credit_exceeds_original_tax_or_revenue');
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_quantity:=(v_item->>'quantity')::numeric;
    select * into v_line from public.sales_fulfilment_lines where workspace_id=p_workspace_id
      and fulfilment_id=p_fulfilment_id and id=(v_item->>'line_id')::uuid;
    if not found or v_line.returned_quantity+v_quantity>v_line.delivered_quantity then
      return jsonb_build_object('ok',false,'reason','return_exceeds_delivered_quantity');
    end if;
  end loop;

  insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,
    source_type,source_id,status,idempotency_key,request_fingerprint,created_by)
  values(p_workspace_id,'RETURN-'||v_note.id,current_date,'Customer return · '||v_note.note_number,
    v_note.currency_code,'customer_return',v_note.id::text,'draft',md5('fulfilment-return-journal:'||v_note.id)::uuid,
    v_fingerprint,v_user)
  returning id into v_entry_id;
  insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit)
    select p_workspace_id,v_entry_id,account_id,debit,credit
    from (values (v_receivable_account,0::numeric,v_note.amount),
      (v_revenue_account,v_note.amount-p_tax_amount,0::numeric),
      (v_tax_account,p_tax_amount,0::numeric)) lines(account_id,debit,credit)
    where debit>0 or credit>0;
  v_result:=public.main_workspace_post_journal_entry(p_workspace_id,v_entry_id);
  if v_result->>'ok' is distinct from 'true' then
    raise exception using errcode='23514',message='customer_return_journal_failed',detail=v_result->>'reason';
  end if;
  insert into public.sales_fulfilment_returns(workspace_id,fulfilment_id,credit_note_id,journal_id,
    idempotency_key,request_fingerprint,tax_amount,reason,created_by)
  values(p_workspace_id,p_fulfilment_id,v_note.id,v_entry_id,p_idempotency_key,v_fingerprint,
    p_tax_amount,btrim(p_reason),v_user) returning * into v_return;

  for v_line in select l.* from public.sales_fulfilment_lines l
    join jsonb_array_elements(v_items) x on l.id=(x->>'line_id')::uuid
    where l.workspace_id=p_workspace_id and l.fulfilment_id=p_fulfilment_id order by l.stock_id
  loop
    select (x->>'quantity')::numeric into v_quantity from jsonb_array_elements(v_items) x where (x->>'line_id')::uuid=v_line.id;
    insert into public.sales_fulfilment_return_lines(workspace_id,return_id,fulfilment_id,fulfilment_line_id,stock_id,returned_quantity)
    values(p_workspace_id,v_return.id,p_fulfilment_id,v_line.id,v_line.stock_id,v_quantity);
    perform 1 from public.stock where workspace_id=p_workspace_id and id=v_line.stock_id and warehouse_id=v_header.warehouse_id for update;
    if not found then raise exception using errcode='23514',message='return_stock_location_mismatch'; end if;
    v_result:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'customer_return',
      v_quantity,btrim(p_reason),'sales_fulfilment_return',v_return.id::text,transaction_timestamp(),
      md5('fulfilment-return-stock:'||v_return.id||':'||v_line.id)::uuid);
    if v_result->>'ok' is distinct from 'true' then
      raise exception using errcode='23514',message='customer_return_restock_failed',detail=v_result->>'reason';
    end if;
    update public.sales_fulfilment_lines set returned_quantity=returned_quantity+v_quantity,updated_at=now()
      where workspace_id=p_workspace_id and id=v_line.id;
  end loop;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_user,'fulfilment.customer_return','sales_fulfilment',p_fulfilment_id::text,
      jsonb_build_object('return_id',v_return.id,'credit_note_id',v_note.id,'journal_id',v_entry_id,'items',v_items));
  return jsonb_build_object('ok',true,'return_id',v_return.id,'journal_id',v_entry_id);
end;
$$;



create or replace function public.main_workspace_inspect_fulfilment_return_line(
 p_workspace_id text,p_return_line_id uuid,p_saleable_quantity numeric,
 p_quarantine_quantity numeric,p_write_off_quantity numeric,p_notes text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_line public.sales_fulfilment_return_lines%rowtype;
 v_existing public.sales_return_line_inspections%rowtype;v_total numeric;
 v_res jsonb;v_reservation_id uuid;v_movement_id uuid;v_inspection_id uuid;v_available numeric;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_saleable_quantity is null or p_quarantine_quantity is null or p_write_off_quantity is null
    or least(p_saleable_quantity,p_quarantine_quantity,p_write_off_quantity)<0
    or greatest(p_saleable_quantity,p_quarantine_quantity,p_write_off_quantity)>1000000000000
    or p_saleable_quantity<>round(p_saleable_quantity,6)
    or p_quarantine_quantity<>round(p_quarantine_quantity,6)
    or p_write_off_quantity<>round(p_write_off_quantity,6)
    or length(btrim(coalesce(p_notes,'')))<3 or length(p_notes)>500 then
   return jsonb_build_object('ok',false,'reason','invalid_return_inspection');
 end if;
 select * into v_line from public.sales_fulfilment_return_lines
 where workspace_id=p_workspace_id and id=p_return_line_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','return_line_not_found'); end if;
 v_total:=p_saleable_quantity+p_quarantine_quantity+p_write_off_quantity;
 if v_total<>v_line.returned_quantity then
   return jsonb_build_object('ok',false,'reason','inspection_quantity_must_match_returned_quantity');
 end if;
 select * into v_existing from public.sales_return_line_inspections
 where workspace_id=p_workspace_id and return_line_id=p_return_line_id;
 if found then return jsonb_build_object('ok',false,'reason','return_line_already_inspected'); end if;
 select quantity into v_available from public.stock
 where workspace_id=p_workspace_id and id=v_line.stock_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','return_stock_not_found'); end if;
 select v_available-coalesce(sum(quantity-fulfilled_quantity),0) into v_available
 from public.inventory_stock_reservations
 where workspace_id=p_workspace_id and stock_id=v_line.stock_id
   and status='reserved' and (expires_at is null or expires_at>now());
 if v_available<p_quarantine_quantity+p_write_off_quantity then
   return jsonb_build_object('ok',false,'reason','insufficient_unreserved_return_stock');
 end if;
 if p_quarantine_quantity>0 then
   v_res:=public.main_workspace_reserve_stock(p_workspace_id,v_line.stock_id,p_quarantine_quantity,
     'return_quarantine',p_return_line_id::text,md5('return-quarantine:'||p_return_line_id)::uuid);
   if coalesce((v_res->>'ok')::boolean,false)=false then
     return jsonb_build_object('ok',false,'reason',coalesce(v_res->>'reason','quarantine_reservation_failed'));
   end if;
   v_reservation_id:=(v_res->>'reservation_id')::uuid;
 end if;
 if p_write_off_quantity>0 then
   v_res:=public.main_workspace_post_inventory_movement(p_workspace_id,v_line.stock_id,'write_off',
     -p_write_off_quantity,'Customer return inspection write-off: '||btrim(p_notes),
     'sales_return_inspection',p_return_line_id::text,transaction_timestamp(),
     md5('return-writeoff:'||p_return_line_id)::uuid);
   if coalesce((v_res->>'ok')::boolean,false)=false then
     return jsonb_build_object('ok',false,'reason',coalesce(v_res->>'reason','write_off_failed'));
   end if;
   v_movement_id:=(v_res->>'movement_id')::uuid;
 end if;
 insert into public.sales_return_line_inspections(workspace_id,return_id,return_line_id,
   saleable_quantity,quarantine_quantity,write_off_quantity,quarantine_reservation_id,
   write_off_movement_id,notes,inspected_by)
 values(p_workspace_id,v_line.return_id,p_return_line_id,p_saleable_quantity,p_quarantine_quantity,
   p_write_off_quantity,v_reservation_id,v_movement_id,btrim(p_notes),v_user)
 returning id into v_inspection_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.return_inspected','sales_fulfilment_return_line',
   p_return_line_id::text,jsonb_build_object('inspection_id',v_inspection_id,
   'saleable_quantity',p_saleable_quantity,'quarantine_quantity',p_quarantine_quantity,
   'write_off_quantity',p_write_off_quantity,'notes',btrim(p_notes)));
 return jsonb_build_object('ok',true,'inspection_id',v_inspection_id,
   'quarantine_reservation_id',v_reservation_id,'write_off_movement_id',v_movement_id);
end;
$function$;

create or replace function public.main_workspace_create_return_replacement(
 p_workspace_id text,p_return_id uuid,p_warehouse_id uuid,p_lines jsonb,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_return public.sales_fulfilment_returns%rowtype;
 v_note public.credit_debit_notes%rowtype;v_existing public.sales_return_replacements%rowtype;
 v_result jsonb;v_fulfilment_id uuid;v_replacement_id uuid;v_fingerprint text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_return_id is null or p_warehouse_id is null or p_idempotency_key is null
   or p_lines is null or jsonb_typeof(p_lines) is distinct from 'array' then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_request');
 end if;
 if jsonb_array_length(p_lines) not between 1 and 100 then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_request');
 end if;
 v_fingerprint:=md5(jsonb_build_array(p_return_id,p_warehouse_id,p_lines)::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':return-replacement:'||p_return_id::text,0));
 select * into v_existing from public.sales_return_replacements where workspace_id=p_workspace_id and return_id=p_return_id;
 if found then
   if v_existing.idempotency_key=p_idempotency_key and v_existing.request_fingerprint<>v_fingerprint then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'duplicate',true,'replacement_id',v_existing.id,'fulfilment_id',v_existing.fulfilment_id);
 end if;
 select * into v_return from public.sales_fulfilment_returns where workspace_id=p_workspace_id and id=p_return_id;
 if not found then return jsonb_build_object('ok',false,'reason','return_not_found'); end if;
 if exists(select 1 from public.sales_fulfilment_return_lines l
   left join public.sales_return_line_inspections i on i.workspace_id=l.workspace_id and i.return_line_id=l.id
   where l.workspace_id=p_workspace_id and l.return_id=p_return_id and i.id is null) then
   return jsonb_build_object('ok',false,'reason','return_inspection_incomplete');
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_lines) x(value)
   where coalesce(x.value->>'stock_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or case when coalesce(x.value->>'quantity','') ~ '^[0-9]{1,14}(\.[0-9]{1,6})?$'
           then (x.value->>'quantity')::numeric<=0 else true end
 ) or (select count(*) from jsonb_array_elements(p_lines))
      <> (select count(distinct value->>'stock_id') from jsonb_array_elements(p_lines)) then
   return jsonb_build_object('ok',false,'reason','invalid_replacement_lines');
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_lines) x(value)
   left join (
     select stock_id,sum(returned_quantity) as returned_quantity
     from public.sales_fulfilment_return_lines
     where workspace_id=p_workspace_id and return_id=p_return_id
     group by stock_id
   ) returned on returned.stock_id=(x.value->>'stock_id')::uuid
   where returned.stock_id is null
      or (x.value->>'quantity')::numeric>returned.returned_quantity
 ) then
   return jsonb_build_object('ok',false,'reason','replacement_exceeds_returned_quantity');
 end if;
 select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and id=v_return.credit_note_id;
 if not found then return jsonb_build_object('ok',false,'reason','credit_note_not_found'); end if;
 v_result:=public.main_workspace_create_fulfilment(p_workspace_id,p_warehouse_id,'manual_order',
   'replacement:'||p_return_id::text,p_lines,p_idempotency_key,
   'Replacement for customer return '||p_return_id::text);
 if coalesce((v_result->>'ok')::boolean,false)=false then
   return jsonb_build_object('ok',false,'reason',coalesce(v_result->>'reason','replacement_fulfilment_failed'));
 end if;
 v_fulfilment_id:=(v_result->>'fulfilment_id')::uuid;
 insert into public.sales_return_replacements(workspace_id,return_id,invoice_id,fulfilment_id,idempotency_key,request_fingerprint,created_by)
 values(p_workspace_id,p_return_id,v_note.invoice_id,v_fulfilment_id,p_idempotency_key,v_fingerprint,v_user)
 returning id into v_replacement_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'fulfilment.return_replacement_created','sales_fulfilment_return',
   p_return_id::text,jsonb_build_object('replacement_id',v_replacement_id,
   'fulfilment_id',v_fulfilment_id,'invoice_id',v_note.invoice_id));
 return jsonb_build_object('ok',true,'replacement_id',v_replacement_id,
   'fulfilment_id',v_fulfilment_id,'invoice_id',v_note.invoice_id,'status',v_result->>'status');
end;
$function$;

create or replace function public.main_workspace_list_fulfilment_returns(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare v_user uuid:=auth.uid();v_rows jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'return_id',r.id,'rma_number',r.rma_number,'fulfilment_id',r.fulfilment_id,'credit_note_id',r.credit_note_id,
   'replacement',(select jsonb_build_object('id',rr.id,'fulfilment_id',rr.fulfilment_id)
     from public.sales_return_replacements rr where rr.workspace_id=r.workspace_id and rr.return_id=r.id),
   'credit_note_number',n.note_number,'reason',r.reason,'created_at',r.created_at,
   'lines',(select coalesce(jsonb_agg(jsonb_build_object(
     'return_line_id',rl.id,'fulfilment_line_id',rl.fulfilment_line_id,'stock_id',rl.stock_id,
     'stock_name',s.name,'returned_quantity',rl.returned_quantity,
     'inspection',case when i.id is null then null else jsonb_build_object(
       'saleable_quantity',i.saleable_quantity,'quarantine_quantity',i.quarantine_quantity,
       'write_off_quantity',i.write_off_quantity,'notes',i.notes,'inspected_at',i.inspected_at) end
   ) order by rl.created_at),'[]'::jsonb)
   from public.sales_fulfilment_return_lines rl
   join public.stock s on s.workspace_id=rl.workspace_id and s.id=rl.stock_id
   left join public.sales_return_line_inspections i on i.workspace_id=rl.workspace_id and i.return_line_id=rl.id
   where rl.workspace_id=r.workspace_id and rl.return_id=r.id)
 ) order by r.created_at desc),'[]'::jsonb) into v_rows
 from public.sales_fulfilment_returns r
 join public.credit_debit_notes n on n.workspace_id=r.workspace_id and n.id=r.credit_note_id
 where r.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'returns',v_rows);
end;
$function$;

revoke all on function public.main_workspace_inspect_fulfilment_return_line(text,uuid,numeric,numeric,numeric,text) from public,anon;
revoke all on function public.main_workspace_create_return_replacement(text,uuid,uuid,jsonb,uuid) from public,anon;
revoke all on function public.main_workspace_list_fulfilment_returns(text) from public,anon;
grant execute on function public.main_workspace_inspect_fulfilment_return_line(text,uuid,numeric,numeric,numeric,text) to authenticated;
grant execute on function public.main_workspace_create_return_replacement(text,uuid,uuid,jsonb,uuid) to authenticated;
grant execute on function public.main_workspace_list_fulfilment_returns(text) to authenticated;

commit;
