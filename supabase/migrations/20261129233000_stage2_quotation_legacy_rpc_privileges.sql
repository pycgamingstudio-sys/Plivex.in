-- The browser-facing quotation path must use the tax-aware server wrapper.
-- The legacy overload accepts a caller-supplied p_user_id and is only safe
-- behind the service-role Edge Function wrapper.
begin;

revoke all on function public.global_manage_quotation(
  uuid,uuid,text,uuid,uuid,text,date,date,text,jsonb,text,uuid
) from public, anon, authenticated;
grant execute on function public.global_manage_quotation(
  uuid,uuid,text,uuid,uuid,text,date,date,text,jsonb,text,uuid
) to service_role;

commit;
