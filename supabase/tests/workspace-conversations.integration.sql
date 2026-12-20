begin;
do $$
declare
 room uuid; post_id uuid; broadcast uuid; nonce uuid:=gen_random_uuid(); country record; actor_role public.app_role; member uuid; owner_id uuid; members uuid[];
 roles public.app_role[]:=array['admin','manager','accountant','employee','storekeeper']::public.app_role[];
 w text; outside_workspace constant text:='country-matrix-outside'; outsider uuid:=gen_random_uuid();
 cash_id uuid; revenue_id uuid; result jsonb; protected_count int;
 invoice_id_test uuid; receipt_id uuid; receipt_key uuid;
begin
 perform set_config('session_replication_role','replica',true);
 insert into auth.users(id,email) values(outsider,'country-matrix-outside@example.test');
 perform set_config('session_replication_role','origin',true);
 perform set_config('request.jwt.claim.role','service_role',true);
 insert into public.profiles(id,email,full_name,role,workspace_id) values(outsider,'country-matrix-outside@example.test','Other owner','admin',outside_workspace);
 insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values(outside_workspace,'IN','en-IN','INR',outsider);
 insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values(outside_workspace,outside_workspace,outsider,outsider,'country-matrix-outside@example.test','Other owner','admin','active');
 for country in select 'IN'::text as code,'en-IN'::text as locale,'INR'::text as currency
 loop
  w:='test-private-'||country.code;
  owner_id:=gen_random_uuid(); members:=array[owner_id];
  for i in 2..5 loop members:=array_append(members,gen_random_uuid()); end loop;
  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,email) select id,id::text||'@example.test' from unnest(members) as id;
  perform set_config('session_replication_role','origin',true);
  insert into public.profiles(id,email,full_name,role,workspace_id)
   select members[i],members[i]::text||'@example.test','Matrix member '||i,roles[i],w from generate_subscripts(members,1) as i;
  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
   values(w,country.code,country.locale,country.currency,owner_id);
  insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
   values(owner_id,owner_id::text||'@example.test',w,'pro','pro','active',now()-interval '1 day',now()+interval '1 year');
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
   select w||members[i],w,members[i],owner_id,members[i]::text||'@example.test','Matrix member '||i,roles[i],'active'
   from generate_subscripts(members,1) as i;

  perform set_config('request.jwt.claim.role','authenticated',true);
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub',members[4]::text,true);
  room:=public.open_team_chat('private',array[members[3]]);
  post_id:=public.post_team_message(room,nonce,'Test hello');
  if public.post_team_message(room,nonce,'Test hello')<>post_id then raise exception 'Not idempotent';end if;
  perform public.team_message_action(post_id,'edit','Updated');
  perform public.chat_attach(post_id,'application/pdf',encode(convert_to('%PDF-test','utf8'),'base64'));
  if public.chat_download(post_id) is null then raise exception 'Missing author download';end if;
  begin
   insert into public.chat_record_cards values(post_id,'task',gen_random_uuid());
   raise exception 'Invalid card accepted';
  exception when insufficient_privilege then null;end;
  begin
    perform public.open_team_chat('announcements','{}','Denied');
    raise exception 'Staff announced';
  exception when insufficient_privilege then null;end;
  begin
    perform public.open_team_chat('private',array[outsider]);
    raise exception 'Cross workspace membership';
  exception when raise_exception then if sqlerrm<>'Active workspace members required' then raise;end if; end;
  foreach member in array array[owner_id,members[2],members[5],outsider] loop
   perform set_config('request.jwt.claim.sub',member::text,true);
   if public.chat_download(post_id) is not null or exists(select message_id from public.chat_attachments)
     then raise exception 'Attachment leaked';end if;
   if exists(select from public.messages where id=post_id) or exists(select from public.conversations where id=room) then raise exception 'Private content leaked';end if;
   begin
    perform public.post_team_message(room,gen_random_uuid(),'Denied');
    raise exception 'Non-member sent';
   exception when insufficient_privilege then null;end;
  end loop;
  perform set_config('request.jwt.claim.sub',members[3]::text,true);
  if public.open_team_chat('private',array[members[4]])<>room or (select count(*) from public.team_inbox())<>1 then raise exception 'Private room mismatch';end if;
  if public.chat_download(post_id) is null then raise exception 'Recipient attachment missing';end if;
  perform public.team_message_action(post_id,'read');
  perform public.team_message_action(post_id,'react','👍');
  if exists(select from public.team_inbox()) then raise exception 'Unread remains';end if;
  begin
    perform public.team_message_action(post_id,'delete');
    raise exception 'Not own message';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',members[2]::text,true);
  broadcast:=public.open_team_chat('announcements','{}','Schedule');
  post_id:=public.post_team_message(broadcast,gen_random_uuid(),'Team news');
  perform set_config('request.jwt.claim.sub',members[4]::text,true);
  perform public.team_message_action(post_id,'ack');
  begin
   perform public.post_team_message(broadcast,gen_random_uuid(),'Denied');
   raise exception 'Employee published';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',members[2]::text,true);
  if not exists(select from public.message_reads where message_id=post_id and acknowledged_at is not null) then raise exception 'Ack missing';end if;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  if exists(select from public.messages) or exists(select from public.message_reads) then raise exception 'Outside access';end if;
  begin
    perform public.leave_own_workspace(members[4],w);
    raise exception 'Direct RPC permitted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  perform set_config('request.jwt.claim.role','service_role',true);
  execute 'set local role service_role';
  begin
    perform public.leave_own_workspace(owner_id,w);
    raise exception 'Owner removed';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',members[4]::text,true);
  begin
    perform public.leave_own_workspace(members[4],outside_workspace);
    raise exception 'Workspace mismatch accepted';
  exception when insufficient_privilege then null;end;
  perform public.leave_own_workspace(members[4],w);
  execute 'reset role';
  perform set_config('request.jwt.claim.role','authenticated',true);
  execute 'set local role authenticated';
  if exists(select from public.messages) or public.workspace_peer_directory() is not null then raise exception 'Departed member retained access';end if;
  execute 'reset role';
 end loop;
end $$;
rollback;
