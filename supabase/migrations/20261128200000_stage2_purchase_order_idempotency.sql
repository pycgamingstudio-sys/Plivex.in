-- Stage 2 inventory: make purchase-order creation retry-safe and payload-bound.
begin;

alter table global.purchase_orders
  add column if not exists idempotency_key uuid,
  add column if not exists request_fingerprint text;

create unique index if not exists global_purchase_orders_workspace_idempotency_uidx
  on global.purchase_orders(workspace_id, idempotency_key)
  where idempotency_key is not null;

create or replace function public.global_part4_create_purchase_order(
  p_user_id uuid,
  p_workspace_id uuid,
  p_values jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, global
as $function$
declare
  v_role text;
  v_currency text;
  v_key uuid;
  v_fingerprint text;
  v_existing global.purchase_orders%rowtype;
  v_order global.purchase_orders%rowtype;
  v_item jsonb;
  v_product_id uuid;
  v_quantity numeric(18,4);
  v_unit_cost bigint;
  v_subtotal numeric(20,0) := 0;
  v_order_date date;
  v_expected_date date;
  v_supplier_name text;
begin
  if p_user_id is null or p_workspace_id is null
    or jsonb_typeof(p_values) is distinct from 'object'
    or jsonb_typeof(p_values->'items') is distinct from 'array' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_purchase_order');
  end if;
  if jsonb_array_length(p_values->'items') not between 1 and 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_purchase_order');
  end if;

  begin
    v_key := (p_values->>'idempotency_key')::uuid;
    v_order_date := coalesce(nullif(p_values->>'order_date','')::date, current_date);
    v_expected_date := nullif(p_values->>'expected_date','')::date;
  exception when others then
    return jsonb_build_object('ok', false, 'reason', 'invalid_purchase_order');
  end;

  v_supplier_name := btrim(coalesce(p_values->>'supplier_name',''));
  if v_key is null or length(v_supplier_name) not between 1 and 200
    or (v_expected_date is not null and v_expected_date < v_order_date) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_purchase_order');
  end if;

  select role into v_role
  from global.workspace_members
  where workspace_id = p_workspace_id
    and user_id = p_user_id
    and status = 'active'
  limit 1;
  if v_role is null then return jsonb_build_object('ok', false, 'reason', 'access_denied'); end if;
  if v_role not in ('owner','admin','manager') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  select currency_code into v_currency from global.workspaces where id = p_workspace_id;
  if v_currency is null then return jsonb_build_object('ok', false, 'reason', 'workspace_not_found'); end if;
  if coalesce(p_values->>'currency_code', v_currency) <> v_currency then
    return jsonb_build_object('ok', false, 'reason', 'invalid_currency');
  end if;

  v_fingerprint := md5((p_values - 'idempotency_key')::text);
  perform pg_advisory_xact_lock(hashtextextended(
    p_workspace_id::text || ':' || v_key::text, 0
  ));

  select * into v_existing
  from global.purchase_orders
  where workspace_id = p_workspace_id and idempotency_key = v_key;
  if found then
    if v_existing.created_by is distinct from p_user_id
      or v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'purchase_order_id', v_existing.id,
      'subtotal_minor', v_existing.subtotal_minor
    );
  end if;

  insert into global.purchase_orders(
    workspace_id, supplier_name, supplier_reference, status, currency_code,
    order_date, expected_date, notes, created_by, idempotency_key, request_fingerprint
  ) values (
    p_workspace_id, v_supplier_name,
    nullif(btrim(coalesce(p_values->>'supplier_reference','')), ''),
    'ordered', v_currency, v_order_date, v_expected_date,
    nullif(btrim(coalesce(p_values->>'notes','')), ''),
    p_user_id, v_key, v_fingerprint
  ) returning * into v_order;

  for v_item in select value from jsonb_array_elements(p_values->'items') loop
    begin
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity := (v_item->>'quantity_ordered')::numeric;
      v_unit_cost := (v_item->>'unit_cost_minor')::bigint;
    exception when others then
      raise exception 'invalid_purchase_item';
    end;
    if v_product_id is null or v_quantity is null or v_quantity <= 0
      or v_quantity <> round(v_quantity, 4)
      or v_unit_cost is null or v_unit_cost < 0
      or not exists (
        select 1 from global.products
        where workspace_id = p_workspace_id and id = v_product_id
      ) then
      raise exception 'invalid_purchase_item';
    end if;

    v_subtotal := v_subtotal + round(v_quantity * v_unit_cost);
    if v_subtotal > 9223372036854775807 then raise exception 'invalid_purchase_item'; end if;
    insert into global.purchase_order_items(
      workspace_id, purchase_order_id, product_id, quantity_ordered, unit_cost_minor
    ) values (
      p_workspace_id, v_order.id, v_product_id, v_quantity, v_unit_cost
    );
  end loop;

  update global.purchase_orders
  set subtotal_minor = v_subtotal
  where workspace_id = p_workspace_id and id = v_order.id;

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'purchase_order_id', v_order.id,
    'subtotal_minor', v_subtotal
  );
exception when others then
  if sqlerrm = 'invalid_purchase_item' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_purchase_item');
  end if;
  raise;
end;
$function$;

revoke all on function public.global_part4_create_purchase_order(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.global_part4_create_purchase_order(uuid, uuid, jsonb)
  to service_role;

commit;
