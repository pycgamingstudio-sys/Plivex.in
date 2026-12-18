-- Part 8: workspace-scoped supplier returns against received purchase receipt lines.
-- This records the stock return and optional supplier credit-note reference. It does
-- not post a supplier payable journal; accounting settlement remains a separate workflow.
begin;

-- The legacy table has a global primary key on id; add the workspace composite
-- unique index required by tenant-safe foreign keys without changing any rows.
create unique index if not exists purchase_receipt_items_workspace_id_uidx
  on public.purchase_receipt_items(workspace_id,id);

alter table public.purchase_receipt_items
  add column if not exists returned_quantity numeric(18,4) not null default 0
  check(returned_quantity>=0 and returned_quantity<=quantity);

create table if not exists public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete cascade,
  receipt_id uuid not null,
  purchase_order_id uuid not null,
  supplier_id uuid,
  return_number text not null check(length(btrim(return_number)) between 1 and 100),
  supplier_name text not null check(length(btrim(supplier_name)) between 1 and 200),
  reason text not null check(length(btrim(reason)) between 3 and 500),
  supplier_credit_note_reference text,
  supplier_credit_amount numeric(18,2),
  idempotency_key uuid not null,
  request_fingerprint text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(workspace_id,id),
  unique(workspace_id,idempotency_key),
  unique(workspace_id,return_number),
  foreign key(workspace_id,receipt_id)
    references public.purchase_receipts(workspace_id,id) on delete restrict,
  foreign key(workspace_id,purchase_order_id)
    references public.purchase_orders(workspace_id,id) on delete restrict,
  foreign key(workspace_id,supplier_id)
    references public.suppliers(workspace_id,id) on delete restrict,
  check(supplier_credit_note_reference is null or length(btrim(supplier_credit_note_reference)) between 1 and 120),
  check(supplier_credit_amount is null or supplier_credit_amount>=0)
);

create table if not exists public.purchase_return_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  purchase_return_id uuid not null,
  receipt_item_id uuid not null,
  stock_id uuid not null,
  quantity numeric(18,4) not null check(quantity>0),
  created_at timestamptz not null default now(),
  foreign key(workspace_id,purchase_return_id)
    references public.purchase_returns(workspace_id,id) on delete cascade,
  foreign key(workspace_id,receipt_item_id)
    references public.purchase_receipt_items(workspace_id,id) on delete restrict,
  foreign key(workspace_id,stock_id)
    references public.stock(workspace_id,id) on delete restrict,
  unique(workspace_id,purchase_return_id,receipt_item_id)
);

alter table public.inventory_bin_movements
  drop constraint if exists inventory_bin_movements_movement_type_check;
alter table public.inventory_bin_movements
  add constraint inventory_bin_movements_movement_type_check
  check(movement_type in ('putaway','bin_transfer','dispatch','supplier_return'));
alter table public.inventory_bin_movements
  drop constraint if exists inventory_bin_movements_check;
alter table public.inventory_bin_movements
  add constraint inventory_bin_movements_check
  check((movement_type='putaway' and from_bin_id is null and to_bin_id is not null)
     or (movement_type='bin_transfer' and from_bin_id is not null and to_bin_id is not null and from_bin_id<>to_bin_id)
     or (movement_type in ('dispatch','supplier_return') and from_bin_id is not null and to_bin_id is null));

create index if not exists purchase_returns_receipt_idx
  on public.purchase_returns(workspace_id,receipt_id,created_at desc);
create index if not exists purchase_return_items_receipt_line_idx
  on public.purchase_return_items(workspace_id,receipt_item_id);

alter table public.purchase_returns enable row level security;
alter table public.purchase_return_items enable row level security;
revoke all on public.purchase_returns,public.purchase_return_items from public,anon,authenticated;
grant select on public.purchase_returns,public.purchase_return_items to service_role;
drop policy if exists purchase_returns_deny_client on public.purchase_returns;
create policy purchase_returns_deny_client on public.purchase_returns
  for all to anon,authenticated using(false) with check(false);
drop policy if exists purchase_return_items_deny_client on public.purchase_return_items;
create policy purchase_return_items_deny_client on public.purchase_return_items
  for all to anon,authenticated using(false) with check(false);

create or replace function public.main_workspace_list_purchase_returns(p_workspace_id text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_returns jsonb;
  v_receipts jsonb;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role,'accountant'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'return_number',r.return_number,'receipt_id',r.receipt_id,
    'purchase_order_id',r.purchase_order_id,'supplier_id',r.supplier_id,'supplier_name',r.supplier_name,
    'reason',r.reason,'supplier_credit_note_reference',r.supplier_credit_note_reference,
    'supplier_credit_amount',r.supplier_credit_amount,'created_at',r.created_at,
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'receipt_item_id',i.receipt_item_id,'stock_id',i.stock_id,'stock_name',s.name,
      'quantity',i.quantity
    ) order by s.name,i.receipt_item_id)
    from public.purchase_return_items i
    join public.stock s on s.workspace_id=i.workspace_id and s.id=i.stock_id
    where i.workspace_id=r.workspace_id and i.purchase_return_id=r.id),'[]'::jsonb)
  ) order by r.created_at desc,r.id),'[]'::jsonb)
  into v_returns
  from public.purchase_returns r where r.workspace_id=p_workspace_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'purchase_order_id',r.purchase_order_id,'supplier_name',po.supplier_name,
    'supplier_reference',po.supplier_reference,'received_at',r.received_at,
    'lines',coalesce((select jsonb_agg(jsonb_build_object(
      'receipt_item_id',ri.id,'stock_id',ri.stock_id,'stock_name',s.name,'sku',s.sku,
      'received_quantity',ri.quantity,'returned_quantity',ri.returned_quantity,
      'available_quantity',ri.quantity-ri.returned_quantity
    ) order by s.name,ri.id)
    from public.purchase_receipt_items ri
    join public.stock s on s.workspace_id=ri.workspace_id and s.id=ri.stock_id
    join public.purchase_order_items poi on poi.workspace_id=ri.workspace_id and poi.id=ri.purchase_order_item_id
    where ri.workspace_id=r.workspace_id and ri.receipt_id=r.id
      and poi.purchase_order_id=r.purchase_order_id and ri.quantity>ri.returned_quantity),'[]'::jsonb)
  ) order by r.received_at desc,r.id),'[]'::jsonb)
  into v_receipts
  from public.purchase_receipts r
  join public.purchase_orders po on po.workspace_id=r.workspace_id and po.id=r.purchase_order_id
  where r.workspace_id=p_workspace_id
    and exists(select 1 from public.purchase_receipt_items ri
      where ri.workspace_id=r.workspace_id and ri.receipt_id=r.id and ri.returned_quantity<ri.quantity);

  return jsonb_build_object('ok',true,'returns',v_returns,'receipts',v_receipts);
end;
$function$;

create or replace function public.main_workspace_create_purchase_return(
  p_workspace_id text,p_receipt_id uuid,p_return_number text,p_items jsonb,
  p_reason text,p_idempotency_key uuid,
  p_supplier_credit_note_reference text default null,
  p_supplier_credit_amount numeric default null
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_receipt public.purchase_receipts%rowtype;
  v_order public.purchase_orders%rowtype;
  v_existing public.purchase_returns%rowtype;
  v_return public.purchase_returns%rowtype;
  v_line public.purchase_receipt_items%rowtype;
  v_stock public.stock%rowtype;
  v_item jsonb;
  v_items jsonb;
  v_line_id uuid;
  v_quantity numeric(18,4);
  v_fingerprint text;
  v_result jsonb;
  v_bin record;
  v_remaining numeric(20,6);
  v_take numeric(20,6);
  v_count integer:=0;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_receipt_id is null or p_idempotency_key is null
    or nullif(btrim(p_return_number),'') is null or length(p_return_number)>100
    or nullif(btrim(p_reason),'') is null or length(btrim(p_reason)) not between 3 and 500
    or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 100
    or (p_supplier_credit_note_reference is not null and length(btrim(p_supplier_credit_note_reference)) not between 1 and 120)
    or (p_supplier_credit_amount is not null and (p_supplier_credit_amount<0 or p_supplier_credit_amount<>round(p_supplier_credit_amount,2))) then
    return jsonb_build_object('ok',false,'reason','invalid_purchase_return');
  end if;

  if exists(select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'receipt_item_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or coalesce(x->>'quantity','') !~ '^[0-9]{1,14}(\.[0-9]{1,4})?$') then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;
  select jsonb_agg(jsonb_build_object(
    'receipt_item_id',(x->>'receipt_item_id')::uuid,
    'quantity',trim_scale((x->>'quantity')::numeric)
  ) order by (x->>'receipt_item_id')::uuid)
  into v_items from jsonb_array_elements(p_items) x;
  if jsonb_array_length(v_items)<>(select count(distinct x->>'receipt_item_id') from jsonb_array_elements(v_items) x)
    or exists(select 1 from jsonb_array_elements(v_items) x where (x->>'quantity')::numeric<=0) then
    return jsonb_build_object('ok',false,'reason','invalid_return_lines');
  end if;

  v_fingerprint:=md5(jsonb_build_array(p_receipt_id,btrim(p_return_number),v_items,
    btrim(p_reason),p_supplier_credit_note_reference,p_supplier_credit_amount)::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':purchase-return:'||p_idempotency_key::text,0));
  select * into v_existing from public.purchase_returns
    where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.created_by<>v_user or v_existing.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'purchase_return_id',v_existing.id);
  end if;

  select * into v_receipt from public.purchase_receipts
    where workspace_id=p_workspace_id and id=p_receipt_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','receipt_not_found'); end if;
  select * into v_order from public.purchase_orders
    where workspace_id=p_workspace_id and id=v_receipt.purchase_order_id for share;
  if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_line_id:=(v_item->>'receipt_item_id')::uuid;
    v_quantity:=(v_item->>'quantity')::numeric;
    select * into v_line from public.purchase_receipt_items
      where workspace_id=p_workspace_id and receipt_id=p_receipt_id and id=v_line_id for update;
    if not found or v_line.quantity-v_line.returned_quantity<v_quantity then
      return jsonb_build_object('ok',false,'reason','return_exceeds_received_quantity');
    end if;
    if not exists(select 1 from public.purchase_order_items poi
      where poi.workspace_id=p_workspace_id and poi.id=v_line.purchase_order_item_id
        and poi.purchase_order_id=v_receipt.purchase_order_id and poi.stock_id=v_line.stock_id) then
      return jsonb_build_object('ok',false,'reason','receipt_line_order_mismatch');
    end if;
    select * into v_stock from public.stock
      where workspace_id=p_workspace_id and id=v_line.stock_id for update;
    if not found or v_stock.warehouse_id<>v_receipt.warehouse_id then
      return jsonb_build_object('ok',false,'reason','return_stock_warehouse_mismatch');
    end if;
    if exists(select 1 from public.inventory_stock_reservations r
      where r.workspace_id=p_workspace_id and r.stock_id=v_line.stock_id
        and r.status='reserved' and (r.expires_at is null or r.expires_at>now())
        and r.quantity>r.fulfilled_quantity) then
      return jsonb_build_object('ok',false,'reason','stock_has_active_reservations');
    end if;
  end loop;

  insert into public.purchase_returns(workspace_id,receipt_id,purchase_order_id,supplier_id,return_number,
    supplier_name,reason,supplier_credit_note_reference,supplier_credit_amount,
    idempotency_key,request_fingerprint,created_by)
  values(p_workspace_id,p_receipt_id,v_receipt.purchase_order_id,v_order.supplier_id,btrim(p_return_number),
    v_order.supplier_name,btrim(p_reason),nullif(btrim(coalesce(p_supplier_credit_note_reference,'')),''),
    p_supplier_credit_amount,p_idempotency_key,v_fingerprint,v_user)
  returning * into v_return;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_line_id:=(v_item->>'receipt_item_id')::uuid;
    v_quantity:=(v_item->>'quantity')::numeric;
    select * into v_line from public.purchase_receipt_items
      where workspace_id=p_workspace_id and receipt_id=p_receipt_id and id=v_line_id for update;
    insert into public.purchase_return_items(workspace_id,purchase_return_id,receipt_item_id,stock_id,quantity)
      values(p_workspace_id,v_return.id,v_line.id,v_line.stock_id,v_quantity);
    update public.purchase_receipt_items set returned_quantity=returned_quantity+v_quantity
      where workspace_id=p_workspace_id and id=v_line.id;

    -- Keep warehouse-bin balances in sync with the aggregate stock ledger. Active
    -- reservations are rejected above; consume allocated bin quantities deterministically.
    v_remaining:=v_quantity;
    for v_bin in
      select bb.bin_id,bb.quantity
      from public.inventory_bin_balances bb
      where bb.workspace_id=p_workspace_id and bb.warehouse_id=v_receipt.warehouse_id
        and bb.stock_id=v_line.stock_id and bb.quantity>0
      order by bb.bin_id
      for update
    loop
      exit when v_remaining<=0;
      v_take:=least(v_bin.quantity,v_remaining);
      update public.inventory_bin_balances
        set quantity=quantity-v_take,updated_at=now()
        where workspace_id=p_workspace_id and bin_id=v_bin.bin_id and stock_id=v_line.stock_id;
      insert into public.inventory_bin_movements(
        workspace_id,warehouse_id,stock_id,movement_type,from_bin_id,quantity,reason,
        source_document_type,source_document_id,idempotency_key,request_fingerprint,actor_id
      ) values(
        p_workspace_id,v_receipt.warehouse_id,v_line.stock_id,'supplier_return',v_bin.bin_id,v_take,
        btrim(p_reason),'purchase_return',v_return.id::text,
        md5('purchase-return-bin:'||v_return.id::text||':'||v_line.id::text||':'||v_bin.bin_id::text)::uuid,
        md5(jsonb_build_object('return_id',v_return.id,'receipt_item_id',v_line.id,
          'bin_id',v_bin.bin_id,'quantity',v_take,'reason',btrim(p_reason))::text),v_user
      );
      v_remaining:=v_remaining-v_take;
    end loop;

    v_result:=public.main_workspace_post_inventory_movement(
      p_workspace_id,v_line.stock_id,'supplier_return',-v_quantity,btrim(p_reason),
      'purchase_return',v_return.id::text,transaction_timestamp(),
      md5('purchase-return-stock:'||v_return.id::text||':'||v_line.id::text)::uuid
    );
    if v_result->>'ok' is distinct from 'true' then
      raise exception using errcode='23514',message='supplier_return_stock_post_failed',detail=coalesce(v_result->>'reason','unknown');
    end if;
    v_count:=v_count+1;
  end loop;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'procurement.supplier_return.created','purchase_return',v_return.id::text,
    jsonb_build_object('receipt_id',p_receipt_id,'return_number',v_return.return_number,
      'supplier_credit_note_reference',v_return.supplier_credit_note_reference,'line_count',v_count));
  return jsonb_build_object('ok',true,'duplicate',false,'purchase_return_id',v_return.id,'line_count',v_count);
end;
$function$;

revoke all on function public.main_workspace_list_purchase_returns(text) from public,anon;
revoke all on function public.main_workspace_create_purchase_return(text,uuid,text,jsonb,text,uuid,text,numeric) from public,anon;
grant execute on function public.main_workspace_list_purchase_returns(text) to authenticated;
grant execute on function public.main_workspace_create_purchase_return(text,uuid,text,jsonb,text,uuid,text,numeric) to authenticated;

commit;
