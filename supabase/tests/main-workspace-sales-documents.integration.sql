\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration coverage for Main Workspace sales orders,
-- draft delivery reservations, idempotency and cancellation/dispatch lifecycle.
begin;

set session_replication_role = replica;
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
values ('66666666-6666-4666-8666-666666666666','sales-documents-regression@example.test','{}'::jsonb,'{}'::jsonb)
on conflict(id) do nothing;
set session_replication_role = origin;

select set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,email,full_name,role,workspace_id)
values ('66666666-6666-4666-8666-666666666666','sales-documents-regression@example.test','Sales Documents Regression','admin','workspace-sales-documents-regression')
on conflict(id) do update set role='admin',workspace_id='workspace-sales-documents-regression';
select set_config('request.jwt.claim.role','authenticated',true);

insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,workspace_type,created_by)
values ('workspace-sales-documents-regression','IN','en-IN','INR','business','66666666-6666-4666-8666-666666666666')
on conflict(workspace_id) do nothing;

do $$
declare
  v_workspace text := 'workspace-sales-documents-regression';
  v_order_key uuid := '66666666-6666-4666-8666-000000000001';
  v_challan_key uuid := '66666666-6666-4666-8666-000000000002';
  v_second_challan_key uuid := '66666666-6666-4666-8666-000000000003';
  v_cancel_order_key uuid := '66666666-6666-4666-8666-000000000004';
  v_cancel_challan_key uuid := '66666666-6666-4666-8666-000000000005';
  v_order_result jsonb;
  v_challan_result jsonb;
  v_result jsonb;
  v_documents jsonb;
  v_order_id uuid;
  v_order_item_id uuid;
  v_challan_id uuid;
  v_cancel_order_id uuid;
  v_cancel_item_id uuid;
  v_cancel_challan_id uuid;
  v_reserved numeric;
  v_delivered numeric;
  v_status text;
begin
  v_order_result:=public.main_workspace_create_sales_order(
    v_workspace,null::uuid,'Sales Regression Client',
    jsonb_build_array(jsonb_build_object('description','Regression item','quantity',10,'unit_price',50,'tax_rate',18)),
    null,'Integration test order',v_order_key
  );
  if coalesce((v_order_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected sales order creation to succeed, got %',v_order_result;
  end if;
  v_order_id:=(v_order_result->>'sales_order_id')::uuid;

  v_result:=public.main_workspace_create_sales_order(
    v_workspace,null::uuid,'Sales Regression Client',
    jsonb_build_array(jsonb_build_object('description','Regression item','quantity',10,'unit_price',50,'tax_rate',18)),
    null,'Integration test order',v_order_key
  );
  if coalesce((v_result->>'duplicate')::boolean,false) is not true then
    raise exception 'Expected identical sales-order retry to be idempotent, got %',v_result;
  end if;

  v_result:=public.main_workspace_create_sales_order(
    v_workspace,null::uuid,'Sales Regression Client',
    jsonb_build_array(jsonb_build_object('description','Regression item','quantity',9,'unit_price',50,'tax_rate',18)),
    null,'Integration test order',v_order_key
  );
  if v_result->>'reason' is distinct from 'idempotency_conflict' then
    raise exception 'Expected changed sales-order retry to conflict, got %',v_result;
  end if;

  select id into v_order_item_id from public.sales_order_items
  where workspace_id=v_workspace and sales_order_id=v_order_id;
  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'sales_order',v_order_id,'confirmed');
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected sales order confirmation to succeed, got %',v_result;
  end if;

  v_challan_result:=public.main_workspace_create_delivery_challan(
    v_workspace,v_order_id,
    jsonb_build_array(jsonb_build_object('sales_order_item_id',v_order_item_id,'quantity',6)),
    v_challan_key,'First draft reservation'
  );
  if coalesce((v_challan_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected draft challan creation to succeed, got %',v_challan_result;
  end if;
  v_challan_id:=(v_challan_result->>'delivery_challan_id')::uuid;

  v_result:=public.main_workspace_create_delivery_challan(
    v_workspace,v_order_id,
    jsonb_build_array(jsonb_build_object('sales_order_item_id',v_order_item_id,'quantity',6)),
    v_challan_key,'First draft reservation'
  );
  if coalesce((v_result->>'duplicate')::boolean,false) is not true then
    raise exception 'Expected identical challan retry to be idempotent, got %',v_result;
  end if;

  v_result:=public.main_workspace_create_delivery_challan(
    v_workspace,v_order_id,
    jsonb_build_array(jsonb_build_object('sales_order_item_id',v_order_item_id,'quantity',1.00001)),
    '66666666-6666-4666-8666-000000000006','Excess fractional precision'
  );
  if v_result->>'reason' is distinct from 'invalid_challan_item' then
    raise exception 'Expected challan quantity precision beyond four decimals to be rejected, got %',v_result;
  end if;

  v_result:=public.main_workspace_create_delivery_challan(
    v_workspace,v_order_id,
    jsonb_build_array(jsonb_build_object('sales_order_item_id',v_order_item_id,'quantity',5)),
    v_second_challan_key,'Would exceed remaining quantity'
  );
  if v_result->>'reason' is distinct from 'challan_quantity_exceeds_order' then
    raise exception 'Expected draft reservation to prevent overbooking, got %',v_result;
  end if;

  v_documents:=public.main_workspace_list_sales_documents(v_workspace);
  select (item->>'reserved_quantity')::numeric,(item->>'delivered_quantity')::numeric
  into v_reserved,v_delivered
  from jsonb_array_elements(v_documents->'sales_orders') as orders(order_row)
  cross join jsonb_array_elements(orders.order_row->'items') as items(item)
  where orders.order_row->>'id'=v_order_id::text;
  if v_reserved is distinct from 6 or v_delivered is distinct from 0 then
    raise exception 'Expected draft quantity 6 to be reserved and delivered quantity 0, got reserved %, delivered %',v_reserved,v_delivered;
  end if;

  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'delivery_challan',v_challan_id,'cancelled');
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected draft challan cancellation to succeed, got %',v_result;
  end if;
  v_documents:=public.main_workspace_list_sales_documents(v_workspace);
  select (item->>'reserved_quantity')::numeric into v_reserved
  from jsonb_array_elements(v_documents->'sales_orders') as orders(order_row)
  cross join jsonb_array_elements(orders.order_row->'items') as items(item)
  where orders.order_row->>'id'=v_order_id::text;
  if v_reserved is distinct from 0 then raise exception 'Cancelled draft challan did not release its reservation'; end if;

  v_challan_result:=public.main_workspace_create_delivery_challan(
    v_workspace,v_order_id,
    jsonb_build_array(jsonb_build_object('sales_order_item_id',v_order_item_id,'quantity',10)),
    v_second_challan_key,'Full quantity after release'
  );
  if coalesce((v_challan_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected released quantity to be reusable, got %',v_challan_result;
  end if;
  v_challan_id:=(v_challan_result->>'delivery_challan_id')::uuid;

  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'delivery_challan',v_challan_id,'dispatched');
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected full challan dispatch to succeed, got %',v_result;
  end if;
  select status into v_status from public.sales_orders where workspace_id=v_workspace and id=v_order_id;
  if v_status is distinct from 'fulfilled' then
    raise exception 'Expected full dispatch to mark order fulfilled, got %',v_status;
  end if;

  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'sales_order',v_order_id,'cancelled');
  if v_result->>'reason' is distinct from 'shipped_order_cannot_be_cancelled' then
    raise exception 'Expected dispatched order cancellation to be blocked, got %',v_result;
  end if;
  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'delivery_challan',v_challan_id,'received');
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected dispatched challan receipt to succeed, got %',v_result;
  end if;

  v_documents:=public.main_workspace_list_sales_documents(v_workspace);
  select (item->>'reserved_quantity')::numeric,(item->>'delivered_quantity')::numeric
  into v_reserved,v_delivered
  from jsonb_array_elements(v_documents->'sales_orders') as orders(order_row)
  cross join jsonb_array_elements(orders.order_row->'items') as items(item)
  where orders.order_row->>'id'=v_order_id::text;
  if v_reserved<>10 or v_delivered<>10 then
    raise exception 'Expected received quantity 10 to be fully delivered, got reserved %, delivered %',v_reserved,v_delivered;
  end if;

  -- Cancelling an order cancels its draft challans and releases all reservations.
  v_result:=public.main_workspace_create_sales_order(
    v_workspace,null::uuid,'Cancellation Regression Client',
    jsonb_build_array(jsonb_build_object('description','Second regression item','quantity',5,'unit_price',20,'tax_rate',0)),
    null,'Order cancellation test',v_cancel_order_key
  );
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected second sales order creation, got %',v_result;
  end if;
  v_cancel_order_id:=(v_result->>'sales_order_id')::uuid;
  select id into v_cancel_item_id from public.sales_order_items
  where workspace_id=v_workspace and sales_order_id=v_cancel_order_id;
  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'sales_order',v_cancel_order_id,'confirmed');
  if coalesce((v_result->>'ok')::boolean,false) is not true then raise exception 'Could not confirm cancellation test order'; end if;
  v_result:=public.main_workspace_create_delivery_challan(
    v_workspace,v_cancel_order_id,
    jsonb_build_array(jsonb_build_object('sales_order_item_id',v_cancel_item_id,'quantity',4)),
    v_cancel_challan_key,'Reservation released by order cancellation'
  );
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Could not create cancellation test challan, got %',v_result;
  end if;
  v_cancel_challan_id:=(v_result->>'delivery_challan_id')::uuid;
  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'sales_order',v_cancel_order_id,'cancelled');
  if coalesce((v_result->>'ok')::boolean,false) is not true then
    raise exception 'Expected unshipped order cancellation, got %',v_result;
  end if;
  select status into v_status from public.delivery_challans
  where workspace_id=v_workspace and id=v_cancel_challan_id;
  if v_status is distinct from 'cancelled' then
    raise exception 'Order cancellation did not cancel its draft delivery challan';
  end if;
  v_documents:=public.main_workspace_list_sales_documents(v_workspace);
  select (item->>'reserved_quantity')::numeric into v_reserved
  from jsonb_array_elements(v_documents->'sales_orders') as orders(order_row)
  cross join jsonb_array_elements(orders.order_row->'items') as items(item)
  where orders.order_row->>'id'=v_cancel_order_id::text;
  if v_reserved<>0 then raise exception 'Order cancellation did not release draft challan reservation'; end if;
end;
$$;

select 'PASS sales-order idempotency, draft challan reservations, overbooking rejection, reservation release, dispatch/receipt and cancellation lifecycle';

DO $serial_trace$
DECLARE
  v_workspace constant text := 'workspace-sales-documents-regression';
  v_other_workspace constant text := 'workspace-india-regression';
  v_actor constant uuid := '66666666-6666-4666-8666-666666666666';
  v_key constant uuid := '60975000-0000-4000-8000-000000000001';
  v_source uuid;
  v_destination uuid;
  v_stock uuid;
  v_invoice uuid;
  v_serial uuid;
  v_result jsonb;
BEGIN
  INSERT INTO public.warehouses(workspace_id,code,name) VALUES(v_workspace,'SER-IN','Serial inward') RETURNING id INTO v_source;
  INSERT INTO public.warehouses(workspace_id,code,name) VALUES(v_workspace,'SER-OUT','Serial outward') RETURNING id INTO v_destination;
  INSERT INTO public.stock(workspace_id,name,quantity,warehouse_id) VALUES(v_workspace,'Serial regression stock',5,v_source) RETURNING id INTO v_stock;
  INSERT INTO public.invoices(workspace_id,number,created_by,is_draft,subtotal,total)
    VALUES(v_workspace,'SER-TRACE-01',v_actor,true,50,50) RETURNING id INTO v_invoice;

  v_result:=public.main_workspace_register_inventory_serials(v_workspace,v_stock,v_source,ARRAY['SER-01','x'],'SERIAL-BATCH',v_key);
  IF v_result->>'reason' IS DISTINCT FROM 'invalid_serial_number'
    OR EXISTS (SELECT 1 FROM public.inventory_serial_units WHERE workspace_id=v_workspace AND registration_key=v_key) THEN
    RAISE EXCEPTION 'Invalid bulk registration was not atomic: %',v_result;
  END IF;

  v_result:=public.main_workspace_register_inventory_serials(v_workspace,v_stock,v_source,ARRAY['SER-01','SER-02'],'SERIAL-BATCH',v_key);
  IF v_result->>'created' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'Valid registration failed: %',v_result; END IF;
  v_serial:=(v_result->'serial_ids'->>0)::uuid;

  v_result:=public.main_workspace_register_inventory_serials(v_workspace,v_stock,v_source,ARRAY['SER-01','SER-03'],'SERIAL-BATCH',v_key);
  IF v_result->>'reason' IS DISTINCT FROM 'idempotency_conflict' THEN RAISE EXCEPTION 'Changed retry was accepted: %',v_result; END IF;
  v_result:=public.main_workspace_update_inventory_serial(v_workspace,v_serial,NULL,v_destination,NULL,'Move to pick location');
  IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Serial transfer failed: %',v_result; END IF;
  v_result:=public.main_workspace_register_inventory_serials(v_workspace,v_stock,v_source,ARRAY['SER-01','SER-02'],'SERIAL-BATCH',v_key);
  IF v_result->>'created' IS DISTINCT FROM '0' OR v_result->'serial_ids'->>0 IS DISTINCT FROM v_serial::text THEN
    RAISE EXCEPTION 'Replay after transfer lost receipt identity: %',v_result;
  END IF;

  v_result:=public.main_workspace_update_inventory_serial(v_workspace,v_serial,'sold',NULL,v_invoice,NULL);
  IF v_result->>'reason' IS DISTINCT FROM 'issued_invoice_required' THEN RAISE EXCEPTION 'Draft invoice could sell a serial: %',v_result; END IF;
  UPDATE public.invoices SET is_draft=false WHERE id=v_invoice;
  v_result:=public.main_workspace_update_inventory_serial(v_workspace,v_serial,'sold',NULL,v_invoice,NULL);
  IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Issued invoice sale failed: %',v_result; END IF;
  v_result:=public.main_workspace_update_inventory_serial(v_workspace,v_serial,'returned',NULL,NULL,'Returned to stock');
  IF v_result->>'ok' IS DISTINCT FROM 'true' OR NOT EXISTS(
    SELECT 1 FROM public.inventory_serial_events
    WHERE workspace_id=v_workspace AND serial_unit_id=v_serial AND event_type='returned' AND invoice_id=v_invoice
  ) THEN RAISE EXCEPTION 'Return event lost the original sale invoice: %',v_result; END IF;
  IF (SELECT count(*) FROM public.inventory_serial_events WHERE workspace_id=v_workspace AND serial_unit_id=v_serial)<>4 THEN
    RAISE EXCEPTION 'Serial audit should contain receipt, transfer, sale and return exactly once';
  END IF;
  IF public.main_workspace_list_inventory_serials(v_other_workspace)->>'reason' IS DISTINCT FROM 'forbidden' THEN
    RAISE EXCEPTION 'Serial list crossed workspace scope';
  END IF;
END;
$serial_trace$;

rollback;
