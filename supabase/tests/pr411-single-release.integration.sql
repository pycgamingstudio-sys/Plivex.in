-- Synthetic Main Workspace books. No hosted service is used.
begin;
do $$
declare
 w constant text:='pr411-synthetic-release'; other_w constant text:='pr411-cross-tenant';
 a constant uuid:='41100000-0000-4000-8000-000000000001'; b constant uuid:='41100000-0000-4000-8000-000000000002';
 ledger constant uuid:='41100000-0000-4000-8000-000000000003';
 pan constant text:='ABCPX1234D'; expense uuid; cash uuid; receivable uuid; gains uuid; revenue uuid; liability uuid;
 entity_id uuid; sibling uuid; match_j uuid; first_line uuid; second_line uuid; first_j uuid; second_j uuid; foreign_j uuid; sale_j uuid; cash_j uuid; sett_j uuid; issued uuid;
 asset_id uuid; cash_position uuid; draft_j uuid; approval_id uuid; rule_id uuid; fixture_event_id uuid; rule_row uuid; previous_allocation uuid;
 result jsonb; lines jsonb; short_period jsonb; blocked boolean:=false;
begin
 perform set_config('session_replication_role','replica',true);
 insert into auth.users(id,email) values(a,'release-a@example.test'),(b,'release-b@example.test');
 perform set_config('session_replication_role','origin',true);
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.jwt.claim.sub',a::text,true);
 insert into public.profiles(id,email,role,workspace_id,full_name) values(a,'release-a@example.test','admin',w,'Release A'),(b,'release-b@example.test','admin',w,'Release B');
 insert into global.workspaces(id,name,country_code,locale_code,currency_code,created_by) values(ledger,'Synthetic Books','IN','en-IN','INR',a);
 insert into global.workspace_members(workspace_id,user_id,role,status) values(ledger,a,'owner','active'),(ledger,b,'admin','active');
 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by,legacy_global_workspace_id)
 values(w,'IN','en-IN','INR',a,ledger),(other_w,'IN','en-IN','INR',b,null);
 insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
 values(a,'release-a@example.test',w,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(w||a,w,a,a,'release-a@example.test','Owner','admin','active'),(w||b,w,b,a,'release-b@example.test','Independent reviewer','admin','active');
 perform public.main_workspace_seed_default_chart_accounts(w);
 select id into strict cash from public.accounting_accounts where workspace_id=w and code='1010';
 select id into strict receivable from public.accounting_accounts where workspace_id=w and code='1100';
 select id into strict gains from public.accounting_accounts where workspace_id=w and code='4100';
 select id into strict revenue from public.accounting_accounts where workspace_id=w and code='4000';
 select id into strict liability from public.accounting_accounts where workspace_id=w and code='2100';
 select id into strict expense from public.accounting_accounts where workspace_id=w and code='6000';
 select id into strict entity_id from global.legal_entities where workspace_id=ledger and is_default;
 if has_function_privilege('anon','public.main_workspace_tds_threshold(text,uuid,text,jsonb)','execute')
  or has_function_privilege('authenticated','public.main_workspace_fx_asset(text,uuid,text,jsonb)','execute')
  or has_table_privilege('authenticated','public.workspace_journal_entity_allocations','select') then raise exception 'Finance RPC or table exposed to clients'; end if;

 for i in 1..2 loop
  lines:=jsonb_build_array(jsonb_build_object('account_id',expense,'debit',case i when 1 then 48000 else 7000 end),
    jsonb_build_object('account_id',cash,'credit',case i when 1 then 48000 else 7000 end));
  result:=public.main_workspace_create_journal_entry(w,make_date(2026,11,2*i),'Synthetic contractor bill '||i,'INR',lines,gen_random_uuid());
  if i=1 then first_j:=(result->>'entry_id')::uuid; else second_j:=(result->>'entry_id')::uuid; end if;
  result:=public.main_workspace_post_journal_entry(w,(result->>'entry_id')::uuid);
  if result->>'ok' is distinct from 'true' then raise exception 'Fixture journal failed: %',result; end if;
 end loop;
 result:=public.main_workspace_tds_threshold(w,a,'draft','{"rule_key":"contractor_example","effective_from":"2026-04-01","effective_until":"2027-03-31","official_source":"Synthetic accountant fixture","rate_bps":200,"annual_threshold_minor":5000000,"threshold_is_inclusive":false,"calculation_basis":"annual_total","alert_bps":9000}');
 rule_id:=(result#>>'{rule,id}')::uuid;
 if rule_id is null then raise exception 'TDS rule fixture failed %',result; end if;
 result:=public.main_workspace_tds_threshold(w,a,'preview',jsonb_build_object('rule_key','contractor_example','pan',pan,'journal_id',first_j));
 if result->>'alert' is distinct from 'approaching_threshold' or result->>'status' is distinct from 'draft' then raise exception 'TDS draft preview %',result; end if;
 if public.main_workspace_tds_threshold(w,a,'record',jsonb_build_object('rule_key','contractor_example','pan',pan,'journal_id',first_j))->>'reason' is distinct from 'accountant_verification_required'
  or public.main_workspace_tds_threshold(w,a,'verify',jsonb_build_object('rule_id',rule_id))->>'ok' is distinct from 'false' then raise exception 'Draft or self-verified TDS could be recorded'; end if;
 if public.main_workspace_tds_threshold(w,b,'verify',jsonb_build_object('rule_id',rule_id))->>'ok' is distinct from 'true' then raise exception 'Independent verification failed'; end if;
 perform public.main_workspace_tds_threshold(w,a,'record',jsonb_build_object('rule_key','contractor_example','pan',pan,'journal_id',first_j));
 result:=public.main_workspace_tds_threshold(w,a,'record',jsonb_build_object('rule_key','contractor_example','pan',pan,'journal_id',second_j));
 if result->>'deduction_minor' is distinct from '110000' or result->>'prior_minor' not in ('4800000','4800000.0000') or result#>>'{prior_journal_ids,0}' is distinct from first_j::text then
  raise exception 'TDS annual crossing lost its ledger trace %',result; end if;
 if public.main_workspace_tds_threshold(w,a,'record',jsonb_build_object('rule_key','contractor_example','pan',pan,'journal_id',second_j))->>'duplicate' is distinct from 'true' then raise exception 'TDS retry duplicated review'; end if;
 if public.main_workspace_tds_threshold(other_w,a,'list','{}')->>'ok' is distinct from 'false' then raise exception 'TDS crossed workspace'; end if;

 execute 'set local role service_role';
 if public.main_workspace_tds_threshold(w,a,'list','{}')->>'ok' is distinct from 'true' then raise exception 'TDS service role could not list'; end if;
 execute 'reset role';
 short_period:='{"from":"2026-11-02","to":"2026-11-04","presentation":"GBP"}';
 result:=public.main_workspace_entity_allocation(w,a,'report',short_period);
 if result->>'missing_allocations' is distinct from '2' or result->>'missing_rates' is distinct from '2' or result->'accounts'<>'[]'::jsonb then raise exception 'Incomplete consolidation exposed totals %',result; end if;
 if public.main_workspace_entity_allocation(other_w,a,'allocate',jsonb_build_object('journal_id',first_j,'entity_id',entity_id,'reason','Synthetic reason'))->>'ok' is distinct from 'false' then raise exception 'Allocation crossed workspace'; end if;
 perform public.main_workspace_entity_allocation(w,a,'allocate',jsonb_build_object('journal_id',first_j,'entity_id',entity_id,'reason','Synthetic reason'));
 perform public.main_workspace_entity_allocation(w,a,'allocate',jsonb_build_object('journal_id',second_j,'entity_id',entity_id,'reason','Synthetic reason'));
 insert into public.workspace_fx_rates(workspace_id,from_currency,to_currency,rate,effective_date,source,created_by)
 values(w,'INR','GBP',0.01,'2026-11-04','Approved synthetic rate',a),(w,'USD','INR',80,'2026-11-04','Opening fixture',a),
 (w,'USD','INR',84,'2026-11-20','Dated close fixture',a),(w,'USD','GBP',0.8,'2026-11-04','Dated USD translation',a);
 insert into public.journal_entries(workspace_id,entry_number,entry_date,description,currency_code,idempotency_key,request_fingerprint,created_by)
 values(w,'SYNTH-MIXED','2026-11-04','Synthetic imported USD ledger','USD',gen_random_uuid(),md5('mixed-fixture'),a) returning id into foreign_j;
 insert into public.journal_entry_lines(workspace_id,entry_id,account_id,debit,credit) values(w,foreign_j,expense,100,0),(w,foreign_j,cash,0,100);
 perform public.main_workspace_post_journal_entry(w,foreign_j);
 perform public.main_workspace_entity_allocation(w,a,'allocate',jsonb_build_object('journal_id',foreign_j,'entity_id',entity_id,'reason','Synthetic USD allocation'));
 result:=public.main_workspace_entity_allocation(w,a,'report',short_period);
 if result->>'complete' is distinct from 'true' or not exists(select 1 from jsonb_array_elements(result->'accounts') v
  where v->>'code'='6000' and (v->>'debit')::numeric=630) then raise exception 'Mixed-currency consolidation adds incorrectly %',result; end if;
 if not exists(select 1 from jsonb_array_elements(result->'journals') v where v->>'id'=foreign_j::text and (v->>'rate')::numeric=0.8)
  then raise exception 'Report omitted explicit rate'; end if;

 insert into global.legal_entities(workspace_id,legal_name,country_code,base_currency_code,default_tax_jurisdiction_id,created_by)
 values(ledger,'Second synthetic entity','IN','INR','IN',a) returning id into sibling;
 lines:=jsonb_build_array(jsonb_build_object('account_id',expense,'debit',8000),jsonb_build_object('account_id',cash,'credit',8000));
 result:=public.main_workspace_create_journal_entry(w,'2026-11-04','Opposing synthetic group leg','INR',lines,gen_random_uuid()); match_j:=(result->>'entry_id')::uuid;
 perform public.main_workspace_post_journal_entry(w,match_j);
 perform public.main_workspace_entity_allocation(w,a,'allocate',jsonb_build_object('journal_id',match_j,'entity_id',sibling,'reason','Synthetic other entity leg'));
 select id into strict first_line from public.journal_entry_lines where entry_id=foreign_j and credit>0;
 select id into strict second_line from public.journal_entry_lines where entry_id=match_j and debit>0;
 result:=public.main_workspace_entity_allocation(w,a,'eliminate',short_period||jsonb_build_object('first_journal',foreign_j,'second_journal',match_j,
  'first_line',first_line,'second_line',second_line,'reference','Synthetic intercompany USD to INR'));
 if result->>'ok' is distinct from 'true' then raise exception 'Mixed-currency elimination failed %',result; end if;
 result:=public.main_workspace_entity_allocation(w,a,'report',short_period);
 if not exists(select 1 from jsonb_array_elements(result->'accounts') x where x->>'code'='6000' and (x->>'debit')::numeric=550)
  or (select count(*) from jsonb_array_elements(result->'contributions') x where x->>'eliminated'='true')<>4 then
  raise exception 'Consolidated elimination changed none or incorrect entries %',result; end if;

 select id into strict previous_allocation from public.workspace_journal_entity_allocations x where x.workspace_id=w and x.journal_id=match_j;
 result:=public.main_workspace_entity_allocation(w,a,'reallocate',jsonb_build_object('journal_id',match_j,'entity_id',entity_id,
  'prior_allocation_id',previous_allocation,'reason','Corrected accountant allocation'));
 if result->>'ok' is distinct from 'true' or (select count(*) from public.workspace_journal_entity_allocations x where x.workspace_id=w and x.journal_id=match_j)<>2
  then raise exception 'Entity correction overwrote history or was rejected %',result; end if;
 result:=public.main_workspace_entity_allocation(w,a,'report',short_period);
 if not exists(select 1 from jsonb_array_elements(result->'eliminations') x where x->>'current_pair'='false') or
  not exists(select 1 from jsonb_array_elements(result->'accounts') x where x->>'code'='6000' and (x->>'debit')::numeric=710) then
  raise exception 'Changed entity silently retained an obsolete elimination %',result; end if;

 insert into public.business_profile(workspace_id,name,gstin) values(w,'Fixture seller','27ABCDE1234F1Z5');
 insert into public.invoices(workspace_id,number,issue_date,currency,status,is_draft,subtotal,total,tax_value,igst,created_by,invoice_snapshot)
 values(w,'GST-100','2026-11-10','INR','Pending',false,1000,1180,180,180,a,
  '{"business":{"gstin":"27ABCDE1234F1Z5"},"globalTax":{"placeOfSupply":"29"}}') returning id into issued;
 insert into public.invoice_items(invoice_id,description,quantity,rate,gst_rate,hsn_sac_code,unit_code) values(issued,'Synthetic shirt',10,100,18,'610910','PCS');
 execute 'set local role service_role';
 result:=public.main_workspace_gstr1_portal_sources(w,a,'2026-11-01','2026-11-30',
  '{"verified":true,"from":"2026-04-01","to":"2027-03-31","b2clThresholdMinor":10000000,"source":"Synthetic reviewed classification"}');
 execute 'reset role';
 if result->>'ok' is distinct from 'true' or not exists(select 1 from jsonb_array_elements(result->'documents') d
  where d->>'id'=issued::text and (d->>'journalTotal')::numeric=1180 and (d->>'journalTax')::numeric=180) then raise exception 'GST row missing its journal %',result; end if;
 if public.main_workspace_gstr1_portal_sources(other_w,a,'2026-11-01','2026-11-30','{}')->>'ok' is distinct from 'false' then raise exception 'GST exposed a foreign workspace'; end if;

 lines:=jsonb_build_array(jsonb_build_object('account_id',receivable,'debit',8000),jsonb_build_object('account_id',revenue,'credit',8000));
 result:=public.main_workspace_create_journal_entry(w,'2026-11-04','Foreign receivable issue','INR',lines,gen_random_uuid()); sale_j:=(result->>'entry_id')::uuid;
 perform public.main_workspace_post_journal_entry(w,sale_j);
 lines:=jsonb_build_array(jsonb_build_object('account_id',cash,'debit',4000),jsonb_build_object('account_id',revenue,'credit',4000));
 result:=public.main_workspace_create_journal_entry(w,'2026-11-04','Foreign cash deposit','INR',lines,gen_random_uuid()); cash_j:=(result->>'entry_id')::uuid;
 perform public.main_workspace_post_journal_entry(w,cash_j);
 lines:=jsonb_build_array(jsonb_build_object('account_id',cash,'debit',4250),jsonb_build_object('account_id',receivable,'credit',4250));
 result:=public.main_workspace_create_journal_entry(w,'2026-11-26','Foreign receivable settlement','INR',lines,gen_random_uuid()); sett_j:=(result->>'entry_id')::uuid;
 perform public.main_workspace_post_journal_entry(w,sett_j);
 result:=public.main_workspace_fx_asset(w,a,'open',jsonb_build_object('journal_id',sale_j,'asset_account_id',receivable,'asset_type','receivable','foreign_currency','USD','foreign_minor',10000,'reference','Synthetic USD receivable'));
 asset_id:=(result->>'id')::uuid;
 result:=public.main_workspace_fx_asset(w,a,'open',jsonb_build_object('journal_id',cash_j,'asset_account_id',cash,'asset_type','cash','foreign_currency','USD','foreign_minor',5000,'reference','Synthetic USD deposit'));
 cash_position:=(result->>'id')::uuid;
 result:=public.main_workspace_fx_asset(w,a,'preview',jsonb_build_object('position_id',cash_position,'event_type','close','event_date','2026-11-20'));
 if result->>'unrealized_change_minor' is distinct from '20000' then raise exception 'Cash valuation using wrong rate %',result; end if;
 result:=public.main_workspace_fx_asset(w,a,'record',jsonb_build_object('position_id',asset_id,'event_type','close','event_date','2026-11-20','gain_account_id',gains));
 if result->>'reason' is distinct from 'configure_journal_post_approval_policy_for_adjustment' then raise exception 'Missing approval policy was accepted %',result; end if;
 insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
 values(w,'journal.post',true,0,'INR',array['admin'::app_role],24,'admin',true,a,a),
 (w,'invoice.issue',true,0,'INR',array['admin'::app_role],24,'admin',true,a,a);
 execute 'set local role service_role';
 result:=public.main_workspace_fx_asset(w,a,'record',jsonb_build_object('position_id',asset_id,'event_type','close','event_date','2026-11-20','gain_account_id',gains));
 execute 'reset role';
 draft_j:=(result->>'adjustment_journal_id')::uuid; approval_id:=(result->>'approval_request_id')::uuid;
 if draft_j is null or approval_id is null or result->>'unrealized_change_minor' is distinct from '40000'
  or (select sum(debit)-sum(credit) from public.journal_entry_lines where entry_id=draft_j)<>0 then raise exception 'Unrealized close journal failed %',result; end if;
 begin
  perform public.main_workspace_post_journal_entry(w,draft_j);
 exception when insufficient_privilege then blocked:=true; end;
 if not blocked then raise exception 'Unapproved FX draft was posted'; end if;
 result:=public.main_workspace_decide_approval_v2(w,b,approval_id,'approve','Verified source rate and account');
 if result->>'ok' is distinct from 'true' then raise exception 'FX approval failure %',result; end if;
 result:=public.main_workspace_post_journal_entry(w,draft_j);
 if result->>'ok' is distinct from 'true' then raise exception 'Approved FX posting failed %',result; end if;
 result:=public.main_workspace_fx_asset(w,a,'preview',jsonb_build_object('position_id',asset_id,'event_type','settle','journal_id',sett_j,'foreign_minor',5000));
 if (result->>'realized_since_last_carrying_minor')::numeric is distinct from 5000::numeric or (result->>'realized_vs_historical_minor')::numeric is distinct from 25000::numeric then raise exception 'Realized settlement did not tie back to the ledger %',result; end if;
 if public.main_workspace_fx_asset(other_w,a,'list','{}')->>'ok' is distinct from 'false' then raise exception 'FX crossed workspace'; end if;

 insert into public.workspace_automation_rules(workspace_id,name,event_type,trigger_type,conditions,action_type,action_config,created_by)
 values(w,'Synthetic invoice review','business.contract_signed','event','{"status_equals":"signed"}','create_task','{"approval_review":"invoice_issue"}',a) returning id into rule_row;
 insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload)
 values(w,'business.contract_signed','business_activity','synthetic-contract','pr411:contract:one','{"status":"signed"}') returning id into fixture_event_id;
 perform public.process_main_workspace_automation_events(50);
 if (select count(*) from public.workspace_approval_requests where workspace_id=w and entity_type='automation_review' and approval_snapshot->>'source_event_id'=fixture_event_id::text)<>1
  or not exists(select 1 from public.workspace_automation_runs ar where ar.rule_id=rule_row and ar.event_id=fixture_event_id and ar.status='completed') then raise exception 'Approval automation missing request or run evidence'; end if;
 insert into public.workspace_event_outbox(workspace_id,event_type,entity_type,entity_id,dedupe_key,payload)
 values(w,'business.contract_signed','business_activity','synthetic-ignored','pr411:contract:two','{"status":"draft"}') returning id into fixture_event_id;
 perform public.process_main_workspace_automation_events(50);
 if (select count(*) from public.workspace_approval_requests where workspace_id=w and entity_type='automation_review')<>1  then raise exception 'Approval automation duplicated a request'; end if;
 if not exists(select 1 from public.workspace_automation_runs ar where ar.rule_id=rule_row and ar.event_id=fixture_event_id and ar.status='skipped')
  or (select count(*) from public.workspace_event_outbox x where x.workspace_id=w and x.event_type='business.contract_signed')<>2 then
  raise exception 'Approval review ignored a trigger condition or emitted a recursive event'; end if;
end $$;
rollback;
