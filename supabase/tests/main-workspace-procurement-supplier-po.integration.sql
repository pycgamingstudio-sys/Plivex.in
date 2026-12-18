-- Main Workspace procurement supplier identity and PO retry-safety contract.
begin;

do $test$
declare
  v_proc regprocedure;
  v_definition text;
  v_index_count integer;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='purchase_orders' and column_name='supplier_id'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='purchase_orders' and column_name='idempotency_key'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='purchase_orders' and column_name='request_fingerprint'
  ) then
    raise exception 'Purchase order supplier identity and idempotency columns are required';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.purchase_orders'::regclass
      and conname='purchase_orders_workspace_supplier_fk'
      and contype='f'
  ) then
    raise exception 'Purchase orders must reference suppliers within the same workspace';
  end if;

  select count(*) into v_index_count
  from pg_indexes
  where schemaname='public'
    and indexname='purchase_orders_workspace_idempotency_uidx'
    and indexdef ilike '%unique%'
    and indexdef ilike '%workspace_id%'
    and indexdef ilike '%idempotency_key%';
  if v_index_count<>1 then
    raise exception 'Workspace-scoped unique PO idempotency index is missing';
  end if;

  v_proc:=to_regprocedure('public.india_part4_create_purchase_order(text,jsonb,text,date,text,uuid,uuid)');
  if v_proc is null then raise exception 'Hardened Main Workspace PO RPC is missing'; end if;
  if not has_function_privilege('authenticated',v_proc,'EXECUTE')
    or has_function_privilege('anon',v_proc,'EXECUTE') then
    raise exception 'PO RPC must be authenticated-only';
  end if;
  if not (select prosecdef from pg_proc where oid=v_proc) then
    raise exception 'PO RPC must remain SECURITY DEFINER';
  end if;
  if coalesce((select array_to_string(proconfig,',') from pg_proc where oid=v_proc),'') not ilike '%search_path=%' then
    raise exception 'PO RPC must pin search_path';
  end if;

  v_definition:=lower(pg_get_functiondef(v_proc));
  if position('has_ws_role' in v_definition)=0
    or position('status<>''approved''' in v_definition)=0
    or position('pg_advisory_xact_lock' in v_definition)=0
    or position('idempotency_conflict' in v_definition)=0
    or position('purchase_order_items' in v_definition)=0 then
    raise exception 'PO RPC is missing workspace, supplier approval, idempotency or line-item safeguards';
  end if;

  -- The previous five-argument RPC remains available for existing callers.
  if to_regprocedure('public.india_part4_create_purchase_order(text,jsonb,text,date,text)') is null then
    raise exception 'Legacy PO RPC signature was removed; preserve existing integrations';
  end if;
end
$test$;

rollback;
