-- Nova Main Workspace purchase-order drafts with strict workspace validation and exactly-once confirmation.
begin;

create or replace function public.assistant_create_global_purchase_order_idempotent(
  p_workspace_id uuid,
  p_idempotency_key text,
  p_request_hash text,
  p_supplier_id uuid,
  p_currency_code text,
  p_expected_date date,
  p_supplier_reference text,
  p_notes text,
  p_items jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, global, public
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_workspace_currency text;
  v_supplier_name text;
  v_existing public.assistant_action_batches%rowtype;
  v_order_id uuid;
  v_subtotal_minor bigint;
  v_item_count integer;
  v_result jsonb;
begin
  if v_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_workspace_id is null
    or p_idempotency_key is null
    or p_idempotency_key !~ '^[0-9a-fA-F-]{36}$'
    or p_request_hash is null
    or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_supplier_id is null
    or p_currency_code is null
    or p_currency_code !~ '^[A-Z]{3}$'
    or (p_supplier_reference is not null and length(p_supplier_reference)>160)
    or (p_notes is not null and length(p_notes)>4000)
    or p_items is null or jsonb_typeof(p_items)<>'array'
    or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>100 then
    raise exception 'INVALID_PURCHASE_ORDER_REQUEST';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':global-purchase-order:' || p_idempotency_key,0));

  select wm.role into v_role
  from global.workspace_members wm
  where wm.workspace_id=p_workspace_id and wm.user_id=v_user_id and wm.status='active'
  limit 1;
  if v_role is null then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
  if v_role not in ('owner','admin','manager') then raise exception 'PERMISSION_DENIED:create_global_purchase_order'; end if;

  select w.currency_code into v_workspace_currency from global.workspaces w where w.id=p_workspace_id;
  if v_workspace_currency is null then raise exception 'WORKSPACE_NOT_FOUND'; end if;
  if p_currency_code<>v_workspace_currency then raise exception 'WORKSPACE_CURRENCY_MISMATCH'; end if;
  if p_expected_date is not null and p_expected_date<current_date then raise exception 'INVALID_EXPECTED_DATE'; end if;

  select s.name into v_supplier_name from global.suppliers s
  where s.workspace_id=p_workspace_id and s.id=p_supplier_id;
  if v_supplier_name is null then raise exception 'SUPPLIER_NOT_FOUND'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_cost_minor bigint)
    where x.product_id is null or x.quantity is null or x.quantity<=0
      or x.quantity>1000000 or x.quantity<>round(x.quantity,4)
      or x.unit_cost_minor is null or x.unit_cost_minor<0 or x.unit_cost_minor>9000000000000
  ) then raise exception 'INVALID_PURCHASE_ORDER_ITEMS'; end if;

  select count(*),count(distinct x.product_id)
  into v_item_count,v_subtotal_minor
  from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_cost_minor bigint);
  if v_item_count<>jsonb_array_length(p_items) or v_item_count<>v_subtotal_minor then
    raise exception 'DUPLICATE_PURCHASE_ORDER_PRODUCTS';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_cost_minor bigint)
    where not exists (
      select 1 from global.products p
      where p.workspace_id=p_workspace_id and p.id=x.product_id
        and p.is_active and p.currency_code=p_currency_code
    )
  ) then raise exception 'PRODUCT_NOT_FOUND_OR_CURRENCY_MISMATCH'; end if;

  select coalesce(sum(round(x.quantity*x.unit_cost_minor)),0)::bigint
  into v_subtotal_minor
  from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_cost_minor bigint);
  if v_subtotal_minor<0 or v_subtotal_minor>9000000000000000 then raise exception 'PURCHASE_ORDER_TOTAL_OUT_OF_RANGE'; end if;

  insert into public.assistant_action_batches(workspace_id,user_id,idempotency_key,request_hash)
  values (p_workspace_id::text,v_user_id,p_idempotency_key,p_request_hash)
  on conflict (workspace_id,idempotency_key) do nothing;

  select * into v_existing from public.assistant_action_batches
  where workspace_id=p_workspace_id::text and idempotency_key=p_idempotency_key
  for update;
  if v_existing.user_id<>v_user_id then raise exception 'IDEMPOTENCY_OWNER_MISMATCH'; end if;
  if v_existing.request_hash<>p_request_hash then raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH'; end if;
  if v_existing.status in ('completed','failed') then
    return coalesce(v_existing.result,'{}'::jsonb)||jsonb_build_object('duplicate',true);
  end if;
  if v_existing.status<>'pending' then raise exception 'INVALID_IDEMPOTENCY_STATE'; end if;

  insert into global.purchase_orders(
    workspace_id,supplier_name,supplier_reference,status,currency_code,order_date,
    expected_date,subtotal_minor,notes,created_by
  ) values (
    p_workspace_id,v_supplier_name,nullif(trim(p_supplier_reference),''),'draft',
    p_currency_code,current_date,p_expected_date,v_subtotal_minor,nullif(trim(p_notes),''),v_user_id
  ) returning id into v_order_id;

  insert into global.purchase_order_items(
    workspace_id,purchase_order_id,product_id,quantity_ordered,quantity_received,unit_cost_minor
  )
  select p_workspace_id,v_order_id,x.product_id,x.quantity,0,x.unit_cost_minor
  from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_cost_minor bigint);

  insert into global.audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values (p_workspace_id,v_user_id,'assistant.create_purchase_order','purchase_order',v_order_id::text,
    jsonb_build_object('source','assistant-confirm','supplier_id',p_supplier_id,
      'currency_code',p_currency_code,'item_count',v_item_count,'idempotency_key',p_idempotency_key));

  v_result := jsonb_build_object(
    'ok',true,'purchase_order_id',v_order_id,'supplier_id',p_supplier_id,
    'record',jsonb_build_object('id',v_order_id,'supplier_name',v_supplier_name,'status','draft',
      'currency_code',p_currency_code,'order_date',current_date,'expected_date',p_expected_date,
      'subtotal_minor',v_subtotal_minor,'item_count',v_item_count),
    'duplicate',false
  );
  update public.assistant_action_batches
  set status='completed',
      result=v_result||jsonb_build_object('created',jsonb_build_array(
        jsonb_build_object('type','create_global_purchase_order','id',v_order_id))),
      completed_at=now()
  where id=v_existing.id;
  return v_result;
end;
$function$;

revoke all on function public.assistant_create_global_purchase_order_idempotent(uuid,text,text,uuid,text,date,text,text,jsonb) from public,anon;
grant execute on function public.assistant_create_global_purchase_order_idempotent(uuid,text,text,uuid,text,date,text,text,jsonb) to authenticated;

comment on function public.assistant_create_global_purchase_order_idempotent(uuid,text,text,uuid,text,date,text,text,jsonb) is
  'Nova Global PO draft only. Revalidates active membership, role, supplier, product IDs, workspace currency, line items and idempotency. Does not send supplier orders or change stock.';

commit;
