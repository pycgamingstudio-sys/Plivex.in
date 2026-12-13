-- Stage 2: authorized, idempotent reconciliation-only adjustments with an immutable audit trail.
begin;

create table if not exists public.bank_reconciliation_adjustments (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  import_id uuid not null references public.bank_statement_imports(id) on delete restrict,
  adjustment_minor bigint not null check(adjustment_minor<>0 and adjustment_minor between -1000000000000 and 1000000000000),
  currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
  reason text not null check(char_length(btrim(reason)) between 5 and 500),
  status text not null default 'approved' check(status='approved'),
  idempotency_key uuid not null,
  request_fingerprint text not null check(request_fingerprint ~ '^[a-f0-9]{32}$'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(workspace_id,id),
  unique(workspace_id,idempotency_key)
);

create index if not exists bank_reconciliation_adjustments_import_idx
  on public.bank_reconciliation_adjustments(workspace_id,import_id,created_at desc);

alter table public.bank_reconciliation_adjustments enable row level security;
drop policy if exists bank_reconciliation_adjustments_select on public.bank_reconciliation_adjustments;
create policy bank_reconciliation_adjustments_select on public.bank_reconciliation_adjustments
  for select to authenticated
  using(public.has_ws_role(workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]));
revoke all on public.bank_reconciliation_adjustments from public,anon,authenticated;
grant select on public.bank_reconciliation_adjustments to authenticated;

create or replace function public.main_workspace_record_bank_reconciliation_adjustment(
  p_workspace_id text,p_import_id uuid,p_adjustment_minor bigint,p_reason text,p_idempotency_key uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_import public.bank_statement_imports%rowtype;
  v_fingerprint text;
  v_existing public.bank_reconciliation_adjustments%rowtype;
  v_id uuid;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_import_id is null or p_adjustment_minor is null or p_adjustment_minor=0
    or p_adjustment_minor < -1000000000000 or p_adjustment_minor > 1000000000000
    or p_idempotency_key is null or p_reason is null
    or char_length(btrim(p_reason)) not between 5 and 500 then
    return jsonb_build_object('ok',false,'reason','invalid_adjustment');
  end if;

  v_fingerprint:=md5(p_workspace_id||':'||p_import_id::text||':'||p_adjustment_minor::text||':'||btrim(p_reason));
  select * into v_existing
  from public.bank_reconciliation_adjustments
  where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key
  for update;
  if found then
    if v_existing.request_fingerprint<>v_fingerprint then
      return jsonb_build_object('ok',false,'reason','idempotency_conflict');
    end if;
    return jsonb_build_object('ok',true,'adjustment_id',v_existing.id,
      'adjustment_minor',v_existing.adjustment_minor,'currency_code',v_existing.currency_code,'duplicate',true);
  end if;

  select * into v_import
  from public.bank_statement_imports
  where workspace_id=p_workspace_id and id=p_import_id
  for update;
  if not found then return jsonb_build_object('ok',false,'reason','import_not_found'); end if;

  if exists(
    select 1 from public.workspace_accounting_periods p
    where p.workspace_id=p_workspace_id and p.status='closed'
      and v_import.statement_end between p.period_start and p.period_end
  ) then
    return jsonb_build_object('ok',false,'reason','accounting_period_closed');
  end if;

  insert into public.bank_reconciliation_adjustments(
    workspace_id,import_id,adjustment_minor,currency_code,reason,idempotency_key,request_fingerprint,created_by
  ) values(
    p_workspace_id,p_import_id,p_adjustment_minor,v_import.currency_code,btrim(p_reason),
    p_idempotency_key,v_fingerprint,v_user
  ) returning id into v_id;

  update public.bank_statement_imports
  set status='needs_review'
  where workspace_id=p_workspace_id and id=p_import_id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'bank.reconciliation_adjustment_recorded','bank_statement_import',p_import_id::text,
    jsonb_build_object('adjustment_id',v_id,'adjustment_minor',p_adjustment_minor,
      'currency_code',v_import.currency_code,'reason',btrim(p_reason),'ledger_posted',false));

  return jsonb_build_object('ok',true,'adjustment_id',v_id,'adjustment_minor',p_adjustment_minor,
    'currency_code',v_import.currency_code,'ledger_posted',false);
end;
$function$;

create or replace function public.main_workspace_reconcile_bank_import(p_workspace_id text,p_import_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_import public.bank_statement_imports%rowtype;
  v_credits numeric;
  v_debits numeric;
  v_adjustment_minor bigint;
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

  select coalesce(sum(adjustment_minor),0)::bigint into v_adjustment_minor
  from public.bank_reconciliation_adjustments
  where workspace_id=p_workspace_id and import_id=p_import_id and status='approved';

  select count(*)::integer into v_unresolved
  from public.bank_statement_transactions
  where workspace_id=p_workspace_id and import_id=p_import_id
    and status in ('unmatched','suggested');

  v_expected:=v_import.opening_balance+v_credits-v_debits+(v_adjustment_minor::numeric/100);
  v_diff:=v_import.closing_balance-v_expected;
  v_status:=case when abs(v_diff)<0.01 and v_unresolved=0 then 'reconciled' else 'needs_review' end;

  update public.bank_statement_imports
  set reconciliation_difference=v_diff,status=v_status
  where workspace_id=p_workspace_id and id=p_import_id;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_workspace_id,v_user,'bank.statement_reconciled','bank_statement_import',p_import_id::text,
    jsonb_build_object('difference',v_diff,'expected_closing',v_expected,
      'credits',v_credits,'debits',v_debits,'adjustment_minor',v_adjustment_minor,
      'unresolved_transactions',v_unresolved,'status',v_status));

  return jsonb_build_object('ok',true,'difference',v_diff,'expected_closing',v_expected,
    'credits',v_credits,'debits',v_debits,'adjustment_minor',v_adjustment_minor,
    'unresolved_transactions',v_unresolved,'status',v_status);
end;
$function$;

revoke all on function public.main_workspace_record_bank_reconciliation_adjustment(text,uuid,bigint,text,uuid) from public,anon;
revoke all on function public.main_workspace_reconcile_bank_import(text,uuid) from public,anon;
grant execute on function public.main_workspace_record_bank_reconciliation_adjustment(text,uuid,bigint,text,uuid) to authenticated;
grant execute on function public.main_workspace_reconcile_bank_import(text,uuid) to authenticated;

commit;
