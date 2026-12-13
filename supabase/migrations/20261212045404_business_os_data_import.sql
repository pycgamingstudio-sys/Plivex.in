begin;
alter table public.workspace_settings add column business_os_import_enabled boolean not null default true;
insert into public.workspace_permission_catalog(permission_key,label,description,default_roles,elevated)
values('import.manage','Manage imports','Preview and import new customer and product records',array['admin']::app_role[],true)
on conflict(permission_key) do nothing;
do $$
declare expr text;
begin
 select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid='public.workspace_permission_overrides'::regclass and conname='workspace_permission_overrides_permission_key_check';
 alter table public.workspace_permission_overrides drop constraint workspace_permission_overrides_permission_key_check;
 execute 'alter table public.workspace_permission_overrides add constraint workspace_permission_overrides_permission_key_check check ('||expr||' or permission_key=''import.manage'')';
 select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid='public.workspace_approval_policies'::regclass and conname='workspace_approval_policies_action_type_check';
 alter table public.workspace_approval_policies drop constraint workspace_approval_policies_action_type_check;
 execute 'alter table public.workspace_approval_policies add constraint workspace_approval_policies_action_type_check check ('||expr||' or action_type=''import.rollback'')';
end; $$;
create function business_access.import_access(w text) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and exists(select 1 from public.workspace_settings where workspace_id=w and business_os_import_enabled)
 and public.main_workspace_user_has_permission(w,auth.uid(),'import.manage') and public.main_workspace_user_can_access_scope(w,auth.uid(),'workspace','*');
$$;
revoke all on function business_access.import_access(text) from public,anon,authenticated;
grant execute on function business_access.import_access(text) to authenticated;
create table public.workspace_import_batches (
 id uuid primary key,workspace_id text not null references public.workspace_settings(workspace_id),country_code text not null,
 name text not null check(length(name) between 1 and 180), target text not null check(target in ('clients','stock')),
 status text not null check(status in ('preview','applied','discarded','rollback_pending','rolled_back')), input jsonb not null, inserted_ids uuid[], inserted_snapshots jsonb, approval_id uuid references public.workspace_approval_requests(id),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz
);
create index workspace_import_batch_recent on public.workspace_import_batches(workspace_id,created_at desc) where deleted_at is null;
alter table public.workspace_import_batches enable row level security;
create policy import_read on public.workspace_import_batches for select to authenticated using(deleted_at is null and business_access.import_access(workspace_id));
revoke all on public.workspace_import_batches from public,anon,authenticated;
grant select on public.workspace_import_batches to authenticated;

create function public.main_workspace_import(w text,cmd text,batch_id uuid,file_name text default null,resource text default null,rows_in jsonb default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); b public.workspace_import_batches%rowtype; cc text; currency text; r jsonb; row_id uuid; ids uuid[]:='{}'; identity_key text; seen text[]:='{}'; approved public.workspace_approval_requests%rowtype; proof jsonb; outcome jsonb; snapshots jsonb:='{}';
 item jsonb; relation record; dependent boolean;
begin
 if actor is null or not business_access.import_access(w) then raise exception using errcode='42501',message='import_access_denied';end if;
 if batch_id is null or cmd not in ('preview','apply','discard','request_rollback','rollback') then raise exception 'invalid_import';end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':import',0));
 select * into b from public.workspace_import_batches where id=batch_id and workspace_id=w and deleted_at is null for update;
 if found then
  if b.created_by<>actor then raise exception 'import_owner_required';end if;
  if cmd='preview' and (file_name,resource,rows_in) is distinct from (b.name,b.target,b.input) then raise exception 'import_retry_changed';end if;
  if cmd='preview' or (cmd='apply' and b.status='applied') or (cmd='discard' and b.status='discarded') or (cmd='rollback' and b.status='rolled_back') or (cmd='request_rollback' and b.status='rollback_pending')
  then return jsonb_build_object('ok',true,'status',b.status,'count',jsonb_array_length(b.input));end if;
  if not ((b.status='preview' and cmd in ('apply','discard')) or (b.status='applied' and cmd='request_rollback') or (b.status='rollback_pending' and cmd='rollback')) then raise exception 'import_preview_required';end if;
 elsif cmd='preview' then
  if resource is null or resource not in ('clients','stock') or jsonb_typeof(rows_in) is distinct from 'array'
  or jsonb_array_length(rows_in) not between 1 and 250 or octet_length(rows_in::text)>300000 then raise exception 'invalid_import_batch';end if;
  b.target:=resource;b.input:=rows_in;
 else raise exception 'import_batch_unavailable';
 end if;
 select country_code,currency_code into strict cc,currency from public.workspace_settings where workspace_id=w;
 if cmd in ('request_rollback','rollback') then
  proof:=jsonb_build_object('batch',batch_id,'target',b.target,'name',b.name,'count',cardinality(b.inserted_ids),
   'snapshot',encode(sha256(convert_to(b.inserted_snapshots::text,'UTF8')),'hex'));
  if cmd='request_rollback' then
   insert into public.workspace_approval_policies(workspace_id,action_type,enabled,minimum_amount,currency_code,approval_levels,escalation_after_hours,escalation_role,prevent_self_approval,created_by,updated_by)
   values(w,'import.rollback',true,0,currency,array['admin'::app_role],24,'admin',true,actor,actor)
   on conflict(workspace_id,action_type) do nothing;
   outcome:=public.main_workspace_request_approval_v2(w,actor,'import.rollback','import_batch',batch_id::text,0,currency,proof,'{"document_type":"import_batch"}');
   if outcome->>'ok' is distinct from 'true' then raise exception 'approval_required';end if;
   update public.workspace_import_batches set status='rollback_pending',approval_id=(outcome->>'request_id')::uuid,updated_at=now() where id=batch_id;
  else
   select * into strict approved from public.workspace_approval_requests where id=b.approval_id and workspace_id=w and requested_by=actor and status='approved'
    and action_type='import.rollback' and entity_id=batch_id::text and consumed_at is null and expires_at>now() and stale_at is null for update;
   if approved.approval_snapshot is distinct from proof then raise exception 'approval_snapshot_changed';end if;
   foreach row_id in array b.inserted_ids loop
    execute format('select to_jsonb(t) from public.%I t where workspace_id=$1 and id=$2 for update',b.target) into item using w,row_id;
    if item is null or item is distinct from b.inserted_snapshots->(row_id::text) then raise exception 'imported_record_changed';end if;
    for relation in select distinct c.conrelid::regclass as tbl, a.attname as col
       from pg_constraint c cross join lateral unnest(c.conkey,c.confkey) as k(child,parent)
       join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.child
       join pg_attribute origin on origin.attrelid=c.confrelid and origin.attnum=k.parent and origin.attname='id'
       where c.contype='f' and c.confrelid=to_regclass('public.'||b.target)
    loop
     execute format('select exists(select 1 from %s where %I=$1)',relation.tbl,relation.col) into dependent using row_id;
     if dependent then raise exception 'imported_record_in_use';end if;
    end loop;
    execute format('delete from public.%I where workspace_id=$1 and id=$2',b.target) using w,row_id;
    execute format('select exists(select 1 from public.%I where workspace_id=$1 and id=$2)',b.target) into dependent using w,row_id;
    if dependent then raise exception 'rollback_verification_failed';end if;
   end loop;
   update public.workspace_approval_requests set consumed_at=now(),consumed_by=actor where id=approved.id;
   update public.workspace_import_batches set status='rolled_back',updated_at=now() where id=batch_id;
  end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
  values(w,actor,'import.'||cmd,'import_batch',batch_id::text,proof);
  return jsonb_build_object('ok',true,'count',cardinality(b.inserted_ids));
 end if;
 if cmd='apply' then
  -- Coordinate duplicate checks with the normal insert/update paths.
  if not public.has_ws_role(w,array['admin'::app_role,'manager'::app_role]) then raise exception 'record_write_access_required';end if;
  execute format('lock table public.%I in share row exclusive mode',b.target);
 end if;
 if cmd<>'discard' then
  for r in select value from jsonb_array_elements(b.input) loop
   if jsonb_typeof(r)<>'object' or coalesce(length(btrim(r->>'name')),0) not between 1 and 160 or octet_length(r::text)>2500
    or (b.target='stock' and (coalesce(r->>'price','0') !~ '^[0-9]{1,10}([.][0-9]{1,4})?$' or coalesce(r->>'quantity','0') !~ '^[0-9]{1,10}([.][0-9]{1,4})?$'))
    then raise exception 'invalid_import_row';end if;
   identity_key:=lower(btrim(coalesce(nullif(r->>case b.target when 'clients' then 'email' else 'sku' end,''),r->>'name')));
   if identity_key=any(seen) or (b.target='clients' and exists(select 1 from public.clients where workspace_id=w and lower(btrim(coalesce(nullif(email,''),name)))=identity_key))
   or (b.target='stock' and exists(select 1 from public.stock where workspace_id=w and lower(btrim(coalesce(nullif(sku,''),name)))=identity_key))
   then raise exception 'duplicate_row: %',identity_key;end if;
   seen:=array_append(seen,identity_key);
   if cmd='apply' then
    if b.target='clients' then
     insert into public.clients(workspace_id,name,company,email,phone,gstin,address)
     values(w,btrim(r->>'name'),r->>'company',r->>'email',r->>'phone',r->>'gstin',r->>'address') returning id into row_id;
     if not exists(select 1 from public.clients where workspace_id=w and id=row_id) then raise exception 'import_insert_verification_failed';end if;
    else
     insert into public.stock(workspace_id,name,sku,unit,quantity,price,currency_code)
     values(w,btrim(r->>'name'),r->>'sku',r->>'unit',coalesce((r->>'quantity')::numeric,0),coalesce((r->>'price')::numeric,0),currency) returning id into row_id;
     if not exists(select 1 from public.stock where workspace_id=w and id=row_id) then raise exception 'import_insert_verification_failed';end if;
    end if;
    ids:=array_append(ids,row_id);
    execute format('select to_jsonb(t) from public.%I t where workspace_id=$1 and id=$2',b.target) into item using w,row_id;
    snapshots:=snapshots||jsonb_build_object(row_id::text,item);
   end if;
  end loop;
 end if;
 if cmd='preview' then
  insert into public.workspace_import_batches(id,workspace_id,country_code,name,target,status,input,created_by) values(batch_id,w,cc,file_name,b.target,'preview',b.input,actor);
 else
  update public.workspace_import_batches set status=case cmd when 'apply' then 'applied' else 'discarded' end,inserted_ids=ids,inserted_snapshots=snapshots,updated_at=now() where id=batch_id;
 end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
 values(w,actor,'import.'||cmd,'import_batch',batch_id::text,jsonb_build_object('target',b.target,'count',jsonb_array_length(b.input)));
 return jsonb_build_object('ok',true,'count',jsonb_array_length(b.input));
end; $$;
revoke all on function public.main_workspace_import(text,text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_import(text,text,uuid,text,text,jsonb) to authenticated;
commit;
