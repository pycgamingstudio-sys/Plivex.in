-- Disposable database only. Exercise the real campaign commands without any delivery.
begin;
select set_config('qa.login', :'qa_email', true);
do $$
declare mid uuid:=gen_random_uuid(); cid uuid; token text:=repeat('b',64); w text; actor uuid; person uuid; a uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); n int; allowed boolean; ch text;
begin
 if current_database()<>'plivex_migration_replay' then raise exception 'QA database required'; end if;
 select p.workspace_id,u.id into strict w,actor from auth.users u join public.profiles p on p.id=u.id
 where u.email=current_setting('qa.login') and u.email like 'shop-%@example.test';
 perform set_config('request.jwt.claim.sub',actor::text,true);
 update public.workspace_settings set business_os_marketing_enabled=true where workspace_id=w;
 update public.clients set email='elm@example.test',phone='+12025550123' where workspace_id=w and company='Elm Supplies' returning id into strict person;
 perform public.main_workspace_campaign_command(w,'audience',a,'{"name":"Elm QA","company":"Elm Supplies"}');
 begin
  perform public.main_workspace_campaign_command(w,'audience',gen_random_uuid(),'{"name":" elm qa ","company":"Elm Supplies"}');
  raise exception 'duplicate accepted';
 exception when others then
  if sqlerrm <> 'audience_name_already_exists' then raise; end if;
 end;
 foreach ch in array array['email'] loop
  t:=gen_random_uuid(); c:=gen_random_uuid();
  perform public.main_workspace_campaign_command(w,'template',t,jsonb_build_object('channel',ch,'name','QA '||ch,'subject','QA preview','body','Internal preview only','provider_template','qa_preview'));
  perform public.main_workspace_campaign_command(w,'draft',c,jsonb_build_object('name','Preview '||ch,'audience',a,'template',t,'schedule',now()+interval '1 day'));
  foreach allowed in array array[false,true] loop
   perform public.main_workspace_campaign_command(w,'consent',gen_random_uuid(),jsonb_build_object('channel',ch,'customer',person,'granted',allowed,'evidence','Internal synthetic opt-in test'));
   n:=(public.main_workspace_campaign_command(w,'preview',gen_random_uuid(),jsonb_build_object('campaign',c))->>'count')::int;
   if n is distinct from allowed::int then raise exception 'consent count mismatch % % %',ch,allowed,n; end if;
  end loop;
  select id into strict cid from public.workspace_marketing_consents where workspace_id=w and customer_id=person and channel='email' and granted;
  insert into public.workspace_marketing_messages(id,workspace_id,country_code,campaign_id,consent_id,destination,created_by,unsubscribe_hash) values(mid,w,'IN',c,cid,'elm@example.test',actor,token);
  if public.main_workspace_marketing_unsubscribe(repeat('d',64)) then raise exception 'unknown unsubscribe accepted'; end if;
  perform public.main_workspace_marketing_unsubscribe(token);
  perform public.main_workspace_marketing_unsubscribe(token);
  if (select count(*) from public.workspace_marketing_events where message_id=mid and event_type='unsubscribed')<>1 or (select status from public.workspace_marketing_messages where id=mid)<>'suppressed' or (select granted from public.workspace_marketing_consents where id=cid) then raise exception 'unsubscribe failed'; end if;
  raise notice 'UNSUBSCRIBE suppression and replay passed';
 end loop;
end $$;
rollback;
