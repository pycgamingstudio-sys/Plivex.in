-- Stage 2: configurable, single-use approvals for journal posting and bank allocations.
begin;

alter table public.workspace_approval_policies
 drop constraint if exists workspace_approval_policies_action_type_check;
alter table public.workspace_approval_policies
 add constraint workspace_approval_policies_action_type_check
 check(action_type in ('expense.create','expense.update','invoice.issue','invoice.payment.record',
  'journal.post','bank.credit.allocate','bank.debit.allocate'));

alter table public.workspace_approval_requests
 add column if not exists consumed_at timestamptz,
 add column if not exists consumed_by uuid references auth.users(id);
create index if not exists workspace_approval_requests_unconsumed_idx
 on public.workspace_approval_requests(workspace_id,action_type,entity_type,entity_id,created_at desc)
 where status='approved' and consumed_at is null;

create or replace function public.main_workspace_set_approval_policy(
 p_workspace_id text,p_action_type text,p_enabled boolean,p_minimum_amount numeric,
 p_currency_code text,p_approval_levels app_role[],p_escalation_after_hours integer,p_escalation_role app_role
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_id uuid;v_user uuid:=auth.uid();
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_action_type not in ('expense.create','expense.update','invoice.issue','invoice.payment.record',
    'journal.post','bank.credit.allocate','bank.debit.allocate')
  or p_enabled is null or p_minimum_amount is null or p_minimum_amount<0
  or p_currency_code !~ '^[A-Z]{3}$' or cardinality(p_approval_levels) not between 1 and 5
  or p_escalation_after_hours not between 1 and 720
  or p_escalation_role not in ('admin','manager','accountant') then
  return jsonb_build_object('ok',false,'reason','invalid_policy');
 end if;
 insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,
  approval_levels,escalation_after_hours,escalation_role,created_by,updated_by)
 values(p_workspace_id,p_action_type,p_enabled,p_minimum_amount,p_currency_code,p_approval_levels,
  p_escalation_after_hours,p_escalation_role,v_user,v_user)
 on conflict(workspace_id,action_type) do update set enabled=excluded.enabled,
  minimum_amount=excluded.minimum_amount,currency_code=excluded.currency_code,
  approval_levels=excluded.approval_levels,escalation_after_hours=excluded.escalation_after_hours,
  escalation_role=excluded.escalation_role,updated_by=v_user,updated_at=now()
 returning id into v_id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,'approval.policy.updated','approval_policy',v_id::text,
  jsonb_build_object('action_type',p_action_type,'enabled',p_enabled,'levels',p_approval_levels));
 return jsonb_build_object('ok',true,'policy_id',v_id);
end;$function$;

create or replace function public.main_workspace_consume_action_approval(
 p_workspace_id text,p_action_type text,p_entity_type text,p_entity_id text,
 p_amount numeric,p_currency_code text,p_payload jsonb,p_user_id uuid
) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_policy public.workspace_approval_policies%rowtype;v_request public.workspace_approval_requests%rowtype;
begin
 select * into v_policy from public.workspace_approval_policies
  where workspace_id=p_workspace_id and action_type=p_action_type and enabled
   and currency_code=p_currency_code and p_amount>=minimum_amount for share;
 if not found then return true; end if;
 if p_user_id is null then raise exception using errcode='42501',message='approval_required'; end if;
 select * into v_request from public.workspace_approval_requests
  where workspace_id=p_workspace_id and action_type=p_action_type
   and entity_type=p_entity_type and entity_id=p_entity_id
   and status='approved' and consumed_at is null
   and currency_code=p_currency_code and amount=p_amount and requested_by=p_user_id
   and payload @> coalesce(p_payload,'{}'::jsonb)
  order by created_at desc limit 1 for update;
 if not found then raise exception using errcode='42501',message='approval_required'; end if;
 update public.workspace_approval_requests set consumed_at=now(),consumed_by=p_user_id,updated_at=now()
  where id=v_request.id and consumed_at is null;
 if not found then raise exception using errcode='40001',message='approval_already_consumed'; end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,p_user_id,'approval.consumed',p_entity_type,p_entity_id,
  jsonb_build_object('request_id',v_request.id,'action_type',p_action_type,'amount',p_amount,'currency_code',p_currency_code));
 return true;
end;$function$;

create or replace function public.main_workspace_enforce_journal_post_approval()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $function$
declare v_amount numeric;
begin
 if old.status is distinct from 'draft' or new.status is distinct from 'posted' then return new; end if;
 select coalesce(sum(debit),0) into v_amount from public.journal_entry_lines
  where workspace_id=new.workspace_id and entry_id=new.id;
 perform public.main_workspace_consume_action_approval(new.workspace_id,'journal.post','journal_entry',
  new.id::text,v_amount,new.currency_code,jsonb_build_object('entry_date',new.entry_date::text),auth.uid());
 return new;
end;$function$;

create or replace function public.main_workspace_enforce_bank_credit_allocation_approval()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $function$
begin
 perform public.main_workspace_consume_action_approval(new.workspace_id,'bank.credit.allocate','bank_transaction',
  new.transaction_id::text,new.amount_minor::numeric/100,new.currency_code,
  jsonb_build_object('invoice_id',new.invoice_id::text,'amount_minor',new.amount_minor),new.created_by);
 return new;
end;$function$;

create or replace function public.main_workspace_enforce_bank_debit_allocation_approval()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $function$
begin
 perform public.main_workspace_consume_action_approval(new.workspace_id,'bank.debit.allocate','bank_transaction',
  new.transaction_id::text,new.amount_minor::numeric/100,new.currency_code,
  jsonb_build_object('purchase_bill_id',new.purchase_bill_id::text,'amount_minor',new.amount_minor),new.created_by);
 return new;
end;$function$;

drop trigger if exists enforce_journal_post_approval on public.journal_entries;
create trigger enforce_journal_post_approval before update of status on public.journal_entries
 for each row execute function public.main_workspace_enforce_journal_post_approval();
drop trigger if exists enforce_bank_credit_allocation_approval on public.bank_transaction_payment_allocations;
create trigger enforce_bank_credit_allocation_approval before insert on public.bank_transaction_payment_allocations
 for each row execute function public.main_workspace_enforce_bank_credit_allocation_approval();
drop trigger if exists enforce_bank_debit_allocation_approval on public.bank_transaction_purchase_payment_allocations;
create trigger enforce_bank_debit_allocation_approval before insert on public.bank_transaction_purchase_payment_allocations
 for each row execute function public.main_workspace_enforce_bank_debit_allocation_approval();

revoke all on function public.main_workspace_consume_action_approval(text,text,text,text,numeric,text,jsonb,uuid) from public,anon,authenticated;
revoke all on function public.main_workspace_enforce_journal_post_approval() from public,anon,authenticated;
revoke all on function public.main_workspace_enforce_bank_credit_allocation_approval() from public,anon,authenticated;
revoke all on function public.main_workspace_enforce_bank_debit_allocation_approval() from public,anon,authenticated;
grant execute on function public.main_workspace_set_approval_policy(text,text,boolean,numeric,text,app_role[],integer,app_role) to authenticated;
commit;
