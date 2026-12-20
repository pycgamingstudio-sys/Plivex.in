begin;
create table public.conversations(
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null, owner_id uuid not null, creator uuid not null,
 kind text not null check(kind in ('private','announcements','groups')),
 title text not null check(length(title)<=100),
 pair_key text, audience_role text,
 created_at timestamptz not null default clock_timestamp(),
 unique(workspace_id,owner_id,pair_key)
);
create table public.conversation_members(
 conversation_id uuid references public.conversations on delete cascade,
 user_id uuid not null, muted boolean not null default false,
 quiet_start time, quiet_end time,
 primary key(conversation_id,user_id)
);
create index chat_participant on public.conversation_members(user_id,conversation_id);
create table public.messages(
 id uuid primary key default gen_random_uuid(), conversation_id uuid not null,
 sender_id uuid not null, client_message_id uuid not null,
 body text not null check(length(body)<=4000), reply_id uuid references public.messages,
 created_at timestamptz not null default clock_timestamp(),edited_at timestamptz,deleted_at timestamptz,
 foreign key(conversation_id,sender_id) references public.conversation_members,
 unique(sender_id,client_message_id)
);
create index chat_history on public.messages(conversation_id,created_at desc,id);
create index chat_throttle on public.messages(sender_id,created_at);
create table public.message_reads(
 message_id uuid references public.messages on delete cascade, user_id uuid not null,
 delivered_at timestamptz not null default clock_timestamp(),read_at timestamptz, acknowledged_at timestamptz,
 reaction text check(reaction in ('👍','❤️','✅')),
 primary key(message_id,user_id)
);
create index chat_reads_by_user on public.message_reads(user_id,message_id);
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reads enable row level security;
revoke all on public.conversations,public.conversation_members,public.messages,public.message_reads from public,anon,authenticated,service_role;
grant select on public.conversations,public.conversation_members,public.messages,public.message_reads to authenticated;

-- Internal test switchboard. Phase 4 may replace this implementation only after the billing gate.
create function public.team_message_flag(feature text) returns boolean
language sql stable set search_path='' as $$
 select feature in ('messages.private','messages.announcements','messages.groups','messages.record_links','messages.read_reports')
$$;
create function public.chat_participant(room uuid) returns boolean
language sql security definer stable set search_path='' as $$
 select exists (
   select from public.conversation_members cm join public.conversations c on c.id=cm.conversation_id
    join public.workspace_members m on m.workspace_id=c.workspace_id and m.owner_id=c.owner_id and m.user_id=cm.user_id
    join public.profiles p on p.id=m.user_id and p.workspace_id=m.workspace_id and p.role=m.role
   where c.id=room and cm.user_id=auth.uid() and m.status='active'
    and m.role in ('admin','manager','accountant','storekeeper','employee')
    and (c.audience_role is null or m.role::text=c.audience_role or c.creator=auth.uid())
    and public.team_message_flag('messages.'||c.kind)
 )
$$;
create policy chat_rooms on public.conversations for select to authenticated using(public.chat_participant(id));
create policy chat_roster on public.conversation_members for select to authenticated using(user_id=auth.uid() and public.chat_participant(conversation_id));
create policy chat_body on public.messages for select to authenticated using(public.chat_participant(conversation_id));
create policy chat_receipts on public.message_reads for select to authenticated using(
 exists(select from public.messages m join public.conversations c on c.id=m.conversation_id where m.id=message_id
   and (user_id=auth.uid() or c.kind<>'announcements' or (m.sender_id=auth.uid() and public.team_message_flag('messages.read_reports'))))
);

create function public.open_team_chat(kind_in text, peers uuid[], title_in text default '', role_in text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); me public.workspace_members%rowtype; pair text; room uuid; audience uuid[];
begin
 select m.* into strict me from public.workspace_members m join public.profiles p on p.id=m.user_id and p.workspace_id=m.workspace_id and p.role=m.role
 where m.user_id=actor and m.status='active' and m.role in ('admin','manager','accountant','employee','storekeeper');
 if not coalesce(public.team_message_flag('messages.'||kind_in),false) or kind_in not in ('private','groups','announcements')
   or (kind_in<>'private' and me.role not in ('admin','manager')) then raise insufficient_privilege; end if;
 if kind_in='private' then
   if cardinality(peers) is distinct from 1 or peers[1] is null or peers[1]=actor or role_in is not null then raise exception 'Choose one colleague';end if;
   pair:=least(actor,peers[1])::text||':'||greatest(actor,peers[1])::text;
 elsif nullif(trim(title_in),'') is null or (kind_in='announcements' and role_in is not null) then raise exception 'Check audience and title';
 end if;
 select array_agg(distinct m.user_id) into audience from public.workspace_members m
 join public.profiles p on p.id=m.user_id and p.workspace_id=m.workspace_id and p.role=m.role
 where m.status='active' and m.workspace_id=me.workspace_id and m.owner_id=me.owner_id
   and m.role in ('admin','manager','accountant','employee','storekeeper')
   and (m.user_id=actor or kind_in='announcements' or (role_in is null and m.user_id=any(peers)) or m.role::text=role_in);
 if coalesce(cardinality(audience),0)<2 or (kind_in<>'announcements' and role_in is null and not peers<@audience)
 then raise exception 'Active workspace members required'; end if;
 insert into public.conversations(workspace_id,owner_id,creator,kind,title,pair_key,audience_role)
 values(me.workspace_id,me.owner_id,actor,kind_in,case when kind_in='private' then '' else trim(title_in) end,pair,role_in)
 on conflict(workspace_id,owner_id,pair_key) do update set pair_key=excluded.pair_key returning id into room;
 insert into public.conversation_members(conversation_id,user_id) select room,unnest(audience) on conflict do nothing;
 return room;
end $$;

create function public.post_team_message(room uuid,client_id uuid,content text,parent_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); mid uuid; c public.conversations%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(actor::text,43));
 if not public.chat_participant(room) then raise insufficient_privilege; end if;
 select * into strict c from public.conversations where id=room;
 if c.kind='announcements' and not exists(select from public.workspace_members where workspace_id=c.workspace_id
 and owner_id=c.owner_id and user_id=actor and status='active' and role in ('admin','manager')) then raise insufficient_privilege;end if;
 select id into mid from public.messages where sender_id=actor and client_message_id=client_id and conversation_id=room;
 if found then return mid;end if;
 if (select count(*) from public.messages where sender_id=actor and created_at>clock_timestamp()-interval '1 minute')>=30 then raise exception 'Please wait before sending more'; end if;
 if nullif(trim(content),'') is null or (parent_id is not null and not exists(select from public.messages where id=parent_id and conversation_id=room and deleted_at is null)) then raise exception 'Invalid message';end if;
 insert into public.messages(conversation_id,sender_id,client_message_id,body,reply_id) values(room,actor,client_id,trim(content),parent_id) returning id into mid;
 return mid;
end $$;

create function public.team_message_action(mid uuid,op text,value_in text default null) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); m public.messages%rowtype; announcement boolean;
begin
 select * into m from public.messages where id=mid for update;
 if not found or not public.chat_participant(m.conversation_id) or m.deleted_at is not null then raise insufficient_privilege;end if;
 select kind='announcements' into announcement from public.conversations where id=m.conversation_id;
 if op in ('edit','delete') then
  if actor<>m.sender_id then raise insufficient_privilege; end if;
  if op='edit' then
   if m.created_at<=clock_timestamp()-interval '15 minutes' or nullif(trim(value_in),'') is null or announcement then raise exception 'Edit unavailable';end if;
   update public.messages set body=trim(value_in),edited_at=clock_timestamp() where id=mid;
  else
   update public.messages set body='',deleted_at=clock_timestamp() where id=mid;
  end if;
 elsif op in ('delivered','read','ack','react') then
  if op='ack' and not announcement then raise exception 'Announcements only'; end if;
  insert into public.message_reads as old(message_id,user_id,read_at,acknowledged_at,reaction)
  values(mid,actor,case when op<>'delivered' then clock_timestamp() end,case when op='ack' then clock_timestamp() end,case when op='react' then value_in end)
  on conflict(message_id,user_id) do update set read_at=coalesce(old.read_at,excluded.read_at),
   acknowledged_at=coalesce(old.acknowledged_at,excluded.acknowledged_at),
   reaction=case when op='react' then excluded.reaction else old.reaction end;
 else raise exception 'Unsupported operation';end if;
end $$;

create function public.team_chat_preferences(room uuid,mute boolean,starts time,ends time) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.chat_participant(room) then raise insufficient_privilege;end if;
 update public.conversation_members set muted=mute,quiet_start=starts,quiet_end=ends where user_id=auth.uid() and conversation_id=room;
end $$;

create function public.team_inbox() returns table(room uuid,sender uuid,unread bigint,latest timestamptz,preview text)
language sql stable security invoker set search_path='' as $$
 select m.conversation_id,m.sender_id,count(*),max(m.created_at),(array_agg(left(m.body,80) order by m.created_at desc))[1]
 from public.messages m left join public.message_reads r on r.message_id=m.id and r.user_id=auth.uid()
 where m.sender_id<>auth.uid() and m.deleted_at is null and r.read_at is null
 group by m.conversation_id,m.sender_id order by max(m.created_at) desc
$$;
revoke all on function public.chat_participant(uuid),public.team_message_flag(text),public.open_team_chat(text,uuid[],text,text),
 public.post_team_message(uuid,uuid,text,uuid),public.team_message_action(uuid,text,text),public.team_chat_preferences(uuid,boolean,time,time),public.team_inbox() from public,anon,service_role;
grant execute on function public.chat_participant(uuid),public.team_message_flag(text),public.open_team_chat(text,uuid[],text,text),
 public.post_team_message(uuid,uuid,text,uuid),public.team_message_action(uuid,text,text),public.team_chat_preferences(uuid,boolean,time,time),public.team_inbox() to authenticated;
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.messages,public.message_reads;
 end if;
end $$;
commit;
