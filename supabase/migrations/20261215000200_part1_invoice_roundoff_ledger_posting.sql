-- Part 1: make invoice round-off an explicit balanced ledger line.
begin;

alter table public.invoices
  add column if not exists round_off_value numeric(18,4) not null default 0;

insert into public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active)
select gen_random_uuid(),w.workspace_id,coalesce(w.legacy_global_workspace_id,gen_random_uuid()),'4190','Invoice Round-Off','revenue','credit',true
from public.workspace_settings w
on conflict (workspace_id,code) do nothing;

create or replace function public.seed_main_workspace_round_off_account()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
begin
  insert into public.accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance,is_active)
  values(gen_random_uuid(),new.workspace_id,coalesce(new.legacy_global_workspace_id,gen_random_uuid()),'4190','Invoice Round-Off','revenue','credit',true)
  on conflict(workspace_id,code) do nothing;
  return new;
end;
$function$;
revoke all on function public.seed_main_workspace_round_off_account() from public,anon,authenticated;
drop trigger if exists workspace_round_off_account_seed on public.workspace_settings;
create trigger workspace_round_off_account_seed
  after insert on public.workspace_settings
  for each row execute function public.seed_main_workspace_round_off_account();

create or replace function public.post_main_workspace_invoice_journal()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_actor uuid:=coalesce(auth.uid(),new.created_by);
  v_receivable_account uuid;
  v_revenue_account uuid;
  v_tax_account uuid;
  v_round_off_account uuid;
  v_entry_id uuid;
  v_existing public.journal_entries%rowtype;
  v_total numeric(18,4);
  v_tax numeric(18,4);
  v_round_off numeric(18,4);
  v_revenue numeric(18,4);
  v_idempotency_key uuid;
  v_fingerprint text;
  v_entry_number text;
begin
  if new.is_draft is distinct from false
    or lower(coalesce(new.status,'')) in ('draft','cancelled','canceled','void') then
    return new;
  end if;

  if tg_op='UPDATE' and old.is_draft is distinct from true then
    return new;
  end if;

  if v_actor is null then
    raise exception using errcode='23502',message='invoice_ledger_actor_required';
  end if;

  v_total:=round(coalesce(new.total,0),4);
  v_tax:=round(coalesce(new.tax_value,0),4);
  v_round_off:=round(coalesce(new.round_off_value,0),4);
  v_revenue:=round(v_total-v_tax-v_round_off,4);
  if v_total<=0 or v_tax<0 or v_revenue<0 or abs(v_round_off)>v_total then
    raise exception using errcode='22023',message='invalid_invoice_ledger_amounts';
  end if;

  v_idempotency_key:=md5('plivex:invoice-issued:'||new.workspace_id||':'||new.id::text)::uuid;
  v_fingerprint:=md5(jsonb_build_object(
    'invoice_id',new.id,
    'invoice_number',new.number,
    'issue_date',new.issue_date,
    'currency',upper(new.currency),
    'total',v_total,
    'tax',v_tax,
    'round_off',v_round_off,
    'revenue',v_revenue
  )::text);

  select * into v_existing
  from public.journal_entries
  where workspace_id=new.workspace_id
    and source_type='invoice_issued'
    and source_id=new.id::text
  for update;

  if found then
    if v_existing.request_fingerprint is distinct from v_fingerprint then
      raise exception using errcode='23505',message='invoice_journal_payload_conflict';
    end if;
    return new;
  end if;

  select id into v_receivable_account
  from public.accounting_accounts
  where workspace_id=new.workspace_id and code='1100' and account_type='asset' and is_active
  limit 1;
  select id into v_revenue_account
  from public.accounting_accounts
  where workspace_id=new.workspace_id and code='4000' and account_type='revenue' and is_active
  limit 1;
  if v_round_off<>0 then
    select id into v_round_off_account
    from public.accounting_accounts
    where workspace_id=new.workspace_id and code='4190' and account_type='revenue' and is_active
    limit 1;
  end if;
  if v_tax>0 then
    select id into v_tax_account
    from public.accounting_accounts
    where workspace_id=new.workspace_id and code='2100' and account_type='liability' and is_active
    limit 1;
  end if;

  if v_receivable_account is null or (v_revenue>0 and v_revenue_account is null)
    or (v_tax>0 and v_tax_account is null)
    or (v_round_off<>0 and v_round_off_account is null) then
    raise exception using errcode='P0001',message='invoice_ledger_chart_account_missing';
  end if;

  -- Use the full UUID: truncated prefixes can collide across invoices created
  -- by deterministic imports, fixtures, or high-volume issuance.
  v_entry_number:='AUTO-INV-'||upper(replace(new.id::text,'-',''));
  insert into public.journal_entries(
    workspace_id,entry_number,entry_date,description,currency_code,
    source_type,source_id,status,idempotency_key,request_fingerprint,
    created_by,posted_by,posted_at
  ) values (
    new.workspace_id,v_entry_number,new.issue_date,
    left('Invoice issued '||coalesce(new.number,new.id::text),300),
    upper(new.currency),'invoice_issued',new.id::text,'draft',
    v_idempotency_key,v_fingerprint,v_actor,null,null
  )
  on conflict (workspace_id,source_type,source_id)
    where source_type='invoice_issued' and source_id is not null
    do nothing
  returning id into v_entry_id;

  if v_entry_id is null then
    select * into v_existing
    from public.journal_entries
    where workspace_id=new.workspace_id
      and source_type='invoice_issued'
      and source_id=new.id::text
    for update;
    if not found or v_existing.request_fingerprint is distinct from v_fingerprint then
      raise exception using errcode='23505',message='invoice_journal_payload_conflict';
    end if;
    return new;
  end if;

  insert into public.journal_entry_lines(
    workspace_id,entry_id,account_id,debit,credit,memo
  ) values (
    new.workspace_id,v_entry_id,v_receivable_account,v_total,0,
    left('Receivable for invoice '||coalesce(new.number,new.id::text),300)
  );

  if v_revenue>0 then
    insert into public.journal_entry_lines(
      workspace_id,entry_id,account_id,debit,credit,memo
    ) values (
      new.workspace_id,v_entry_id,v_revenue_account,0,v_revenue,
      left('Sales revenue for invoice '||coalesce(new.number,new.id::text),300)
    );
  end if;

  if v_tax>0 then
    insert into public.journal_entry_lines(
      workspace_id,entry_id,account_id,debit,credit,memo
    ) values (
      new.workspace_id,v_entry_id,v_tax_account,0,v_tax,
      left('Tax payable for invoice '||coalesce(new.number,new.id::text),300)
    );
  end if;

  if v_round_off<>0 then
    insert into public.journal_entry_lines(
      workspace_id,entry_id,account_id,debit,credit,memo
    ) values (
      new.workspace_id,v_entry_id,v_round_off_account,
      case when v_round_off<0 then abs(v_round_off) else 0 end,
      case when v_round_off>0 then v_round_off else 0 end,
      left('Invoice round-off for '||coalesce(new.number,new.id::text),300)
    );
  end if;

  -- Build all lines while the journal is still draft. The posted-line
  -- immutability guard intentionally rejects inserts into an already-posted
  -- journal; transition to posted only after the balanced lines exist.
  update public.journal_entries
  set status='posted',posted_by=v_actor,posted_at=now()
  where workspace_id=new.workspace_id and id=v_entry_id and status='draft';
  if not found then
    raise exception using errcode='55000',message='invoice_journal_post_transition_failed';
  end if;

  insert into public.workspace_audit_events(
    workspace_id,actor_id,action,entity_type,entity_id,metadata
  ) values (
    new.workspace_id,v_actor,'accounting.invoice_journal_posted',
    'invoice',new.id::text,
    jsonb_build_object(
      'journal_entry_id',v_entry_id,'invoice_number',new.number,
      'currency_code',upper(new.currency),'receivable',v_total,
      'revenue',v_revenue,'tax_payable',v_tax,'round_off',v_round_off
    )
  );

  return new;
end;
$function$;

commit;
