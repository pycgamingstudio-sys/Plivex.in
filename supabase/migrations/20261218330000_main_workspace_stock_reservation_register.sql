begin;

create or replace function public.india_part4_list_stock_reservations(p_workspace_id text)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_rows jsonb;
begin
 if auth.uid() is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',r.id,'stock_id',r.stock_id,'warehouse_id',r.warehouse_id,
  'stock_name',s.name,'sku',s.sku,'warehouse_name',w.name,
  'source_document_type',r.source_document_type,'source_document_id',r.source_document_id,
  'quantity',r.quantity,'fulfilled_quantity',r.fulfilled_quantity,
  'remaining_quantity',greatest(r.quantity-r.fulfilled_quantity,0),
  'status',r.status,'expires_at',r.expires_at,'created_at',r.created_at
 ) order by r.created_at desc),'[]'::jsonb)
 into v_rows
 from public.inventory_stock_reservations r
 join public.stock s on s.workspace_id=r.workspace_id and s.id=r.stock_id
 join public.warehouses w on w.workspace_id=r.workspace_id and w.id=r.warehouse_id
 where r.workspace_id=p_workspace_id and r.status='reserved'
  and r.quantity>r.fulfilled_quantity
  and (r.expires_at is null or r.expires_at>now());
 return jsonb_build_object('ok',true,'reservations',v_rows);
end;
$function$;

revoke all on function public.india_part4_list_stock_reservations(text) from public,anon;
grant execute on function public.india_part4_list_stock_reservations(text) to authenticated;

commit;
