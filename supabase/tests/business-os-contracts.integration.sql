\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;
insert into auth.users(id,email) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000002','business-task-staff@example.test'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test')
on conflict(id) do nothing;
set local session_replication_role=origin;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.profiles(id,role,workspace_id,email,full_name) values
 ('eeeeeeee-0000-4000-8000-000000000001','admin','qa-contracts','business-task-owner@example.test','Task owner'),
 ('eeeeeeee-0000-4000-8000-000000000002','admin','qa-contracts','business-task-staff@example.test','Task staff'),
 ('eeeeeeee-0000-4000-8000-000000000003','admin','qa-contract-other','business-task-outsider@example.test','Outside owner');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by) values
 ('qa-contracts','IN','en-IN','INR','eeeeeeee-0000-4000-8000-000000000001'),
 ('qa-contract-other','SG','en-SG','SGD','eeeeeeee-0000-4000-8000-000000000003');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at) values
 ('eeeeeeee-0000-4000-8000-000000000001','business-task-owner@example.test','qa-contracts','pro','pro','active',now()-interval '1 day',now()+interval '1 year'),
 ('eeeeeeee-0000-4000-8000-000000000003','business-task-outsider@example.test','qa-contract-other','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 select workspace_id||id::text,workspace_id,id,case when workspace_id='qa-contracts'
   then 'eeeeeeee-0000-4000-8000-000000000001'::uuid else id end,email,full_name,role,'active'
 from public.profiles where workspace_id in ('qa-contracts','qa-contract-other') on conflict do nothing;

select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare
 k uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); res jsonb; h text;
begin
 res:=public.main_workspace_contract_draft('qa-contracts','create',k,'{"title":"Delivery terms","body":"Pay on receipt."}');
 if res->>'id' is distinct from k::text then raise exception 'draft creation failed'; end if;
 perform public.main_workspace_contract_draft('qa-contracts','create',k,'{"title":"Delivery terms","body":"Pay on receipt."}');
 perform public.main_workspace_contract_draft('qa-contracts','revise',rev,jsonb_build_object('contract_id',k,'body','Pay in 10 days.'));
 select document_hash into strict h from public.workspace_contract_versions where id=k and body='Pay on receipt.';
 if (select count(*) from public.workspace_contract_versions where contract_id=k)<>2
 or h=(select document_hash from public.workspace_contract_versions where id=rev) then raise exception 'revision integrity failed'; end if;
 res:=public.main_workspace_request_contract_signature('qa-contracts',req,k,'Mira Shah','mira@example.test',7);
 if res->>'ok' is distinct from 'true' then raise exception 'request failed'; end if;
 if public.main_workspace_request_contract_signature('qa-contracts',req,k,'Mira Shah','mira@example.test',7)->>'approval_id'
 is distinct from res->>'approval_id' then raise exception 'duplicate approval on retry'; end if;
 if (select status from public.workspace_contract_signature_requests where id=req) is distinct from 'awaiting_approval' then raise exception 'link released prematurely'; end if;
 begin
  perform public.main_workspace_release_contract_signature('qa-contracts',auth.uid(),req,repeat('a',64));
  raise exception 'user could mint a signing link';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000003',true);
 if exists(select id from public.workspace_contracts where id=k) or exists(select id from public.workspace_contract_versions where id=k)
 or exists(select id from public.workspace_contract_signature_requests where id=req) then raise exception 'contract leaked across workspaces'; end if;
 begin
  perform public.main_workspace_contract_draft('qa-contracts','revise',gen_random_uuid(),jsonb_build_object('contract_id',k,'body','Unauthorized change'));
  raise exception 'cross workspace revision allowed';
 exception when insufficient_privilege then null;
 end;
end;
$$;
reset role;
do $$
declare
 r public.workspace_contract_signature_requests%rowtype; outcome jsonb; token_digest text:=repeat('a',64); cert jsonb;
 second_admin constant uuid:='eeeeeeee-0000-4000-8000-000000000002';
begin
 select * into strict r from public.workspace_contract_signature_requests where workspace_id='qa-contracts';
 if public.main_workspace_decide_approval_v2(r.workspace_id,r.created_by,r.approval_id,'approve')->>'reason' is distinct from 'self_approval_blocked' then raise exception 'self approval allowed'; end if;
 begin
  perform public.main_workspace_release_contract_signature(r.workspace_id,r.created_by,r.id,token_digest);
  raise exception 'unapproved signature issued';
 exception when no_data_found then null;
 end;
 outcome:=public.main_workspace_decide_approval_v2(r.workspace_id,second_admin,r.approval_id,'approve','Reviewed the document and signer');
 if outcome->>'ok' is distinct from 'true' then raise exception 'Approval failed: %',outcome; end if;
 perform public.main_workspace_release_contract_signature(r.workspace_id,r.created_by,r.id,token_digest);
 perform public.main_workspace_release_contract_signature(r.workspace_id,r.created_by,r.id,token_digest);
 outcome:=public.main_workspace_contract_signing_record(token_digest);
 if outcome->>'body' is distinct from 'Pay on receipt.' or outcome->>'revision' is distinct from '1' then raise exception 'wrong revision shown'; end if;
 perform public.main_workspace_contract_signing_record(token_digest,'Mira Shah',null,repeat('b',64),'Fixture');
 cert:=public.main_workspace_archive_signed_contract(token_digest,repeat('c',64),500);
 if cert->>'document_id' is null or cert is distinct from public.main_workspace_archive_signed_contract(token_digest,repeat('c',64),500)
 or not exists(select 1 from public.workspace_documents where id=(cert->>'document_id')::uuid and legal_hold and category='contract')
 or (select count(*) from public.workspace_audit_events where workspace_id=r.workspace_id and action='contract.signed')<>1 then raise exception 'archive was not repeat-safe'; end if;
 update public.workspace_contract_signature_requests set expires_at=now()-interval '1 second' where id=r.id;
 begin
  perform public.main_workspace_contract_signing_record(token_digest);
  raise exception 'Expired link returned a contract';
 exception when no_data_found then null;
 end;
end;
$$;
rollback;
