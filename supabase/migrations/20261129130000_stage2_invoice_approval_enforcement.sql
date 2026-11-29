-- Stage 2: enforce configured approval policies at invoice issue and payment ledger boundaries.
begin;

alter table public.workspace_approval_requests
 add column if not exists consumed_at timestamptz,
 add column if not exists consumed_by uuid references auth.users(id);

create index if not exists workspace_approval_requests_unconsumed_idx
 on public.workspace_approval_requests(workspace_id,action_type,entity_type,entity_id,created_at desc)
 where status='approved' and consumed_at is null;

create or replace function public.main_workspace_enforce_global_invoice_approval()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare
 v_workspace text;v_policy public.workspace_approval_policies%rowtype;
 v_request public.workspace_approval_requests%rowtype;v_user uuid:=auth.uid();
 v_amount numeric;v_currency text;v_action text;v_entity_id text;
begin
 if tg_op='INSERT' then
  if new.status<>'issued' then return new; end if;
  v_workspace:=new.workspace_id::text;v_amount:=new.total_minor::numeric/100;
  v_currency:=new.currency_code;v_action:='invoice.issue';v_entity_id:=new.id::text;
 else
  if old.status<>'draft' or new.status<>'issued' then return new; end if;
  v_workspace:=new.workspace_id::text;v_amount:=new.total_minor::numeric/100;
  v_currency:=new.currency_code;v_action:='invoice.issue';v_entity_id:=new.id::text;
 end if;
 select * into v_policy from public.workspace_approval_policies
  where workspace_id=v_workspace and action_type=v_action and enabled=true for share;
 if not found then return new; end if;
 if v_currency=v_policy.currency_code and v_amount<v_policy.minimum_amount then return new; end if;
 if v_user is null then raise exception using errcode='42501',message='approval_required'; end if;
 select * into v_request from public.workspace_approval_requests
  where workspace_id=v_workspace and action_type=v_action and entity_type='invoice'
   and entity_id=v_entity_id and status='approved' and consumed_at is null
   and currency_code=v_currency and round(amount*100)::bigint=new.total_minor
  order by created_at desc limit 1 for update;
 if not found then raise exception using errcode='42501',message='approval_required'; end if;
 update public.workspace_approval_requests set consumed_at=now(),consumed_by=v_user,updated_at=now()
  where id=v_request.id and consumed_at is null;
 if not found then raise exception using errcode='40001',message='approval_already_consumed'; end if;
 return new;
end;$function$;

create or replace function public.main_workspace_enforce_global_invoice_payment_approval()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,global
as $function$
declare
 v_workspace text:=new.workspace_id::text;v_policy public.workspace_approval_policies%rowtype;
 v_invoice global.invoices%rowtype;v_request public.workspace_approval_requests%rowtype;
 v_user uuid:=auth.uid();v_amount numeric;
begin
 select * into v_invoice from global.invoices
  where workspace_id=new.workspace_id and id=new.invoice_id for share;
 if not found then raise exception using errcode='23503',message='invoice_not_found'; end if;
 select * into v_policy from public.workspace_approval_policies
  where workspace_id=v_workspace and action_type='invoice.payment.record' and enabled=true for share;
 if not found then return new; end if;
 v_amount:=new.amount_minor::numeric/100;
 if new.currency_code=v_policy.currency_code and v_amount<v_policy.minimum_amount then return new; end if;
 if v_user is null then raise exception using errcode='42501',message='approval_required'; end if;
 select * into v_request from public.workspace_approval_requests
  where workspace_id=v_workspace and action_type='invoice.payment.record' and entity_type='invoice'
   and entity_id=new.invoice_id::text and status='approved' and consumed_at is null
   and currency_code=new.currency_code and round(amount*100)::bigint=new.amount_minor
  order by created_at desc limit 1 for update;
 if not found then raise exception using errcode='42501',message='approval_required'; end if;
 update public.workspace_approval_requests set consumed_at=now(),consumed_by=v_user,updated_at=now()
  where id=v_request.id and consumed_at is null;
 if not found then raise exception using errcode='40001',message='approval_already_consumed'; end if;
 return new;
end;$function$;

drop trigger if exists enforce_invoice_issue_approval on global.invoices;
create trigger enforce_invoice_issue_approval
 before insert or update of status on global.invoices
 for each row execute function public.main_workspace_enforce_global_invoice_approval();

drop trigger if exists enforce_invoice_payment_approval on global.invoice_payments;
create trigger enforce_invoice_payment_approval
 before insert on global.invoice_payments
 for each row execute function public.main_workspace_enforce_global_invoice_payment_approval();

revoke all on function public.main_workspace_enforce_global_invoice_approval() from public,anon,authenticated;
revoke all on function public.main_workspace_enforce_global_invoice_payment_approval() from public,anon,authenticated;

commit;
