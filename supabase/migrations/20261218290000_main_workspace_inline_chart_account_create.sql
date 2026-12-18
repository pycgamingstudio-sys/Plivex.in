begin;

create or replace function public.main_workspace_create_chart_account(
 p_workspace_id text,p_code text,p_name text,p_account_type text
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare actor uuid:=auth.uid();account_id uuid;normal_side text;kind text:=lower(btrim(p_account_type));
begin
 if actor is null or not business_access.finance_workspace_access(p_workspace_id) then
  raise exception using errcode='42501',message='chart_account_create_denied';
 end if;
 if p_code is null or upper(btrim(p_code)) !~ '^[A-Z0-9._-]{2,20}$'
  or p_name is null or length(btrim(p_name)) not between 2 and 120
  or kind not in ('asset','liability','equity','revenue','expense') then
  raise exception 'invalid_chart_account';
 end if;
 normal_side:=case when kind in ('asset','expense') then 'debit' else 'credit' end;
 insert into public.accounting_accounts(workspace_id,code,name,account_type,normal_balance,is_active)
 values(p_workspace_id,upper(btrim(p_code)),btrim(p_name),kind,normal_side,true)
 returning id into account_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,actor,'finance.chart_account_created','chart_account',account_id::text,
  jsonb_build_object('code',upper(btrim(p_code)),'name',btrim(p_name),'account_type',kind,'normal_balance',normal_side));
 return jsonb_build_object('ok',true,'account_id',account_id,'account_type',kind);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','chart_account_code_already_exists');
end;
$function$;

revoke all on function public.main_workspace_create_chart_account(text,text,text,text) from public,anon,authenticated;
grant execute on function public.main_workspace_create_chart_account(text,text,text,text) to authenticated;

commit;
