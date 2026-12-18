\set ON_ERROR_STOP on

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create type public.app_role as enum ('admin','manager','storekeeper','accountant');
create or replace function public.has_ws_role(p_workspace_id text,p_roles public.app_role[])
returns boolean language sql stable as $$
  select p_workspace_id=current_setting('plivex.test_workspace',true)
    and nullif(current_setting('plivex.test_role',true),'')::public.app_role=any(p_roles)
$$;

create table public.workspace_settings(workspace_id text primary key);
create table public.stock(
  id uuid primary key,workspace_id text not null references public.workspace_settings(workspace_id),
  name text not null,sku text,quantity numeric(18,4) not null default 0,
  unique(workspace_id,id)
);
create table public.warehouses(
  id uuid primary key,workspace_id text not null references public.workspace_settings(workspace_id),
  name text not null,unique(workspace_id,id)
);
create table public.suppliers(
  id uuid primary key,workspace_id text not null,supplier_name text not null,status text not null,
  unique(workspace_id,id)
);
create table public.purchase_orders(
  id uuid primary key,workspace_id text not null,supplier_name text not null,supplier_id uuid,
  supplier_reference text,status text not null default 'ordered',
  unique(workspace_id,id),
  foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id)
);
create table public.purchase_order_items(
  id uuid primary key,workspace_id text not null,purchase_order_id uuid not null,stock_id uuid not null,
  quantity_ordered numeric(18,4) not null,quantity_received numeric(18,4) not null default 0,
  unit_cost numeric(18,4) not null,unique(workspace_id,id),
  foreign key(workspace_id,purchase_order_id) references public.purchase_orders(workspace_id,id),
  foreign key(workspace_id,stock_id) references public.stock(workspace_id,id)
);
create table public.purchase_receipts(
  id uuid primary key,workspace_id text not null,purchase_order_id uuid not null,warehouse_id uuid not null,
  idempotency_key uuid not null,received_by uuid not null,received_at timestamptz not null default now(),
  unique(workspace_id,id),
  foreign key(workspace_id,purchase_order_id) references public.purchase_orders(workspace_id,id),
  foreign key(workspace_id,warehouse_id) references public.warehouses(workspace_id,id)
);
create table public.purchase_receipt_items(
  id uuid primary key,workspace_id text not null,receipt_id uuid not null,purchase_order_item_id uuid not null,
  stock_id uuid not null,quantity numeric(18,4) not null,batch_number text,expires_on date,
  unique(workspace_id,id),
  foreign key(workspace_id,receipt_id) references public.purchase_receipts(workspace_id,id),
  foreign key(workspace_id,purchase_order_item_id) references public.purchase_order_items(workspace_id,id),
  foreign key(workspace_id,stock_id) references public.stock(workspace_id,id)
);
create table public.workspace_audit_events(
  id bigint generated always as identity primary key,workspace_id text not null,actor_id uuid,
  action text not null,entity_type text not null,entity_id text not null,metadata jsonb not null default '{}'::jsonb
);

create or replace function public.main_workspace_post_inventory_movement(
  p_workspace_id text,p_stock_id uuid,p_movement_type text,p_quantity_delta numeric,
  p_reason text,p_source_document_type text,p_source_document_id text,
  p_effective_at timestamptz,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare v_qty numeric;
begin
  if not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role])
    or p_movement_type<>'supplier_return' or p_quantity_delta>=0 then
    return jsonb_build_object('ok',false,'reason','forbidden_or_invalid_movement');
  end if;
  update public.stock set quantity=quantity+p_quantity_delta
   where workspace_id=p_workspace_id and id=p_stock_id and quantity+p_quantity_delta>=0
   returning quantity into v_qty;
  if not found then return jsonb_build_object('ok',false,'reason','insufficient_stock'); end if;
  return jsonb_build_object('ok',true,'movement_id',p_idempotency_key,'on_hand_quantity',v_qty);
end;
$$;

insert into auth.users(id) values('00000000-0000-4000-8000-000000000001');
insert into public.workspace_settings(workspace_id) values('ws-a'),('ws-b');
insert into public.stock(id,workspace_id,name,sku,quantity) values
 ('10000000-0000-4000-8000-000000000001','ws-a','Widget','W-1',10),
 ('10000000-0000-4000-8000-000000000002','ws-b','Other widget','W-2',7);
insert into public.warehouses(id,workspace_id,name) values
 ('20000000-0000-4000-8000-000000000001','ws-a','Main'),
 ('20000000-0000-4000-8000-000000000002','ws-b','Other');
insert into public.suppliers(id,workspace_id,supplier_name,status) values
 ('90000000-0000-4000-8000-000000000001','ws-a','Approved Supplier','approved'),
 ('90000000-0000-4000-8000-000000000002','ws-b','Other Supplier','approved');
insert into public.purchase_orders(id,workspace_id,supplier_name,supplier_id,supplier_reference) values
 ('30000000-0000-4000-8000-000000000001','ws-a','Approved Supplier','90000000-0000-4000-8000-000000000001','PO-1'),
 ('30000000-0000-4000-8000-000000000002','ws-b','Other Supplier','90000000-0000-4000-8000-000000000002','PO-2');
insert into public.purchase_order_items(id,workspace_id,purchase_order_id,stock_id,quantity_ordered,quantity_received,unit_cost) values
 ('40000000-0000-4000-8000-000000000001','ws-a','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',10,10,5),
 ('40000000-0000-4000-8000-000000000002','ws-b','30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',7,7,8);
insert into public.purchase_receipts(id,workspace_id,purchase_order_id,warehouse_id,idempotency_key,received_by) values
 ('50000000-0000-4000-8000-000000000001','ws-a','30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
 ('50000000-0000-4000-8000-000000000002','ws-b','30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','60000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001');
insert into public.purchase_receipt_items(id,workspace_id,receipt_id,purchase_order_item_id,stock_id,quantity) values
 ('70000000-0000-4000-8000-000000000001','ws-a','50000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',10),
 ('70000000-0000-4000-8000-000000000002','ws-b','50000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',7);

\i supabase/migrations/20261218160000_main_workspace_supplier_purchase_returns.sql

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('plivex.test_workspace','ws-a',false);
select set_config('plivex.test_role','manager',false);

select set_config('plivex.test_role','storekeeper',false);
do $role_guard$
declare v jsonb;
begin
  v:=public.main_workspace_create_purchase_return(
    'ws-a','50000000-0000-4000-8000-000000000001','RET-DENIED',
    '[{"receipt_item_id":"70000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
    'Unauthorized return','80000000-0000-4000-8000-000000000009',null,null
  );
  if v->>'reason'<>'forbidden' then raise exception 'storekeeper created a supplier return: %',v; end if;
end;
$role_guard$;
select set_config('plivex.test_role','manager',false);

do $success$
declare v jsonb;v_qty numeric;v_returned numeric;
begin
  v:=public.main_workspace_create_purchase_return(
    'ws-a','50000000-0000-4000-8000-000000000001','RET-001',
    '[{"receipt_item_id":"70000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb,
    'Damaged goods','80000000-0000-4000-8000-000000000001','SUP-CR-001',10
  );
  if v->>'ok'<>'true' or v->>'line_count'<>'1' then raise exception 'supplier return failed: %',v; end if;
  select quantity into v_qty from public.stock where workspace_id='ws-a' and id='10000000-0000-4000-8000-000000000001';
  select returned_quantity into v_returned from public.purchase_receipt_items where workspace_id='ws-a' and id='70000000-0000-4000-8000-000000000001';
  if v_qty<>8 or v_returned<>2 then raise exception 'stock/receipt return quantity mismatch: %, %',v_qty,v_returned; end if;

  v:=public.main_workspace_create_purchase_return(
    'ws-a','50000000-0000-4000-8000-000000000001','RET-001',
    '[{"receipt_item_id":"70000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb,
    'Damaged goods','80000000-0000-4000-8000-000000000001','SUP-CR-001',10
  );
  if v->>'ok'<>'true' or v->>'duplicate'<>'true' then raise exception 'idempotent retry failed: %',v; end if;

  v:=public.main_workspace_create_purchase_return(
    'ws-a','50000000-0000-4000-8000-000000000001','RET-002',
    '[{"receipt_item_id":"70000000-0000-4000-8000-000000000001","quantity":9}]'::jsonb,
    'Over return','80000000-0000-4000-8000-000000000002',null,null
  );
  if v->>'reason'<>'return_exceeds_received_quantity' then raise exception 'over-return was not rejected: %',v; end if;

  v:=public.main_workspace_list_purchase_returns('ws-a');
  if v->>'ok'<>'true' or jsonb_array_length(v->'returns')<>1 then raise exception 'return register incorrect: %',v; end if;
  if jsonb_array_length(v->'receipts')<>1 then raise exception 'eligible receipt source missing: %',v; end if;
end;
$success$;

select set_config('plivex.test_workspace','ws-b',false);
do $isolation$
declare v jsonb;
begin
  v:=public.main_workspace_list_purchase_returns('ws-a');
  if v->>'reason'<>'forbidden' then raise exception 'cross-workspace read was not rejected: %',v; end if;
  v:=public.main_workspace_create_purchase_return(
    'ws-b','50000000-0000-4000-8000-000000000001','RET-LEAK',
    '[{"receipt_item_id":"70000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
    'Cross tenant','80000000-0000-4000-8000-000000000003',null,null
  );
  if v->>'reason'<>'receipt_not_found' then raise exception 'cross-workspace receipt access not rejected: %',v; end if;
end;
$isolation$;
reset role;

select 'Part 8 Main Workspace supplier purchase return tests passed' as result;
