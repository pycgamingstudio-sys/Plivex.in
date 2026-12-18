begin;

-- The initial Main Workspace table and Stage 2 CREATE TABLE IF NOT EXISTS
-- declared unnamed CHECK constraints in different migration versions. Remove
-- the legacy status predicate by its generated-name candidates, then restore
-- all calendar and lifecycle invariants under stable names.
alter table public.workspace_accounting_periods
  drop constraint if exists workspace_accounting_periods_check,
  drop constraint if exists workspace_accounting_periods_check1,
  drop constraint if exists workspace_accounting_periods_check2,
  drop constraint if exists workspace_accounting_periods_check3,
  drop constraint if exists workspace_accounting_periods_state_check;

alter table public.workspace_accounting_periods
  add constraint workspace_accounting_periods_period_start_month_check
    check(period_start=date_trunc('month',period_start)::date),
  add constraint workspace_accounting_periods_period_end_month_check
    check(period_end=(date_trunc('month',period_start)+interval '1 month - 1 day')::date),
  add constraint workspace_accounting_periods_period_range_check
    check(period_end>=period_start),
  add constraint workspace_accounting_periods_state_check
    check(
      (status='open' and closed_by is null and closed_at is null)
      or (status='closed' and closed_by is not null and closed_at is not null)
      or (status='reopened' and reopened_by is not null and reopened_at is not null)
    );

commit;
