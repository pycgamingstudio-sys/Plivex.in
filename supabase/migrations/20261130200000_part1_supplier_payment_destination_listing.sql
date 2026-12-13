create or replace function public.global_list_supplier_payment_destination_status(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid();v_role text;v_suppliers jsonb;
begin
 if v_user is null or p_workspace_id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id
  and user_id=v_user and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin','accountant') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'supplier_id',s.id,'supplier_name',s.name,
   'active_destination',case when d.id is null then null else jsonb_build_object(
     'masked_account',d.masked_account,'bank_name',d.bank_name,'country_code',d.country_code,
     'currency_code',d.currency_code,'approved_at',d.approved_at) end,
   'pending_request',case when r.id is null then null else jsonb_build_object(
     'request_id',r.id,'masked_account',r.masked_account,'bank_name',r.bank_name,
     'country_code',r.country_code,'currency_code',r.currency_code,
     'requested_at',r.requested_at,'requested_by',r.requested_by) end
 ) order by s.name),'[]'::jsonb)
 into v_suppliers from global.suppliers s
 left join global.supplier_payment_destinations d on d.workspace_id=s.workspace_id
  and d.supplier_id=s.id and d.status='active'
 left join global.supplier_payment_destination_requests r on r.workspace_id=s.workspace_id
  and r.supplier_id=s.id and r.status='pending'
 where s.workspace_id=p_workspace_id;
 return jsonb_build_object('ok',true,'suppliers',v_suppliers);
end;
$$;
revoke all on function public.global_list_supplier_payment_destination_status(uuid) from public,anon;
grant execute on function public.global_list_supplier_payment_destination_status(uuid) to authenticated;
