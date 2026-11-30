-- Part 2: enforce batch quality/expiry holds across serial and invoice allocation paths.
begin;

create or replace function public.guard_main_workspace_serial_batch_quality()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare v_quality text;v_batch_expiry date;v_control_expiry date;v_expiry date;
begin
  if new.batch_number is null or new.status not in ('in_stock','reserved','sold') then return new; end if;
  select c.quality_status,b.expires_on,c.expires_on
    into v_quality,v_batch_expiry,v_control_expiry
  from (select 1) seed
  left join public.inventory_batches b
    on b.workspace_id=new.workspace_id and b.stock_id=new.stock_id
   and b.warehouse_id=new.warehouse_id and b.batch_number=new.batch_number
  left join public.inventory_batch_controls c
    on c.workspace_id=new.workspace_id and c.stock_id=new.stock_id
   and c.warehouse_id=new.warehouse_id and c.batch_number=new.batch_number;
  v_quality:=coalesce(v_quality,'released');
  if v_batch_expiry is null then v_expiry:=v_control_expiry;
  elsif v_control_expiry is null then v_expiry:=v_batch_expiry;
  else v_expiry:=least(v_batch_expiry,v_control_expiry); end if;
  if v_quality<>'released' or (v_expiry is not null and v_expiry<current_date) then
    raise exception using errcode='23514',message='batch_not_allocatable_quality_or_expiry_hold';
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_main_workspace_serial_batch_quality() from public,anon,authenticated;

create or replace function public.guard_main_workspace_invoice_stock_allocation_batch_quality()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public
as $function$
declare
  v_batch public.inventory_batches%rowtype;
  v_quality text;
  v_control_expiry date;
  v_expiry date;
begin
  if new.batch_id is null then return new; end if;
  select * into v_batch from public.inventory_batches
  where workspace_id=new.workspace_id and stock_id=new.stock_id and id=new.batch_id
  for key share;
  if not found then
    raise exception using errcode='23503',message='invoice_stock_allocation_batch_mismatch';
  end if;
  select quality_status,expires_on into v_quality,v_control_expiry
  from public.inventory_batch_controls
  where workspace_id=new.workspace_id and stock_id=new.stock_id
    and warehouse_id=v_batch.warehouse_id and batch_number=v_batch.batch_number;
  v_quality:=coalesce(v_quality,'released');
  if v_batch.expires_on is null then v_expiry:=v_control_expiry;
  elsif v_control_expiry is null then v_expiry:=v_batch.expires_on;
  else v_expiry:=least(v_batch.expires_on,v_control_expiry); end if;
  if v_quality<>'released' or (v_expiry is not null and v_expiry<current_date) then
    raise exception using errcode='23514',message='batch_not_allocatable_quality_or_expiry_hold';
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_main_workspace_invoice_stock_allocation_batch_quality() from public,anon,authenticated;
drop trigger if exists main_workspace_invoice_stock_allocation_batch_quality on public.invoice_stock_allocations;
create trigger main_workspace_invoice_stock_allocation_batch_quality
before insert on public.invoice_stock_allocations
for each row execute function public.guard_main_workspace_invoice_stock_allocation_batch_quality();

commit;
