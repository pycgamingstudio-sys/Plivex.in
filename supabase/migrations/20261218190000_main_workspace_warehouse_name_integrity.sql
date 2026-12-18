begin;

-- Enforce case-insensitive, whitespace-normalized warehouse names per workspace.
-- The advisory lock closes the concurrent insert/update race without rewriting legacy rows.
create or replace function public.main_workspace_guard_warehouse_name()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_name text;
begin
  v_name:=lower(regexp_replace(btrim(new.name),'[[:space:]]+',' ','g'));
  if v_name is null or v_name='' then
    raise exception using errcode='23514',message='warehouse_name_required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id,0));

  if exists(
    select 1 from public.warehouses w
    where w.workspace_id=new.workspace_id
      and w.id<>new.id
      and lower(regexp_replace(btrim(w.name),'[[:space:]]+',' ','g'))=v_name
  ) then
    raise exception using errcode='23505',message='warehouse_name_already_exists';
  end if;

  return new;
end;
$function$;

revoke all on function public.main_workspace_guard_warehouse_name() from public,anon,authenticated;
drop trigger if exists main_workspace_guard_warehouse_name on public.warehouses;
create trigger main_workspace_guard_warehouse_name
before insert or update of name,workspace_id on public.warehouses
for each row execute function public.main_workspace_guard_warehouse_name();

commit;
