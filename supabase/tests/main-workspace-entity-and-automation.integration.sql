\set ON_ERROR_STOP on
begin;

do $$
declare
  v_workspace constant text := 'workspace-entity-close-regression';
  v_ledger constant uuid := '77777777-7777-4777-8777-777777777777';
  v_owner constant uuid := '66666666-6666-4666-8666-666666666666';
  v_manager constant uuid := '88888888-8888-4888-8888-888888888888';
  v_approver constant uuid := 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2';
  v_member uuid;
  v_approver_member uuid;
  v_entity_a uuid;
  v_entity_b uuid;
  v_entity_foreign uuid;
  v_branch uuid;
  v_first uuid;
  v_second uuid;
  v_foreign uuid;
  v_result jsonb;
  v_lead uuid;
  v_second_lead uuid;
  v_task uuid;
  v_second_task uuid;
  v_revoked_lead uuid;
  v_revoked_task uuid;
  v_new_lead uuid;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  insert into public.profiles(id,email,full_name,role,workspace_id) values
    (v_owner,'entity-owner@example.test','Entity Owner','admin',v_workspace),
    (v_manager,'entity-manager@example.test','Entity Manager','manager',v_workspace),
    (v_approver,'entity-approver@example.test','Entity Approver','admin',v_workspace)
    on conflict(id) do update set role=excluded.role,workspace_id=excluded.workspace_id;
  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by,legacy_global_workspace_id)
    values(v_workspace,'GB','en-GB','GBP',v_owner,v_ledger);
  insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
    values(v_owner,'entity-owner@example.test',v_workspace,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status,scope_mode)
    values
      (v_workspace||':owner',v_workspace,v_owner,v_owner,'entity-owner@example.test','Entity Owner','admin','active','all'),
      (v_workspace||':manager',v_workspace,v_manager,v_owner,'entity-manager@example.test','Entity Manager','manager','active','restricted'),
      (v_workspace||':approver',v_workspace,v_approver,v_owner,'entity-approver@example.test','Entity Approver','admin','active','all')
    on conflict do nothing;
  select id into strict v_member from public.workspace_members where workspace_id=v_workspace and user_id=v_manager;
  select id into strict v_entity_a from global.legal_entities where workspace_id=v_ledger and is_default;
  insert into global.legal_entities(workspace_id,legal_name,country_code,base_currency_code,default_tax_jurisdiction_id,created_by)
    values(v_ledger,'Entity peer','GB','GBP','GB',v_owner) returning id into v_entity_b;
  insert into global.workspace_branches(workspace_id,branch_code,name,legal_entity_id,created_by)
    values(v_ledger,'TEST-EAST','East',v_entity_a,v_owner) returning id into v_branch;
  insert into public.workspace_member_scope_grants(workspace_id,member_id,scope_type,scope_id,created_by)
    values(v_workspace,v_member,'branch',v_branch::text,v_owner);

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  insert into global.journal_entries(workspace_id,entry_date,currency_code,memo,legal_entity_id,branch_id,idempotency_key,request_fingerprint,posted_by)
    values(v_ledger,'2026-12-02','GBP','Interentity dedicated sale',v_entity_a,v_branch,gen_random_uuid(),md5('entity-a'),v_owner)
    returning id into v_first;
  insert into global.journal_entries(workspace_id,entry_date,currency_code,memo,legal_entity_id,idempotency_key,request_fingerprint,posted_by)
    values(v_ledger,'2026-12-02','GBP','Interentity dedicated expense',v_entity_b,gen_random_uuid(),md5('entity-b'),v_owner)
    returning id into v_second;
  insert into global.journal_entry_lines(workspace_id,journal_entry_id,account_id,debit_minor,credit_minor)
    select v_ledger,x.journal_id,a.id,x.debit_minor,x.credit_minor
    from (values (v_first,'1100',500,0),(v_first,'4000',0,500),
      (v_second,'6000',500,0),(v_second,'2000',0,500)) x(journal_id,code,debit_minor,credit_minor)
    join global.accounting_accounts a on a.workspace_id=v_ledger and a.code=x.code;

  perform set_config('request.jwt.claim.role','authenticated',true);
  v_result:=public.main_workspace_entity_trial_balance(v_workspace,'2026-12-02','2026-12-02');
  if jsonb_array_length(v_result->'scope_balances') is distinct from 4 then
    raise exception 'Entity balances missing: %',v_result;
  end if;
  v_result:=public.main_workspace_approve_interentity_elimination(v_workspace,v_first,v_second,'Test shared invoice');
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not approve elimination: %',v_result; end if;
  v_result:=public.main_workspace_approve_interentity_elimination(v_workspace,v_second,v_first,'Test shared invoice');
  if v_result->>'duplicate' is distinct from 'true' then raise exception 'Elimination retry was not idempotent: %',v_result; end if;
  v_result:=public.main_workspace_entity_trial_balance(v_workspace,'2026-12-02','2026-12-02');
  if jsonb_array_length(v_result->'eliminations') is distinct from 1
    or exists(select 1 from jsonb_array_elements(v_result->'consolidated_balances') x
       where x->>'debit_minor'<>'0' or x->>'credit_minor'<>'0')
    or jsonb_array_length(v_result->'scope_balances') is distinct from 4 then
    raise exception 'Elimination must affect consolidation only: %',v_result;
  end if;
  v_result:=public.main_workspace_fx_close_review(v_workspace,'2026-11-16','2026-11-30');
  if not coalesce(v_result->'currencies' @> '[{"currency":"GBP","realized_expected_minor":"55","realized_posted_minor":"55","unrealized_expected_minor":"-55","unrealized_posted_minor":"-55","differences":0}]',false) then
    raise exception 'Supplier FX failed to reconcile settlements/revaluations: %',v_result;
  end if;

  if not coalesce(v_result->'open_supplier_positions' @> '[{"invoice_number":"ACME-INV-77","open_minor":"1100","carrying_minor":"935","closing_minor":null}]',false) then
    raise exception 'Supplier FX close lost an open position or invented a rate: %',v_result;
  end if;
  insert into public.workspace_fx_rates(workspace_id,from_currency,to_currency,rate,effective_date,source,created_by)
    values(v_workspace,'GBP','USD',1.25,'2026-11-30','Test reciprocal close rate',v_owner);
  v_result:=public.main_workspace_fx_close_review(v_workspace,'2026-11-16','2026-11-30');
  if not coalesce(v_result->'open_supplier_positions' @> '[{"invoice_number":"ACME-INV-77","open_minor":"1100","carrying_minor":"935","closing_minor":"880","unposted_gain_minor":"55"}]',false) then
    raise exception 'Supplier FX as-of review failed to reconcile an unposted valuation: %',v_result;
  end if;
  delete from public.workspace_fx_rates where workspace_id=v_workspace and from_currency='GBP'
    and to_currency='USD' and effective_date='2026-11-30';

  insert into global.legal_entities(workspace_id,legal_name,country_code,base_currency_code,default_tax_jurisdiction_id,created_by)
    values(v_ledger,'Foreign operating entity','US','USD','US',v_owner) returning id into v_entity_foreign;
  insert into global.journal_entries(workspace_id,entry_date,currency_code,memo,legal_entity_id,idempotency_key,request_fingerprint,posted_by)
    values(v_ledger,'2026-12-03','USD','External sale',v_entity_foreign,gen_random_uuid(),md5('external-sale'),v_owner)
    returning id into v_foreign;
  insert into global.journal_entry_lines(workspace_id,journal_entry_id,account_id,debit_minor,credit_minor)
    select v_ledger,v_foreign,id,case when code='1100' then 1000 else 0 end,case when code='4000' then 1000 else 0 end
    from global.accounting_accounts where workspace_id=v_ledger and code in ('1100','4000');
  v_result:=public.main_workspace_entity_trial_balance(v_workspace,'2026-12-02','2026-12-03');
  if v_result->>'translation_ready' is distinct from 'false'
    or jsonb_array_length(v_result->'translated_balances') is distinct from 0 then
    raise exception 'Consolidation silently translated a missing FX rate: %',v_result;
  end if;
  insert into public.workspace_fx_rates(workspace_id,from_currency,to_currency,rate,effective_date,source,created_by)
    values(v_workspace,'USD','GBP',0.8,'2026-12-02','Test close rate',v_owner);
  v_result:=public.main_workspace_entity_trial_balance(v_workspace,'2026-12-02','2026-12-03');
  if v_result->>'translation_ready' is distinct from 'true'
    or not exists(select 1 from jsonb_array_elements(v_result->'translated_balances') t
      where t->>'code'='4000' and (t->>'credit_minor')::numeric=800) then
    raise exception 'Consolidation failed to translate the external balance at the closing rate: %',v_result;
  end if;

  update global.workspace_members set status='suspended' where workspace_id=v_ledger and user_id=v_manager;
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  v_result:=public.main_workspace_entity_trial_balance(v_workspace,'2026-12-02','2026-12-02');
  if v_result->>'available' is distinct from 'false' then raise exception 'Inactive linked ledger member retained access: %',v_result; end if;
  update global.workspace_members set status='active' where workspace_id=v_ledger and user_id=v_manager;
  perform set_config('request.jwt.claim.sub',v_manager::text,true);
  v_result:=public.main_workspace_entity_trial_balance(v_workspace,'2026-12-02','2026-12-02');
  if v_result->>'can_consolidate' is distinct from 'false'
    or jsonb_array_length(v_result->'scope_balances') is distinct from 2
    or exists(select 1 from jsonb_array_elements(v_result->'scope_balances') x where x->>'branch_id' is distinct from v_branch::text)
    or jsonb_array_length(v_result->'consolidated_balances') is distinct from 0 then
    raise exception 'Restricted branch scope leaked another entity: %',v_result;
  end if;
  if public.main_workspace_entity_trial_balance('workspace-other','2026-12-02','2026-12-02')->>'reason' is distinct from 'forbidden'
    or public.main_workspace_fx_close_review(v_workspace,'2026-11-16','2026-11-30')->>'reason' is distinct from 'forbidden'
    or public.main_workspace_approve_interentity_elimination(v_workspace,v_first,v_second,'Test shared invoice')->>'reason' is distinct from 'forbidden' then
    raise exception 'Restricted manager invoked a workspace-wide financial action';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  insert into public.workspace_automation_rules(workspace_id,name,event_type,action_config,created_by)
    values(v_workspace,'Qualify after review','lead.created','{"propose_lead_qualification":true}',v_owner);
  insert into public.workspace_crm_stages(workspace_id,name,position,created_by)
    values(v_workspace,'New Lead',0,v_owner),(v_workspace,'Qualified',1,v_owner);
  insert into public.leads(workspace_id,name,stage) values(v_workspace,'Qualify fixture','New Lead') returning id into v_lead;
  insert into public.leads(workspace_id,name,stage) values(v_workspace,'Stale fixture','new') returning id into v_second_lead;
  insert into public.leads(workspace_id,name,stage) values(v_workspace,'Revoked requester fixture','new') returning id into v_revoked_lead;
  update public.workspace_event_outbox set next_attempt_at=now()+interval '1 day'
    where workspace_id<>v_workspace and processing_status in ('pending','retrying');
  perform public.process_main_workspace_automation_events(200);
  select task_id into strict v_task from public.workspace_automation_lead_proposals where workspace_id=v_workspace and lead_id=v_lead;
  select task_id into strict v_revoked_task from public.workspace_automation_lead_proposals where workspace_id=v_workspace and lead_id=v_revoked_lead;
  select task_id into strict v_second_task from public.workspace_automation_lead_proposals where workspace_id=v_workspace and lead_id=v_second_lead;
  if (select stage from public.leads where id=v_lead) is distinct from 'New Lead'
    or public.main_workspace_decide_automation_lead_proposal(v_workspace,v_task,'approve')->>'reason' is distinct from 'self_approval_blocked' then
    raise exception 'An automation changed the lead without independent review';
  end if;
  update public.leads set name='Edited after proposal' where id=v_second_lead;
  perform set_config('request.jwt.claim.sub',v_approver::text,true);
  select id into strict v_approver_member from public.workspace_members where workspace_id=v_workspace and user_id=v_approver;
  insert into public.workspace_permission_overrides(workspace_id,member_id,permission_key,effect,set_by)
    values(v_workspace,v_approver_member,'approval.decide','deny',v_owner);
  if public.main_workspace_decide_automation_lead_proposal(v_workspace,v_task,'approve')->>'reason' is distinct from 'forbidden' then
    raise exception 'Approval ignored an explicit permission denial';
  end if;
  delete from public.workspace_permission_overrides where workspace_id=v_workspace and member_id=v_approver_member
    and permission_key='approval.decide';
  v_result:=public.main_workspace_decide_automation_lead_proposal(v_workspace,v_task,'approve');
  if v_result->>'status' is distinct from 'applied'
    or (select stage from public.leads where id=v_lead) is distinct from 'Qualified' then
    raise exception 'Independent lead approval did not apply: %',v_result;
  end if;
  v_result:=public.main_workspace_decide_automation_lead_proposal(v_workspace,v_task,'approve');
  if v_result->>'duplicate' is distinct from 'true' then raise exception 'Lead approval retry was not idempotent: %',v_result; end if;
  v_result:=public.main_workspace_decide_automation_lead_proposal(v_workspace,v_second_task,'approve');
  if v_result->>'status' is distinct from 'stale'
    or (select stage from public.leads where id=v_second_lead) is distinct from 'new' then
    raise exception 'Changed lead snapshot must stale the proposal: %',v_result;
  end if;
  update public.workspace_members set status='removed' where workspace_id=v_workspace and user_id=v_owner;
  v_result:=public.main_workspace_decide_automation_lead_proposal(v_workspace,v_revoked_task,'approve');
  if v_result->>'status' is distinct from 'stale'
    or (select stage from public.leads where id=v_revoked_lead) is distinct from 'new' then
    raise exception 'Removed rule author retained authority: %',v_result;
  end if;
  insert into public.leads(workspace_id,name,stage) values(v_workspace,'No proposal after author removal','new') returning id into v_new_lead;
  perform public.process_main_workspace_automation_events(200);
  if exists(select 1 from public.workspace_automation_lead_proposals where workspace_id=v_workspace and lead_id=v_new_lead) then
    raise exception 'Automation proposed a qualified lead after the rule author was removed';
  end if;
end;
$$;

rollback;
