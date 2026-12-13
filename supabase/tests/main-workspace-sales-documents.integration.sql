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

DO $partial_fulfilment$
DECLARE
  v_workspace constant text := 'workspace-sales-documents-regression';
  v_warehouse uuid;
  v_stock uuid;
  v_id uuid;
  v_line uuid;
  v_result jsonb;
  v_backorder_key uuid := gen_random_uuid();
  v_dispatch_key uuid := gen_random_uuid();
  v_proof constant jsonb := '{"reference":"POD-test","received_by":"Test recipient"}';
  v_items jsonb;
  v_invoice uuid;
  v_note uuid;
  v_note_number text;
  v_return_key uuid:=gen_random_uuid();
  v_entry uuid;
  v_owner constant uuid:='66666666-6666-4666-8666-666666666666';
BEGIN
  insert into public.warehouses(workspace_id,code,name) values(v_workspace,'PART-SHIP','Split shipment') returning id into v_warehouse;
  insert into public.stock(workspace_id,name,quantity,warehouse_id) values(v_workspace,'Split shipment stock',2,v_warehouse) returning id into v_stock;

  v_result:=public.main_workspace_create_fulfilment(v_workspace,v_warehouse,'manual_order','PARTIAL-QA',
    jsonb_build_array(jsonb_build_object('stock_id',v_stock,'quantity',4)),gen_random_uuid());
  if v_result->>'status' is distinct from 'backordered' then raise exception 'Expected a split reservation: %',v_result; end if;
  v_id:=(v_result->>'fulfilment_id')::uuid;
  select id into strict v_line from public.sales_fulfilment_lines where workspace_id=v_workspace and fulfilment_id=v_id;
  v_items:=jsonb_build_array(jsonb_build_object('line_id',v_line,'quantity',2));

  v_result:=public.main_workspace_set_fulfilment_stage(v_workspace,v_id,'picking');
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not pick first shipment: %',v_result; end if;
  v_result:=public.main_workspace_set_fulfilment_stage(v_workspace,v_id,'packed');
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not pack first shipment: %',v_result; end if;
  v_result:=public.main_workspace_dispatch_fulfilment(v_workspace,v_id,v_items,gen_random_uuid());
  if v_result->>'status' is distinct from 'partially_dispatched' then raise exception 'Could not dispatch first shipment: %',v_result; end if;
  v_result:=public.main_workspace_record_fulfilment_delivery(v_workspace,v_id,v_items,v_proof,gen_random_uuid());
  if v_result->>'status' is distinct from 'partially_delivered' then raise exception 'First proof should leave remainder open: %',v_result; end if;

  update public.stock set quantity=2 where id=v_stock;
  if not exists(select 1 from public.inventory_stock_movements where workspace_id=v_workspace and stock_id=v_stock
    and movement_type='adjustment' and quantity_delta=2 and idempotency_key is null and source_document_id is null) then
    raise exception 'Independent stock receipt inherited the prior dispatch context';
  end if;
  v_result:=public.main_workspace_replenish_fulfilment_backorder(v_workspace,v_id,v_line,v_backorder_key);
  if (v_result->>'remaining_backorder')::numeric is distinct from 0 then raise exception 'Delivery blocked backorder replenishment: %',v_result; end if;
  v_result:=public.main_workspace_dispatch_fulfilment(v_workspace,v_id,v_items,v_dispatch_key);
  if v_result->>'status' is distinct from 'dispatched' then raise exception 'Could not dispatch remainder: %',v_result; end if;
  v_result:=public.main_workspace_replenish_fulfilment_backorder(v_workspace,v_id,v_line,v_backorder_key);
  if v_result->>'duplicate' is distinct from 'true' then raise exception 'Backorder retry failed after status changed: %',v_result; end if;
  v_result:=public.main_workspace_dispatch_fulfilment(v_workspace,v_id,v_items,v_dispatch_key);
  if v_result->>'duplicate' is distinct from 'true' then raise exception 'Dispatch retry was not idempotent: %',v_result; end if;
  v_result:=public.main_workspace_record_fulfilment_delivery(v_workspace,v_id,v_items,v_proof,gen_random_uuid());
  if v_result->>'status' is distinct from 'delivered' then raise exception 'Remaining delivery failed: %',v_result; end if;
  v_result:=public.main_workspace_close_fulfilment(v_workspace,v_id,'All customer units received');
  if v_result->>'status' is distinct from 'closed'
    or (select quantity from public.stock where id=v_stock) is distinct from 0
    or not exists(select 1 from public.sales_fulfilment_lines where id=v_line
      and dispatched_quantity=4 and delivered_quantity=4 and backorder_quantity=0) then
    raise exception 'Closing split deliveries did not reconcile quantities: %',v_result;
  end if;
  v_result:=public.main_workspace_list_fulfilments(v_workspace);
  if not coalesce(v_result->'fulfilments' @> jsonb_build_array(jsonb_build_object(
    'id',v_id,'reference','PARTIAL-QA','status','closed','lines',jsonb_build_array(jsonb_build_object('id',v_line,'delivered',4))
  )),false) then raise exception 'Stored fulfilment was not returned through the workspace list: %',v_result; end if;
  if public.main_workspace_list_fulfilments('workspace-india-regression')->>'reason' is distinct from 'forbidden' then
    raise exception 'Fulfilment list crossed workspace scope';
  end if;
  insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
    values(v_owner,'sales-documents-regression@example.test',v_workspace,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
    values(v_workspace||':returns-owner',v_workspace,v_owner,v_owner,'sales-documents-regression@example.test','Returns Owner','admin','active')
    on conflict do nothing;
  insert into public.invoices(workspace_id,number,created_by,is_draft,subtotal,tax_value,total,currency,issue_date)
    values(v_workspace,'PARTIAL-RETURN-QA',v_owner,true,400,72,472,'INR',current_date) returning id into v_invoice;
  insert into public.invoice_items(invoice_id,description,quantity,rate)
    values(v_invoice,'Split shipment stock',4,100);
  v_result:=public.main_workspace_link_invoice_to_fulfilment(v_workspace,v_invoice,v_id);
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not link invoice: %',v_result; end if;
  update public.invoices set is_draft=false,status='Pending' where id=v_invoice;
  v_result:=public.main_workspace_create_credit_debit_note(v_workspace,v_invoice,'credit','One saleable item returned',118,gen_random_uuid());
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not create return credit note: %',v_result; end if;
  v_note:=(v_result->>'note_id')::uuid;
  v_note_number:=v_result->>'note_number';
  v_result:=public.main_workspace_set_sales_document_status(v_workspace,'credit_debit_note',v_note,'issued');
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not issue return credit note: %',v_result; end if;
  v_result:=public.main_workspace_record_fulfilment_return(v_workspace,v_id,v_note_number,
    jsonb_build_array(jsonb_build_object('line_id',v_line,'quantity',5)),18,'Test return',v_return_key);
  if v_result->>'reason' is distinct from 'return_exceeds_delivered_quantity' then
    raise exception 'Return allowed beyond delivered units: %',v_result;
  end if;
  v_items:=jsonb_build_array(jsonb_build_object('line_id',v_line,'quantity',1));
  v_result:=public.main_workspace_record_fulfilment_return(v_workspace,v_id,v_note_number,v_items,18,'Test return',v_return_key);
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not post customer return: %',v_result; end if;
  v_entry:=(v_result->>'journal_id')::uuid;
  v_result:=public.main_workspace_record_fulfilment_return(v_workspace,v_id,v_note_number,v_items,18,'Test return',v_return_key);
  if v_result->>'duplicate' is distinct from 'true' then raise exception 'Return retry was not idempotent: %',v_result; end if;
  v_result:=public.main_workspace_record_fulfilment_return(v_workspace,v_id,v_note_number,v_items,18,'Test return',gen_random_uuid());
  if v_result->>'reason' is distinct from 'credit_note_already_returned' then raise exception 'Credit note reused: %',v_result; end if;
  if (select quantity from public.stock where id=v_stock) is distinct from 1
    or (select returned_quantity from public.sales_fulfilment_lines where id=v_line) is distinct from 1
    or not exists(select 1 from public.journal_entries where id=v_entry and status='posted' and source_type='customer_return')
    or (select sum(debit) from public.journal_entry_lines where entry_id=v_entry) is distinct from 118
    or (select sum(credit) from public.journal_entry_lines where entry_id=v_entry) is distinct from 118
    or (select count(*) from public.inventory_stock_movements where stock_id=v_stock and movement_type='customer_return')<>1 then
    raise exception 'Return did not reconcile restocked quantity and posted credit';
  end if;
END;
$partial_fulfilment$;

rollback;
