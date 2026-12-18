begin;

create or replace function public.india_part4_transfer_stock(
 p_stock_id uuid,p_to_warehouse_id uuid,p_quantity numeric,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_workspace text;v_user uuid:=auth.uid();v_source public.stock%rowtype;v_dest public.stock%rowtype;
 v_transfer public.stock_transfers%rowtype;v_fingerprint text;v_dest_id uuid;
 v_batch public.inventory_batches%rowtype;v_batch_remaining numeric(18,4);v_batch_take numeric(18,4);
 v_reserved numeric(20,6);v_available numeric(20,6);
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated');end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_stock_id is null or p_to_warehouse_id is null or p_idempotency_key is null or p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4) then
  return jsonb_build_object('ok',false,'reason','invalid_transfer');
 end if;
 v_fingerprint:=md5(p_stock_id::text||':'||p_to_warehouse_id::text||':'||p_quantity::text);
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':'||p_idempotency_key::text,0));
 select * into v_transfer from public.stock_transfers where workspace_id=v_workspace and idempotency_key=p_idempotency_key;
 if found then
  if v_transfer.created_by<>v_user or v_transfer.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict');end if;
  return jsonb_build_object('ok',true,'duplicate',true,'transfer_id',v_transfer.id);
 end if;
 select * into v_source from public.stock where workspace_id=v_workspace and id=p_stock_id for update;
 if not found or v_source.warehouse_id=p_to_warehouse_id then return jsonb_build_object('ok',false,'reason','stock_item_not_found');end if;
 select coalesce(sum(r.quantity-r.fulfilled_quantity),0)::numeric(20,6) into v_reserved
 from public.inventory_stock_reservations r
 where r.workspace_id=v_workspace and r.stock_id=v_source.id and r.warehouse_id=v_source.warehouse_id
  and r.status='reserved' and (r.expires_at is null or r.expires_at>now());
 v_available:=v_source.quantity-v_reserved;
 if p_quantity>v_available then
  return jsonb_build_object('ok',false,'reason','insufficient_available_stock','on_hand',v_source.quantity,
   'reserved',v_reserved,'available',greatest(v_available,0));
 end if;
 if not exists(select 1 from public.warehouses where workspace_id=v_workspace and id=p_to_warehouse_id and is_active) then
  return jsonb_build_object('ok',false,'reason','warehouse_not_found');
 end if;
 select * into v_dest from public.stock where workspace_id=v_workspace and warehouse_id=p_to_warehouse_id
  and ((v_source.sku is not null and sku=v_source.sku) or (v_source.sku is null and name=v_source.name and unit is not distinct from v_source.unit and coalesce(variant_label,'')=coalesce(v_source.variant_label,'')))
  order by created_at limit 1 for update;
 insert into public.stock_transfers(workspace_id,from_warehouse_id,to_warehouse_id,idempotency_key,request_fingerprint,created_by)
 values(v_workspace,v_source.warehouse_id,p_to_warehouse_id,p_idempotency_key,v_fingerprint,v_user) returning * into v_transfer;
 update public.stock set quantity=quantity-p_quantity,updated_at=now() where id=v_source.id;
 if v_dest.id is null then
  insert into public.stock(workspace_id,name,sku,quantity,unit,price,low_stock,client_id,warehouse_id,purchase_cost,barcode,variant_of,variant_label)
  values(v_workspace,v_source.name,v_source.sku,p_quantity,v_source.unit,v_source.price,v_source.low_stock,v_source.client_id,p_to_warehouse_id,v_source.purchase_cost,v_source.barcode,v_source.variant_of,v_source.variant_label)
  returning id into v_dest_id;
 else
  update public.stock set purchase_cost=case when quantity+p_quantity>0 then ((quantity*purchase_cost)+(p_quantity*v_source.purchase_cost))/(quantity+p_quantity) else v_source.purchase_cost end,
   quantity=quantity+p_quantity,updated_at=now() where id=v_dest.id returning id into v_dest_id;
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
 return jsonb_build_object('ok',true,'duplicate',false,'transfer_id',v_transfer.id,'destination_stock_id',v_dest_id,
  'on_hand',v_source.quantity-p_quantity,'reserved',v_reserved,'available',greatest(v_available-p_quantity,0));
end;
$function$;

revoke all on function public.india_part4_transfer_stock(uuid,uuid,numeric,uuid) from public,anon;
grant execute on function public.india_part4_transfer_stock(uuid,uuid,numeric,uuid) to authenticated;

commit;
