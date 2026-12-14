-- Keep staged shipments moving after partial proof of delivery.
begin;

-- The compatibility overload delegates to the role-checked five-argument RPC.
alter function public.main_workspace_record_fulfilment_delivery(text,uuid,jsonb,jsonb) security invoker;

-- Clear per-call inventory provenance after stock movement capture. PostgreSQL
-- runs same-timing triggers alphabetically; this zzzz trigger runs after the
-- stock event and movement-capture triggers, without unsupported ALTER FUNCTION SET.
create or replace function public.main_workspace_clear_inventory_context()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  perform set_config('plivex.inventory_movement_type','',true);
  perform set_config('plivex.inventory_reason','',true);
  perform set_config('plivex.inventory_source_type','',true);
  perform set_config('plivex.inventory_source_id','',true);
  perform set_config('plivex.inventory_idempotency_key','',true);
  perform set_config('plivex.inventory_request_fingerprint','',true);
  perform set_config('plivex.inventory_effective_at','',true);
  return new;
end;
$function$;
revoke all on function public.main_workspace_clear_inventory_context() from public,anon,authenticated;
drop trigger if exists zzzzz_clear_inventory_context_after_stock_write on public.stock;
create trigger zzzzz_clear_inventory_context_after_stock_write
after insert or update of quantity on public.stock
for each row execute function public.main_workspace_clear_inventory_context();

create or replace function public.main_workspace_dispatch_fulfilment(
 p_workspace_id text,p_fulfilment_id uuid,p_items jsonb,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_header public.sales_fulfilments%rowtype;
 v_item jsonb;v_line public.sales_fulfilment_lines%rowtype;v_qty numeric(20,6);
 v_result jsonb;v_key uuid;v_all_dispatched boolean;v_count integer:=0;
 v_fingerprint text;v_event public.sales_fulfilment_events%rowtype;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_idempotency_key is null or p_items is null
    or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then
   return jsonb_build_object('ok',false,'reason','invalid_dispatch_request');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_fulfilment_id::text||':dispatch:'||p_idempotency_key::text,0));
 v_fingerprint:=md5(jsonb_build_object('items',p_items)::text);
 select * into v_header from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','fulfilment_not_found'); end if;
 select * into v_event from public.sales_fulfilment_events
 where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
   and event_type='dispatch' and idempotency_key=p_idempotency_key;
 if found then
   if v_event.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
   return coalesce(v_event.result,jsonb_build_object('ok',true))||jsonb_build_object('duplicate',true);
 end if;
 if v_header.status not in ('packed','partially_dispatched','partially_delivered') then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_dispatchable');
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   if coalesce(v_item->>'line_id','') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item->>'quantity','') !~ '^\d+(\.\d{1,6})?$' then
     return jsonb_build_object('ok',false,'reason','invalid_dispatch_line');
   end if;
   select * into v_line from public.sales_fulfilment_lines
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and id=(v_item->>'line_id')::uuid for update;
   v_qty:=(v_item->>'quantity')::numeric;
   if not found or v_line.reservation_id is null or v_qty<=0
      or v_qty>v_line.reserved_quantity-v_line.dispatched_quantity then
     return jsonb_build_object('ok',false,'reason','dispatch_exceeds_reserved_quantity');
   end if;
 end loop;
 insert into public.sales_fulfilment_events(
   workspace_id,fulfilment_id,event_type,idempotency_key,request_fingerprint
 ) values(p_workspace_id,p_fulfilment_id,'dispatch',p_idempotency_key,v_fingerprint);

 for v_item in select value from jsonb_array_elements(p_items) loop
   select * into v_line from public.sales_fulfilment_lines
   where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
     and id=(v_item->>'line_id')::uuid for update;
   v_qty:=(v_item->>'quantity')::numeric;
   v_key:=md5(p_idempotency_key::text||':'||v_line.id::text)::uuid;
   v_result:=public.main_workspace_fulfill_stock_reservation(
     p_workspace_id,v_line.reservation_id,v_qty,
     'Sales order dispatch '||v_header.source_document_id,v_key
   );
   if coalesce((v_result->>'ok')::boolean,false)=false then
     raise exception using errcode='23514',message='fulfilment_stock_dispatch_failed',
       detail=coalesce(v_result->>'reason','unknown');
   end if;
   update public.sales_fulfilment_lines
   set dispatched_quantity=dispatched_quantity+v_qty,updated_at=now()
   where workspace_id=p_workspace_id and id=v_line.id;
   v_count:=v_count+1;
 end loop;
 select bool_and(dispatched_quantity>=ordered_quantity) into v_all_dispatched
 from public.sales_fulfilment_lines where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id;
 update public.sales_fulfilments
 set status=case when coalesce(v_all_dispatched,false) then 'dispatched' else 'partially_dispatched' end,
     dispatched_at=coalesce(dispatched_at,now()),updated_at=now()
 where workspace_id=p_workspace_id and id=p_fulfilment_id;
 v_result:=jsonb_build_object('ok',true,'status',case when coalesce(v_all_dispatched,false) then 'dispatched' else 'partially_dispatched' end,'dispatched_lines',v_count);
 update public.sales_fulfilment_events set result=v_result
 where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
   and event_type='dispatch' and idempotency_key=p_idempotency_key;
 return v_result;
end;
$function$;

create or replace function public.main_workspace_replenish_fulfilment_backorder(
 p_workspace_id text,p_fulfilment_id uuid,p_line_id uuid,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();v_header public.sales_fulfilments%rowtype;
 v_line public.sales_fulfilment_lines%rowtype;v_stock public.stock%rowtype;
 v_reserved numeric(20,6);v_available numeric(20,6);v_add numeric(20,6);
 v_reservation_result jsonb;v_reservation_id uuid;v_fingerprint text;
 v_event public.sales_fulfilment_events%rowtype;v_result jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
   return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_idempotency_key is null then return jsonb_build_object('ok',false,'reason','idempotency_key_required'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_fulfilment_id::text||':backorder:'||p_idempotency_key::text,0));
 v_fingerprint:=md5(jsonb_build_object('line_id',p_line_id)::text);
 select * into v_header from public.sales_fulfilments
 where workspace_id=p_workspace_id and id=p_fulfilment_id for update;
 if not found then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_found');
 end if;
 select * into v_event from public.sales_fulfilment_events
 where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id
   and event_type='backorder_replenish' and idempotency_key=p_idempotency_key;
 if found then
   if v_event.request_fingerprint<>v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
   return coalesce(v_event.result,jsonb_build_object('ok',true))||jsonb_build_object('duplicate',true);
 end if;
 if v_header.status not in ('backordered','partially_dispatched','partially_delivered') then
   return jsonb_build_object('ok',false,'reason','fulfilment_not_backorderable');
 end if;
 select * into v_line from public.sales_fulfilment_lines
 where workspace_id=p_workspace_id and fulfilment_id=p_fulfilment_id and id=p_line_id for update;
 if not found or v_line.backorder_quantity<=0 then
   return jsonb_build_object('ok',false,'reason','backorder_line_not_found');
 end if;
 select * into v_stock from public.stock
 where workspace_id=p_workspace_id and warehouse_id=v_header.warehouse_id and id=v_line.stock_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','stock_item_not_found'); end if;
 select coalesce(sum(quantity-fulfilled_quantity),0) into v_reserved
 from public.inventory_stock_reservations
 where workspace_id=p_workspace_id and stock_id=v_line.stock_id
   and status='reserved' and (expires_at is null or expires_at>now());
 v_available:=greatest(v_stock.quantity-v_reserved,0);
 v_add:=least(v_line.backorder_quantity,v_available);
 if v_add<=0 then return jsonb_build_object('ok',false,'reason','no_available_stock_for_backorder'); end if;
 v_reservation_id:=v_line.reservation_id;
 if v_reservation_id is null then
   v_reservation_result:=public.main_workspace_reserve_stock(
     p_workspace_id,v_line.stock_id,v_add,'sales_fulfilment',p_fulfilment_id::text,p_idempotency_key
   );
   if coalesce((v_reservation_result->>'ok')::boolean,false)=false then
     raise exception using errcode='23514',message='backorder_reservation_failed',
       detail=coalesce(v_reservation_result->>'reason','unknown');
   end if;
   v_reservation_id:=(v_reservation_result->>'reservation_id')::uuid;
 else
   update public.inventory_stock_reservations
   set quantity=quantity+v_add,status='reserved',released_at=null,release_reason=null
   where workspace_id=p_workspace_id and id=v_reservation_id;
 end if;
 update public.sales_fulfilment_lines
 set reserved_quantity=reserved_quantity+v_add,
     backorder_quantity=backorder_quantity-v_add,
     reservation_id=v_reservation_id,updated_at=now()
 where workspace_id=p_workspace_id and id=p_line_id;
 v_result:=jsonb_build_object('ok',true,'reserved_quantity_added',v_add,
   'remaining_backorder',v_line.backorder_quantity-v_add,'reservation_id',v_reservation_id);
 insert into public.sales_fulfilment_events(
   workspace_id,fulfilment_id,event_type,idempotency_key,request_fingerprint,result
 ) values(p_workspace_id,p_fulfilment_id,'backorder_replenish',p_idempotency_key,v_fingerprint,v_result);
 if v_line.backorder_quantity-v_add=0 then
   update public.sales_fulfilments set status=case when v_header.status='partially_delivered' then v_header.status when exists(
     select 1 from public.sales_fulfilment_lines where workspace_id=p_workspace_id
       and fulfilment_id=p_fulfilment_id and backorder_quantity>0
   ) then 'backordered' else case when exists(
     select 1 from public.sales_fulfilment_lines where workspace_id=p_workspace_id
       and fulfilment_id=p_fulfilment_id and dispatched_quantity>0
   ) then 'partially_dispatched' else 'reserved' end end,
   updated_at=now() where workspace_id=p_workspace_id and id=p_fulfilment_id;
 end if;
 return v_result;
end;
$function$;

create function public.main_workspace_list_fulfilments(p_workspace_id text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_user uuid:=auth.uid();
  v_records jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',f.id,'reference',f.source_document_id,'warehouse',w.name,'status',f.status,
    'lines',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'stock_name',s.name,'ordered',l.ordered_quantity,'reserved',l.reserved_quantity,
      'backorder',l.backorder_quantity,'dispatched',l.dispatched_quantity,'delivered',l.delivered_quantity
    ) order by l.id),'[]'::jsonb)
    from public.sales_fulfilment_lines l join public.stock s on s.workspace_id=l.workspace_id and s.id=l.stock_id
    where l.workspace_id=p_workspace_id and l.fulfilment_id=f.id)
  ) order by f.created_at desc,f.id),'[]'::jsonb) into v_records
  from (select * from public.sales_fulfilments where workspace_id=p_workspace_id
    order by created_at desc,id limit 100) f
  join public.warehouses w on w.workspace_id=f.workspace_id and w.id=f.warehouse_id;
  return jsonb_build_object('ok',true,'fulfilments',v_records);
end;
$$;
revoke all on function public.main_workspace_list_fulfilments(text) from public,anon;
grant execute on function public.main_workspace_list_fulfilments(text) to authenticated;

commit;
