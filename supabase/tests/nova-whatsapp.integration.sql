begin;

do $$
declare
 actor constant uuid := '12113000-0000-4000-8000-000000000001';
 second_user constant uuid := '12113000-0000-4000-8000-000000000002';
 workspace_a constant text := 'fixture-wa-main';
 workspace_b constant text := 'fixture-wa-other';
 sender constant text := repeat('1',64);
 link_key uuid; event_key uuid; draft_id uuid; approval_id uuid; second_link uuid;
 txn_key constant uuid := '12113000-0000-4000-8000-000000000003';
 txn_details constant jsonb := '{"phone":"+919999999999","name":"invoice_reminder","language":"en","consent":"Explicit sandbox opt-in"}';
 expense_workspace constant uuid := '12113000-0000-4000-8000-000000000004';
 crm_lead_key uuid; pending_lead uuid;
 response jsonb; reply_lease uuid; fixture_event uuid; sent_count int; review_action text; edited_draft uuid;
begin
 perform set_config('session_replication_role','replica',true);
 insert into auth.users(id,email) values(actor,'wa-owner@example.test'),(second_user,'wa-second@example.test');
 perform set_config('session_replication_role','origin',true);
 perform set_config('request.jwt.claim.role','service_role',true);
 insert into public.profiles(id,role,workspace_id,email,full_name)
 values(actor,'admin',workspace_a,'wa-owner@example.test','Owner'),(second_user,'admin',workspace_b,'wa-second@example.test','Reviewer');
 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values(workspace_a,'IN','en-IN','INR',actor),(workspace_b,'SG','en-SG','SGD',second_user);
 insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
 values(actor,'wa-owner@example.test',workspace_a,'pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 (second_user,'wa-second@example.test',workspace_b,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(workspace_a||actor,workspace_a,actor,actor,'wa-owner@example.test','Owner','admin','active'),
 (workspace_a||second_user,workspace_a,second_user,actor,'wa-second@example.test','Reviewer','admin','active'),
 (workspace_b||second_user,workspace_b,second_user,second_user,'wa-second@example.test','Another owner','admin','active');

 -- Exercise the owner-only Basic pilot and roll its fixtures back so the
 -- standard Pro pilot cases continue with their original data.
 begin
  update public.subscriptions set tier='basic', internal_plan_key=null where workspace_id=workspace_b;
  if public.main_workspace_wa_entitled(workspace_b) then raise exception 'Basic access requires an invite'; end if;
  if public.main_workspace_set_entitlement_override(workspace_b,second_user,'nova.whatsapp',true,
     'Nova WhatsApp owner phone test',now()+interval '25 hours')->>'ok' is distinct from 'true' then
   raise exception 'Could not record test override';
  end if;
  if public.main_workspace_wa_entitled(workspace_b) then raise exception 'Overlong owner invite permitted'; end if;
  delete from public.workspace_entitlement_overrides where workspace_id=workspace_b;
  perform public.main_workspace_set_entitlement_override(workspace_b,second_user,'nova.whatsapp',true,
     'Nova WhatsApp owner phone test',now()+interval '2 hours');
  if not public.main_workspace_wa_entitled(workspace_b) or
     public.main_workspace_wa_app(workspace_b,second_user,'start',repeat('9',64))->>'ok' is distinct from 'true' then
   raise exception 'Basic owner could not start link';
  end if;
  if public.main_workspace_wa_app(workspace_b,actor,'start',repeat('8',64))->>'error' is distinct from 'ACCESS_DENIED' then
   raise exception 'Cross-workspace pilot access allowed';
  end if;
  -- A second member can remain after a workspace downgrades from Pro.
  update public.subscriptions set tier='pro', internal_plan_key='pro' where workspace_id=workspace_b;
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
  values(workspace_b||actor,workspace_b,actor,second_user,'wa-owner@example.test','Other admin','admin','active');
  update public.subscriptions set tier='basic', internal_plan_key=null where workspace_id=workspace_b;
  if public.main_workspace_wa_entitled(workspace_b) then raise exception 'Owner pilot shared with another member'; end if;
  delete from public.workspace_members where workspace_id=workspace_b and user_id=actor;
  update public.subscriptions set expires_at=now()-interval '1 second' where workspace_id=workspace_b;
  if public.main_workspace_wa_entitled(workspace_b) then raise exception 'Lapsed Basic subscription stayed entitled'; end if;
  update public.subscriptions set expires_at=now()+interval '1 day' where workspace_id=workspace_b;
  update public.workspace_entitlement_overrides set starts_at=now()-interval '3 hours', expires_at=now()-interval '1 hour'
   where workspace_id=workspace_b;
  if public.main_workspace_wa_entitled(workspace_b) then raise exception 'Expired owner pilot stayed entitled'; end if;
  raise sqlstate 'PT001';
 exception when sqlstate 'PT001' then null;
 end;

 if public.main_workspace_wa_entitled(workspace_a) then raise exception 'Uninvited Pro workspace entered pilot'; end if;
 insert into public.workspace_entitlement_overrides(workspace_id,feature_key,enabled,reason,approved_by)
 values(workspace_a,'nova.whatsapp',true,'Sandbox pilot',actor),(workspace_b,'nova.whatsapp',true,'Sandbox pilot',second_user);

 insert into global.workspaces(id,name,country_code,locale_code,currency_code,created_by)
 values(expense_workspace,'WA accounting fixture','IN','en-IN','INR',actor);
 insert into global.workspace_members(workspace_id,user_id,role,status) values(expense_workspace,actor,'owner','active');
 update public.workspace_settings set legacy_global_workspace_id=expense_workspace where workspace_id=workspace_a;

 if has_function_privilege('authenticated','public.main_workspace_wa_business(text,uuid,uuid,uuid,text,jsonb)','execute')
 or has_function_privilege('anon','public.main_workspace_wa_business(text,uuid,uuid,uuid,text,jsonb)','execute')
 or has_function_privilege('authenticated','public.main_workspace_wa_receive(text,text,text,text,text,boolean)','execute')
 or has_table_privilege('authenticated','public.nova_wa_drafts','select') then raise exception 'Privileged routing is exposed'; end if;
 if public.main_workspace_wa_app(workspace_b,actor,'start',repeat('a',64))->>'error' is distinct from 'ACCESS_DENIED' then
  raise exception 'Inactive workspace switch allowed';
 end if;
 if public.main_workspace_wa_app(workspace_a,actor,'start',repeat('a',64))->>'ok' is distinct from 'true' then raise exception 'Start rejected'; end if;
 update public.nova_wa_links set expires_at=now()-interval '1 minute' where created_by=actor;
 if public.main_workspace_wa_receive(sender,repeat('2',64),'link',repeat('a',64),'+••••1234',false)->>'kind' is distinct from 'invalid_link' then
  raise exception 'Expired code accepted';
 end if;
 perform public.main_workspace_wa_app(workspace_a,actor,'start',repeat('b',64));
 if public.main_workspace_wa_receive(sender,repeat('3',64),'link',repeat('b',64),'+••••1234',false)->>'kind' is distinct from 'confirm_in_app' then
  raise exception 'Valid code not staged';
 end if;
 if public.main_workspace_wa_receive(sender,repeat('4',64),'link',repeat('b',64),'+••••1234',false)->>'kind' is distinct from 'invalid_link' then
  raise exception 'Code reused';
 end if;
 if public.main_workspace_wa_receive(sender,repeat('5',64),'message',null,null,false)->>'kind' is distinct from 'unknown' then
  raise exception 'Connection becomes usable without app confirmation';
 end if;
 link_key := (public.main_workspace_wa_app(workspace_a,actor,'status')#>>'{connection,id}')::uuid;
 if public.main_workspace_wa_app(workspace_a,actor,'confirm',null,link_key)->>'ok' is distinct from 'true' then
  raise exception 'Confirmation did not link account';
 end if;
 response:=public.main_workspace_wa_receive(sender,repeat('6',64),'message',null,null,false);
 if response->>'kind' is distinct from 'linked' then raise exception 'Linked user not verified'; end if;
 event_key:=(response->>'event')::uuid;
 response:=public.main_workspace_wa_identity(link_key,event_key);
 if response->>'ok' is distinct from 'true'
   or response#>>'{actor,user_id}' is distinct from actor::text
   or response#>>'{actor,workspace_id}' is distinct from workspace_a
   or response#>>'{actor,verified}' is distinct from 'true'
   or response#>'{actor,permissions}' is distinct from '[]'::jsonb
   or response#>'{actor,entitlements}' is distinct from '["nova.whatsapp"]'::jsonb then
  raise exception 'Trusted WhatsApp actor resolution failed: %',response;
 end if;
 if has_function_privilege('authenticated','public.main_workspace_wa_identity(uuid,uuid)','execute')
   or has_function_privilege('anon','public.main_workspace_wa_identity(uuid,uuid)','execute')
   or not has_function_privilege('service_role','public.main_workspace_wa_identity(uuid,uuid)','execute') then
  raise exception 'WhatsApp identity RPC grants are not service-only';
 end if;
 update public.nova_wa_links set state='revoked' where id=link_key;
 if public.main_workspace_wa_identity(link_key,event_key)->>'ok' is distinct from 'false' then
  raise exception 'Revoked WhatsApp link retained identity';
 end if;
 update public.nova_wa_links set state='linked' where id=link_key;
 update public.nova_wa_events set created_at=now()-interval '6 minutes' where id=event_key;
 if public.main_workspace_wa_identity(link_key,event_key)->>'ok' is distinct from 'false' then
  raise exception 'Stale WhatsApp event retained identity';
 end if;
 update public.nova_wa_events set created_at=now() where id=event_key;
 if public.main_workspace_wa_receive(sender,repeat('6',64),'message',null,null,false) is not null then raise exception 'Duplicate delivered'; end if;
 -- Failed sends can be reclaimed without consuming the inbound message again.
 execute 'set local role service_role';
 response:=public.main_workspace_wa_reply(sender,repeat('6',64),'stage','{"type":"text","text":{"body":"Fixture"}}');
 reply_lease:=(response->>'lease')::uuid;
 if reply_lease is null or public.main_workspace_wa_reply(sender,repeat('6',64),'claim')->>'busy' is distinct from 'true' then
  raise exception 'Concurrent reply lease was not protected'; end if;
 if public.main_workspace_wa_reply(sender,repeat('6',64),'release',null,reply_lease)->>'ok' is distinct from 'true' then
  raise exception 'Reply lease could not be released'; end if;
 response:=public.main_workspace_wa_reply(sender,repeat('6',64),'claim');
 if response#>>'{content,text,body}' is distinct from 'Fixture' or (response->>'lease')::uuid=reply_lease then
  raise exception 'Reply retry did not recover the staged content'; end if;
 if public.main_workspace_wa_reply(sender,repeat('6',64),'finish',null,(response->>'lease')::uuid)->>'ok' is distinct from 'true'
  or public.main_workspace_wa_reply(sender,repeat('6',64),'claim') is not null then raise exception 'Completed reply could be replayed'; end if;
 execute 'reset role';

 response:=public.main_workspace_wa_tool(link_key,event_key,'task_preview','{"title":"Call the customer"}');
 draft_id:=(response->>'id')::uuid;
 if draft_id is null then raise exception 'Task draft unavailable: %',response; end if;
 if exists(select 1 from public.workspace_tasks where workspace_id=workspace_a and request_key=draft_id) then raise exception 'Draft executed before consent'; end if;
 response:=public.main_workspace_wa_tool(link_key,event_key,'task_confirm',jsonb_build_object('id',draft_id));
 if response->>'ok' is distinct from 'true' then raise exception 'Task command failed: %',response; end if;
 if (select count(*) from public.workspace_tasks where workspace_id=workspace_a and request_key=draft_id and assignee=actor)<>1 then
  raise exception 'Canonical task command did not produce one personal record';
 end if;
 update public.workspace_settings set business_os_tasks_enabled=true where workspace_id=workspace_a;
 response:=public.main_workspace_wa_context(link_key,event_key);
 if response->>'ok' is distinct from 'true'
   or response#>>'{context,tasks,available}' is distinct from 'true'
   or not exists(select 1 from jsonb_array_elements(response#>'{context,tasks,items}') item
      where item->>'title'='Call the customer') then
  raise exception 'WhatsApp bounded task context failed: %',response;
 end if;
 if has_function_privilege('authenticated','public.main_workspace_wa_context(uuid,uuid)','execute')
   or has_function_privilege('anon','public.main_workspace_wa_context(uuid,uuid)','execute')
   or not has_function_privilege('service_role','public.main_workspace_wa_context(uuid,uuid)','execute') then
  raise exception 'WhatsApp context RPC grants are not service-only';
 end if;
 if public.main_workspace_wa_tool(link_key,event_key,'task_confirm',jsonb_build_object('id',draft_id))->>'ok' is distinct from 'false' then
  raise exception 'Task confirmation repeated';
 end if;
 response:=public.main_workspace_wa_tool(link_key,event_key,'task_preview','{"title":"Old draft title"}');
 draft_id:=(response->>'id')::uuid;
 if public.main_workspace_wa_edit(link_key,event_key,'start',jsonb_build_object('id',draft_id))->>'ok' is distinct from 'true'
  or public.main_workspace_wa_tool(link_key,event_key,'task_confirm',jsonb_build_object('id',draft_id))->>'ok' is distinct from 'false' then
  raise exception 'Editing did not block the old confirmation'; end if;
 response:=public.main_workspace_wa_edit(link_key,event_key,'apply',jsonb_build_object('id',draft_id,'details','{"title":"Corrected task"}'::jsonb));
 edited_draft:=(response->>'id')::uuid;
 if edited_draft is null or exists(select 1 from public.workspace_tasks where request_key=edited_draft)
  or not exists(select 1 from public.nova_wa_drafts where id=edited_draft and details->>'title'='Corrected task' and state='review') then
  raise exception 'Editing did not generate a corrected preview'; end if;
 response:=public.main_workspace_wa_tool(link_key,event_key,'task_confirm',jsonb_build_object('id',edited_draft));
 if response->>'ok' is distinct from 'true' or (select title from public.workspace_tasks where request_key=edited_draft) is distinct from 'Corrected task' then
  raise exception 'Old task value survived the correction'; end if;

 foreach review_action in array array['payment','delete','bulk_send','invoice_send','role_change'] loop
  response:=public.main_workspace_wa_tool(link_key,event_key,'approval_preview',jsonb_build_object('operation',review_action,'reference','Fixture-17'));
  draft_id:=(response->>'id')::uuid;
  if draft_id is null or exists(select 1 from public.workspace_approval_requests where entity_id=draft_id::text) then
   raise exception 'WhatsApp high impact created no draft or directly requested approval: % %',review_action,response; end if;
  if public.main_workspace_wa_business(null,null,link_key,event_key,'confirm',jsonb_build_object('id',draft_id))->>'ok' is distinct from 'false'
   or public.main_workspace_wa_request_review(workspace_b,second_user,draft_id)->>'ok' is distinct from 'false' then
   raise exception 'Unauthorized high impact action accepted'; end if;
  response:=public.main_workspace_wa_request_review(workspace_a,actor,draft_id);
  approval_id:=(response->>'request_id')::uuid;
  if approval_id is null or not exists(select 1 from public.workspace_approval_requests where id=approval_id
    and status='pending' and approval_snapshot->>'operation'=review_action) then raise exception 'Approval request missing: %',response; end if;
  if public.main_workspace_wa_request_review(workspace_a,actor,draft_id)->>'request_id' is distinct from approval_id::text then
   raise exception 'Approval request replay duplicated'; end if;
  if public.main_workspace_decide_approval_v2(workspace_a,actor,approval_id,'approve')->>'reason' is distinct from 'self_approval_blocked'
   or public.main_workspace_decide_approval_v2(workspace_a,second_user,approval_id,'approve','Fixture review')->>'ok' is distinct from 'true'
   or exists(select 1 from public.workspace_approval_requests where id=approval_id and consumed_at is not null) then
   raise exception 'Approval decision executed or self approval succeeded'; end if;
 end loop;

 response:=public.main_workspace_wa_tool(link_key,event_key,'document_preview','{"file_fingerprint":"hashed-fixture","media_source_id":"123456789","media_mime":"application/pdf","amount":450,"date":"2026-11-04"}');
 if response->>'ok' is distinct from 'true' then raise exception 'Fixture draft failed'; end if;
 draft_id:=(response->>'id')::uuid;
 if public.main_workspace_wa_vault(workspace_b,second_user,draft_id)->>'ok' is distinct from 'false' then
  raise exception 'Foreign workspace obtained media source';
 end if;
 if public.main_workspace_wa_vault(workspace_a,actor,draft_id)->>'media_id' is distinct from '123456789' then
  raise exception 'Original is unavailable for the confirmed Vault save';
 end if;
 if public.main_workspace_wa_vault(workspace_a,actor,draft_id,workspace_a||'/nova-wa/fixture',40,repeat('d',64))->>'created' is distinct from 'true'
   or public.main_workspace_wa_vault(workspace_a,actor,draft_id,workspace_a||'/nova-wa/duplicate',40,repeat('d',64))->>'created' is distinct from 'false' then
  raise exception 'Explicit Vault save did not persist exactly once';
 end if;

 if public.main_workspace_wa_tool(link_key,event_key,'document_preview','{"file_fingerprint":"hashed-fixture","amount":450}')->>'error'
   is distinct from 'POSSIBLE_DUPLICATE' then raise exception 'Duplicate document draft accepted'; end if;

 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'preview',
  '{"action":"create_lead","details":{"name":"Sharma Trading","phone":"+919876543210","requirement":"50 pieces"}}');
 draft_id:=(response->>'id')::uuid;
 if draft_id is null or exists(select 1 from public.leads where workspace_id=workspace_a and name='Sharma Trading')
 then raise exception 'Lead written before confirmation: %',response; end if;
 if public.main_workspace_wa_business(workspace_a,second_user,null,null,'confirm',jsonb_build_object('id',draft_id))->>'ok'
  is distinct from 'false' then raise exception 'Foreign actor confirmed draft'; end if;
 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'confirm',jsonb_build_object('id',draft_id));
 select id into crm_lead_key from public.leads where workspace_id=workspace_a and owner_id=actor and name='Sharma Trading' and currency_code='INR';
 if response->>'ok' is distinct from 'true' or crm_lead_key is null then raise exception 'Lead not verified: %',response; end if;
 if public.main_workspace_wa_business(null,null,link_key,event_key,'confirm',jsonb_build_object('id',draft_id))->>'ok'
  is distinct from 'false' then raise exception 'Lead confirmation replayed'; end if;

 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'preview',
  '{"action":"add_lead_note","details":{"lead":"Sharma Trading","body":"Asked for a revised quote"}}');
 draft_id:=(response->>'id')::uuid;
 if draft_id is null then raise exception 'CRM note not drafted: %',response; end if;
 perform public.main_workspace_wa_app(workspace_a,actor,'edit_draft',null,draft_id,
  '{"lead":"Sharma Trading","body":"Asked for a call tomorrow"}');
 if public.main_workspace_wa_business(null,null,link_key,event_key,'confirm',jsonb_build_object('id',draft_id))->>'error'
  is distinct from 'DRAFT_CHANGED' then raise exception 'Old button approved changed note'; end if;
 response:=public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from public.lead_activities a
  where a.workspace_id=workspace_a and a.lead_id=crm_lead_key and a.body='Asked for a call tomorrow' and a.created_by=actor)
 then raise exception 'Corrected CRM note did not save: %',response; end if;

 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'document',
  '{"kind":"business_card","party":"Kumar Studio","phone":"+919876543213","confidence":"high"}');
 draft_id:=(response->>'id')::uuid;
 response:=public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from public.leads l
  where l.workspace_id=workspace_a and l.owner_id=actor and l.name='Kumar Studio' and l.phone='+919876543213')
 then raise exception 'Reviewed business card not saved: %',response; end if;

 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'document',
  '{"kind":"payment","direction":"paid","party":"Local courier","amount":450.25,"currency":"INR","date":"2026-11-04","reference":"UPI-014677","confidence":"high"}');
 draft_id:=(response->>'id')::uuid;
 if draft_id is null then raise exception 'Expense draft missing: %',response; end if;
 if public.main_workspace_wa_business(null,null,link_key,event_key,'confirm',jsonb_build_object('id',draft_id))->>'error'
  is distinct from 'OPEN_IN_APP' then raise exception 'Media confirmation bypassed app review'; end if;
 response:=public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id));
 if response->>'ok' is distinct from 'true' then raise exception 'Reviewed expense not recorded: %',response; end if;
 if (select count(*) from global.expenses e where e.workspace_id=expense_workspace and e.amount_minor=45025 and e.reference='UPI-014677')<>1
 or not exists(select 1 from global.journal_entries j where j.workspace_id=expense_workspace and j.source_type='expense')
 then raise exception 'Expense not recorded in the canonical ledger'; end if;

 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'document',
  '{"kind":"payment","direction":"paid","party":"Local courier","amount":450.25,"currency":"INR","date":"2026-11-04","reference":"UPI-014677","confidence":"high"}');
 draft_id:=(response->>'id')::uuid;
 if public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id))->>'error'
  is distinct from 'POSSIBLE_DUPLICATE' then raise exception 'Duplicate reached ledger'; end if;

 insert into global.products(workspace_id,name,sku,unit,sale_price_minor,purchase_cost_minor,currency_code,created_by)
 values(expense_workspace,'WhatsApp fixture product','WA-SKU','pcs',15000,10000,'INR',actor);
 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'document',
  '{"kind":"supplier_bill","party":"Test Supplier","amount":210,"currency":"INR","date":"2026-11-04","confidence":"high"}');
 draft_id:=(response->>'id')::uuid;
 if draft_id is null then raise exception 'Supplier bill draft missing: %',response; end if;
 if public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id))->>'error'
  is distinct from 'INVALID_DETAILS' then raise exception 'Unreviewed tax and quantities accepted'; end if;
 perform public.main_workspace_wa_app(workspace_a,actor,'edit_draft',null,draft_id,
  '{"party":"Test Supplier","amount":"210","currency":"INR","date":"2026-11-04","supplier_invoice_number":"BILL-204","product_sku":"WA-SKU","quantity":"2","subtotal":"200","tax":"10","recoverable_tax":"0"}');
 response:=public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from global.purchase_bills b
  where b.workspace_id=expense_workspace and b.supplier_invoice_number='BILL-204' and b.status='draft' and b.total_minor=21000)
  or exists(select 1 from global.journal_entries j where j.workspace_id=expense_workspace and j.source_type='purchase')
 then raise exception 'Supplier bill was not saved as an unposted draft: %',response; end if;

 insert into global.invoices(workspace_id,invoice_number,status,currency_code,issue_date,subtotal_minor,total_minor,created_by)
 values(expense_workspace,'WA-INV-001','issued','INR','2026-11-01',80000,80000,actor);
 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'document',
  '{"kind":"payment","direction":"received","amount":800,"currency":"INR","date":"2026-11-04","reference":"UPI-887766","confidence":"high"}');
 draft_id:=(response->>'id')::uuid;
 if draft_id is null then raise exception 'Receipt draft missing: %',response; end if;
 if public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id))->>'error'
  is distinct from 'INVOICE_MISMATCH' then raise exception 'Receipt request without a matched invoice allowed'; end if;
 perform public.main_workspace_wa_app(workspace_a,actor,'edit_draft',null,draft_id,
  '{"amount":"800","currency":"INR","date":"2026-11-04","reference":"UPI-887766","invoice_number":"WA-INV-001"}');
 response:=public.main_workspace_wa_business(workspace_a,actor,null,null,'confirm',jsonb_build_object('id',draft_id));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from global.approval_requests r
  where r.workspace_id=expense_workspace and r.action_type='invoice.payment.record' and r.status='pending'
   and r.payload->>'reference'='UPI-887766')
  or exists(select 1 from global.invoice_payments p where p.workspace_id=expense_workspace)
 then raise exception 'Receipt should request approval without posting a payment: %',response; end if;

 response:=public.main_workspace_wa_business(null,null,link_key,event_key,'preview',
  '{"action":"create_lead","details":{"name":"Draft with role change"}}');
 pending_lead:=(response->>'id')::uuid;
 if pending_lead is null then raise exception 'Role downgrade fixture missing: %',response; end if;

 perform public.main_workspace_wa_app(workspace_b,second_user,'start',repeat('c',64));
 perform public.main_workspace_wa_receive(sender,repeat('7',64),'link',repeat('c',64),'+••••1234',false);
 second_link:=(public.main_workspace_wa_app(workspace_b,second_user,'status')#>>'{connection,id}')::uuid;
 if public.main_workspace_wa_app(workspace_b,second_user,'confirm',null,second_link)->>'error' is distinct from 'NUMBER_ALREADY_LINKED' then
  raise exception 'Second user took the number';
 end if;
 response:=public.main_workspace_wa_transaction(workspace_a,actor,'request',txn_key,txn_details);
 approval_id:=(response->>'request_id')::uuid;
 if approval_id is null then raise exception 'Transaction approval was not created: %',response; end if;
 if public.main_workspace_wa_transaction(workspace_a,actor,'claim',approval_id,txn_details)->>'error' is distinct from 'APPROVED_TRANSACTION_REQUIRED' then
  raise exception 'Unapproved send allowed';
 end if;
 if public.main_workspace_decide_approval_v2(workspace_a,actor,approval_id,'approve')->>'reason' is distinct from 'self_approval_blocked' then
  raise exception 'Self-approval succeeded';
 end if;
 response:=public.main_workspace_decide_approval_v2(workspace_a,second_user,approval_id,'approve','Test consent verified');
 if response->>'ok' is distinct from 'true' then raise exception 'Independent approval failed: %',response; end if;
 if public.main_workspace_wa_transaction(workspace_a,actor,'claim',approval_id,txn_details||'{"phone":"+911111111111"}')->>'error'
  is distinct from 'APPROVED_TRANSACTION_REQUIRED' then raise exception 'Changed recipient passed approval'; end if;
 if public.main_workspace_wa_transaction(workspace_a,actor,'claim',approval_id,txn_details)->>'ok' is distinct from 'true' then
  raise exception 'Approved transaction could not be claimed';
 end if;
 if public.main_workspace_wa_transaction(workspace_a,actor,'claim',approval_id,txn_details)->>'ok' is distinct from 'false' then
  raise exception 'Approved send replayed';
 end if;

 insert into public.nova_wa_events(workspace_id,created_by,sender_hash,event_hash,kind,counted)
 values(workspace_a,second_user,repeat('a',64),repeat('8',63)||'a','accepted',true);
 update public.workspace_members set role='storekeeper' where workspace_id=workspace_a and user_id=actor;
 if public.main_workspace_wa_business(null,null,link_key,event_key,'confirm',jsonb_build_object('id',pending_lead))->>'error'
  is distinct from 'ACCESS_DENIED' then raise exception 'Held confirmation bypassed current role'; end if;
 if public.main_workspace_wa_app(workspace_a,actor,'status')->>'messages' is distinct from '1' then
  raise exception 'Staff usage exposed another user''s message';
 end if;
 insert into public.workspace_permission_overrides(workspace_id,role,permission_key,effect,set_by)
 values(workspace_a,'storekeeper','tasks.write','deny',second_user);
 if public.main_workspace_wa_tool(link_key,event_key,'task_preview','{"title":"Blocked"}')->>'error' is distinct from 'ACCESS_DENIED' then
  raise exception 'Role downgrade retained write access';
 end if;
 update public.workspace_members set status='removed' where workspace_id=workspace_a and user_id=actor;
 perform public.main_workspace_wa_receive(sender,repeat('8',64),'message',null,null,false);
 if exists(select 1 from public.nova_wa_links where id=link_key and state='linked') then raise exception 'Removed member retained link'; end if;
 if public.main_workspace_wa_app(workspace_b,second_user,'confirm',null,second_link)->>'ok' is distinct from 'true' then
  raise exception 'New owner could not link after automatic revocation';
 end if;
 perform public.main_workspace_wa_app(workspace_a,second_user,'start',repeat('d',64));
 perform public.main_workspace_wa_receive(sender,repeat('9',64),'link',repeat('d',64),'+••••1234',false);
 link_key:=(public.main_workspace_wa_app(workspace_a,second_user,'status')#>>'{connection,id}')::uuid;
 if public.main_workspace_wa_app(workspace_a,second_user,'confirm',null,link_key)->>'ok' is distinct from 'true' then
  raise exception 'Active workspace switch failed';
 end if;
 -- Exercise limits with distinct event IDs and the real reservation RPC.
 if public.main_workspace_wa_receive(repeat('a',64),md5('unknown-one')||md5('unknown-one'),'message',null,null,false)->>'kind' is distinct from 'unknown'
  or public.main_workspace_wa_receive(repeat('a',64),md5('unknown-two')||md5('unknown-two'),'message',null,null,false) is not null then
  raise exception 'Unknown sender hourly limit failed'; end if;
 for i in 1..6 loop
  response:=public.main_workspace_wa_receive(repeat('c',64),repeat(md5('cut-'||i),2),'link',null,'+••••1234',false);
  if (i<=5 and response->>'kind' is distinct from 'invalid_link') or (i=6 and response is not null) then
   raise exception 'Rejected linking hourly limit failed at %',i; end if;
 end loop;
 for i in 1..9 loop
  response:=public.main_workspace_wa_receive(sender,repeat(md5('media-cap-'||i),2),'message',null,null,true);
  if i<=8 then
   fixture_event:=(response->>'event')::uuid;
   if fixture_event is null or public.main_workspace_wa_tool(link_key,fixture_event,'reserve_media')->>'ok' is distinct from 'true' then
    raise exception 'Media reservation failed before cap at %',i; end if;
  elsif response is not null then raise exception 'Ninth media message was accepted'; end if;
 end loop;
 if (select sum(token_units) from public.nova_wa_events where workspace_id=workspace_a and counted)<>65536 then
  raise exception 'Token reservations did not reach daily cap'; end if;
 insert into public.nova_wa_events(workspace_id,created_by,sender_hash,event_hash,kind,counted,media)
 values(workspace_a,second_user,sender,repeat(md5('token-cap-extra'),2),'accepted',true,true) returning id into fixture_event;
 if public.main_workspace_wa_tool(link_key,fixture_event,'reserve_media')->>'ok' is distinct from 'false' then
  raise exception 'OCR token cap was exceeded'; end if;
 select count(*) into sent_count from public.nova_wa_events where workspace_id=workspace_a and counted;
 for i in sent_count+1..61 loop
  response:=public.main_workspace_wa_receive(sender,repeat(md5('message-cap-'||i),2),'message',null,null,false);
  if (i<=60 and response->>'kind' is distinct from 'linked') or (i=61 and response is not null) then
   raise exception 'Daily message cap failed at %',i; end if;
 end loop;
 if (select count(*) from pg_policies where schemaname='public' and policyname='workspace_service_only'
   and tablename in ('invoice_share_links','invoice_share_rate_limits','whatsapp_delivery_logs') and permissive='RESTRICTIVE') <> 3 then
  raise exception 'Missing explicit restrictive RLS policy'; end if;

 update public.subscriptions set expires_at=now()-interval '1 hour',grace_until=null where workspace_id=workspace_a;
 perform public.main_workspace_wa_receive(sender,repeat('f',64),'message',null,null,false);
 if exists(select 1 from public.nova_wa_links where id=link_key and state='linked') then raise exception 'Lapsed plan retained link'; end if;

end $$;

rollback;
