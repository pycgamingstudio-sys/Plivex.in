begin;

alter table public.workspace_expense_claims
  add column if not exists category text not null default 'other',
  add column if not exists reimbursed_by uuid references auth.users(id) on delete set null,
  add column if not exists reimbursed_at timestamptz,
  add column if not exists reimbursement_reference text;

alter table public.workspace_expense_claims
  drop constraint if exists workspace_expense_claims_status_check;
alter table public.workspace_expense_claims
  add constraint workspace_expense_claims_status_check
  check(status in ('submitted','approved','rejected','reimbursed'));

alter table public.workspace_expense_claims
  drop constraint if exists workspace_expense_claims_category_check;
alter table public.workspace_expense_claims
  add constraint workspace_expense_claims_category_check
  check(length(btrim(category)) between 2 and 80);
alter table public.workspace_expense_claims
  drop constraint if exists workspace_expense_claims_reimbursement_reference_check;
alter table public.workspace_expense_claims
  add constraint workspace_expense_claims_reimbursement_reference_check
  check(reimbursement_reference is null or length(reimbursement_reference)<=160);

create or replace function public.main_workspace_expense_claim(
  w text,action text,p_claim uuid,values_in jsonb
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  actor uuid:=auth.uid();
  c public.workspace_expense_claims%rowtype;
  base_currency text;
  currency text;
  country text;
  next_status text;
  note text;
  category_value text;
  amount_value numeric;
  expense_day date;
  reimbursement_ref text;
begin
  if actor is null or not exists(
    select 1 from public.workspace_members
    where workspace_id=w and user_id=actor and status='active'
  ) then
    raise exception using errcode='42501',message='claim_access_denied';
  end if;
  if p_claim is null or jsonb_typeof(values_in) is distinct from 'object' then
    raise exception 'invalid_claim';
  end if;
  select currency_code,country_code into strict base_currency,country
  from public.workspace_settings where workspace_id=w and business_os_financial_intelligence_enabled;
  perform pg_advisory_xact_lock(hashtextextended(w||':claim:'||p_claim,0));
  select * into c from public.workspace_expense_claims
  where id=p_claim and workspace_id=w and deleted_at is null for update;

  if action='submit' then
    expense_day:=(values_in->>'date')::date;
    amount_value:=(values_in->>'amount')::numeric;
    currency:=upper(coalesce(nullif(btrim(values_in->>'currency'),''),base_currency));
    category_value:=coalesce(nullif(btrim(values_in->>'category'),''),'other');
    if expense_day is null or expense_day>current_date then raise exception 'invalid_or_future_expense_date';end if;
    if amount_value is null or amount_value<=0 or amount_value>1000000000000 then raise exception 'invalid_claim_amount';end if;
    if currency !~ '^[A-Z]{3}$' or currency not in ('INR','USD','GBP','AED','CAD','AUD','SGD','EUR') then raise exception 'unsupported_claim_currency';end if;
    if length(btrim(values_in->>'description')) not between 3 and 500 or length(category_value) not between 2 and 80 then raise exception 'invalid_claim_details';end if;
    if c.id is not null then
      if (c.created_by,c.description,c.expense_date,c.amount,c.currency_code,c.category)
        is distinct from (actor,btrim(values_in->>'description'),expense_day,amount_value,currency,category_value)
      then raise exception 'claim_retry_changed';end if;
      return jsonb_build_object('ok',true,'status',c.status);
    end if;
    insert into public.workspace_expense_claims(
      id,workspace_id,country_code,currency_code,description,category,expense_date,amount,created_by
    ) values(
      p_claim,w,country,currency,btrim(values_in->>'description'),category_value,expense_day,amount_value,actor
    );
    next_status:='submitted';
  elsif action='decide' then
    if not business_access.finance_workspace_access(w) or c.id is null or c.created_by=actor then
      raise exception using errcode='42501',message='independent_claim_reviewer_required';
    end if;
    next_status:=values_in->>'status';
    note:=nullif(btrim(values_in->>'note'),'');
    if next_status='reimbursed' then
      if c.status<>'approved' then raise exception 'claim_must_be_approved_before_reimbursement';end if;
      reimbursement_ref:=nullif(btrim(values_in->>'reimbursement_reference'),'');
      if length(reimbursement_ref)>160 then raise exception 'invalid_reimbursement_reference';end if;
      update public.workspace_expense_claims
      set status='reimbursed',reimbursed_by=actor,reimbursed_at=now(),
          reimbursement_reference=reimbursement_ref,updated_at=now()
      where id=p_claim and workspace_id=w;
      next_status:='reimbursed';
    else
      if next_status not in ('approved','rejected') or (next_status='rejected' and note is null)
      then raise exception 'invalid_claim_decision';end if;
      if c.status=next_status and c.decided_by=actor and c.decision_note is not distinct from note then
        return jsonb_build_object('ok',true,'status',c.status);
      end if;
      if c.status<>'submitted' then raise exception 'claim_already_reviewed';end if;
      update public.workspace_expense_claims
      set status=next_status,decided_by=actor,decision_note=note,updated_at=now()
      where id=p_claim and workspace_id=w;
    end if;
  else
    raise exception 'unknown_claim_action';
  end if;

  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(w,actor,'finance.claim_'||next_status,'expense_claim',p_claim::text,
    jsonb_build_object('status',next_status,'category',coalesce(category_value,c.category),'currency',coalesce(currency,c.currency_code)));
  return jsonb_build_object('ok',true,'status',next_status);
end;
$$;

revoke all on function public.main_workspace_expense_claim(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_expense_claim(text,text,uuid,jsonb) to authenticated;

commit;
