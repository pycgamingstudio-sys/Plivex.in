-- Part 8 procurement governance schema and authorization contract.
begin;
do $test$
declare v_proc regprocedure; v_def text; v_count integer;
begin
  foreach v_proc in array array[
    to_regprocedure('public.main_workspace_get_procurement_approval_policy(text)'),
    to_regprocedure('public.main_workspace_set_procurement_approval_policy(text,boolean,numeric)'),
    to_regprocedure('public.main_workspace_review_purchase_order(text,uuid,text,text)'),
    to_regprocedure('public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer)'),
    to_regprocedure('public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb)'),
    to_regprocedure('public.main_workspace_list_procurement_comparison(text)'),
    to_regprocedure('public.main_workspace_set_supplier_quote_status(text,uuid,text)'),
    to_regprocedure('public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric)')
  ] loop
    if v_proc is null then raise exception 'A Part 8 procurement governance RPC is missing'; end if;
    if not has_function_privilege('authenticated',v_proc,'EXECUTE')
      or has_function_privilege('anon',v_proc,'EXECUTE') then
      raise exception 'Part 8 RPC must be authenticated-only: %',v_proc;
    end if;
    if not (select prosecdef from pg_proc where oid=v_proc) then
      raise exception 'Part 8 RPC must use SECURITY DEFINER: %',v_proc;
    end if;
    if coalesce((select array_to_string(proconfig,',') from pg_proc where oid=v_proc),'') not ilike '%search_path=%' then
      raise exception 'Part 8 RPC must pin search_path: %',v_proc;
    end if;
  end loop;

  if not exists(select 1 from information_schema.columns where table_schema='public'
    and table_name='purchase_orders' and column_name='approval_status') then
    raise exception 'Purchase order approval state column is missing';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public'
    and table_name='purchase_orders' and column_name='approved_snapshot') then
    raise exception 'Immutable approval snapshot column is missing';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.purchase_receipts'::regclass
    and tgname='purchase_receipt_requires_approved_order' and not tgisinternal) then
    raise exception 'Goods receipt must be blocked until PO approval';
  end if;

  foreach v_def in array array['supplier_purchase_quotes','supplier_purchase_quote_items','supplier_purchase_bills'] loop
    if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname=v_def and c.relrowsecurity) then
      raise exception 'RLS must be enabled on %',v_def;
    end if;
  end loop;

  select count(*) into v_count from pg_indexes where schemaname='public'
    and indexname in ('supplier_purchase_quotes_compare_idx','supplier_purchase_bills_po_idx');
  if v_count<>2 then raise exception 'Procurement comparison indexes are missing'; end if;

  v_def:=lower(pg_get_functiondef(to_regprocedure('public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric)')));
  if position('received_value' in v_def)=0 or position('returned_quantity' in v_def)=0 or position('currency_mismatch' in v_def)=0
    or position('variance' in v_def)=0 or position('has_ws_role' in v_def)=0 then
    raise exception 'Three-way bill matching must compare PO, received stock and bill with workspace authorization';
  end if;
  v_def:=lower(pg_get_functiondef(to_regprocedure('public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb)')));
  if position('quote_reference_conflict' in v_def)=0 or position('pg_advisory_xact_lock' in v_def)=0 then
    raise exception 'Supplier quote creation must be safely retryable';
  end if;
  v_def:=lower(pg_get_functiondef(to_regprocedure('public.main_workspace_match_supplier_bill(text,uuid,text,date,text,numeric,numeric)')));
  if position('bill_reference_conflict' in v_def)=0 or position('pg_advisory_xact_lock' in v_def)=0 then
    raise exception 'Supplier bill matching must be safely retryable';
  end if;
end
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('plivex.test_workspace','ws-a',false);
select set_config('plivex.test_role','admin',false);

do $behavior$
declare v jsonb; v_order uuid:='30000000-0000-4000-8000-000000000001';
  v_pending_order uuid:='30000000-0000-4000-8000-000000000005';
  v_revision_order uuid:='30000000-0000-4000-8000-000000000003';
  v_supplier uuid:='90000000-0000-4000-8000-000000000001';
  v_stock uuid:='10000000-0000-4000-8000-000000000001';
  v_snapshot jsonb; v_status text; v_match text; v_quote uuid;
begin
  v:=public.main_workspace_set_procurement_approval_policy('ws-a',true,10);
  if v->>'ok'<>'true' or v->>'threshold_amount'<>'10' then raise exception 'Approval policy save failed: %',v; end if;

  insert into public.purchase_orders(id,workspace_id,supplier_name,supplier_id,status,currency_code,created_by)
    values('30000000-0000-4000-8000-000000000004','ws-a','Approved Supplier',v_supplier,'ordered','INR','00000000-0000-4000-8000-000000000001');
  insert into public.purchase_order_items(id,workspace_id,purchase_order_id,stock_id,quantity_ordered,quantity_received,unit_cost,currency_code)
    values('40000000-0000-4000-8000-000000000004','ws-a','30000000-0000-4000-8000-000000000004',v_stock,2,0,2,'INR');
  select approval_status into v_status from public.purchase_orders
    where workspace_id='ws-a' and id='30000000-0000-4000-8000-000000000004';
  if v_status<>'not_required' then raise exception 'Low-value PO should pass configured approval threshold: %',v_status; end if;
  insert into public.purchase_receipts(id,workspace_id,purchase_order_id,warehouse_id,idempotency_key,received_by)
    values(gen_random_uuid(),'ws-a','30000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000001',gen_random_uuid(),'00000000-0000-4000-8000-000000000001');

  insert into public.purchase_orders(id,workspace_id,supplier_name,supplier_id,status,currency_code,created_by)
    values(v_pending_order,'ws-a','Approved Supplier',v_supplier,'ordered','INR','00000000-0000-4000-8000-000000000001');
  insert into public.purchase_order_items(workspace_id,purchase_order_id,stock_id,quantity_ordered,quantity_received,unit_cost,currency_code)
    values('ws-a',v_pending_order,v_stock,10,0,5,'INR');
  select approval_status into v_status from public.purchase_orders where workspace_id='ws-a' and id=v_pending_order;
  if v_status<>'pending' then raise exception 'High-value PO should require approval: %',v_status; end if;
  begin
    insert into public.purchase_receipts(id,workspace_id,purchase_order_id,warehouse_id,idempotency_key,received_by)
    values(gen_random_uuid(),'ws-a',v_pending_order,'20000000-0000-4000-8000-000000000001',gen_random_uuid(),'00000000-0000-4000-8000-000000000001');
    raise exception 'Pending purchase order accepted a goods receipt';
  exception when check_violation then null;
  end;
  v:=public.main_workspace_review_purchase_order('ws-a',v_pending_order,'approved','Verified order');
  if v->>'ok'<>'true' then raise exception 'PO approval failed: %',v; end if;
  select approval_status,approved_snapshot into v_status,v_snapshot
    from public.purchase_orders where workspace_id='ws-a' and id=v_pending_order;
  if v_status<>'approved' or jsonb_array_length(v_snapshot->'items')<>1 then
    raise exception 'Approved PO snapshot missing: %, %',v_status,v_snapshot;
  end if;
  begin
    update public.purchase_orders set approved_snapshot='{}'::jsonb where workspace_id='ws-a' and id=v_pending_order;
    raise exception 'Approved PO snapshot was mutable';
  exception when check_violation then null;
  end;

  v:=public.main_workspace_create_supplier_quote('ws-a',v_supplier,'QUOTE-001','INR',current_date+7,3,'Net 30',null,
    jsonb_build_array(jsonb_build_object('stock_id',v_stock,'quantity',10,'unit_price',4.5,'tax_rate',5)));
  if v->>'ok'<>'true' then raise exception 'Supplier quote creation failed: %',v; end if;
  v_quote:=(v->>'quote_id')::uuid;
  v:=public.main_workspace_create_supplier_quote('ws-a',v_supplier,'QUOTE-001','INR',current_date+7,3,'Net 30',null,
    jsonb_build_array(jsonb_build_object('stock_id',v_stock,'quantity',10,'unit_price',4.5,'tax_rate',5)));
  if v->>'ok'<>'true' or v->>'duplicate'<>'true' then raise exception 'Supplier quote retry was not idempotent: %',v; end if;
  v:=public.main_workspace_set_supplier_quote_status('ws-a',v_quote,'shortlisted');
  if v->>'ok'<>'true' or v->>'status'<>'shortlisted' then raise exception 'Quote shortlist failed: %',v; end if;
  v:=public.main_workspace_set_supplier_quote_status('ws-a',v_quote,'accepted');
  if v->>'ok'<>'true' or v->>'status'<>'accepted' then raise exception 'Quote acceptance failed: %',v; end if;

  v:=public.main_workspace_match_supplier_bill('ws-a',v_order,'BILL-001',current_date,'INR',40,0.01);
  if v->>'ok'<>'true' or v->>'match_status'<>'matched' then raise exception 'Three-way bill match failed: %',v; end if;
  v:=public.main_workspace_match_supplier_bill('ws-a',v_order,'BILL-001',current_date,'INR',40,0.01);
  if v->>'ok'<>'true' or v->>'duplicate'<>'true' then raise exception 'Supplier bill retry was not idempotent: %',v; end if;
  v:=public.main_workspace_match_supplier_bill('ws-a',v_order,'BILL-001',current_date,'INR',45,0.01);
  if v->>'reason'<>'bill_reference_conflict' then raise exception 'Changed bill retry was not rejected: %',v; end if;

  insert into public.purchase_orders(id,workspace_id,supplier_name,supplier_id,status,currency_code,created_by)
    values(v_revision_order,'ws-a','Approved Supplier',v_supplier,'ordered','INR','00000000-0000-4000-8000-000000000001');
  insert into public.purchase_order_items(id,workspace_id,purchase_order_id,stock_id,quantity_ordered,quantity_received,unit_cost,currency_code)
    values('40000000-0000-4000-8000-000000000003','ws-a',v_revision_order,v_stock,3,0,2,'INR');
  update public.purchase_orders set approval_status='revision_requested' where workspace_id='ws-a' and id=v_revision_order;
  v:=public.main_workspace_revise_purchase_order('ws-a',v_revision_order,
    jsonb_build_array(jsonb_build_object('stock_id',v_stock,'quantity_ordered',4,'unit_cost',2.25)),1);
  if v->>'ok'<>'true' or v->>'approval_revision'<>'2' then raise exception 'PO revision failed: %',v; end if;
  v:=public.main_workspace_review_purchase_order('ws-a',v_revision_order,'approved','Revision accepted');
  if v->>'ok'<>'true' then raise exception 'Revised PO approval failed: %',v; end if;

  begin
    update public.purchase_order_items set unit_cost=99
      where workspace_id='ws-a' and purchase_order_id=v_revision_order;
    raise exception 'Approved PO lines were mutable';
  exception when check_violation then null;
  end;
end;
$behavior$;

rollback;
