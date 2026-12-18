begin;

create or replace function public.india_part4_create_purchase_order_draft(
 p_supplier_name text,p_supplier_reference text,p_expected_date date,p_notes text,p_items jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare v_workspace text;v_user uuid:=auth.uid();v_order public.purchase_orders%rowtype;v_item jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated');end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if nullif(btrim(p_supplier_name),'') is null or length(p_supplier_name)>200
  or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>200
  or (p_expected_date is not null and p_expected_date<current_date) then
  return jsonb_build_object('ok',false,'reason','invalid_purchase_order');
 end if;
 insert into public.purchase_orders(workspace_id,supplier_name,supplier_reference,status,expected_date,notes,created_by)
 values(v_workspace,btrim(p_supplier_name),nullif(btrim(p_supplier_reference),''),'draft',p_expected_date,nullif(btrim(p_notes),''),v_user)
 returning * into v_order;
 for v_item in select value from jsonb_array_elements(p_items) loop
  if nullif(v_item->>'stock_id','') is null or coalesce((v_item->>'quantity_ordered')::numeric,0)<=0
   or coalesce((v_item->>'unit_cost')::numeric,-1)<0
   or round((v_item->>'quantity_ordered')::numeric,4)<>(v_item->>'quantity_ordered')::numeric then
   raise exception 'invalid_purchase_order_item';
  end if;
  if not exists(select 1 from public.stock where workspace_id=v_workspace and id=(v_item->>'stock_id')::uuid) then
   raise exception 'stock_item_not_found';
  end if;
  insert into public.purchase_order_items(workspace_id,purchase_order_id,stock_id,quantity_ordered,unit_cost)
  values(v_workspace,v_order.id,(v_item->>'stock_id')::uuid,(v_item->>'quantity_ordered')::numeric,(v_item->>'unit_cost')::numeric);
 end loop;
 return jsonb_build_object('ok',true,'purchase_order_id',v_order.id,'status','draft');
exception when others then
 if sqlerrm in ('invalid_purchase_order_item','stock_item_not_found') then return jsonb_build_object('ok',false,'reason',sqlerrm);end if;
 raise;
end;
$$;

create or replace function public.india_part4_set_purchase_order_status(
 p_purchase_order_id uuid,p_status text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare v_workspace text;v_user uuid:=auth.uid();v_order public.purchase_orders%rowtype;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated');end if;
 select workspace_id into v_workspace from public.profiles where id=v_user;
 if v_workspace is null or not has_ws_role(v_workspace,ARRAY['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_purchase_order_id is null or p_status not in ('ordered','cancelled') then
  return jsonb_build_object('ok',false,'reason','invalid_purchase_order_transition');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v_workspace||':po:'||p_purchase_order_id::text,0));
 select * into v_order from public.purchase_orders where workspace_id=v_workspace and id=p_purchase_order_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_order_not_found');end if;
 if v_order.status='draft' and p_status='ordered' then
  update public.purchase_orders set status='ordered',updated_at=now() where workspace_id=v_workspace and id=p_purchase_order_id;
 elsif v_order.status in ('draft','ordered') and p_status='cancelled'
  and not exists(select 1 from public.purchase_order_items where workspace_id=v_workspace and purchase_order_id=p_purchase_order_id and quantity_received>0) then
  update public.purchase_orders set status='cancelled',updated_at=now() where workspace_id=v_workspace and id=p_purchase_order_id;
 else
  return jsonb_build_object('ok',false,'reason','purchase_order_transition_not_allowed','current_status',v_order.status);
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(v_workspace,v_user,'purchase.order_status_changed','purchase_order',p_purchase_order_id::text,
  jsonb_build_object('from',v_order.status,'to',p_status));
 return jsonb_build_object('ok',true,'status',p_status);
end;
$$;

revoke all on function public.india_part4_create_purchase_order_draft(text,text,date,text,jsonb),
 public.india_part4_set_purchase_order_status(uuid,text) from public,anon;
grant execute on function public.india_part4_create_purchase_order_draft(text,text,date,text,jsonb),
 public.india_part4_set_purchase_order_status(uuid,text) to authenticated;

commit;
