\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid primary key);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','manager','storekeeper');
CREATE OR REPLACE FUNCTION public.has_ws_role(p_workspace_id text,p_roles public.app_role[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT p_workspace_id=current_setting('plivex.test_workspace',true) AND nullif(current_setting('plivex.test_role',true),'')::public.app_role=ANY(p_roles) $$;
CREATE TABLE public.workspace_settings(workspace_id text primary key);
CREATE TABLE public.stock(id uuid primary key,workspace_id text not null references public.workspace_settings,name text not null,sku text,unique(workspace_id,id));
CREATE TABLE public.warehouses(id uuid primary key,workspace_id text not null references public.workspace_settings,name text not null,unique(workspace_id,id));
CREATE TABLE public.inventory_batches(id uuid primary key,workspace_id text not null references public.workspace_settings,stock_id uuid not null,warehouse_id uuid not null,batch_number text not null,quantity numeric(20,6) not null,expires_on date,created_at timestamptz default now());
CREATE TABLE public.inventory_batch_controls(id uuid primary key default gen_random_uuid(),workspace_id text not null references public.workspace_settings,stock_id uuid not null,warehouse_id uuid not null,batch_number text not null,manufactured_on date,expires_on date,supplier_reference text,quality_status text not null default 'released' check(quality_status in ('released','quarantined','recalled','quality_rejected')),quality_note text,created_by uuid references auth.users(id) on delete set null,updated_at timestamptz not null default now(),unique(workspace_id,stock_id,warehouse_id,batch_number));
\i supabase/migrations/20261218090000_main_workspace_batch_quality_audit.sql
INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001');
INSERT INTO workspace_settings VALUES ('ws-a'),('ws-b');
INSERT INTO stock VALUES ('10000000-0000-4000-8000-000000000001','ws-a','Test stock','SKU-A'),('10000000-0000-4000-8000-000000000002','ws-b','Other stock','SKU-B');
INSERT INTO warehouses VALUES ('20000000-0000-4000-8000-000000000001','ws-a','Main warehouse'),('20000000-0000-4000-8000-000000000002','ws-b','Other warehouse');
INSERT INTO inventory_batches(id,workspace_id,stock_id,warehouse_id,batch_number,quantity,expires_on) VALUES
('30000000-0000-4000-8000-000000000001','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','BATCH-OK',12,null),
('30000000-0000-4000-8000-000000000002','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','BATCH-EXPIRED',4,current_date-1),
('30000000-0000-4000-8000-000000000003','ws-b','10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','OTHER-BATCH',8,null);
DO $$ BEGIN
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.inventory_batch_control_events'::regclass) THEN RAISE EXCEPTION 'event RLS disabled'; END IF;
 IF has_table_privilege('anon','public.inventory_batch_control_events','SELECT') OR has_table_privilege('authenticated','public.inventory_batch_control_events','SELECT') OR NOT has_table_privilege('service_role','public.inventory_batch_control_events','SELECT') THEN RAISE EXCEPTION 'event grants incorrect'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('plivex.test_workspace','ws-a',false);
SELECT set_config('plivex.test_role','storekeeper',false);
DO $$ DECLARE v jsonb; BEGIN
 v:=main_workspace_list_batch_quality('ws-a'); IF v->>'ok'<>'true' OR jsonb_array_length(v->'batches')<>2 THEN RAISE EXCEPTION 'list/scoping failed: %',v; END IF;
 v:=main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000001','quarantined','inspection hold'); IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'quarantine failed: %',v; END IF;
 v:=main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000001','recalled','recall'); IF v->>'reason'<>'manager_approval_required' THEN RAISE EXCEPTION 'manager approval guard failed: %',v; END IF;
 v:=main_workspace_list_batch_quality('ws-b'); IF v->>'reason'<>'forbidden' THEN RAISE EXCEPTION 'cross-workspace guard failed: %',v; END IF;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('plivex.test_role','manager',false);
DO $$ DECLARE v jsonb; BEGIN
 v:=main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000002','released','expired release test'); IF v->>'reason'<>'expired_batch_cannot_be_released' THEN RAISE EXCEPTION 'expiry guard failed: %',v; END IF;
 v:=main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000001','released','approved release'); IF v->>'ok'<>'true' THEN RAISE EXCEPTION 'manager release failed: %',v; END IF;
END $$;
RESET ROLE;
SELECT 'Part 4 SQL migration checks passed' AS result;
