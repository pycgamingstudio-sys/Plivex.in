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

create or replace function public.main_workspace_lead_customer_conversion_timeline()
returns trigger
language plpgsql
set search_path=pg_catalog,public
as $function$
begin
  if new.client_id is distinct from old.client_id and new.client_id is not null then
    new.activity_timeline :=
      coalesce(new.activity_timeline,'[]'::jsonb)
      || jsonb_build_array(jsonb_build_object(
        'at',now(),'type','converted_to_customer',
        'label','Lead converted to customer',
        'client_id',new.client_id
      ));
  end if;
  return new;
end;
$function$;

drop trigger if exists main_workspace_lead_customer_conversion_timeline on public.leads;
create trigger main_workspace_lead_customer_conversion_timeline
before update of client_id on public.leads
for each row execute function public.main_workspace_lead_customer_conversion_timeline();

revoke all on function public.main_workspace_lead_customer_conversion_timeline() from public,anon,authenticated;

commit;
