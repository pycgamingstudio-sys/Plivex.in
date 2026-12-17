begin;
create or replace function public.main_workspace_list_journal_entries_for_period(p_workspace_id text, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $function$
declare v_user uuid := auth.uid(); v_rows jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id, array['admin'::app_role, 'manager'::app_role, 'accountant'::app_role]) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    return jsonb_build_object('ok', false, 'reason', 'invalid_period');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', j.id, 'entry_number', j.entry_number, 'entry_date', j.entry_date,
    'description', j.description, 'currency_code', j.currency_code, 'status', j.status,
    'posted_at', j.posted_at,
    'debits', (select coalesce(sum(l.debit), 0) from public.journal_entry_lines l where l.entry_id = j.id),
    'credits', (select coalesce(sum(l.credit), 0) from public.journal_entry_lines l where l.entry_id = j.id),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('account_id', l.account_id, 'account_name', a.name, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo) order by l.id), '[]'::jsonb) from public.journal_entry_lines l join public.accounting_accounts a on a.id = l.account_id where l.entry_id = j.id)
  ) order by j.entry_date desc, j.created_at desc), '[]'::jsonb)
  into v_rows from public.journal_entries j
  where j.workspace_id = p_workspace_id and j.entry_date >= p_from and j.entry_date <= p_to;
  return jsonb_build_object('ok', true, 'entries', v_rows);
end;
$function$;
revoke all on function public.main_workspace_list_journal_entries_for_period(text, date, date) from public, anon;
grant execute on function public.main_workspace_list_journal_entries_for_period(text, date, date) to authenticated;
commit;
