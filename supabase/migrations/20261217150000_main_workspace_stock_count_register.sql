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

create or replace function public.main_workspace_approve_stock_count(
  p_workspace_id text,p_count_id uuid,p_reason text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_user uuid:=auth.uid();
  v_count public.inventory_stock_counts%rowtype;
  v_line record;
  v_changed integer:=0;
  v_stale jsonb;
begin
  if v_user is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if nullif(btrim(p_reason),'') is null then
    return jsonb_build_object('ok',false,'reason','approval_reason_required');
  end if;
  select * into v_count from public.inventory_stock_counts
   where workspace_id=p_workspace_id and id=p_count_id for update;
  if not found or v_count.status<>'submitted' then
    return jsonb_build_object('ok',false,'reason','stock_count_not_submitted');
  end if;
  if exists(
    select 1 from public.inventory_stock_count_lines
    where workspace_id=p_workspace_id and count_id=p_count_id and counted_quantity is null
  ) then
    return jsonb_build_object('ok',false,'reason','count_lines_incomplete');
  end if;

  -- Lock every counted stock row before comparing the original snapshot. If stock
  -- changed while the count was in progress, reject approval instead of overwriting
  -- receipts, sales or transfers posted after the physical count began.
  perform 1
  from public.inventory_stock_count_lines l
  join public.stock s on s.workspace_id=l.workspace_id and s.id=l.stock_id
  where l.workspace_id=p_workspace_id and l.count_id=p_count_id
  order by l.stock_id
  for update of s;

  select coalesce(jsonb_agg(jsonb_build_object(
    'stock_id',l.stock_id,
    'stock_name',s.name,
    'snapshot_quantity',l.system_quantity,
    'current_quantity',s.quantity
  ) order by s.name,l.stock_id),'[]'::jsonb)
  into v_stale
  from public.inventory_stock_count_lines l
  join public.stock s on s.workspace_id=l.workspace_id and s.id=l.stock_id
  where l.workspace_id=p_workspace_id and l.count_id=p_count_id
    and s.quantity is distinct from l.system_quantity;

  if jsonb_array_length(v_stale)>0 then
    return jsonb_build_object(
      'ok',false,
      'reason','stock_changed_since_count_started',
      'stale_lines',v_stale
    );
  end if;

  perform set_config('plivex.inventory_movement_type','stock_count_adjustment',true);
  perform set_config('plivex.inventory_reason',left(btrim(p_reason),500),true);
  perform set_config('plivex.inventory_source_type','stock_count',true);
  perform set_config('plivex.inventory_source_id',p_count_id::text,true);

  for v_line in
    select l.stock_id,l.counted_quantity,s.quantity
    from public.inventory_stock_count_lines l
    join public.stock s on s.id=l.stock_id and s.workspace_id=l.workspace_id
    where l.workspace_id=p_workspace_id and l.count_id=p_count_id
    order by l.stock_id
    for update of s
  loop
    if v_line.quantity is distinct from v_line.counted_quantity then
      update public.stock set quantity=v_line.counted_quantity,updated_at=now()
       where workspace_id=p_workspace_id and id=v_line.stock_id;
      v_changed:=v_changed+1;
    end if;
  end loop;

  update public.inventory_stock_counts set status='approved',approved_by=v_user,
    approved_at=now(),approval_reason=left(btrim(p_reason),500)
   where workspace_id=p_workspace_id and id=p_count_id;
  return jsonb_build_object('ok',true,'status','approved','adjusted_items',v_changed);
end;
$function$;

revoke all on function public.main_workspace_approve_stock_count(text,uuid,text) from public,anon;
grant execute on function public.main_workspace_approve_stock_count(text,uuid,text) to authenticated;

commit;
