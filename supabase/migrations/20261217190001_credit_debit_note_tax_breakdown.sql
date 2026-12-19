begin;
alter table public.credit_debit_notes
 add column if not exists taxable_amount numeric(20,4) not null default 0,
 add column if not exists tax_amount numeric(20,4) not null default 0;
create or replace function public.main_workspace_fill_credit_debit_note_tax()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_subtotal numeric;v_tax numeric;v_rate numeric;
begin
 if new.amount>0 and coalesce(new.taxable_amount,0)=0 and coalesce(new.tax_amount,0)=0 then
  select subtotal,tax_value into v_subtotal,v_tax from public.invoices
   where workspace_id=new.workspace_id and id=new.invoice_id;
  v_rate:=case when coalesce(v_subtotal,0)>0 then coalesce(v_tax,0)/v_subtotal else 0 end;
  new.taxable_amount:=case when v_rate>0 then round(new.amount/(1+v_rate),4) else new.amount end;
  new.tax_amount:=round(new.amount-new.taxable_amount,4);
 end if;
 return new;
end $$;
drop trigger if exists credit_debit_notes_fill_tax on public.credit_debit_notes;
create trigger credit_debit_notes_fill_tax before insert or update of amount,invoice_id,taxable_amount,tax_amount
 on public.credit_debit_notes for each row execute function public.main_workspace_fill_credit_debit_note_tax();

do $$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.credit_debit_notes'::regclass and conname='credit_debit_notes_tax_breakdown_check') then
  alter table public.credit_debit_notes add constraint credit_debit_notes_tax_breakdown_check
   check (taxable_amount>=0 and tax_amount>=0 and abs(amount-(taxable_amount+tax_amount))<=0.02);
 end if;
end;
$$;

-- Backfill existing notes from their source invoice's effective tax ratio.
update public.credit_debit_notes n
set taxable_amount=case when i.subtotal>0 then round(n.amount/(1+(i.tax_value/nullif(i.subtotal,0))),4) else n.amount end,
    tax_amount=case when i.subtotal>0 then n.amount-round(n.amount/(1+(i.tax_value/nullif(i.subtotal,0))),4) else 0 end
from public.invoices i
where i.workspace_id=n.workspace_id and i.id=n.invoice_id
  and n.taxable_amount=0 and n.tax_amount=0;

create or replace function public.main_workspace_create_credit_debit_note_v2(
 p_workspace_id text,p_invoice_id uuid,p_note_type text,p_reason text,
 p_taxable_amount numeric,p_tax_amount numeric,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 v_user uuid:=auth.uid();v_invoice public.invoices%rowtype;v_note public.credit_debit_notes%rowtype;
 v_amount numeric(20,4);v_credited numeric;v_credited_tax numeric;v_credited_base numeric;
 v_tax_rate numeric;v_expected_tax numeric;v_number text;v_fingerprint text;
begin
 if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role,'accountant'::app_role]) then
  return jsonb_build_object('ok',false,'reason','forbidden');
 end if;
 if p_note_type not in ('credit','debit') or nullif(btrim(p_reason),'') is null or length(p_reason)>1000
  or p_taxable_amount is null or p_tax_amount is null or p_taxable_amount<0 or p_tax_amount<0
  or p_taxable_amount+p_tax_amount<=0 or p_idempotency_key is null then
  return jsonb_build_object('ok',false,'reason','invalid_note');
 end if;
 select * into v_invoice from public.invoices where workspace_id=p_workspace_id and id=p_invoice_id for update;
 if not found or v_invoice.is_draft or lower(v_invoice.status) in ('draft','cancelled','void') then
  return jsonb_build_object('ok',false,'reason','source_invoice_not_issued');
 end if;
 v_tax_rate:=case when v_invoice.subtotal>0 then v_invoice.tax_value/v_invoice.subtotal else 0 end;
 v_expected_tax:=round(p_taxable_amount*v_tax_rate,2);
 if abs(v_expected_tax-p_tax_amount)>0.02 then
  return jsonb_build_object('ok',false,'reason','note_tax_breakdown_mismatch','expected_tax',v_expected_tax);
 end if;
 v_amount:=round(p_taxable_amount+p_tax_amount,2);
 if abs(v_amount-(p_taxable_amount+p_tax_amount))>0.02 then
  return jsonb_build_object('ok',false,'reason','invalid_note_amount');
 end if;
 v_fingerprint:=md5(jsonb_build_object(
  'invoice_id',p_invoice_id,'note_type',p_note_type,'reason',btrim(p_reason),
  'taxable_amount',p_taxable_amount,'tax_amount',p_tax_amount
 )::text);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':'||p_idempotency_key::text,0));
 select * into v_note from public.credit_debit_notes where workspace_id=p_workspace_id and idempotency_key=p_idempotency_key for update;
 if found then
  if v_note.request_fingerprint is distinct from v_fingerprint then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
  return jsonb_build_object('ok',true,'note_id',v_note.id,'duplicate',true);
 end if;
 if p_note_type='credit' then
  select coalesce(sum(amount),0),coalesce(sum(taxable_amount),0),coalesce(sum(tax_amount),0)
   into v_credited,v_credited_base,v_credited_tax
   from public.credit_debit_notes
   where workspace_id=p_workspace_id and invoice_id=p_invoice_id and note_type='credit' and status='issued';
  if v_credited+v_amount>v_invoice.total+0.01
    or v_credited_base+p_taxable_amount>v_invoice.subtotal+0.01
    or v_credited_tax+p_tax_amount>v_invoice.tax_value+0.01 then
   return jsonb_build_object('ok',false,'reason','credit_exceeds_remaining_invoice_balance',
    'remaining_total',greatest(v_invoice.total-v_credited,0),
    'remaining_taxable',greatest(v_invoice.subtotal-v_credited_base,0),
    'remaining_tax',greatest(v_invoice.tax_value-v_credited_tax,0));
  end if;
 end if;
 v_number:=case p_note_type when 'credit' then 'CN' else 'DN' end||'-'||to_char(current_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 insert into public.credit_debit_notes(
  workspace_id,note_number,invoice_id,note_type,reason,amount,taxable_amount,tax_amount,
  currency_code,idempotency_key,request_fingerprint,created_by
 ) values(
  p_workspace_id,v_number,p_invoice_id,p_note_type,btrim(p_reason),v_amount,
  p_taxable_amount,p_tax_amount,v_invoice.currency,p_idempotency_key,v_fingerprint,v_user
 ) returning * into v_note;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(p_workspace_id,v_user,p_note_type||'_note.created',p_note_type||'_note',v_note.id::text,
  jsonb_build_object('invoice_id',p_invoice_id,'amount',v_amount,'taxable_amount',p_taxable_amount,
   'tax_amount',p_tax_amount,'currency_code',v_invoice.currency));
 return jsonb_build_object('ok',true,'note_id',v_note.id,'note_number',v_number,
  'currency_code',v_invoice.currency,'amount',v_amount,'taxable_amount',p_taxable_amount,'tax_amount',p_tax_amount);
end $$;
revoke all on function public.main_workspace_create_credit_debit_note_v2(text,uuid,text,text,numeric,numeric,uuid) from public,anon;
grant execute on function public.main_workspace_create_credit_debit_note_v2(text,uuid,text,text,numeric,numeric,uuid) to authenticated;
commit;
