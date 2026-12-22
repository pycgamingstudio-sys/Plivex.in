create or replace function public.main_workspace_generate_gst_calendar(p_workspace_id text,p_period_start date)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_user uuid:=auth.uid();v_country text;v_start date;v_end date;v_next date;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then return jsonb_build_object('ok',false,'reason','forbidden');end if;
 select country_code into v_country from public.workspace_settings where workspace_id=p_workspace_id;if upper(coalesce(v_country,''))<>'IN' then return jsonb_build_object('ok',false,'reason','india_workspace_required');end if;
 if p_period_start is null or date_trunc('month',p_period_start)::date<>p_period_start then return jsonb_build_object('ok',false,'reason','period_must_start_on_first_day');end if;
 v_start:=p_period_start;v_end:=(p_period_start+interval '1 month - 1 day')::date;v_next:=(p_period_start+interval '1 month')::date;
 insert into public.workspace_gst_calendar(workspace_id,return_type,period_start,period_end,due_date,notes) values(p_workspace_id,'GSTR-1',v_start,v_end,v_next+10,'Standard monthly due-date estimate; verify current GST notifications.') on conflict(workspace_id,return_type,period_start) do nothing;
 insert into public.workspace_gst_calendar(workspace_id,return_type,period_start,period_end,due_date,notes) values(p_workspace_id,'GSTR-3B',v_start,v_end,v_next+19,'Standard monthly due-date estimate; verify current GST notifications.') on conflict(workspace_id,return_type,period_start) do nothing;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata) values(p_workspace_id,v_user,'gst.calendar_generated','gst_calendar',v_start::text,jsonb_build_object('period_end',v_end));
 return jsonb_build_object('ok',true,'period_start',v_start,'period_end',v_end,'gstr1_due',v_next+10,'gstr3b_due',v_next+19);
end; $function$;

