-- Stage 2: a balanced statement is not reconciled until every transaction is matched or explicitly excluded.
begin;

create or replace function public.main_workspace_reconcile_bank_import(p_workspace_id text,p_import_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_import public.bank_statement_imports%rowtype;
  v_credits numeric;
  v_debits numeric;
  v_expected numeric;
  v_diff numeric;
  v_unresolved integer;
  v_status text;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  select * into v_import
  from public.bank_statement_imports
  where workspace_id=p_workspace_id and id=p_import_id
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','import_not_found'); end if;

  select coalesce(sum(amount) filter(where direction='credit'),0),
         coalesce(sum(amount) filter(where direction='debit'),0)
  into v_credits,v_debits
  from public.bank_statement_transactions
  where workspace_id=p_workspace_id and import_id=p_import_id and status<>'excluded';

  select count(*)::integer into v_unresolved
  from public.bank_statement_transactions
  where workspace_id=p_workspace_id and import_id=p_import_id
    and status in ('unmatched','suggested');

  v_expected:=v_import.opening_balance+v_credits-v_debits;
  v_diff:=v_import.closing_balance-v_expected;
  v_status:=case when abs(v_diff)<0.01 and v_unresolved=0 then 'reconciled' else 'needs_review' end;

  update public.bank_statement_imports
  set reconciliation_difference=v_diff,status=v_status
  where workspace_id=p_workspace_id and id=p_import_id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'bank.statement_reconciled','bank_statement_import',p_import_id::text,
    jsonb_build_object('difference',v_diff,'expected_closing',v_expected,
      'credits',v_credits,'debits',v_debits,'unresolved_transactions',v_unresolved,'status',v_status));

  return jsonb_build_object('ok',true,'difference',v_diff,'expected_closing',v_expected,
    'credits',v_credits,'debits',v_debits,'unresolved_transactions',v_unresolved,'status',v_status);
end;
$function$;

revoke all on function public.main_workspace_reconcile_bank_import(text,uuid) from public,anon;
grant execute on function public.main_workspace_reconcile_bank_import(text,uuid) to authenticated;

commit;
