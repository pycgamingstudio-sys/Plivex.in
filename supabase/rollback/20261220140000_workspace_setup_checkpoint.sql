-- Only after rolling back the UI and exporting new progress records.
begin;
drop function public.workspace_peer_directory();
drop table public.workspace_setup_events, public.workspace_setup_progress;
commit;
