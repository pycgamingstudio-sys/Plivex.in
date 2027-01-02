-- Disposable test fixtures only. Run the entire file in one transaction.
begin;
set local statement_timeout='35s';
create temporary table qa_results(country text, result jsonb) on commit drop;
do $qa$
declare x record; u uuid; lead_id_qa uuid; client_qa uuid; portal_qa uuid; contact_qa uuid; guest uuid; ticket uuid; wh uuid; wh2 uuid; sku_id uuid; po uuid; pi_id uuid; supp uuid; tok text; chart uuid; bank uuid; data jsonb; approver uuid; rid uuid; w text; k uuid; c uuid; v uuid; r uuid; a jsonb; b jsonb; t uuid; step text;
begin
for x in select * from (values ('IN','INR','en-IN'),('GB','GBP','en-GB'),('US','USD','en-US'),('CA','CAD','en-CA'),('AU','AUD','en-AU'),('AE','AED','en-AE'),('SG','SGD','en-SG')) f(cc,cur,loc) loop
begin
step:='fixture';perform set_config('request.jwt.claim.sub','',true);u:=gen_random_uuid();k:=gen_random_uuid();c:=gen_random_uuid();v:=gen_random_uuid();r:=gen_random_uuid();
insert into auth.users(id,email,raw_user_meta_data) values(u,u::text||'@example.invalid','{}');
select workspace_id into strict w from profiles where id=u;
insert into workspace_settings(workspace_id,country_code,currency_code,locale_code,business_os_support_enabled,business_os_tasks_enabled,business_os_contracts_enabled,business_os_financial_intelligence_enabled) values(w,x.cc,x.cur,x.loc,true,true,true,true);
perform set_config('request.jwt.claim.sub',u::text,true);
insert into subscriptions(user_id,workspace_id,plan_id,tier,status,started_at,expires_at,internal_plan_key,plan_version,plan,currency,country_code,locale_code) values(u,w,'qa_business','business','active',now()-interval '1 day',now()+interval '1 day','business',2,'business',x.cur,x.cc,x.loc);
step:='chart';
insert into accounting_accounts(id,workspace_id,legacy_global_workspace_id,code,name,account_type,normal_balance) values(k,w,u,'1011','QA bank','asset','debit'),(v,w,u,'2055','QA liability','liability','credit');
data:=jsonb_build_array(jsonb_build_object('account_id',k,'debit',107.25),jsonb_build_object('account_id',v,'credit',107.25));
step:='draft';a:=main_workspace_create_journal_entry(w,current_date,'Sample ledger',x.cur,data,c);
t:=(a->>'entry_id')::uuid;if t is null then raise exception '%',a;end if;
step:='post';a:=main_workspace_post_journal_entry(w,t);if a->>'ok' is distinct from 'true' then raise exception '%',a;end if;
step:='ledger';a:=main_workspace_general_ledger(w,k,current_date,current_date);
if (a#>>'{entries,0,running_balance}')::numeric is distinct from 107.25 then raise exception '%',a;end if;
step:='reverse';a:=main_workspace_reverse_journal_entry(w,t,'Fixture reversal',r);if a->>'ok' is distinct from 'true' then raise exception '%',a;end if;
b:=main_workspace_reverse_journal_entry(w,t,'Fixture reversal',r);if a->>'reversal_entry_id' is distinct from b->>'reversal_entry_id' then raise exception 'replay';end if;
step:='reverse ledger';a:=main_workspace_general_ledger(w,k,current_date,current_date);
if (a#>>'{entries,1,running_balance}')::numeric is distinct from 0 then raise exception 'balance %',a#>'{entries}';end if;
step:='trial';a:=main_workspace_trial_balance(w,current_date,current_date);if a->>'balanced' is distinct from 'true' or (a->>'period_debits')::numeric is distinct from 214.50 then raise exception '%',a;end if;
step:='bank';tok:=case when x.cur='USD' then 'GBP' else 'USD' end;
a:=main_workspace_create_bank_account(w,'Example Bank','QA FX','9876',tok,k,120);
if a->>'ok' is distinct from 'true' then raise exception '%',a;end if;
step:='missing rate';a:=main_workspace_fx_reconciliation(w);if a#>>'{accounts,0,rate_missing}' is distinct from 'true' then raise exception '%',a;end if;
step:='test rate';a:=main_workspace_save_fx_rate(w,tok,x.cur,1.25,current_date,'manual');if a->>'ok' is distinct from 'true' then raise exception '%',a;end if;
step:='FX conversion';a:=main_workspace_fx_reconciliation(w);if (a#>>'{accounts,0,base_equivalent}')::numeric is distinct from 150 or a->>'base_currency' is distinct from x.cur then raise exception '%',a;end if;

if x.cc='IN' then
insert into invoices(workspace_id,number,issue_date,due_date,client_name,status,is_draft,subtotal,total,currency) values(w,'QA-F',current_date,current_date,'QA Buyer','Pending',false,100,100,x.cur) returning id into ticket;
else
insert into business_profile(workspace_id,name,address) values(w,'QA Ltd','Test address');
a:=save_and_issue_commercial_invoice(jsonb_build_object('client_name','QA Buyer','issue_date',current_date,'due_date',current_date,'currency',x.cur,'invoice_snapshot','{"globalTax":{"taxMode":"no_tax","noTaxConfirmed":true}}'::jsonb),'[{"description":"Test","quantity":1,"rate":100,"gst_rate":0}]',gen_random_uuid(),null);ticket:=(a#>>'{invoice,id}')::uuid;
if ticket is null then raise exception '%',a;end if;
end if;
step:='partial';a:=main_workspace_record_invoice_payment(w,ticket,40,x.cur,x.cc,current_date,'cash','QA1',null,gen_random_uuid());
if (a->>'outstanding_amount')::numeric is distinct from 60 then raise exception '%',a;end if;
step:='forecast partial';b:=main_workspace_cashflow_forecast(w);
if (b#>>'{forecast,0,expected_receivables}')::numeric is distinct from 60 then raise exception 'got %',b#>>'{forecast,0,expected_receivables}';end if;
step:='payment reversal';a:=main_workspace_reverse_invoice_payment(w,(a#>>'{payment,id}')::uuid,15,current_date,'QA reversal','QA2',gen_random_uuid());
if a->>'ok' is distinct from 'true' then raise exception '%',a;end if;
step:='forecast reversal';b:=main_workspace_cashflow_forecast(w);
if (b#>>'{forecast,0,expected_receivables}')::numeric is distinct from 75 then raise exception 'got %',b#>>'{forecast,0,expected_receivables}';end if;
step:='settle';a:=main_workspace_record_invoice_payment(w,ticket,75,x.cur,x.cc,current_date,'cash','QA3',null,gen_random_uuid());
if (a->>'outstanding_amount')::numeric is distinct from 0 then raise exception '%',a;end if;
step:='paid forecast';b:=main_workspace_cashflow_forecast(w);if b->>'ok' is distinct from 'true' or coalesce((b#>>'{forecast,0,expected_receivables}')::numeric,0)<>0 then raise exception 'settled invoice included';end if;
insert into qa_results values(x.cc,'{"passed":true}');exception when others then insert into qa_results values(x.cc,jsonb_build_object('step',step,'reason',left(sqlerrm,150)));end;end loop;
if (select count(*) from qa_results where result='{"passed":true}')<>7 then
  raise exception 'Failed checks: %',(select jsonb_agg(to_jsonb(q)) from qa_results q where result<>'{"passed":true}');
end if;
end $qa$;
select result,array_agg(country) countries from qa_results group by result;rollback;