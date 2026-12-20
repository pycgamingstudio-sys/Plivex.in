-- Remove only after preserving any required records and removing the UI.
begin;
drop function public.team_inbox(), public.team_chat_preferences(uuid,boolean,time,time), public.team_message_action(uuid,text,text), public.post_team_message(uuid,uuid,text,uuid), public.open_team_chat(text,uuid[],text,text);
drop table public.message_reads,public.messages,public.conversation_members,public.conversations;
drop function public.chat_participant(uuid);
drop function public.team_message_flag(text);
commit;
