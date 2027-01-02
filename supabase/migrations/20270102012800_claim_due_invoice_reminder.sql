-- Recheck the live invoice and receipt ledger while claiming a due event.
create or replace function public.claim_due_invoice_reminder(p_event_id uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $fn$
declare
 e public.invoice_reminder_events%rowtype;
 i public.invoices%rowtype;
 due numeric;
 recipient text;
begin
 select * into e from public.invoice_reminder_events where id=p_event_id;
 if not found then return jsonb_build_object('action','skip'); end if;
 select * into i from public.invoices where id=e.invoice_id and workspace_id=e.workspace_id for share;
 select * into e from public.invoice_reminder_events where id=p_event_id
  and status in ('scheduled','failed') and attempt_count<3
  and scheduled_for <= (now() at time zone 'utc')::date for update skip locked;
 if not found then return jsonb_build_object('action','skip'); end if;
 if i.id is distinct from e.invoice_id or i.workspace_id is distinct from e.workspace_id
    or not coalesce(i.reminder_enabled,false) or i.is_draft is not false
    or i.status is distinct from 'Pending' or i.due_date is null
    or i.reminder_schedule_version is distinct from e.schedule_version then
   due:=0;
 else
   select round(i.total
    - coalesce((select sum(amount) from public.main_workspace_invoice_payments where workspace_id=i.workspace_id and invoice_id=i.id),0)
    + coalesce((select sum(amount) from public.main_workspace_invoice_payment_reversals where workspace_id=i.workspace_id and invoice_id=i.id),0),2) into due;
 end if;
 if coalesce(due,0)<=0 then
  update public.invoice_reminder_events set status='cancelled',failure_reason=null,updated_at=now() where id=e.id;
  return jsonb_build_object('action','cancelled');
 end if;
 if i.reminder_hold then return jsonb_build_object('action','skip'); end if;
 recipient:=lower(trim(coalesce(nullif(e.recipient_email,''),i.client_email,'')));
 if length(recipient)>254 or recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$' then
  update public.invoice_reminder_events set status='failed',attempt_count=3,
   failure_reason='Customer email is missing or invalid.',updated_at=now() where id=e.id;
  return jsonb_build_object('action','failed');
 end if;
 update public.invoice_reminder_events set status='sending',attempt_count=attempt_count+1,
  recipient_email=recipient,failure_reason=null,updated_at=now() where id=e.id;
 return jsonb_build_object('action','send','to',recipient,'attempt',e.attempt_count+1,
  'number',i.number,'due_date',i.due_date,'currency',i.currency,'outstanding',due,
  'client_name',i.client_name,'business_name',i.business_name,'reminder_language',i.reminder_language);
end $fn$;
revoke all on function public.claim_due_invoice_reminder(uuid) from public,anon,authenticated;
grant execute on function public.claim_due_invoice_reminder(uuid) to service_role;
