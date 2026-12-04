-- Make batch registration atomic and bind replay keys to the original receipt.
begin;

create or replace function public.main_workspace_register_inventory_serials(
 p_workspace_id text,p_stock_id uuid,p_warehouse_id uuid,p_serial_numbers text[],p_batch_number text,p_registration_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare
 v_user uuid:=auth.uid();
 v_serials text[];
 v_batch text:=nullif(btrim(p_batch_number),'');
 v_prior_count integer;
 v_ids jsonb;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_registration_key is null or coalesce(cardinality(p_serial_numbers),0) not between 1 and 200 then
  return jsonb_build_object('ok',false,'reason','invalid_serial_batch');
 end if;
 select array_agg(btrim(serial) order by position) into v_serials
 from unnest(p_serial_numbers) with ordinality as input(serial,position);
 if exists (select 1 from unnest(v_serials) serial where coalesce(length(serial),0) not between 2 and 100) then
  return jsonb_build_object('ok',false,'reason','invalid_serial_number');
 end if;
 if cardinality(v_serials)<>(select count(distinct serial) from unnest(v_serials) serial) then
  return jsonb_build_object('ok',false,'reason','duplicate_serial_in_batch');
 end if;

 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':serial-registration:'||p_registration_key::text,0));
 select count(*) into v_prior_count from public.inventory_serial_units
 where workspace_id=p_workspace_id and registration_key=p_registration_key;
 if v_prior_count>0 then
  select jsonb_agg(u.id order by input.position) into v_ids
  from unnest(v_serials) with ordinality input(serial,position)
  join public.inventory_serial_units u on u.workspace_id=p_workspace_id and u.serial_number=input.serial
   and u.registration_key=p_registration_key and u.stock_id=p_stock_id and u.batch_number is not distinct from v_batch
  where exists (
   select 1 from public.inventory_serial_events e
   where e.workspace_id=p_workspace_id and e.serial_unit_id=u.id
    and e.event_type='registered' and e.to_warehouse_id=p_warehouse_id
  );
  if v_prior_count<>cardinality(v_serials) or coalesce(jsonb_array_length(v_ids),0)<>v_prior_count then
   return jsonb_build_object('ok',false,'reason','idempotency_conflict');
  end if;
  return jsonb_build_object('ok',true,'created',0,'serial_ids',v_ids);
 end if;

 if not exists (select 1 from public.stock where id=p_stock_id and workspace_id=p_workspace_id) then
  return jsonb_build_object('ok',false,'reason','stock_item_not_found');
 end if;
 if not exists (select 1 from public.warehouses where id=p_warehouse_id and workspace_id=p_workspace_id and is_active) then
  return jsonb_build_object('ok',false,'reason','warehouse_not_found');
 end if;
 with registered as (
  insert into public.inventory_serial_units(workspace_id,stock_id,warehouse_id,serial_number,batch_number,registration_key,created_by)
  select p_workspace_id,p_stock_id,p_warehouse_id,serial,v_batch,p_registration_key,v_user
  from unnest(v_serials) serial
  order by serial
  returning id,serial_number
 ), events as (
  insert into public.inventory_serial_events(workspace_id,serial_unit_id,event_type,to_status,to_warehouse_id,actor_id,note)
  select p_workspace_id,id,'registered','in_stock',p_warehouse_id,v_user,'Initial serial registration' from registered
 )
 select jsonb_agg(r.id order by input.position) into v_ids
 from registered r join unnest(v_serials) with ordinality input(serial,position) on input.serial=r.serial_number;

 return jsonb_build_object('ok',true,'created',cardinality(v_serials),'serial_ids',v_ids);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','serial_number_already_registered');
end;
$function$;

create or replace function public.main_workspace_update_inventory_serial(p_workspace_id text,p_serial_id uuid,p_new_status text,p_new_warehouse_id uuid,p_invoice_id uuid,p_note text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid();v_serial public.inventory_serial_units%rowtype;v_warehouse public.warehouses%rowtype;v_old_status text;v_old_warehouse uuid;v_event text;v_event_invoice_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_serial from public.inventory_serial_units where workspace_id=p_workspace_id and id=p_serial_id for update;if not found then return jsonb_build_object('ok',false,'reason','serial_not_found');end if;
 v_old_status:=v_serial.status;v_old_warehouse:=v_serial.warehouse_id;
 if p_invoice_id is not null and p_new_status is distinct from 'sold'
    and (p_new_status is distinct from 'returned' or p_invoice_id is distinct from v_serial.sold_invoice_id) then
  return jsonb_build_object('ok',false,'reason','serial_invoice_mismatch');
 end if;
 v_event_invoice_id:=case when p_new_status='sold' then p_invoice_id when p_new_status='returned' then v_serial.sold_invoice_id end;
 if p_new_warehouse_id is not null and p_new_warehouse_id<>v_old_warehouse then
  if v_old_status not in ('in_stock','returned') then return jsonb_build_object('ok',false,'reason','serial_not_transferable');end if;
  select * into v_warehouse from public.warehouses where id=p_new_warehouse_id and workspace_id=p_workspace_id and is_active=true;if not found then return jsonb_build_object('ok',false,'reason','warehouse_not_found');end if;
 end if;
 if p_new_status is not null then
  if not ((v_old_status='in_stock' and p_new_status in ('reserved','sold','defective')) or (v_old_status='reserved' and p_new_status in ('in_stock','sold','defective')) or (v_old_status='sold' and p_new_status='returned') or (v_old_status='returned' and p_new_status in ('in_stock','defective')) or (v_old_status='defective' and p_new_status='in_stock' and public.has_ws_role(p_workspace_id,array['admin'::app_role]))) then return jsonb_build_object('ok',false,'reason','invalid_serial_transition');end if;
  if p_new_status='sold' and (p_invoice_id is null or not exists(select 1 from public.invoices where id=p_invoice_id and workspace_id=p_workspace_id and not is_draft and lower(status) not in ('draft','cancelled','void'))) then return jsonb_build_object('ok',false,'reason','issued_invoice_required');end if;
 end if;
 update public.inventory_serial_units set status=coalesce(p_new_status,status),warehouse_id=coalesce(p_new_warehouse_id,warehouse_id),sold_invoice_id=case when p_new_status='sold' then p_invoice_id when p_new_status='returned' then null else sold_invoice_id end,updated_at=now() where id=p_serial_id;
 v_event:=case when p_new_warehouse_id is not null and p_new_warehouse_id<>v_old_warehouse then 'transferred' else coalesce(p_new_status,'updated') end;
 insert into public.inventory_serial_events(workspace_id,serial_unit_id,event_type,from_status,to_status,from_warehouse_id,to_warehouse_id,invoice_id,actor_id,note)
 values(p_workspace_id,p_serial_id,v_event,v_old_status,coalesce(p_new_status,v_old_status),v_old_warehouse,coalesce(p_new_warehouse_id,v_old_warehouse),v_event_invoice_id,v_user,left(coalesce(p_note,''),500));
 return jsonb_build_object('ok',true);
end; $function$;

commit;
