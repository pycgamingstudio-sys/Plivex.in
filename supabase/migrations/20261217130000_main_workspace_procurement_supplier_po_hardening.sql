-- Main Workspace procurement: bind purchase orders to approved supplier identities,
-- support safe retries, and keep the existing name snapshot for historical compatibility.
begin;

alter table public.purchase_orders
  add column if not exists supplier_id uuid,
  add column if not exists idempotency_key uuid,
  add column if not exists request_fingerprint text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='purchase_orders_workspace_supplier_fk'
      and conrelid='public.purchase_orders'::regclass
  ) then
    alter table public.purchase_orders
      add constraint purchase_orders_workspace_supplier_fk
      foreign key(workspace_id,supplier_id)
      references public.suppliers(workspace_id,id) on delete restrict;
  end if;
end $$;

create index if not exists purchase_orders_workspace_supplier_idx
  on public.purchase_orders(workspace_id,supplier_id)
  where supplier_id is not null;
create unique index if not exists purchase_orders_workspace_idempotency_uidx
  on public.purchase_orders(workspace_id,idempotency_key)
  where idempotency_key is not null;

create or replace function public.india_part4_create_purchase_order(
  p_supplier_name text,
  p_items jsonb,
  p_supplier_reference text,
  p_expected_date date,
  p_notes text,
  p_supplier_id uuid,
  p_idempotency_key uuid
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_workspace text;
  v_user uuid:=auth.uid();
  v_order public.purchase_orders%rowtype;
  v_supplier public.suppliers%rowtype;
  v_existing public.purchase_orders%rowtype;
  v_item jsonb;
  v_stock_id uuid;
  v_quantity numeric(18,4);
  v_unit_cost numeric(18,4);
  v_fingerprint text;
  v_count integer:=0;
begin
  if v_user is null then
    return jsonb_build_object('ok',false,'reason','unauthenticated');
  end if;

  select workspace_id into v_workspace
  from public.profiles where id=v_user;
  if v_workspace is null
    or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  if p_idempotency_key is null
    or nullif(btrim(p_supplier_name),'') is null
    or length(p_supplier_name)>200
    or length(coalesce(p_supplier_reference,''))>200
    or length(coalesce(p_notes,''))>1000
    or jsonb_typeof(coalesce(p_items,'null'::jsonb)) is distinct from 'array'
    or jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end) not between 1 and 200 then
    return jsonb_build_object('ok',false,'reason','invalid_purchase_order');
  end if;

  if p_supplier_id is null then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  select * into v_supplier
  from public.suppliers
  where workspace_id=v_workspace and id=p_supplier_id;
  if not found then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  v_fingerprint:=md5(jsonb_build_object(
    'supplier_id',p_supplier_id,
    'supplier_name',btrim(p_supplier_name),
    'supplier_reference',nullif(btrim(coalesce(p_supplier_reference,'')),''),
    'expected_date',p_expected_date,
    'notes',nullif(btrim(coalesce(p_notes,'')),''),
    'items',p_items
  )::text);

  perform pg_advisory_xact_lock(hashtextextended(v_workspace||':purchase-order:'||p_idempotency_key::text,0));
  select * into v_existing
  from public.purchase_orders
  where workspace_id=v_workspace and idempotency_key=p_idempotency_key
  for update;
  if found then
    if v_existing.created_by<>v_user or v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'purchase_order_id',v_existing.id);
  end if;

  if v_supplier.status<>'approved' then
    return jsonb_build_object('ok',false,'reason','approved_supplier_required');
  end if;
  if lower(btrim(v_supplier.supplier_name))<>lower(btrim(p_supplier_name)) then
    return jsonb_build_object('ok',false,'reason','supplier_identity_mismatch');
  end if;

  insert into public.purchase_orders(
    workspace_id,supplier_id,supplier_name,supplier_reference,status,
    expected_date,notes,created_by,idempotency_key,request_fingerprint
  ) values (
    v_workspace,p_supplier_id,btrim(p_supplier_name),
    nullif(btrim(coalesce(p_supplier_reference,'')),''),
    'ordered',p_expected_date,nullif(btrim(coalesce(p_notes,'')),''),
    v_user,p_idempotency_key,v_fingerprint
  ) returning * into v_order;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_count:=v_count+1;
    begin
      v_stock_id:=(v_item->>'stock_id')::uuid;
      v_quantity:=(v_item->>'quantity_ordered')::numeric;
      v_unit_cost:=(v_item->>'unit_cost')::numeric;
    exception when others then
      raise exception 'invalid_purchase_order_item';
    end;

    if v_stock_id is null or v_quantity is null or v_quantity<=0
      or v_quantity<>round(v_quantity,4)
      or v_unit_cost is null or v_unit_cost<0
      or v_quantity>999999999999
      or v_unit_cost>999999999999
      or not exists(
        select 1 from public.stock
        where workspace_id=v_workspace and id=v_stock_id
      ) then
      raise exception 'invalid_purchase_order_item';
    end if;

    insert into public.purchase_order_items(
      workspace_id,purchase_order_id,stock_id,quantity_ordered,unit_cost
    ) values(v_workspace,v_order.id,v_stock_id,v_quantity,v_unit_cost);
  end loop;

  return jsonb_build_object(
    'ok',true,'duplicate',false,'purchase_order_id',v_order.id,'line_count',v_count
  );
exception when others then
  if sqlerrm='invalid_purchase_order_item' then
    return jsonb_build_object('ok',false,'reason','invalid_purchase_order_item');
  end if;
  raise;
end;
$function$;

revoke all on function public.india_part4_create_purchase_order(text,jsonb,text,date,text,uuid,uuid)
  from public,anon;
grant execute on function public.india_part4_create_purchase_order(text,jsonb,text,date,text,uuid,uuid)
  to authenticated;

commit;
