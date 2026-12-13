-- Runs only on the disconnected production restore. All test writes roll back.
begin;
do $$
declare
 owner_id uuid;
 workspace text;
 code_digest constant text := repeat('a',64);
 sender_digest constant text := repeat('b',64);
 link_id uuid;
begin
 select m.user_id,m.workspace_id into strict owner_id,workspace
 from public.workspace_members m join auth.users u on u.id=m.user_id
 where m.user_id=m.owner_id and m.status='active' and m.role='admin'
   and lower(u.email)=lower('pycgamingstudio@gmail.com');

 if public.main_workspace_set_entitlement_override(workspace,owner_id,'nova.whatsapp',true,
    'Nova WhatsApp owner phone test',now()+interval '24 hours')->>'ok' is distinct from 'true'
 or not public.main_workspace_wa_entitled(workspace) then
  raise sqlstate 'PT001';
 end if;
 if public.main_workspace_wa_app(workspace,owner_id,'start',code_digest)->>'ok' is distinct from 'true' then
  raise sqlstate 'PT002';
 end if;
 if public.main_workspace_wa_receive(sender_digest,repeat('c',64),'link',code_digest,'+••••0000',false)->>'kind'
    is distinct from 'confirm_in_app' then
  raise sqlstate 'PT003';
 end if;
 link_id := (public.main_workspace_wa_app(workspace,owner_id,'status')#>>'{connection,id}')::uuid;
 if public.main_workspace_wa_app(workspace,owner_id,'confirm',null,link_id)->>'ok' is distinct from 'true' then
  raise sqlstate 'PT004';
 end if;
 if public.main_workspace_wa_receive(sender_digest,repeat('d',64),'message',null,null,false)->>'kind'
    is distinct from 'linked' then
  raise sqlstate 'PT005';
 end if;
end $$;
rollback;
