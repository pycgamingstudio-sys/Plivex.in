-- Part 2: enforce the double-entry invariant at the database boundary.
-- The journal RPC already validates line totals; deferred triggers protect the
-- invariant against any other trusted server-side writer in the same transaction.
begin;

create or replace function global.assert_posted_journal_balanced()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, global
as $function$
declare
  v_workspace_id uuid;
  v_entry_id uuid;
  v_line_count integer;
  v_debits numeric;
  v_credits numeric;
begin
  if tg_table_name = 'journal_entries' then
    v_workspace_id := new.workspace_id;
    v_entry_id := new.id;
  else
    v_workspace_id := new.workspace_id;
    v_entry_id := new.journal_entry_id;
  end if;

  select count(*)::integer,
         coalesce(sum(debit_minor), 0),
         coalesce(sum(credit_minor), 0)
    into v_line_count, v_debits, v_credits
  from global.journal_entry_lines
  where workspace_id = v_workspace_id
    and journal_entry_id = v_entry_id;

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

create or replace function global.guard_posted_journal_line_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, global
as $function$
declare
  v_created_at timestamptz;
begin
  select e.created_at
    into v_created_at
  from global.journal_entries e
  where e.workspace_id = new.workspace_id
    and e.id = new.journal_entry_id;

  if not found then
    raise exception using errcode = '23503', message = 'journal_entry_not_found';
  end if;

  -- Journal lines must be written in the same transaction that creates their
  -- header. Once committed, a posted journal cannot acquire additional lines.
  if v_created_at <> transaction_timestamp() then
    raise exception using errcode = '55000',
      message = 'posted_journal_is_closed_to_new_lines';
  end if;
  return new;
end;
$function$;

revoke all on function global.assert_posted_journal_balanced() from public, anon, authenticated;
revoke all on function global.guard_posted_journal_line_insert() from public, anon, authenticated;

drop trigger if exists global_journal_line_same_transaction_insert on global.journal_entry_lines;
create trigger global_journal_line_same_transaction_insert
before insert on global.journal_entry_lines
for each row execute function global.guard_posted_journal_line_insert();

drop trigger if exists global_journal_entries_balance_check on global.journal_entries;
create constraint trigger global_journal_entries_balance_check
after insert on global.journal_entries
deferrable initially deferred
for each row execute function global.assert_posted_journal_balanced();

drop trigger if exists global_journal_lines_balance_check on global.journal_entry_lines;
create constraint trigger global_journal_lines_balance_check
after insert on global.journal_entry_lines
deferrable initially deferred
for each row execute function global.assert_posted_journal_balanced();

comment on function global.assert_posted_journal_balanced() is
  'Deferred database invariant: every posted journal has at least two lines and equal debit/credit totals.';
comment on function global.guard_posted_journal_line_insert() is
  'Prevents adding lines to a previously committed posted journal; corrections require reversal and replacement.';

commit;
