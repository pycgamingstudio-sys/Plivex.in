begin;
drop function public.workspace_vault_usage_with_chat(),public.chat_download(uuid),public.chat_attach(uuid,text,text);
drop table public.chat_record_cards, public.chat_attachments;
drop function public.can_open_chat_record(uuid,text,uuid);
commit;
