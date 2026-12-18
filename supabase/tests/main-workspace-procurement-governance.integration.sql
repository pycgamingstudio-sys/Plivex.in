-- Part 8 procurement governance schema and authorization contract.
begin;
do $test$
declare v_proc regprocedure; v_def text; v_count integer;
begin
  foreach v_proc in array array[
    to_regprocedure('public.main_workspace_review_purchase_order(text,uuid,text,text)'),
    to_regprocedure('public.main_workspace_revise_purchase_order(text,uuid,jsonb,integer)'),
    to_regprocedure('public.main_workspace_create_supplier_quote(text,uuid,text,text,date,integer,text,text,jsonb)'),
    to_regprocedure('public.main_workspace_list_procurement_comparison(text)'),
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
  if position('received_value' in v_def)=0 or position('currency_mismatch' in v_def)=0
    or position('variance' in v_def)=0 or position('has_ws_role' in v_def)=0 then
    raise exception 'Three-way bill matching must compare PO, received stock and bill with workspace authorization';
  end if;
end
$test$;
rollback;
