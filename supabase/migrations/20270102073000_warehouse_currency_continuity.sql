-- Snapshot currency on new supplier orders, receipts and transfers.
-- Preserve historical values. Reject cross-currency cost averaging before posting.
CREATE OR REPLACE FUNCTION public.india_part4_create_purchase_order(p_supplier_name text, p_items jsonb, p_supplier_reference text, p_expected_date date, p_notes text, p_supplier_id uuid, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_workspace text;
  v_currency text;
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

  select currency_code into v_currency from public.workspace_settings where workspace_id=v_workspace;
  if v_currency is null then return jsonb_build_object('ok',false,'reason','workspace_currency_unconfigured'); end if;
  insert into public.purchase_orders(
    workspace_id,supplier_id,supplier_name,supplier_reference,status,
    expected_date,notes,created_by,idempotency_key,request_fingerprint,currency_code
  ) values (
    v_workspace,p_supplier_id,btrim(p_supplier_name),
    nullif(btrim(coalesce(p_supplier_reference,'')),''),
    'ordered',p_expected_date,nullif(btrim(coalesce(p_notes,'')),''),
    v_user,p_idempotency_key,v_fingerprint,v_currency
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
      workspace_id,purchase_order_id,stock_id,quantity_ordered,unit_cost,currency_code
    ) values(v_workspace,v_order.id,v_stock_id,v_quantity,v_unit_cost,v_currency);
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
$function$
;
CREATE OR REPLACE FUNCTION public.india_part4_receive_purchase_order(p_purchase_order_id uuid, p_warehouse_id uuid, p_idempotency_key uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_currency text; v_default text; v_workspace text; v_user uuid:=auth.uid(); v_order public.purchase_orders%rowtype; v_receipt public.purchase_receipts%rowtype;
 v_item jsonb; v_po_item public.purchase_order_items%rowtype; v_stock public.stock%rowtype; v_dest public.stock%rowtype; v_qty numeric(18,4); v_fingerprint text;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_purchase_order_id is null or p_warehouse_id is null or p_idempotency_key is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>200 then
   return jsonb_build_object('ok',false,'reason','invalid_receipt');
 end if;
 v_fingerprint:=md5(jsonb_build_object('purchase_order_id',p_purchase_order_id,'warehouse_id',p_warehouse_id,'items',p_items)::text);
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':'||p_idempotency_key::text,0));
 select * into v_order from public.purchase_orders where workspace_id=v_workspace and id=p_purchase_order_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;
 if not exists(select 1 from public.warehouses where workspace_id=v_workspace and id=p_warehouse_id and is_active) then return jsonb_build_object('ok',false,'reason','warehouse_not_found'); end if;
 select * into v_receipt from public.purchase_receipts where workspace_id=v_workspace and idempotency_key=p_idempotency_key;
 if found then
   if v_receipt.received_by<>v_user or v_receipt.purchase_order_id<>p_purchase_order_id or v_receipt.warehouse_id<>p_warehouse_id or v_receipt.request_fingerprint is distinct from v_fingerprint then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'duplicate',true,'receipt_id',v_receipt.id);
 end if;
 select currency_code into v_default from public.workspace_settings where workspace_id=v_workspace;
 v_currency:=coalesce(v_order.currency_code,v_default);
 insert into public.purchase_receipts(workspace_id,purchase_order_id,warehouse_id,idempotency_key,request_fingerprint,received_by)
 values(v_workspace,p_purchase_order_id,p_warehouse_id,p_idempotency_key,v_fingerprint,v_user) returning * into v_receipt;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::numeric;
   if nullif(v_item->>'purchase_order_item_id','') is null or v_qty<=0 or v_qty<>round(v_qty,4) then raise exception 'invalid_receipt_item'; end if;
   select * into v_po_item from public.purchase_order_items where workspace_id=v_workspace and purchase_order_id=p_purchase_order_id and id=(v_item->>'purchase_order_item_id')::uuid for update;
   if not found or v_po_item.quantity_received+v_qty>v_po_item.quantity_ordered then raise exception 'receipt_quantity_exceeded'; end if;
   select * into v_stock from public.stock where workspace_id=v_workspace and id=v_po_item.stock_id;
   if not found then raise exception 'stock_item_not_found'; end if;
   select * into v_dest from public.stock where workspace_id=v_workspace and warehouse_id=p_warehouse_id
     and ((v_stock.sku is not null and sku=v_stock.sku) or (v_stock.sku is null and name=v_stock.name and unit is not distinct from v_stock.unit and coalesce(variant_label,'')=coalesce(v_stock.variant_label,'')))
     order by created_at limit 1 for update;
   if v_currency is null or coalesce(v_po_item.currency_code,v_currency) is distinct from v_currency
      or coalesce(v_stock.currency_code,v_default) is distinct from v_currency
      or (v_dest.id is not null and coalesce(v_dest.currency_code,v_default) is distinct from v_currency) then
     raise exception 'Stock and order currencies differ. Check the item currency before receiving.';
   end if;
   if v_dest.id is null then
     insert into public.stock(workspace_id,name,sku,quantity,unit,price,low_stock,client_id,warehouse_id,purchase_cost,barcode,variant_of,variant_label,currency_code)
     values(v_workspace,v_stock.name,v_stock.sku,0,v_stock.unit,v_stock.price,v_stock.low_stock,v_stock.client_id,p_warehouse_id,v_po_item.unit_cost,v_stock.barcode,v_stock.variant_of,v_stock.variant_label,v_currency)
     returning * into v_dest;
   end if;
   update public.stock set purchase_cost=case when quantity+v_qty>0 then ((quantity*purchase_cost)+(v_qty*v_po_item.unit_cost))/(quantity+v_qty) else v_po_item.unit_cost end,quantity=quantity+v_qty,updated_at=now() where id=v_dest.id;
   update public.purchase_order_items set quantity_received=quantity_received+v_qty where id=v_po_item.id;
   insert into public.purchase_receipt_items(workspace_id,receipt_id,purchase_order_item_id,stock_id,quantity,batch_number,expires_on)
   values(v_workspace,v_receipt.id,v_po_item.id,v_dest.id,v_qty,nullif(trim(v_item->>'batch_number'),''),nullif(v_item->>'expires_on','')::date);
   if nullif(trim(v_item->>'batch_number'),'') is not null then
     insert into public.inventory_batches(workspace_id,warehouse_id,stock_id,batch_number,quantity,unit_cost,expires_on)
     values(v_workspace,p_warehouse_id,v_dest.id,trim(v_item->>'batch_number'),v_qty,v_po_item.unit_cost,nullif(v_item->>'expires_on','')::date)
     on conflict(workspace_id,warehouse_id,stock_id,batch_number) do update
       set quantity=public.inventory_batches.quantity+excluded.quantity,
           unit_cost=excluded.unit_cost,expires_on=coalesce(excluded.expires_on,public.inventory_batches.expires_on);
   end if;
   insert into public.stock_movements(workspace_id,warehouse_id,stock_id,movement_type,quantity_delta,reference_type,reference_id,idempotency_key,notes,created_by)
   values(v_workspace,p_warehouse_id,v_dest.id,'receipt',v_qty,'purchase_receipt',v_receipt.id,gen_random_uuid(),'Purchase receipt',v_user);
 end loop;
 update public.purchase_orders po set status=case
   when not exists(select 1 from public.purchase_order_items i where i.workspace_id=v_workspace and i.purchase_order_id=po.id and i.quantity_received<i.quantity_ordered) then 'received'
   when exists(select 1 from public.purchase_order_items i where i.workspace_id=v_workspace and i.purchase_order_id=po.id and i.quantity_received>0) then 'partially_received'
   else po.status end,updated_at=now()
 where po.id=p_purchase_order_id;
 return jsonb_build_object('ok',true,'duplicate',false,'receipt_id',v_receipt.id);
exception when others then
 if sqlerrm in ('invalid_receipt_item','receipt_quantity_exceeded','stock_item_not_found','Stock and order currencies differ. Check the item currency before receiving.') then return jsonb_build_object('ok',false,'reason',sqlerrm); end if;
 raise;
end $function$
;
CREATE OR REPLACE FUNCTION public.india_part4_transfer_stock(p_stock_id uuid, p_to_warehouse_id uuid, p_quantity numeric, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_currency text; v_default text; v_workspace text; v_user uuid:=auth.uid(); v_source public.stock%rowtype; v_dest public.stock%rowtype;
 v_transfer public.stock_transfers%rowtype; v_fingerprint text; v_dest_id uuid; v_batch public.inventory_batches%rowtype; v_batch_remaining numeric(18,4); v_batch_take numeric(18,4);
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_stock_id is null or p_to_warehouse_id is null or p_idempotency_key is null or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4) then
   return jsonb_build_object('ok',false,'reason','invalid_transfer');
 end if;
 v_fingerprint:=md5(p_stock_id::text||':'||p_to_warehouse_id::text||':'||p_quantity::text);
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':'||p_idempotency_key::text,0));
 select * into v_transfer from public.stock_transfers where workspace_id=v_workspace and idempotency_key=p_idempotency_key;
 if found then
   if v_transfer.created_by<>v_user or v_transfer.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
   return jsonb_build_object('ok',true,'duplicate',true,'transfer_id',v_transfer.id);
 end if;
 select * into v_source from public.stock where workspace_id=v_workspace and id=p_stock_id for update;
 if not found or v_source.warehouse_id=p_to_warehouse_id then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
 if v_source.quantity<p_quantity then return jsonb_build_object('ok',false,'reason','insufficient_stock'); end if;
 if not exists(select 1 from public.warehouses where workspace_id=v_workspace and id=p_to_warehouse_id and is_active) then return jsonb_build_object('ok',false,'reason','warehouse_not_found'); end if;
 select * into v_dest from public.stock where workspace_id=v_workspace and warehouse_id=p_to_warehouse_id
   and ((v_source.sku is not null and sku=v_source.sku) or (v_source.sku is null and name=v_source.name and unit is not distinct from v_source.unit and coalesce(variant_label,'')=coalesce(v_source.variant_label,'')))
   order by created_at limit 1 for update;
 select currency_code into v_default from public.workspace_settings where workspace_id=v_workspace;
 v_currency:=coalesce(v_source.currency_code,v_default);
 if v_currency is null or (v_dest.id is not null and coalesce(v_dest.currency_code,v_default) is distinct from v_currency) then
   return jsonb_build_object('ok',false,'reason','Stock currencies differ. Use a destination with the same currency.');
 end if;
 insert into public.stock_transfers(workspace_id,from_warehouse_id,to_warehouse_id,idempotency_key,request_fingerprint,created_by)
 values(v_workspace,v_source.warehouse_id,p_to_warehouse_id,p_idempotency_key,v_fingerprint,v_user) returning * into v_transfer;
 update public.stock set quantity=quantity-p_quantity,updated_at=now() where id=v_source.id;
 if v_dest.id is null then
   insert into public.stock(workspace_id,name,sku,quantity,unit,price,low_stock,client_id,warehouse_id,purchase_cost,barcode,variant_of,variant_label,currency_code)
   values(v_workspace,v_source.name,v_source.sku,p_quantity,v_source.unit,v_source.price,v_source.low_stock,v_source.client_id,p_to_warehouse_id,v_source.purchase_cost,v_source.barcode,v_source.variant_of,v_source.variant_label,v_currency)
   returning id into v_dest_id;
 else
   update public.stock set purchase_cost=case when quantity+p_quantity>0 then ((quantity*purchase_cost)+(p_quantity*v_source.purchase_cost))/(quantity+p_quantity) else v_source.purchase_cost end,quantity=quantity+p_quantity,updated_at=now() where id=v_dest.id returning id into v_dest_id;
 end if;
 insert into public.stock_transfer_items(workspace_id,transfer_id,source_stock_id,destination_stock_id,quantity)
 values(v_workspace,v_transfer.id,v_source.id,v_dest_id,p_quantity);
 v_batch_remaining:=p_quantity;
 for v_batch in
   select * from public.inventory_batches where workspace_id=v_workspace and warehouse_id=v_source.warehouse_id
     and stock_id=v_source.id and quantity>0 order by expires_on nulls last,created_at,id for update
 loop
   exit when v_batch_remaining<=0;
   v_batch_take:=least(v_batch.quantity,v_batch_remaining);
   update public.inventory_batches set quantity=quantity-v_batch_take where id=v_batch.id;
   insert into public.inventory_batches(workspace_id,warehouse_id,stock_id,batch_number,quantity,unit_cost,expires_on)
   values(v_workspace,p_to_warehouse_id,v_dest_id,v_batch.batch_number,v_batch_take,v_batch.unit_cost,v_batch.expires_on)
   on conflict(workspace_id,warehouse_id,stock_id,batch_number) do update
     set quantity=public.inventory_batches.quantity+excluded.quantity;
   v_batch_remaining:=v_batch_remaining-v_batch_take;
 end loop;
 insert into public.stock_movements(workspace_id,warehouse_id,stock_id,movement_type,quantity_delta,reference_type,reference_id,idempotency_key,notes,created_by)
 values(v_workspace,v_source.warehouse_id,v_source.id,'transfer_out',-p_quantity,'stock_transfer',v_transfer.id,gen_random_uuid(),'Warehouse transfer',v_user),
       (v_workspace,p_to_warehouse_id,v_dest_id,'transfer_in',p_quantity,'stock_transfer',v_transfer.id,gen_random_uuid(),'Warehouse transfer',v_user);
 return jsonb_build_object('ok',true,'duplicate',false,'transfer_id',v_transfer.id,'destination_stock_id',v_dest_id);
end $function$
;
