-- Part 2: enforce posted-journal balance and immutability for the Main Workspace ledger.
-- Draft entries remain editable. Posting is the irreversible boundary; corrections
-- must use a reversal and replacement entry.
begin;

create or replace function public.guard_main_workspace_journal_header()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if tg_op = 'DELETE' then
    if not exists (
      select 1 from public.workspace_settings w where w.workspace_id = old.workspace_id
    ) then
      return old;
    end if;
    if old.status = 'posted' then
      raise exception using errcode = '55000',
        message = 'posted_journal_is_immutable_use_reversal';
    end if;
    return old;
  end if;

  if old.status = 'posted' then
    raise exception using errcode = '55000',
      message = 'posted_journal_is_immutable_use_reversal';
  end if;
  return new;
end;
$function$;

create or replace function public.guard_main_workspace_journal_line()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_status text;
begin
  if tg_op = 'DELETE'
     and not exists (
       select 1 from public.workspace_settings w where w.workspace_id = old.workspace_id
     ) then
    return old;
  end if;

  if tg_op <> 'INSERT' then
    select e.status into v_status
    from public.journal_entries e
    where e.workspace_id = old.workspace_id and e.id = old.entry_id;
    if v_status = 'posted' then
      raise exception using errcode = '55000',
        message = 'posted_journal_lines_are_immutable';
    end if;
  end if;

  if tg_op <> 'DELETE' then
    select e.status into v_status
    from public.journal_entries e
    where e.workspace_id = new.workspace_id and e.id = new.entry_id;
    if v_status = 'posted' then
      raise exception using errcode = '55000',
        message = 'posted_journal_lines_are_immutable';
    end if;
    return new;
  end if;
  return old;
end;
$function$;

create or replace function public.assert_main_workspace_posted_journal_balanced()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id text;
  v_entry_id uuid;
  v_status text;
  v_line_count integer;
  v_debits numeric;
  v_credits numeric;
begin
  if tg_table_name = 'journal_entries' then
    v_workspace_id := new.workspace_id;
    v_entry_id := new.id;
  else
    if tg_op = 'DELETE' then
      v_workspace_id := old.workspace_id;
      v_entry_id := old.entry_id;
    else
      v_workspace_id := new.workspace_id;
      v_entry_id := new.entry_id;
    end if;
  end if;

  select e.status into v_status
  from public.journal_entries e
  where e.workspace_id = v_workspace_id and e.id = v_entry_id;

  -- A draft may be incomplete. A deleted draft/workspace has no posted balance to enforce.
  if v_status is distinct from 'posted' then
    return null;
  end if;

  select count(*)::integer,
         coalesce(sum(l.debit), 0),
         coalesce(sum(l.credit), 0)
    into v_line_count, v_debits, v_credits
  from public.journal_entry_lines l
  where l.workspace_id = v_workspace_id and l.entry_id = v_entry_id;

  if v_line_count < 2 or v_debits <= 0 or v_debits <> v_credits then
    raise exception using
      errcode = '23514',
      message = 'posted_journal_must_balance',
      detail = format(
        'workspace=%s journal=%s lines=%s debits=%s credits=%s',
        v_workspace_id, v_entry_id, v_line_count, v_debits, v_credits
      );
  end if;
  return null;
end;
$function$;

revoke all on function public.guard_main_workspace_journal_header() from public, anon, authenticated;
revoke all on function public.guard_main_workspace_journal_line() from public, anon, authenticated;
revoke all on function public.assert_main_workspace_posted_journal_balanced() from public, anon, authenticated;

drop trigger if exists main_workspace_journal_header_immutable on public.journal_entries;
create trigger main_workspace_journal_header_immutable
before update or delete on public.journal_entries
for each row execute function public.guard_main_workspace_journal_header();

drop trigger if exists main_workspace_journal_line_immutable on public.journal_entry_lines;
create trigger main_workspace_journal_line_immutable
before insert or update or delete on public.journal_entry_lines
for each row execute function public.guard_main_workspace_journal_line();

drop trigger if exists main_workspace_posted_journal_balance_header on public.journal_entries;
create constraint trigger main_workspace_posted_journal_balance_header
after insert or update on public.journal_entries
deferrable initially deferred
for each row execute function public.assert_main_workspace_posted_journal_balanced();

drop trigger if exists main_workspace_posted_journal_balance_lines on public.journal_entry_lines;
create constraint trigger main_workspace_posted_journal_balance_lines
after insert or update or delete on public.journal_entry_lines
deferrable initially deferred
for each row execute function public.assert_main_workspace_posted_journal_balanced();

comment on function public.assert_main_workspace_posted_journal_balanced() is
  'Deferred database invariant for Main Workspace: posted journals must have at least two lines and exact debit/credit equality.';
comment on function public.guard_main_workspace_journal_header() is
  'Prevents mutation or deletion of posted Main Workspace journal headers; use reversal entries.';
comment on function public.guard_main_workspace_journal_line() is
  'Prevents adding, changing or deleting lines after a Main Workspace journal is posted.';

commit;
