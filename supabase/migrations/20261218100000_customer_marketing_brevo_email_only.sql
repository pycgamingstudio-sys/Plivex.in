begin;

-- Keep historical WhatsApp records readable, but reject all new non-email
-- marketing templates and consent records. NOT VALID preserves legacy rows.
alter table public.workspace_marketing_templates
  add constraint workspace_marketing_templates_email_only
  check (channel = 'email') not valid;

alter table public.workspace_marketing_consents
  add constraint workspace_marketing_consents_email_only
  check (channel = 'email') not valid;

create or replace function public.main_workspace_marketing_require_email_campaign()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if not exists (
    select 1
    from public.workspace_marketing_templates t
    where t.workspace_id = new.workspace_id
      and t.id = new.template_id
      and t.channel = 'email'
      and t.deleted_at is null
  ) then
    raise exception using errcode = '22023', message = 'unsupported_marketing_channel';
  end if;
  return new;
end;
$function$;

drop trigger if exists workspace_marketing_campaign_email_only
  on public.workspace_marketing_campaigns;

create trigger workspace_marketing_campaign_email_only
before insert or update of template_id, workspace_id
on public.workspace_marketing_campaigns
for each row
execute function public.main_workspace_marketing_require_email_campaign();

revoke all on function public.main_workspace_marketing_require_email_campaign()
  from public, anon, authenticated;

commit;
