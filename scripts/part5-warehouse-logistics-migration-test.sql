\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid primary key);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','manager','storekeeper');
CREATE OR REPLACE FUNCTION public.has_ws_role(p_workspace_id text,p_roles public.app_role[]) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p_workspace_id=current_setting('plivex.test_workspace',true)
    AND nullif(current_setting('plivex.test_role',true),'')::public.app_role=ANY(p_roles)
$$;
CREATE TABLE public.workspace_settings(workspace_id text primary key);
CREATE TABLE public.warehouses(
  id uuid primary key,workspace_id text not null references public.workspace_settings,name text not null,
  is_active boolean not null default true,unique(workspace_id,id)
);
CREATE TABLE public.stock(
  id uuid primary key,workspace_id text not null references public.workspace_settings,warehouse_id uuid not null,
  name text not null,sku text,unit text,quantity numeric(20,6) not null default 0,
  unique(workspace_id,warehouse_id,id),
  foreign key(workspace_id,warehouse_id) references public.warehouses(workspace_id,id)
);
CREATE TABLE public.inventory_stock_reservations(
  id uuid primary key default gen_random_uuid(),workspace_id text not null,stock_id uuid not null,warehouse_id uuid not null,
  source_document_type text not null,source_document_id text not null,quantity numeric(20,6) not null,
  fulfilled_quantity numeric(20,6) not null default 0,status text not null default 'reserved',
  expires_at timestamptz,created_at timestamptz not null default now()
);
CREATE OR REPLACE FUNCTION public.main_workspace_post_inventory_movement(
  p_workspace_id text,p_stock_id uuid,p_movement_type text,p_quantity_delta numeric,
  p_reason text,p_source_document_type text,p_source_document_id text,
  p_effective_at timestamptz,p_idempotency_key uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  UPDATE public.stock SET quantity=quantity+p_quantity_delta WHERE workspace_id=p_workspace_id AND id=p_stock_id;
  RETURN jsonb_build_object('ok',true,'movement_id',p_idempotency_key);
END $$;
CREATE OR REPLACE FUNCTION public.main_workspace_fulfill_stock_reservation(
  p_workspace_id text,p_reservation_id uuid,p_quantity numeric,p_reason text,p_idempotency_key uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_stock uuid;
BEGIN
  SELECT stock_id INTO v_stock FROM public.inventory_stock_reservations WHERE workspace_id=p_workspace_id AND id=p_reservation_id;
  UPDATE public.stock SET quantity=quantity-p_quantity WHERE workspace_id=p_workspace_id AND id=v_stock;
  UPDATE public.inventory_stock_reservations SET fulfilled_quantity=fulfilled_quantity+p_quantity,
    status=CASE WHEN fulfilled_quantity+p_quantity>=quantity THEN 'fulfilled' ELSE 'reserved' END
    WHERE workspace_id=p_workspace_id AND id=p_reservation_id;
  RETURN jsonb_build_object('ok',true,'movement_id',p_idempotency_key);
END $$;

\i supabase/migrations/20261218120000_main_workspace_warehouse_logistics.sql

INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001');
INSERT INTO workspace_settings VALUES ('ws-a'),('ws-b');
INSERT INTO warehouses(id,workspace_id,name) VALUES
 ('20000000-0000-4000-8000-000000000001','ws-a','Main warehouse'),
 ('20000000-0000-4000-8000-000000000002','ws-b','Other warehouse');
INSERT INTO stock(id,workspace_id,warehouse_id,name,sku,unit,quantity) VALUES
 ('10000000-0000-4000-8000-000000000001','ws-a','20000000-0000-4000-8000-000000000001','Widget','W-1','pcs',100),
 ('10000000-0000-4000-8000-000000000002','ws-b','20000000-0000-4000-8000-000000000002','Other widget','W-2','pcs',50);
INSERT INTO inventory_stock_reservations(id,workspace_id,stock_id,warehouse_id,source_document_type,source_document_id,quantity,expires_at)
VALUES
 ('30000000-0000-4000-8000-000000000001','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','sales_order','SO-1',15,null),
 ('30000000-0000-4000-8000-000000000002','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','sales_order','SO-2',80,null),
 ('30000000-0000-4000-8000-000000000003','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','sales_order','SO-EXPIRED',1,now()-interval '1 day');

DO $$ BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.warehouse_bins'::regclass)
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.inventory_bin_balances'::regclass)
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.inventory_bin_movements'::regclass)
  THEN RAISE EXCEPTION 'warehouse logistics RLS missing'; END IF;
  IF has_table_privilege('authenticated','public.warehouse_bins','SELECT')
    OR has_table_privilege('authenticated','public.inventory_bin_balances','SELECT')
    OR has_table_privilege('authenticated','public.inventory_bin_movements','SELECT')
  THEN RAISE EXCEPTION 'service-only tables exposed to authenticated'; END IF;
END $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('plivex.test_workspace','ws-a',false);
SELECT set_config('plivex.test_role','manager',false);
DO $$ DECLARE v jsonb; b1 uuid; b2 uuid; b3 uuid; BEGIN
  v:=main_workspace_create_warehouse_bin('ws-a','20000000-0000-4000-8000-000000000001','A-01','Aisle A / Bin 01','storage');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'bin create failed: %',v; END IF; b1:=(v->>'bin_id')::uuid;
  v:=main_workspace_create_warehouse_bin('ws-a','20000000-0000-4000-8000-000000000001','A-02','Aisle A / Bin 02','dispatch');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'second bin create failed: %',v; END IF; b2:=(v->>'bin_id')::uuid;
  v:=main_workspace_create_warehouse_bin('ws-a','20000000-0000-4000-8000-000000000001','Q-01','Quality quarantine','quarantine');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'quarantine bin create failed: %',v; END IF; b3:=(v->>'bin_id')::uuid;
  PERFORM set_config('plivex.test_role','storekeeper',false);
  v:=main_workspace_putaway_to_bin('ws-a','10000000-0000-4000-8000-000000000001',b1,60,'Received and shelved', '40000000-0000-4000-8000-000000000001');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'putaway failed: %',v; END IF;
  v:=main_workspace_putaway_to_bin('ws-a','10000000-0000-4000-8000-000000000001',b3,5,'Quarantine hold','40000000-0000-4000-8000-000000000008');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'quarantine putaway failed: %',v; END IF;
  v:=main_workspace_move_between_bins('ws-a','10000000-0000-4000-8000-000000000001',b3,b1,1,'Attempt quarantine release','40000000-0000-4000-8000-000000000009');
  IF v->>'reason'<>'manager_approval_required_for_quarantine_release' THEN RAISE EXCEPTION 'quarantine release guard failed: %',v; END IF;
  v:=main_workspace_dispatch_from_bin('ws-a','10000000-0000-4000-8000-000000000001',b3,1,'Attempt quarantine dispatch','sales_order','SO-Q',null,'40000000-0000-4000-8000-000000000010');
  IF v->>'reason'<>'quarantine_bin_cannot_dispatch' THEN RAISE EXCEPTION 'quarantine dispatch guard failed: %',v; END IF;
  v:=main_workspace_putaway_to_bin('ws-a','10000000-0000-4000-8000-000000000001',b1,50,'Over allocation test', '40000000-0000-4000-8000-000000000002');
  IF v->>'reason'<>'insufficient_unallocated_stock' THEN RAISE EXCEPTION 'unallocated stock guard failed: %',v; END IF;
  v:=main_workspace_move_between_bins('ws-a','10000000-0000-4000-8000-000000000001',b1,b2,20,'Move to dispatch staging','40000000-0000-4000-8000-000000000003');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'bin transfer failed: %',v; END IF;
  v:=main_workspace_dispatch_from_bin('ws-a','10000000-0000-4000-8000-000000000001',b2,10,'Fulfil sales order','sales_order','SO-1','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000004');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'reserved dispatch failed: %',v; END IF;
  v:=main_workspace_dispatch_from_bin('ws-a','10000000-0000-4000-8000-000000000001',b1,5,'Unreserved dispatch','sales_order','SO-2',null,'40000000-0000-4000-8000-000000000005');
  IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'unreserved dispatch failed: %',v; END IF;
  v:=main_workspace_dispatch_from_bin('ws-a','10000000-0000-4000-8000-000000000001',b2,1,'Expired reservation test','sales_order','SO-EXPIRED','30000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000006');
  IF v->>'reason'<>'reservation_not_available_for_dispatch' THEN RAISE EXCEPTION 'expired reservation guard failed: %',v; END IF;
  v:=main_workspace_dispatch_from_bin('ws-a','10000000-0000-4000-8000-000000000001',b1,1,'Reserved stock guard','sales_order','SO-3',null,'40000000-0000-4000-8000-000000000007');
  IF v->>'reason'<>'stock_reserved_for_other_documents' THEN RAISE EXCEPTION 'reservation protection failed: %',v; END IF;
  v:=main_workspace_list_warehouse_logistics('ws-a');
  IF v->>'ok'<>'true' OR jsonb_array_length(v->'bins')<>3 OR jsonb_array_length(v->'movements')<>5 THEN
    RAISE EXCEPTION 'logistics list failed: %',v;
  END IF;
  v:=main_workspace_list_warehouse_logistics('ws-b');
  IF v->>'reason'<>'forbidden' THEN RAISE EXCEPTION 'workspace isolation failed: %',v; END IF;
END $$;
RESET ROLE;

DO $$ BEGIN
  BEGIN
    UPDATE public.inventory_bin_movements SET reason='tampered' WHERE workspace_id='ws-a';
    RAISE EXCEPTION 'immutable movement ledger allowed update';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;
END $$;
SELECT 'Part 5 warehouse logistics migration checks passed' AS result;
