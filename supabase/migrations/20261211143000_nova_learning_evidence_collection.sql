-- Aggregate only thresholded feedback counts; never export message text, IDs or workspace identifiers.
begin;

create or replace function public.nova_collect_learning_evidence(
  p_window_start timestamptz,
  p_window_end timestamptz
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_rows integer := 0;
begin
  if p_window_start is null or p_window_end is null
    or p_window_end <= p_window_start
    or p_window_end > now()
    or p_window_start < now() - interval '90 days'
    or p_window_end - p_window_start > interval '7 days' then
    raise exception 'INVALID_LEARNING_EVIDENCE_WINDOW';
  end if;

  insert into public.nova_learning_evidence(
    signal_type, feedback, reason_code, sample_count, window_start, window_end
  )
  select
    'interaction_feedback',
    f.feedback,
    coalesce(f.reason_code, 'none'),
    count(*)::integer,
    p_window_start,
    p_window_end
  from public.nova_interaction_feedback f
  where f.created_at >= p_window_start
    and f.created_at < p_window_end
  group by f.feedback, coalesce(f.reason_code, 'none')
  having count(*) >= 5
  on conflict (signal_type, feedback, reason_code, window_start, window_end)
  do update set sample_count = excluded.sample_count;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

revoke all on function public.nova_collect_learning_evidence(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.nova_collect_learning_evidence(timestamptz, timestamptz) to service_role;

commit;
