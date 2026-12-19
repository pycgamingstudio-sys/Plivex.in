begin;
alter table public.delivery_challan_items add column if not exists reservation_id uuid;
create index if not exists delivery_challan_items_reservation_idx
 on public.delivery_challan_items(workspace_id,reservation_id) where reservation_id is not null;
CREATE OR REPLACE FUNCTION public.main_workspace_create_delivery_challan(p_workspace_id text, p_sales_order_id uuid, p_items jsonb, p_idempotency_key uuid, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_order public.sales_orders%rowtype;v_challan public.delivery_challans%rowtype;v_item jsonb;v_order_item public.sales_order_items%rowtype;v_qty numeric;v_done numeric;v_number text;v_fingerprint text;v_reservation jsonb;v_reservation_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_idempotency_key is null or coalesce(jsonb_array_length(case when jsonb_typeof(p_items)='array' then p_items else '[]'::jsonb end),0) not between 1 and 200 then return jsonb_build_object('ok',false,'reason','invalid_challan'); end if;
 if exists(select 1 from jsonb_array_elements(p_items) as x(item) group by item->>'sales_order_item_id' having count(*)>1) then return jsonb_build_object('ok',false,'reason','duplicate_challan_item'); end if;
 v_fingerprint:=encode(pg_catalog.sha256(convert_to(jsonb_build_object('sales_order_id',p_sales_order_id,'items',p_items,'notes',nullif(btrim(p_notes),''))::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
 select * into v_challan from public.delivery_challans where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key for update;
 if found then
  if v_challan.request_fingerprint is distinct from v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
  return jsonb_build_object('ok',true,'delivery_challan_id',v_challan.id,'duplicate',true);
 end if;
 select * into v_order from public.sales_orders where workspace_id=p_workspace_id and id=p_sales_order_id for update;
 if not found or v_order.status not in ('confirmed','partially_fulfilled') then return jsonb_build_object('ok',false,'reason','sales_order_not_confirmed'); end if;
 v_number:='DC-'||to_char(current_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 insert into public.delivery_challans(workspace_id,challan_number,sales_order_id,client_name,idempotency_key,request_fingerprint,notes,created_by) values(p_workspace_id,v_number,v_order.id,v_order.client_name,p_idempotency_key,v_fingerprint,nullif(btrim(p_notes),''),v_user) returning * into v_challan;
 for v_item in select value from jsonb_array_elements(p_items) loop
  select * into v_order_item from public.sales_order_items where workspace_id=p_workspace_id and id=(v_item->>'sales_order_item_id')::uuid and sales_order_id=v_order.id for update;
  if not found then raise exception 'sales_order_item_not_found'; end if;
  v_qty:=coalesce((v_item->>'quantity')::numeric,0);
  select coalesce(sum(dci.quantity),0) into v_done from public.delivery_challan_items dci join public.delivery_challans dc on dc.id=dci.delivery_challan_id where dci.workspace_id=p_workspace_id and dci.sales_order_item_id=v_order_item.id and dc.status in ('draft','dispatched','received');
  if v_qty::text in ('NaN','Infinity','-Infinity') or v_qty<=0 or round(v_qty,4)<>v_qty then
   raise exception 'invalid_challan_item';
  end if;
  if v_qty+v_done>v_order_item.quantity then raise exception 'challan_quantity_exceeds_order'; end if;
  v_reservation_id:=null;
  if v_order_item.stock_id is not null then
   v_reservation:=public.main_workspace_reserve_stock(
    p_workspace_id,v_order_item.stock_id,v_qty,'delivery_challan',v_challan.id::text,
    md5(p_idempotency_key::text||':'||v_order_item.id::text)::uuid
   );
   if coalesce((v_reservation->>'ok')::boolean,false)=false then
    raise exception using errcode='23514',message='challan_stock_reservation_failed',
      detail=coalesce(v_reservation->>'reason','insufficient_available_stock');
   end if;
   v_reservation_id:=(v_reservation->>'reservation_id')::uuid;
  end if;
  insert into public.delivery_challan_items(workspace_id,delivery_challan_id,sales_order_item_id,stock_id,description,quantity,reservation_id)
   values(p_workspace_id,v_challan.id,v_order_item.id,v_order_item.stock_id,v_order_item.description,v_qty,v_reservation_id);
 end loop;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(p_workspace_id,v_user,'delivery_challan.created','delivery_challan',v_challan.id::text,jsonb_build_object('challan_number',v_number,'sales_order_id',v_order.id));
 return jsonb_build_object('ok',true,'delivery_challan_id',v_challan.id,'challan_number',v_number);
exception when others then if sqlerrm in ('sales_order_item_not_found','challan_quantity_exceeds_order','invalid_challan_item') then return jsonb_build_object('ok',false,'reason',sqlerrm); end if; if sqlerrm='challan_stock_reservation_failed' then return jsonb_build_object('ok',false,'reason','insufficient_available_stock'); end if; if sqlstate in ('22P02','22003') then return jsonb_build_object('ok',false,'reason','invalid_challan_item'); end if; raise;
end; $function$;

CREATE OR REPLACE FUNCTION public.main_workspace_set_sales_document_status(p_workspace_id text, p_document_type text, p_document_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_found uuid;v_amount numeric;v_invoice uuid;v_credited numeric;v_sales_order uuid;v_current_status text;v_note_type text;v_reservation record;v_stock_result jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_document_type='sales_order' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','sales_order_manager_required');
 end if;
 if p_document_type='delivery_challan' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
  return jsonb_build_object('ok',false,'reason','challan_permission_required');
 end if;
 if p_document_type='credit_debit_note' and not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','credit_note_permission_required');
 end if;
 -- Lock the order before inspecting fulfilment or changing its state. Challan
 -- transitions take the same order-first lock to serialize dispatch vs cancel.
 if p_document_type='sales_order' and p_status in ('confirmed','cancelled','fulfilled') then
  select status into v_current_status from public.sales_orders where workspace_id=p_workspace_id and id=p_document_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','sales_order_not_found'); end if;
  if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
 end if;
 if p_document_type='sales_order' and p_status='fulfilled' and exists(
  select 1 from public.sales_order_items soi
  where soi.workspace_id=p_workspace_id and soi.sales_order_id=p_document_id
    and coalesce((select sum(dci.quantity) from public.delivery_challan_items dci
      join public.delivery_challans dc on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
      where dci.workspace_id=p_workspace_id and dci.sales_order_item_id=soi.id and dc.status in ('dispatched','received')),0)<soi.quantity
 ) then return jsonb_build_object('ok',false,'reason','fulfillment_incomplete'); end if;
 if p_document_type='sales_order' and p_status='cancelled' and exists(
  select 1 from public.delivery_challans dc where dc.workspace_id=p_workspace_id
   and dc.sales_order_id=p_document_id and dc.status in ('dispatched','received')
 ) then return jsonb_build_object('ok',false,'reason','shipped_order_cannot_be_cancelled'); end if;
 if p_document_type='sales_order' and p_status in ('confirmed','cancelled','fulfilled') then
  update public.sales_orders set status=p_status,updated_at=now() where workspace_id=p_workspace_id and id=p_document_id and ((p_status='confirmed' and status='draft') or (p_status='cancelled' and status in ('draft','confirmed','partially_fulfilled')) or (p_status='fulfilled' and status='partially_fulfilled')) returning id into v_found;
  if v_found is not null and p_status='cancelled' then
   for v_reservation in
     select dci.reservation_id from public.delivery_challans dc
     join public.delivery_challan_items dci on dci.workspace_id=dc.workspace_id and dci.delivery_challan_id=dc.id
     where dc.workspace_id=p_workspace_id and dc.sales_order_id=p_document_id and dc.status='draft'
       and dci.reservation_id is not null
    loop
     v_stock_result:=public.main_workspace_release_stock_reservation(p_workspace_id,v_reservation.reservation_id,'Sales order cancelled');
     if coalesce((v_stock_result->>'ok')::boolean,false)=false then
      raise exception using errcode='23514',message='sales_order_reservation_release_failed';
     end if;
    end loop;
    with cancelled_challans as (
    update public.delivery_challans set status='cancelled',updated_at=now()
    where workspace_id=p_workspace_id and sales_order_id=p_document_id and status='draft'
    returning id
   )
   insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
   select p_workspace_id,v_user,'delivery_challan.cancelled','delivery_challan',id::text,
    jsonb_build_object('reason','sales_order_cancelled') from cancelled_challans;
  end if;
 elsif p_document_type='delivery_challan' and p_status in ('dispatched','received','cancelled') then
  select sales_order_id,status into v_sales_order,v_current_status from public.delivery_challans
   where workspace_id=p_workspace_id and id=p_document_id;
  if v_sales_order is null then return jsonb_build_object('ok',false,'reason','delivery_challan_not_found'); end if;
  if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
  if p_status='dispatched' and not exists(
   select 1 from public.delivery_challans dc where dc.workspace_id=p_workspace_id and dc.id=p_document_id
    and nullif(btrim(dc.delivery_address),'') is not null
  ) then return jsonb_build_object('ok',false,'reason','delivery_address_required'); end if;
  if p_status='dispatched' then
   perform 1 from public.sales_orders where workspace_id=p_workspace_id and id=v_sales_order
    and status in ('confirmed','partially_fulfilled') for update;
  else
   perform 1 from public.sales_orders where workspace_id=p_workspace_id and id=v_sales_order
    and status in ('confirmed','partially_fulfilled','fulfilled') for update;
  end if;
  if not found then return jsonb_build_object('ok',false,'reason','sales_order_not_dispatchable'); end if;
  update public.delivery_challans set status=p_status,updated_at=now()
   where workspace_id=p_workspace_id and id=p_document_id
    and ((p_status='dispatched' and status='draft') or (p_status='received' and status='dispatched') or (p_status='cancelled' and status='draft'))
   returning id,sales_order_id into v_found,v_sales_order;
  if v_found is not null and p_status='dispatched' then
   for v_reservation in
    select dci.id,dci.reservation_id,dci.quantity from public.delivery_challan_items dci
    where dci.workspace_id=p_workspace_id and dci.delivery_challan_id=p_document_id
      and dci.reservation_id is not null
   loop
    v_stock_result:=public.main_workspace_fulfill_stock_reservation(
     p_workspace_id,v_reservation.reservation_id,v_reservation.quantity,
     'Delivery challan dispatched',
     md5('challan-dispatch:'||p_document_id::text||':'||v_reservation.id::text)::uuid
    );
    if coalesce((v_stock_result->>'ok')::boolean,false)=false then
     raise exception using errcode='23514',message='challan_stock_dispatch_failed',
      detail=coalesce(v_stock_result->>'reason','unknown');
    end if;
   end loop;
  elsif v_found is not null and p_status='cancelled' then
   for v_reservation in
    select dci.reservation_id from public.delivery_challan_items dci
    where dci.workspace_id=p_workspace_id and dci.delivery_challan_id=p_document_id
      and dci.reservation_id is not null
   loop
    v_stock_result:=public.main_workspace_release_stock_reservation(
     p_workspace_id,v_reservation.reservation_id,'Delivery challan cancelled'
    );
    if coalesce((v_stock_result->>'ok')::boolean,false)=false then
     raise exception using errcode='23514',message='challan_stock_release_failed';
    end if;
   end loop;
  end if;
  if v_sales_order is not null then
   update public.sales_orders so set status=case
    when exists(select 1 from public.delivery_challans dc join public.delivery_challan_items dci
      on dci.workspace_id=dc.workspace_id and dci.delivery_challan_id=dc.id
      where dc.workspace_id=p_workspace_id and dc.sales_order_id=v_sales_order and dc.status in ('dispatched','received'))
     and not exists(select 1 from public.sales_order_items soi
      where soi.workspace_id=p_workspace_id and soi.sales_order_id=v_sales_order
       and coalesce((select sum(dci.quantity) from public.delivery_challan_items dci
        join public.delivery_challans dc on dc.workspace_id=dci.workspace_id and dc.id=dci.delivery_challan_id
        where dci.workspace_id=p_workspace_id and dci.sales_order_item_id=soi.id and dc.status in ('dispatched','received')),0)<soi.quantity)
     then 'fulfilled'
    when exists(select 1 from public.delivery_challans dc join public.delivery_challan_items dci
      on dci.workspace_id=dc.workspace_id and dci.delivery_challan_id=dc.id
      where dc.workspace_id=p_workspace_id and dc.sales_order_id=v_sales_order and dc.status in ('dispatched','received'))
     then 'partially_fulfilled'
    else 'confirmed' end,updated_at=now()
   where so.workspace_id=p_workspace_id and so.id=v_sales_order and so.status in ('confirmed','partially_fulfilled','fulfilled');
  end if;
 elsif p_document_type='credit_debit_note' and p_status in ('issued','cancelled') then
  select invoice_id,amount,status,note_type into v_invoice,v_amount,v_current_status,v_note_type
   from public.credit_debit_notes where workspace_id=p_workspace_id and id=p_document_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','document_not_found_or_transition_invalid'); end if;
  if v_current_status=p_status then return jsonb_build_object('ok',true,'duplicate',true); end if;
  if v_current_status<>'draft' then return jsonb_build_object('ok',false,'reason','document_not_found_or_transition_invalid'); end if;
  if v_note_type='credit' and p_status='issued' then
   select total into v_credited from public.invoices where workspace_id=p_workspace_id and id=v_invoice for update;
   if (select coalesce(sum(amount),0) from public.credit_debit_notes where workspace_id=p_workspace_id and invoice_id=v_invoice and note_type='credit' and status='issued')+v_amount>v_credited then return jsonb_build_object('ok',false,'reason','credit_exceeds_remaining_invoice_total'); end if;
  end if;
  update public.credit_debit_notes set status=p_status,updated_at=now() where workspace_id=p_workspace_id and id=p_document_id and status='draft' returning id into v_found;
 else return jsonb_build_object('ok',false,'reason','invalid_transition'); end if;
 if v_found is null then return jsonb_build_object('ok',false,'reason','document_not_found_or_transition_invalid'); end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(p_workspace_id,v_user,p_document_type||'.'||p_status,p_document_type,v_found::text,jsonb_build_object('status',p_status));
 return jsonb_build_object('ok',true);
end; $function$;

commit;
