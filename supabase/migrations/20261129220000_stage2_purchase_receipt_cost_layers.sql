-- Ensure every purchase receipt creates a traceable inventory cost layer.
-- Generated AUTO batch identifiers are internal cost layers when no supplier batch is supplied.
begin;

create or replace function public.global_part4_receive_purchase_order(
  p_user_id uuid,
  p_workspace_id uuid,
  p_values jsonb
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,global,public
as $function$
declare
  v_role text;
  v_order global.purchase_orders%rowtype;
  v_receipt global.purchase_receipts%rowtype;
  v_existing global.purchase_receipts%rowtype;
  v_po_item global.purchase_order_items%rowtype;
  v_item jsonb;
  v_qty numeric(18,4);
  v_key uuid;
  v_fingerprint text;
  v_batch_number text;
  v_expiry date;
  v_line integer := 0;
  v_item_id uuid;
begin
  if p_user_id is null or p_workspace_id is null
    or jsonb_typeof(p_values) is distinct from 'object'
    or jsonb_typeof(p_values->'items') is distinct from 'array'
    or jsonb_array_length(p_values->'items') not between 1 and 200 then
    return jsonb_build_object('ok',false,'reason','invalid_receipt');
  end if;

  begin
    v_key := (p_values->>'idempotency_key')::uuid;
    perform (p_values->>'purchase_order_id')::uuid;
    perform (p_values->>'warehouse_id')::uuid;
  exception when others then
    return jsonb_build_object('ok',false,'reason','invalid_receipt');
  end;
  if v_key is null then return jsonb_build_object('ok',false,'reason','invalid_receipt'); end if;

  select role into v_role
  from global.workspace_members
  where workspace_id=p_workspace_id and user_id=p_user_id and status='active'
  limit 1;
  if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
  if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;

  v_fingerprint := md5(p_values::text);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':purchase_receipt:'||v_key::text,0));

  select * into v_order
  from global.purchase_orders
  where workspace_id=p_workspace_id and id=(p_values->>'purchase_order_id')::uuid
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found'); end if;

  if not exists (
    select 1 from global.warehouses
    where workspace_id=p_workspace_id and id=(p_values->>'warehouse_id')::uuid and is_active
  ) then return jsonb_build_object('ok',false,'reason','warehouse_not_found'); end if;

  select * into v_existing
  from global.purchase_receipts
  where workspace_id=p_workspace_id and idempotency_key=v_key;
  if found then
    if v_existing.received_by<>p_user_id
      or v_existing.purchase_order_id<>v_order.id
      or v_existing.warehouse_id<>(p_values->>'warehouse_id')::uuid
      or v_existing.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'receipt_id',v_existing.id);
  end if;

  insert into global.purchase_receipts(
    workspace_id,purchase_order_id,warehouse_id,idempotency_key,request_fingerprint,received_by
  ) values (
    p_workspace_id,v_order.id,(p_values->>'warehouse_id')::uuid,v_key,v_fingerprint,p_user_id
  ) returning * into v_receipt;

  for v_item in select value from jsonb_array_elements(p_values->'items') loop
    v_line := v_line + 1;
    begin
      v_qty := (v_item->>'quantity')::numeric;
      v_expiry := nullif(v_item->>'expires_on','')::date;
    exception when others then
      raise exception 'invalid_receipt_item';
    end;
    if v_qty is null or v_qty<=0 or v_qty<>round(v_qty,4) then
      raise exception 'invalid_receipt_item';
    end if;

    select * into v_po_item
    from global.purchase_order_items
    where workspace_id=p_workspace_id
      and purchase_order_id=v_order.id
      and id=(v_item->>'purchase_order_item_id')::uuid
    for update;
    if not found or v_po_item.quantity_received+v_qty>v_po_item.quantity_ordered then
      raise exception 'receipt_quantity_exceeded';
    end if;

    update global.purchase_order_items
    set quantity_received=quantity_received+v_qty
    where workspace_id=p_workspace_id and id=v_po_item.id;

    insert into global.warehouse_stock_levels(workspace_id,warehouse_id,product_id,quantity)
    values(p_workspace_id,v_receipt.warehouse_id,v_po_item.product_id,v_qty)
    on conflict(workspace_id,warehouse_id,product_id)
    do update set quantity=global.warehouse_stock_levels.quantity+excluded.quantity,updated_at=now();

    insert into global.stock_levels(workspace_id,product_id,quantity,reorder_level)
    values(p_workspace_id,v_po_item.product_id,v_qty,0)
    on conflict(workspace_id,product_id)
    do update set quantity=global.stock_levels.quantity+excluded.quantity,updated_at=now();

    insert into global.stock_movements(workspace_id,product_id,movement_type,quantity_delta,notes,created_by,idempotency_key)
    values(p_workspace_id,v_po_item.product_id,'receipt',v_qty,'Purchase receipt '||v_receipt.id::text,p_user_id,gen_random_uuid());

    v_batch_number := nullif(btrim(v_item->>'batch_number'),'');
    if v_batch_number is null then
      v_batch_number := 'AUTO-'||upper(substr(replace(v_receipt.id::text,'-',''),1,10))||'-'||v_line::text;
    end if;

    insert into global.inventory_batches(
      workspace_id,warehouse_id,product_id,batch_number,quantity,unit_cost_minor,expires_on
    ) values (
      p_workspace_id,v_receipt.warehouse_id,v_po_item.product_id,v_batch_number,v_qty,v_po_item.unit_cost_minor,v_expiry
    )
    on conflict(workspace_id,warehouse_id,product_id,batch_number)
    do update set
      unit_cost_minor=round(
        (global.inventory_batches.quantity*global.inventory_batches.unit_cost_minor
          + excluded.quantity*excluded.unit_cost_minor)
        / nullif(global.inventory_batches.quantity+excluded.quantity,0)
      )::bigint,
      quantity=global.inventory_batches.quantity+excluded.quantity,
      expires_on=coalesce(excluded.expires_on,global.inventory_batches.expires_on);

    insert into global.purchase_receipt_items(
      workspace_id,receipt_id,purchase_order_item_id,product_id,quantity,batch_number,expires_on
    ) values (
      p_workspace_id,v_receipt.id,v_po_item.id,v_po_item.product_id,v_qty,v_batch_number,v_expiry
    );

    insert into global.warehouse_stock_movements(
      workspace_id,warehouse_id,product_id,movement_type,quantity_delta,
      reference_type,reference_id,idempotency_key,notes,created_by
    ) values (
      p_workspace_id,v_receipt.warehouse_id,v_po_item.product_id,'receipt',v_qty,
      'purchase_receipt',v_receipt.id,gen_random_uuid(),
      coalesce(nullif(btrim(v_order.notes),''),'Purchase receipt cost layer: '||v_batch_number),p_user_id
    );
  end loop;

  update global.purchase_orders po
  set status=case
    when not exists (
      select 1 from global.purchase_order_items i
      where i.workspace_id=p_workspace_id and i.purchase_order_id=po.id
        and i.quantity_received<i.quantity_ordered
    ) then 'received'
    when exists (
      select 1 from global.purchase_order_items i
      where i.workspace_id=p_workspace_id and i.purchase_order_id=po.id
        and i.quantity_received>0
    ) then 'partially_received'
    else po.status
  end,
  updated_at=now()
  where po.workspace_id=p_workspace_id and po.id=v_order.id;

  return jsonb_build_object('ok',true,'duplicate',false,'receipt_id',v_receipt.id,
    'cost_layers_created',v_line);
exception when others then
  if sqlerrm='invalid_receipt_item' then return jsonb_build_object('ok',false,'reason','invalid_receipt_item'); end if;
  if sqlerrm='receipt_quantity_exceeded' then return jsonb_build_object('ok',false,'reason','receipt_quantity_exceeded'); end if;
  raise;
end;
$function$;

revoke all on function public.global_part4_receive_purchase_order(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.global_part4_receive_purchase_order(uuid,uuid,jsonb) to service_role;

commit;
