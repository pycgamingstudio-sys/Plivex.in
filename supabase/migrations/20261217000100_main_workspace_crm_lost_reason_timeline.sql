begin;

alter table public.leads
  add column if not exists lost_reason text,
  add column if not exists activity_timeline jsonb not null default '[]'::jsonb;

alter table public.leads
  drop constraint if exists leads_lost_reason_length_check,
  add constraint leads_lost_reason_length_check
    check (lost_reason is null or length(lost_reason) <= 500),
  drop constraint if exists leads_activity_timeline_array_check,
  add constraint leads_activity_timeline_array_check
    check (jsonb_typeof(activity_timeline) = 'array');

comment on column public.leads.lost_reason is
  'Optional user-entered explanation when a CRM lead is moved to a Lost stage.';
comment on column public.leads.activity_timeline is
  'Workspace-scoped CRM lead lifecycle events displayed in the lead activity timeline.';

commit;
