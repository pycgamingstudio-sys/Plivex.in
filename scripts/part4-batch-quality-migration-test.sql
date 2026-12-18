-- Part 4 batch-quality migration integration test. Runs only on disposable GitHub Actions PostgreSQL.
\set ON_ERROR_STOP on

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid primary key);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TYPE public.app_role AS ENUM ('admin','manager','storekeeper');
CREATE OR REPLACE FUNCTION public.has_ws_role(p_workspace_id text, p_roles public.app_role[])
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p_workspace_id = current_setting('plivex.test_workspace', true)
     AND nullif(current_setting('plivex.test_role', true), '')::public.app_role = ANY(p_roles)
$$;

CREATE TABLE public.workspace_settings(workspace_id text primary key);
CREATE TABLE public.stock(
  id uuid not null, workspace_id text not null references public.workspace_settings(workspace_id),
  name text not null, sku text, primary key(id), unique(workspace_id,id)
);
CREATE TABLE public.warehouses(
  id uuid not null, workspace_id text not null references public.workspace_settings(workspace_id),
  name text not null, primary key(id), unique(workspace_id,id)
);
CREATE TABLE public.inventory_batches(
  id uuid primary key, workspace_id text not null references public.workspace_settings(workspace_id),
  stock_id uuid not null, warehouse_id uuid not null, batch_number text not null,
  quantity numeric(20,6) not null, expires_on date, created_at timestamptz not null default now()
);
CREATE TABLE public.inventory_batch_controls(
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id),
  stock_id uuid not null, warehouse_id uuid not null, batch_number text not null,
  manufactured_on date, expires_on date, supplier_reference text,
  quality_status text not null default 'released'
    check(quality_status in ('released','quarantined','recalled','quality_rejected')),
  quality_note text, created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique(workspace_id,stock_id,warehouse_id,batch_number)
);

\i supabase/migrations/20261218090000_main_workspace_batch_quality_audit.sql

INSERT INTO auth.users(id) VALUES ('00000000-0000-4000-8000-000000000001');
INSERT INTO public.workspace_settings(workspace_id) VALUES ('ws-a'),('ws-b');
INSERT INTO public.stock(id,workspace_id,name,sku) VALUES
 ('10000000-0000-4000-8000-000000000001','ws-a','Test stock','SKU-A'),
 ('10000000-0000-4000-8000-000000000002','ws-b','Other workspace stock','SKU-B');
INSERT INTO public.warehouses(id,workspace_id,name) VALUES
 ('20000000-0000-4000-8000-000000000001','ws-a','Main warehouse'),
 ('20000000-0000-4000-8000-000000000002','ws-b','Other warehouse');
INSERT INTO public.inventory_batches(id,workspace_id,stock_id,warehouse_id,batch_number,quantity,expires_on) VALUES
 ('30000000-0000-4000-8000-000000000001','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','BATCH-OK',12,null),
 ('30000000-0000-4000-8000-000000000002','ws-a','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','BATCH-EXPIRED',4,current_date-1),
 ('30000000-0000-4000-8000-000000000003','ws-b','10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','OTHER-BATCH',8,null);

DO $permissions$
BEGIN
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.inventory_batch_control_events'::regclass) THEN
   RAISE EXCEPTION 'batch event RLS is not enabled';
 END IF;
 IF has_table_privilege('anon','public.inventory_batch_control_events','SELECT')
    OR has_table_privilege('authenticated','public.inventory_batch_control_events','SELECT')
    OR NOT has_table_privilege('service_role','public.inventory_batch_control_events','SELECT') THEN
   RAISE EXCEPTION 'batch event table grants are not least-privilege';
 END IF;
 IF has_function_privilege('anon','public.main_workspace_list_batch_quality(text)','EXECUTE')
    OR has_function_privilege('anon','public.main_workspace_set_batch_quality(text,uuid,text,text)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.main_workspace_list_batch_quality(text)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.main_workspace_set_batch_quality(text,uuid,text,text)','EXECUTE') THEN
   RAISE EXCEPTION 'batch quality RPC grants are incorrect';
 END IF;
END;
$permissions$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('plivex.test_workspace','ws-a',false);
SELECT set_config('plivex.test_role','storekeeper',false);
DO $storekeeper$
DECLARE v jsonb;
BEGIN
 v:=public.main_workspace_list_batch_quality('ws-a');
 IF v->>'ok'<>'true' OR jsonb_array_length(v->'batches')<>2 THEN
   RAISE EXCEPTION 'workspace batch list is incomplete or not scoped: %',v;
 END IF;
 v:=public.main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000001','quarantined','Incoming inspection hold');
 IF v->>'ok'<>'true' OR v->>'quality_status'<>'quarantined' THEN
   RAISE EXCEPTION 'storekeeper quarantine failed: %',v;
 END IF;
 v:=public.main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000001','recalled','Recall requested');
 IF v->>'reason'<>'manager_approval_required' THEN
   RAISE EXCEPTION 'storekeeper incorrectly changed a privileged quality state: %',v;
 END IF;
 v:=public.main_workspace_list_batch_quality('ws-b');
 IF v->>'reason'<>'forbidden' THEN
   RAISE EXCEPTION 'cross-workspace access was not rejected: %',v;
 END IF;
END;
$storekeeper$;
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('plivex.test_role','manager',false);
DO $manager$
DECLARE v jsonb;
BEGIN
 v:=public.main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000002','released','Release expired batch');
 IF v->>'reason'<>'expired_batch_cannot_be_released' THEN
   RAISE EXCEPTION 'expired batch release was not rejected: %',v;
 END IF;
 v:=public.main_workspace_set_batch_quality('ws-a','30000000-0000-4000-8000-000000000001','released','Inspection passed and approved');
 IF v->>'ok'<>'true' OR v->>'quality_status'<>'released' THEN
   RAISE EXCEPTION 'manager release failed: %',v;
 END IF;
END;
$manager$;
RESET ROLE;

SET ROLE service_role;
DO $immutable$
BEGIN
 BEGIN
   UPDATE public.inventory_batch_control_events SET reason='tampered'
    WHERE workspace_id='ws-a';
   RAISE EXCEPTION 'immutable batch event update unexpectedly succeeded';
 EXCEPTION WHEN SQLSTATE '42501' THEN
   NULL;
 END;
END;
$immutable$;
RESET ROLE;

DO $final$
DECLARE v_events integer;
BEGIN
 SELECT count(*) INTO v_events FROM public.inventory_batch_control_events WHERE workspace_id='ws-a';
 IF v_events<>2 THEN RAISE EXCEPTION 'expected two immutable quality events, found %',v_events; END IF;
 IF EXISTS(SELECT 1 FROM public.inventory_batch_control_events WHERE workspace_id='ws-b') THEN
   RAISE EXCEPTION 'workspace event data leaked across tenants';
 END IF;
END;
$final$;

SELECT 'Part 4 batch-quality migration and behavior tests passed' AS result;
