-- Reject unsupported metrics while accepting subsets of the report catalogue.
CREATE OR REPLACE FUNCTION public.main_workspace_save_custom_report(p_workspace_id text, p_report_name text, p_metrics text[], p_group_by text, p_date_window_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_user uuid:=auth.uid();v_id uuid;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if length(btrim(coalesce(p_report_name,''))) not between 2 and 100 or p_metrics is null or cardinality(p_metrics) not between 1 and 6
  or array_position(p_metrics,null) is not null or not (p_metrics <@ array['invoice_count','invoice_total','expense_total','lead_count','lead_value','low_stock_count']::text[])
  or p_group_by is null or p_date_window_days is null or p_group_by not in ('month','category','stage') or p_date_window_days not in (30,90,180,365) then return jsonb_build_object('ok',false,'reason','invalid_report_config'); end if;
 insert into public.workspace_custom_reports(workspace_id,report_name,metrics,group_by,date_window_days,created_by)
 values(p_workspace_id,btrim(p_report_name),p_metrics,p_group_by,p_date_window_days,v_user) returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(p_workspace_id,v_user,'bi.custom_report_saved','custom_report',v_id::text,jsonb_build_object('metrics',p_metrics,'group_by',p_group_by,'date_window_days',p_date_window_days));
 return jsonb_build_object('ok',true,'report_id',v_id);
end; $function$
;
