begin;
-- Links never place record names or foreign IDs in chat text. Re-evaluate
-- the original table's own read policies for every reader, including on refresh.
create table public.chat_record_cards(
 message_id uuid primary key references public.messages on delete cascade,
 kind text not null check(kind in ('task','invoice','ticket')), record_id uuid not null
);
alter table public.chat_record_cards enable row level security;
revoke all on public.chat_record_cards from public,anon,authenticated,service_role;
grant select,insert on public.chat_record_cards to authenticated;
create function public.can_open_chat_record(mid uuid,k text,rid uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select public.team_message_flag('messages.record_links') and exists(
  select from public.messages m join public.conversations c on c.id=m.conversation_id
  join public.profiles p on p.id=auth.uid() and p.workspace_id=c.workspace_id
  where m.id=mid and m.deleted_at is null and case k
   when 'task' then exists(select from public.workspace_tasks t where t.id=rid and t.workspace_id=c.workspace_id)
   when 'invoice' then p.role in ('employee','admin','manager','accountant') and exists(select from public.invoices i where i.id=rid and i.workspace_id=c.workspace_id)
   when 'ticket' then p.role in ('employee','admin','manager') and exists(select from public.workspace_support_tickets s where s.id=rid and s.workspace_id=c.workspace_id)
   else false end)
$$;
create policy card_visibility on public.chat_record_cards for select to authenticated using(public.can_open_chat_record(message_id,kind,record_id));
create policy card_author on public.chat_record_cards for insert to authenticated with check(
 public.can_open_chat_record(message_id,kind,record_id) and exists(select from public.messages m where m.id=message_id and m.sender_id=auth.uid() and m.created_at>now()-interval '15 minutes'));

-- Chat bytes remain separate from the admin-readable workspace_documents index.
create table public.chat_attachments(
 message_id uuid primary key references public.messages on delete cascade,
 mime text not null, payload bytea not null,
 size_bytes integer generated always as (octet_length(payload)) stored,
 check(octet_length(payload) between 1 and 1048576),
 check(case mime when 'image/png' then substring(payload from 1 for 8)=decode('89504e470d0a1a0a','hex')
   when 'image/jpeg' then substring(payload from 1 for 3)=decode('ffd8ff','hex')
   when 'application/pdf' then substring(payload from 1 for 5)=decode('255044462d','hex')
   else false end)
);
alter table public.chat_attachments enable row level security;
revoke all on public.chat_attachments from public,anon,authenticated,service_role;
grant select(message_id,mime,size_bytes) on public.chat_attachments to authenticated;
create policy attached_member on public.chat_attachments for select to authenticated using(
 exists(select from public.messages m where m.id=message_id and m.deleted_at is null));
create function public.chat_attach(mid uuid,format_in text,encoded text) returns void
language plpgsql security definer set search_path='' as $$
declare m public.messages%rowtype;
begin
 select * into m from public.messages where id=mid for update;
 if not found or not public.chat_participant(m.conversation_id) or m.sender_id<>auth.uid() or m.deleted_at is not null
  or m.created_at<=now()-interval '15 minutes' then raise insufficient_privilege; end if;
 if length(encoded)>1398104 then raise exception 'Attachment too large';end if;
 insert into public.chat_attachments(message_id,mime,payload) values(mid,format_in,decode(encoded,'base64')) on conflict do nothing;
end $$;
create function public.chat_download(mid uuid) returns text
language sql stable security definer set search_path='' as $$
 select encode(a.payload,'base64') from public.chat_attachments a join public.messages m on m.id=a.message_id
 where a.message_id=mid and m.deleted_at is null and public.chat_participant(m.conversation_id)
$$;
create function public.workspace_vault_usage_with_chat() returns bigint
language sql stable security definer set search_path='' as $$
 select (select coalesce(sum(size_bytes),0) from public.workspace_documents where workspace_id=p.workspace_id)
 + (select coalesce(sum(a.size_bytes),0) from public.chat_attachments a join public.messages m on m.id=a.message_id
 join public.conversations c on c.id=m.conversation_id where c.workspace_id=p.workspace_id)
 from public.profiles p join public.workspace_members u on u.workspace_id=p.workspace_id and u.user_id=p.id and u.role=p.role
 where p.id=auth.uid() and u.status='active' and p.role='admin' limit 1
$$;
revoke all on function public.can_open_chat_record(uuid,text,uuid), public.chat_attach(uuid,text,text), public.chat_download(uuid), public.workspace_vault_usage_with_chat() from public,anon,service_role;
grant execute on function public.can_open_chat_record(uuid,text,uuid), public.chat_attach(uuid,text,text), public.chat_download(uuid), public.workspace_vault_usage_with_chat() to authenticated;
commit;
