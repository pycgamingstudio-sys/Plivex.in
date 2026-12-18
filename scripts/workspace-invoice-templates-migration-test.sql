-- Ephemeral PostgreSQL integration test for workspace-shared Sell invoice templates.
-- Executed only against the disposable postgres service in GitHub Actions.

ALTER TABLE public.workspace_settings ADD COLUMN IF NOT EXISTS workspace_id text;
CREATE UNIQUE INDEX IF NOT EXISTS workspace_settings_workspace_id_sell_test_idx
  ON public.workspace_settings(workspace_id);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY,
  workspace_id text
);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS workspace_id text;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE OR REPLACE FUNCTION public.main_workspace_user_has_permission(
  p_workspace_id text, p_user_id uuid, p_permission text
)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT p_permission IN ('invoice.read','invoice.write') AND EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user_id AND workspace_id=p_workspace_id)
$$;

INSERT INTO auth.users(id) VALUES
  ('00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-000000000012')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.workspace_settings(id,workspace_id) VALUES
  ('10000000-0000-4000-8000-000000000011','sell-workspace-a'),
  ('10000000-0000-4000-8000-000000000012','sell-workspace-b')
ON CONFLICT (id) DO UPDATE SET workspace_id=EXCLUDED.workspace_id;

INSERT INTO public.profiles(id,workspace_id) VALUES
  ('00000000-0000-4000-8000-000000000011','sell-workspace-a'),
  ('00000000-0000-4000-8000-000000000012','sell-workspace-b')
ON CONFLICT (id) DO UPDATE SET workspace_id=EXCLUDED.workspace_id;

\i supabase/migrations/20261217200001_workspace_invoice_templates.sql

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000011';
INSERT INTO public.workspace_invoice_templates(workspace_id,name,tax_rate,display_currency,notes,terms)
VALUES ('sell-workspace-a','Consulting default',18,'INR','Payment due in 15 days','Standard service terms');
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000012';
INSERT INTO public.workspace_invoice_templates(workspace_id,name,tax_rate,display_currency,notes,terms)
VALUES ('sell-workspace-b','Wholesale default',0,'USD','','Net 30');
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000011';
DO $workspace_template_isolation$
DECLARE
  v_count integer;
  v_creator uuid;
  v_updated integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.workspace_invoice_templates;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'workspace A should see exactly its own template, found %',v_count;
  END IF;
  SELECT created_by INTO v_creator FROM public.workspace_invoice_templates WHERE name='Consulting default';
  IF v_creator <> auth.uid() THEN
    RAISE EXCEPTION 'template creator must be stamped from the authenticated user';
  END IF;
  UPDATE public.workspace_invoice_templates SET name='cross-workspace edit'
  WHERE workspace_id='sell-workspace-b';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 0 THEN
    RAISE EXCEPTION 'workspace A modified a template owned by workspace B';
  END IF;
  BEGIN
    UPDATE public.workspace_invoice_templates
    SET created_by='00000000-0000-4000-8000-000000000012'
    WHERE name='Consulting default';
    RAISE EXCEPTION 'template creator identity unexpectedly changed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
  BEGIN
    UPDATE public.workspace_invoice_templates
    SET workspace_id='sell-workspace-b'
    WHERE name='Consulting default';
    RAISE EXCEPTION 'template workspace identity unexpectedly changed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
  BEGIN
    INSERT INTO public.workspace_invoice_templates(workspace_id,name,tax_rate,display_currency)
    VALUES ('sell-workspace-a','Invalid tax rate',101,'INR');
    RAISE EXCEPTION 'out-of-range template tax rate unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$workspace_template_isolation$;
RESET ROLE;

SELECT 'workspace invoice template RLS and persistence integration tests passed' AS result;
