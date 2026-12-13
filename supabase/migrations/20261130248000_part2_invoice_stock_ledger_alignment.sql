-- Part 2: align invoice stock dispatch and cancellation with the immutable inventory ledger.
begin;

create or replace function public.capture_main_workspace_stock_movement()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_delta numeric(20,6);v_type text;v_reason text;v_source_type text;v_source_id text;
  v_key uuid;v_fingerprint text;v_effective_at timestamptz;v_actor uuid;
begin
  if tg_op='INSERT' then
    v_delta:=new.quantity;v_type:='opening_balance';
    v_reason:='Opening balance captured from stock record';
    v_source_type:='stock_record';v_source_id:=new.id::text;
  else
    v_delta:=new.quantity-old.quantity;
    if v_delta=0 then return new; end if;
    v_type:=nullif(current_setting('plivex.inventory_movement_type',true),'');
    if coalesce(v_type,'') not in (
      'purchase_receipt','sales_dispatch','customer_return','supplier_return',
      'production_consumption','production_output','adjustment','write_off','stock_count_adjustment'
    ) then v_type:='adjustment'; end if;
    v_reason:=coalesce(nullif(btrim(current_setting('plivex.inventory_reason',true)),''),'Stock quantity changed through an existing workflow');
    v_source_type:=nullif(current_setting('plivex.inventory_source_type',true),'');
    v_source_id:=nullif(current_setting('plivex.inventory_source_id',true),'');
    v_fingerprint:=nullif(current_setting('plivex.inventory_request_fingerprint',true),'');
    begin v_key:=nullif(current_setting('plivex.inventory_idempotency_key',true),'')::uuid;
    exception when others then v_key:=null; end;
    begin v_effective_at:=coalesce(nullif(current_setting('plivex.inventory_effective_at',true),'')::timestamptz,now());
    exception when others then raise exception using errcode='22007',message='invalid_inventory_effective_at'; end;
  end if;
  if v_delta=0 then return new; end if;
  begin v_actor:=nullif(current_setting('plivex.inventory_actor_id',true),'')::uuid;
  exception when others then v_actor:=null; end;
  v_actor:=coalesce(v_actor,auth.uid());
  insert into public.inventory_stock_movements(
    workspace_id,stock_id,warehouse_id,movement_type,quantity_delta,unit,
    source_document_type,source_document_id,effective_at,posted_at,actor_id,
    reason,idempotency_key,request_fingerprint,metadata
  ) values(
    new.workspace_id,new.id,new.warehouse_id,v_type,v_delta,new.unit,
    v_source_type,v_source_id,coalesce(v_effective_at,now()),now(),v_actor,
    v_reason,v_key,v_fingerprint,
    jsonb_build_object('capture','stock_quantity_trigger','legacy_projection',true)
  );
  return new;
end;
$function$;
revoke all on function public.capture_main_workspace_stock_movement() from public,anon,authenticated;

create or replace function public.apply_invoice_stock(
 p_invoice_id uuid,p_workspace_id text,p_warehouse_id uuid,p_user_id uuid
) returns void language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_warehouse uuid:=p_warehouse_id;
 v_item record;
 v_stock public.stock%rowtype;
 v_batch public.inventory_batches%rowtype;
 v_remaining numeric(18,4);
 v_take numeric(18,4);
 v_batch_remaining numeric(18,4);
 v_batch_take numeric(18,4);
 v_has_batches boolean;
 v_claimed uuid;
 v_key uuid;
begin
 if p_user_id is null or p_invoice_id is null or p_workspace_id is null then
   raise exception using errcode='22023',message='invoice_stock_request_invalid';
 end if;
 if v_warehouse is null then
   select id into v_warehouse from public.warehouses
   where workspace_id=p_workspace_id and is_default=true and is_active limit 1;
 end if;
 if v_warehouse is null then return; end if;
 if not exists(select 1 from public.warehouses where workspace_id=p_workspace_id and id=v_warehouse and is_active) then
   raise exception using errcode='23503',message='invoice_warehouse_not_found';
 end if;

 update public.invoices set stock_applied=true
 where id=p_invoice_id and workspace_id=p_workspace_id
   and not stock_applied and not is_draft and status<>'Cancelled'
 returning id into v_claimed;
 if v_claimed is null then return; end if;

 for v_item in
   select id,lower(trim(description)) as product_name,quantity
   from public.invoice_items where invoice_id=p_invoice_id order by id
 loop
   if v_item.quantity<=0 then continue; end if;
   if not exists(select 1 from public.stock where workspace_id=p_workspace_id and lower(trim(name))=v_item.product_name) then
     continue;
   end if;
   if not exists(select 1 from public.stock where workspace_id=p_workspace_id and warehouse_id=v_warehouse and lower(trim(name))=v_item.product_name) then
     raise exception using errcode='23514',message='stock_warehouse_mismatch';
   end if;
   v_remaining:=v_item.quantity;
   for v_stock in
     select * from public.stock
     where workspace_id=p_workspace_id and warehouse_id=v_warehouse
       and lower(trim(name))=v_item.product_name
     order by created_at,id for update
   loop
     exit when v_remaining<=0;
     v_take:=least(v_stock.quantity,v_remaining);
     if v_take<=0 then continue; end if;
     select exists(select 1 from public.inventory_batches
       where workspace_id=p_workspace_id and stock_id=v_stock.id and quantity>0)
       into v_has_batches;
     if v_has_batches then
       v_batch_remaining:=v_take;
       for v_batch in
         select * from public.inventory_batches
         where workspace_id=p_workspace_id and stock_id=v_stock.id and quantity>0
           and (expires_on is null or expires_on>=current_date)
         order by expires_on nulls last,created_at,id for update
       loop
         exit when v_batch_remaining<=0;
         v_batch_take:=least(v_batch.quantity,v_batch_remaining);
         update public.inventory_batches set quantity=quantity-v_batch_take where id=v_batch.id;
         insert into public.invoice_stock_allocations(workspace_id,invoice_id,invoice_item_id,stock_id,batch_id,quantity)
         values(p_workspace_id,p_invoice_id,v_item.id,v_stock.id,v_batch.id,v_batch_take);
         v_batch_remaining:=v_batch_remaining-v_batch_take;
       end loop;
       if v_batch_remaining>0 then raise exception using errcode='23514',message='insufficient_batch_stock'; end if;
     else
       insert into public.invoice_stock_allocations(workspace_id,invoice_id,invoice_item_id,stock_id,batch_id,quantity)
       values(p_workspace_id,p_invoice_id,v_item.id,v_stock.id,null,v_take);
     end if;

     v_key:=md5(p_invoice_id::text||':'||v_item.id::text||':'||v_stock.id::text)::uuid;
     perform set_config('plivex.inventory_movement_type','sales_dispatch',true);
     perform set_config('plivex.inventory_reason','Invoice stock dispatch',true);
     perform set_config('plivex.inventory_source_type','invoice',true);
     perform set_config('plivex.inventory_source_id',p_invoice_id::text,true);
     perform set_config('plivex.inventory_idempotency_key',v_key::text,true);
     perform set_config('plivex.inventory_actor_id',p_user_id::text,true);
     perform set_config('plivex.inventory_request_fingerprint',
       md5(jsonb_build_object('invoice',p_invoice_id,'item',v_item.id,'stock',v_stock.id,'quantity',v_take)::text),true);
     perform set_config('plivex.inventory_effective_at',now()::text,true);
     update public.stock set quantity=quantity-v_take,updated_at=now() where id=v_stock.id;
     insert into public.stock_movements(
       workspace_id,warehouse_id,stock_id,movement_type,quantity_delta,
       reference_type,reference_id,idempotency_key,notes,created_by
     ) values(
       p_workspace_id,v_warehouse,v_stock.id,'sale',-v_take,'invoice',p_invoice_id,
       v_key,'Invoice stock deduction',p_user_id
     );
     v_remaining:=v_remaining-v_take;
   end loop;
   if v_remaining>0 then raise exception using errcode='23514',message='insufficient_stock'; end if;
 end loop;
end;
$function$;

create or replace function public.apply_invoice_stock(_invoice uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_invoice public.invoices%rowtype;
 v_warehouse uuid;
 v_user uuid;
begin
 select * into v_invoice from public.invoices where id=_invoice for update;
 if not found or v_invoice.is_draft or v_invoice.status='Cancelled' or v_invoice.stock_applied then
   return false;
 end if;
 select id into v_warehouse from public.warehouses
 where workspace_id=v_invoice.workspace_id and is_default=true and is_active limit 1;
 if v_warehouse is null then return false; end if;
 v_user:=coalesce(auth.uid(),v_invoice.created_by);
 if v_user is null then raise exception using errcode='23502',message='invoice_stock_actor_required'; end if;
 perform public.apply_invoice_stock(_invoice,v_invoice.workspace_id,v_warehouse,v_user);
 return true;
end;
$function$;

create or replace function public.reverse_invoice_stock(
 p_invoice_id uuid,p_workspace_id text,p_user_id uuid
) returns void language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
 v_allocation public.invoice_stock_allocations%rowtype;
 v_warehouse uuid;
 v_key uuid;
begin
 if p_user_id is null then raise exception using errcode='23502',message='invoice_stock_actor_required'; end if;
 for v_allocation in
   select * from public.invoice_stock_allocations
   where workspace_id=p_workspace_id and invoice_id=p_invoice_id and reversed_at is null
   order by created_at,id for update
 loop
   select warehouse_id into v_warehouse from public.stock
   where workspace_id=p_workspace_id and id=v_allocation.stock_id for update;
   v_key:=md5(p_invoice_id::text||':reversal:'||v_allocation.id::text)::uuid;
   perform set_config('plivex.inventory_movement_type','customer_return',true);
   perform set_config('plivex.inventory_reason','Invoice cancellation stock reversal',true);
   perform set_config('plivex.inventory_source_type','invoice_cancel',true);
   perform set_config('plivex.inventory_source_id',p_invoice_id::text,true);
   perform set_config('plivex.inventory_idempotency_key',v_key::text,true);
   perform set_config('plivex.inventory_actor_id',p_user_id::text,true);
   perform set_config('plivex.inventory_request_fingerprint',
     md5(jsonb_build_object('invoice',p_invoice_id,'allocation',v_allocation.id,'quantity',v_allocation.quantity)::text),true);
   perform set_config('plivex.inventory_effective_at',now()::text,true);
   update public.stock set quantity=quantity+v_allocation.quantity,updated_at=now()
   where workspace_id=p_workspace_id and id=v_allocation.stock_id;
   if v_allocation.batch_id is not null then
     update public.inventory_batches set quantity=quantity+v_allocation.quantity where id=v_allocation.batch_id;
   end if;
   insert into public.stock_movements(
     workspace_id,warehouse_id,stock_id,movement_type,quantity_delta,
     reference_type,reference_id,idempotency_key,notes,created_by
   ) values(
     p_workspace_id,v_warehouse,v_allocation.stock_id,'return',v_allocation.quantity,
     'invoice_cancel',p_invoice_id,v_key,'Invoice cancellation stock reversal',p_user_id
   );
   update public.invoice_stock_allocations set reversed_at=now() where id=v_allocation.id;
 end loop;
end;
$function$;

revoke all on function public.apply_invoice_stock(uuid,text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.apply_invoice_stock(uuid) from public,anon,authenticated;
revoke all on function public.reverse_invoice_stock(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.apply_invoice_stock(uuid,text,uuid,uuid) to service_role;
grant execute on function public.apply_invoice_stock(uuid) to service_role;
grant execute on function public.reverse_invoice_stock(uuid,text,uuid) to service_role;

commit;
