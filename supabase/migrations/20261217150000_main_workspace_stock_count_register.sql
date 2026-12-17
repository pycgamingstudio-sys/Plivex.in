-- Part 3: expose the existing Main Workspace cycle-count workflow safely and
-- enforce workspace-composite references for new count records.
begin;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='inventory_stock_counts_workspace_warehouse_fk'
      and conrelid='public.inventory_stock_counts'::regclass
  ) then
    alter table public.inventory_stock_counts
      add constraint inventory_stock_counts_workspace_warehouse_fk
      foreign key(workspace_id,warehouse_id)
      references public.warehouses(workspace_id,id) on delete restrict not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname='inventory_stock_count_lines_workspace_stock_fk'
      and conrelid='public.inventory_stock_count_lines'::regclass
  ) then
    alter table public.inventory_stock_count_lines
      add constraint inventory_stock_count_lines_workspace_stock_fk
      foreign key(workspace_id,stock_id)
      references public.stock(workspace_id,id) on delete restrict not valid;
  end if;
end
$constraints$;

create or replace function public.main_workspace_list_stock_counts(p_workspace_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_rows jsonb;
begin
  if v_user is null or not public.has_ws_role(
    p_workspace_id,array['admin'::app_role,'manager'::app_role,'storekeeper'::app_role]
  ) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id',c.id,
      'count_number',c.count_number,
      'warehouse_id',c.warehouse_id,
      'warehouse_name',w.name,
      'status',c.status,
      'created_by',c.created_by,
      'created_at',c.created_at,
      'submitted_at',c.submitted_at,
      'approved_by',c.approved_by,
      'approved_at',c.approved_at,
      'approval_reason',c.approval_reason,
      'lines',coalesce((
        select jsonb_agg(jsonb_build_object(
          'stock_id',l.stock_id,
          'stock_name',s.name,
          'sku',s.sku,
          'unit',s.unit,
          'system_quantity',l.system_quantity,
          'counted_quantity',l.counted_quantity,
          'variance_quantity',l.variance_quantity,
          'counted_at',l.counted_at
        ) order by s.name,l.stock_id)
        from public.inventory_stock_count_lines l
        join public.stock s on s.workspace_id=l.workspace_id and s.id=l.stock_id
        where l.workspace_id=c.workspace_id and l.count_id=c.id
      ),'[]'::jsonb)
    ) order by c.created_at desc
  ),'[]'::jsonb)
  into v_rows
  from public.inventory_stock_counts c
  join public.warehouses w on w.workspace_id=c.workspace_id and w.id=c.warehouse_id
  where c.workspace_id=p_workspace_id;

  return jsonb_build_object('ok',true,'counts',v_rows);
end;
$function$;

revoke all on function public.main_workspace_list_stock_counts(text) from public,anon;
grant execute on function public.main_workspace_list_stock_counts(text) to authenticated;

commit;
