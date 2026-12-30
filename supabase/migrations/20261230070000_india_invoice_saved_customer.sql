-- Link only an unambiguous saved customer on first issue. Do not create CRM
-- records, rewrite history, or replace explicit customer selections.
set local lock_timeout = '3s';
create or replace function public.link_india_invoice_saved_customer()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  matches uuid[];
begin
  if not exists (select 1 from public.workspace_settings w
    where w.workspace_id = new.workspace_id and w.country_code = 'IN')
  then return new; end if;

  select array_agg(c.id) into matches from (
    select id from public.clients
    where workspace_id = new.workspace_id
      and lower(btrim(email)) = lower(btrim(new.client_email))
    limit 2
  ) c;
  if cardinality(matches) = 1 and exists (
    select 1 from public.clients c
    where c.workspace_id = new.workspace_id and c.id = matches[1]
      and c.status = 'active'
      and lower(btrim(c.name)) = lower(btrim(new.client_name))
  ) then
    new.client_id := matches[1];
  end if;
  return new;
end;
$$;
revoke all on function public.link_india_invoice_saved_customer() from public, anon, authenticated;
drop trigger if exists link_india_saved_customer on public.invoices;
create trigger link_india_saved_customer before update of is_draft on public.invoices
for each row when (old.is_draft and not new.is_draft and new.client_id is null
  and old.client_id is null and nullif(btrim(new.client_email),'') is not null)
execute function public.link_india_invoice_saved_customer();
