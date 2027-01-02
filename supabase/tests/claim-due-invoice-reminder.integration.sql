-- Synthetic, rollback-only scheduler checks. No email calls.
begin;
set local statement_timeout='20s';
create function pg_temp.reminder_qa(country text,cur text,loc text) returns jsonb language plpgsql as $qa$
declare
  u uuid := gen_random_uuid();
  w text := 'WS-' || upper(u::text);
  product uuid;
  k uuid := gen_random_uuid();
  x jsonb;
  portal jsonb;
  items jsonb;
  stage text := 'fixture';
  result jsonb;
begin
begin
insert into auth.users(id,email,raw_user_meta_data) values(u,'qa-'||u||'@example.invalid','{}');
insert into public.workspace_settings(workspace_id,country_code,currency_code,locale_code,created_by,workspace_type,onboarding_version) values(w,country,cur,loc,u,'business',1);
perform set_config('request.jwt.claim.sub',u::text,true);
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
stage:='invoice';
insert into public.business_profile(workspace_id,name,address) values(w,'QA','QA address') on conflict(workspace_id) do update set name='QA',address='QA address';
items:='[{"description":"QA item","quantity":1,"rate":25,"gst_rate":0}]';
portal:=jsonb_build_object('due_date',current_date,'client_name','QA customer','currency',cur,'invoice_snapshot',jsonb_build_object('globalTax',jsonb_build_object('countryCode',country,'taxMode','no_tax','noTaxConfirmed',true)));
if country='IN' then select id into product from public.save_invoice(portal,items); else x:=public.save_and_issue_commercial_invoice(portal,items,gen_random_uuid());
product:=(x->'invoice'->>'id')::uuid; end if;

stage:='schedule';
update public.invoices set reminder_enabled=true,reminder_hold=true,reminder_schedule_version=2 where id=product;
insert into public.invoice_reminder_events(id,workspace_id,invoice_id,schedule_version,stage,scheduled_for,status,recipient_email)
values(k,w,product,2,'due_date',current_date,'scheduled','qa@example.invalid');
if public.claim_due_invoice_reminder(k)->>'action' is distinct from 'skip' then raise exception 'hold'; end if;
update public.invoices set reminder_hold=false where id=product;
update public.invoice_reminder_events set schedule_version=1 where id=k;
if public.claim_due_invoice_reminder(k)->>'action' is distinct from 'cancelled' then raise exception 'stale version';end if;
update public.invoice_reminder_events set schedule_version=2,status='scheduled' where id=k;
stage:='partial';
x:=public.main_workspace_record_invoice_payment(w,product,10,cur,country,current_date,'cash',null,null,gen_random_uuid());
if x->>'ok' is distinct from 'true' then raise exception '%',x->>'reason';end if;
x:=public.claim_due_invoice_reminder(k);
if x->>'action' is distinct from 'send' or (x->>'outstanding')::numeric is distinct from 15 then raise exception 'wrong partial %',x->>'action';end if;
if public.claim_due_invoice_reminder(k)->>'action' is distinct from 'skip' then raise exception 'duplicate';end if;
stage:='reversal';
x:=public.main_workspace_reverse_invoice_payment(w,(select id from public.main_workspace_invoice_payments where invoice_id=product),10,current_date,'QA correction',null,gen_random_uuid());
if x->>'ok' is distinct from 'true' then raise exception '%',x->>'reason';end if;
update public.invoice_reminder_events set status='failed' where id=k;
x:=public.claim_due_invoice_reminder(k);
if (x->>'outstanding')::numeric is distinct from 25 then raise exception 'wrong reversal';end if;
stage:='paid';
x:=public.main_workspace_record_invoice_payment(w,product,25,cur,country,current_date,'cash',null,null,gen_random_uuid());
if x->>'ok' is distinct from 'true' then raise exception '%',x->>'reason';end if;
update public.invoice_reminder_events set status='failed' where id=k;
if public.claim_due_invoice_reminder(k)->>'action' is distinct from 'cancelled' then raise exception 'paid';end if;
result:=jsonb_build_object('pass',country);
raise exception sqlstate 'ZX001';
exception when sqlstate 'ZX001' then return result;
when others then raise exception 'Reminder test failed for % at %: %',country,stage,sqlerrm;
end;
end $qa$;
select pg_temp.reminder_qa(c,m,l) as result from (values ('GB','GBP','en-GB'),('IN','INR','en-IN'),('US','USD','en-US'),('AE','AED','en-AE'),('CA','CAD','en-CA'),('AU','AUD','en-AU'),('SG','SGD','en-SG')) as a(c,m,l);
rollback;