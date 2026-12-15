-- Part 1: exact round-off support for Global integer-minor-unit invoices.
begin;

alter table global.invoices
  add column if not exists round_off_minor bigint not null default 0;
do $constraint$
begin
  if not exists(select 1 from pg_constraint where conname='global_invoices_round_off_minor_range') then
    alter table global.invoices add constraint global_invoices_round_off_minor_range
      check(round_off_minor between -9000000000000000 and 9000000000000000);
  end if;
end
$constraint$;

insert into global.accounting_accounts(workspace_id,code,name,account_type,normal_balance,is_system,is_active)
select w.id,'4190','Invoice Round-Off','revenue','credit',true,true
from global.workspaces w
on conflict(workspace_id,code) do nothing;

create or replace function global.seed_round_off_account()
returns trigger language plpgsql security definer
set search_path=pg_catalog,global
as $function$
begin
  insert into global.accounting_accounts(workspace_id,code,name,account_type,normal_balance,is_system,is_active)
  values(new.id,'4190','Invoice Round-Off','revenue','credit',true,true)
  on conflict(workspace_id,code) do nothing;
  return new;
end;
$function$;
revoke all on function global.seed_round_off_account() from public,anon,authenticated;
drop trigger if exists global_workspace_seed_round_off_account on global.workspaces;
create trigger global_workspace_seed_round_off_account
  after insert on global.workspaces
  for each row execute function global.seed_round_off_account();

create or replace function global.accounting_after_invoice_issued()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,global
as $function$
declare
  v_lines jsonb;
  v_result jsonb;
  v_revenue bigint;
  v_round_off bigint;
begin
  if new.total_minor>0 and (
    (tg_op='INSERT' and new.status='issued')
    or (tg_op='UPDATE' and old.status='draft' and new.status='issued')
  ) then
    v_round_off:=coalesce(new.round_off_minor,0);
    v_revenue:=new.total_minor-new.tax_minor-v_round_off;
    if new.tax_minor<0 or v_revenue<0 or abs(v_round_off)>new.total_minor then
      raise exception using errcode='22023',message='invalid_invoice_ledger_amounts';
    end if;
    v_lines:=jsonb_build_array(jsonb_build_object(
      'account_code','1100','debit_minor',new.total_minor,'credit_minor',0,'description','Accounts receivable'
    ));
    if v_revenue>0 then
      v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
        'account_code','4000','debit_minor',0,'credit_minor',v_revenue,'description','Invoice revenue'
      ));
    end if;
    if new.tax_minor>0 then
      v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
        'account_code','2100','debit_minor',0,'credit_minor',new.tax_minor,'description','Tax payable'
      ));
    end if;
    if v_round_off<>0 then
      v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
        'account_code','4190',
        'debit_minor',case when v_round_off<0 then abs(v_round_off) else 0 end,
        'credit_minor',case when v_round_off>0 then v_round_off else 0 end,
        'description','Invoice round-off'
      ));
    end if;
    v_result:=public.global_post_journal_entry(
      new.created_by,new.workspace_id,new.issue_date,new.currency_code,
      'Invoice issued · '||new.invoice_number,'invoice_issued',new.id,v_lines,
      md5(new.workspace_id::text||':invoice_issued:'||new.id::text)::uuid
    );
    if not coalesce((v_result->>'ok')::boolean,false) then
      raise exception using errcode='55000',message='Invoice issuance accounting failed: '||coalesce(v_result->>'reason','unknown');
    end if;
  end if;
  return new;
end;
$function$;

commit;
