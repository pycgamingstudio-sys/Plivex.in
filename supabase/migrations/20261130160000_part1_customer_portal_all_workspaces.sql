create or replace function public.global_customer_portal_list_all()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid();v_workspaces jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'workspace_id',a.workspace_id,'client_id',a.client_id,
   'workspace_name',coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name),
   'documents',public.global_customer_portal_list(a.workspace_id)
 ) order by coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name)),'[]'::jsonb)
 into v_workspaces
 from (select distinct workspace_id,client_id from global.customer_portal_access
   where user_id=v_user and revoked_at is null) a
 join global.workspaces w on w.id=a.workspace_id
 left join global.business_profiles bp on bp.workspace_id=w.id;
 return jsonb_build_object('ok',true,'workspaces',v_workspaces);
end;
$$;
revoke all on function public.global_customer_portal_list_all() from public,anon;
grant execute on function public.global_customer_portal_list_all() to authenticated;
