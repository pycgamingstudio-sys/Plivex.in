begin;

-- HR employee records must not require a Plivex login. A linked workspace member
-- remains optional and is still validated by the command boundary.
alter table public.workspace_hr_employees alter column user_id drop not null;
create table public.workspace_hr_departments (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 name text not null check(length(btrim(name)) between 2 and 100),
 code text,
 active boolean not null default true,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id),
 unique(workspace_id,name)
);
create unique index workspace_hr_departments_code_unique
 on public.workspace_hr_departments(workspace_id,upper(code)) where code is not null;
alter table public.workspace_hr_departments enable row level security;
create policy hr_departments_read on public.workspace_hr_departments for select to authenticated
 using(active and (business_access.hr_permission(workspace_id,'hr.manage') or exists(
  select 1 from public.workspace_members m where m.workspace_id=workspace_hr_departments.workspace_id
   and m.user_id=auth.uid() and m.status='active')));
revoke all on public.workspace_hr_departments from public,anon,authenticated;
grant select on public.workspace_hr_departments to authenticated;

alter table public.workspace_hr_employees
 add column employee_code text,
 add column employment_type text not null default 'employee'
  check(employment_type in ('employee','contractor','intern','temporary')),
 add column employment_status text not null default 'active'
  check(employment_status in ('active','probation','on_leave','notice_period','terminated')),
 add column hire_date date,
 add column termination_date date,
 add column job_title text,
 add column work_email text,
 add column work_phone text,
 add column department_id uuid,
 add column manager_employee_id uuid,
 add constraint workspace_hr_employee_department_fk
  foreign key(workspace_id,department_id) references public.workspace_hr_departments(workspace_id,id),
 add constraint workspace_hr_employee_manager_fk
  foreign key(workspace_id,manager_employee_id) references public.workspace_hr_employees(workspace_id,id),
 add constraint workspace_hr_employee_not_self_manager
  check(manager_employee_id is null or manager_employee_id<>id),
 add constraint workspace_hr_employee_termination_dates
  check(termination_date is null or hire_date is null or termination_date>=hire_date);
create unique index workspace_hr_employee_code_unique
 on public.workspace_hr_employees(workspace_id,upper(employee_code))
 where employee_code is not null and deleted_at is null;
create unique index workspace_hr_employee_email_unique
 on public.workspace_hr_employees(workspace_id,lower(work_email))
 where work_email is not null and deleted_at is null;
create index workspace_hr_employee_directory
 on public.workspace_hr_employees(workspace_id,employment_status,updated_at desc)
 where deleted_at is null;

create table public.workspace_hr_shifts (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 name text not null check(length(btrim(name)) between 2 and 100),
 starts_at time not null,
 ends_at time not null,
 timezone text not null,
 break_minutes smallint not null default 0 check(break_minutes between 0 and 720),
 days_of_week smallint[] not null default array[1,2,3,4,5]::smallint[]
  check(cardinality(days_of_week) between 1 and 7 and days_of_week <@ array[0,1,2,3,4,5,6]::smallint[]),
 active boolean not null default true,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,id),
 check(ends_at>starts_at)
);
create index workspace_hr_shifts_active on public.workspace_hr_shifts(workspace_id,active,name);
alter table public.workspace_hr_shifts enable row level security;
create policy hr_shifts_read on public.workspace_hr_shifts for select to authenticated
 using(active and (business_access.hr_permission(workspace_id,'hr.manage') or exists(
  select 1 from public.workspace_members m where m.workspace_id=workspace_hr_shifts.workspace_id
   and m.user_id=auth.uid() and m.status='active')));
revoke all on public.workspace_hr_shifts from public,anon,authenticated;
grant select on public.workspace_hr_shifts to authenticated;

create table public.workspace_hr_shift_assignments (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 employee_id uuid not null,
 shift_id uuid not null,
 starts_on date not null,
 ends_on date,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 deleted_at timestamptz,
 unique(workspace_id,id),
 foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id),
 foreign key(workspace_id,shift_id) references public.workspace_hr_shifts(workspace_id,id),
 check(ends_on is null or ends_on>=starts_on)
);
create index workspace_hr_shift_assignments_employee
 on public.workspace_hr_shift_assignments(workspace_id,employee_id,starts_on desc)
 where deleted_at is null;
alter table public.workspace_hr_shift_assignments enable row level security;
create policy hr_shift_assignments_read on public.workspace_hr_shift_assignments for select to authenticated
 using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or exists(
  select 1 from public.workspace_hr_employees e where e.workspace_id=workspace_hr_shift_assignments.workspace_id
   and e.id=workspace_hr_shift_assignments.employee_id and e.user_id=auth.uid() and e.deleted_at is null)));
revoke all on public.workspace_hr_shift_assignments from public,anon,authenticated;
grant select on public.workspace_hr_shift_assignments to authenticated;

alter table public.workspace_hr_attendance
 add column shift_assignment_id uuid,
 add constraint workspace_hr_attendance_shift_assignment_fk
  foreign key(workspace_id,shift_assignment_id) references public.workspace_hr_shift_assignments(workspace_id,id);

create function business_access.attach_hr_attendance_shift()
returns trigger language plpgsql set search_path=pg_catalog,public as $hr_attendance_shift$
begin
 if not exists(select 1 from public.workspace_hr_employees e
  where e.workspace_id=new.workspace_id and e.id=new.employee_id and e.deleted_at is null
   and e.employment_status<>'terminated') then raise exception 'hr_employee_not_active'; end if;
 if new.shift_assignment_id is null then
  select a.id into new.shift_assignment_id
  from public.workspace_hr_shift_assignments a
  join public.workspace_hr_shifts s on s.workspace_id=a.workspace_id and s.id=a.shift_id and s.active
  where a.workspace_id=new.workspace_id and a.employee_id=new.employee_id and a.deleted_at is null
   and (new.checked_in at time zone s.timezone)::date between a.starts_on and coalesce(a.ends_on,'infinity'::date)
   and extract(dow from new.checked_in at time zone s.timezone)::smallint=any(s.days_of_week)
  order by a.starts_on desc,a.created_at desc limit 1;
 end if;
 return new;
end; $hr_attendance_shift$;
revoke all on function business_access.attach_hr_attendance_shift() from public,anon,authenticated;
create trigger hr_attendance_employee_and_shift before insert on public.workspace_hr_attendance
 for each row execute function business_access.attach_hr_attendance_shift();

create table public.workspace_hr_employee_documents (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 employee_id uuid not null,
 document_type text not null check(document_type in ('contract','identity','tax','qualification','policy_acknowledgement','other')),
 title text not null check(length(btrim(title)) between 2 and 140),
 storage_path text not null,
 issued_on date,
 expires_on date,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 deleted_at timestamptz,
 unique(workspace_id,id),
 unique(workspace_id,storage_path),
 foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id),
 check(expires_on is null or issued_on is null or expires_on>=issued_on)
);
create index workspace_hr_documents_expiry
 on public.workspace_hr_employee_documents(workspace_id,expires_on)
 where deleted_at is null and expires_on is not null;
alter table public.workspace_hr_employee_documents enable row level security;
create policy hr_employee_documents_read on public.workspace_hr_employee_documents for select to authenticated
 using(deleted_at is null and (business_access.hr_permission(workspace_id,'hr.manage') or exists(
  select 1 from public.workspace_hr_employees e where e.workspace_id=workspace_hr_employee_documents.workspace_id
   and e.id=workspace_hr_employee_documents.employee_id and e.user_id=auth.uid() and e.deleted_at is null)));
revoke all on public.workspace_hr_employee_documents from public,anon,authenticated;
grant select on public.workspace_hr_employee_documents to authenticated;

create function business_access.hr_employee_document_access(object_name text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $hr_doc_access$
 select exists(
  select 1 from public.workspace_hr_employee_documents d
  join public.workspace_hr_employees e on e.workspace_id=d.workspace_id and e.id=d.employee_id
  where d.storage_path=object_name and d.deleted_at is null and e.user_id=auth.uid() and e.deleted_at is null
 );
$hr_doc_access$;
revoke all on function business_access.hr_employee_document_access(text) from public,anon,authenticated;
grant execute on function business_access.hr_employee_document_access(text) to authenticated;

-- Private storage: managers upload/manage; an employee can only read their own files.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('workspace-hr-documents','workspace-hr-documents',false,10485760,
 array['application/pdf','image/jpeg','image/png'])
on conflict(id) do update set public=false,file_size_limit=10485760,
 allowed_mime_types=excluded.allowed_mime_types;

create policy hr_document_objects_read on storage.objects for select to authenticated
 using(bucket_id='workspace-hr-documents' and (
  business_access.hr_permission(split_part(name,'/',1),'hr.manage')
  or business_access.hr_employee_document_access(name)));
create policy hr_document_objects_insert on storage.objects for insert to authenticated
 with check(bucket_id='workspace-hr-documents'
  and business_access.hr_permission(split_part(name,'/',1),'hr.manage'));
create policy hr_document_objects_update on storage.objects for update to authenticated
 using(bucket_id='workspace-hr-documents' and business_access.hr_permission(split_part(name,'/',1),'hr.manage'))
 with check(bucket_id='workspace-hr-documents' and business_access.hr_permission(split_part(name,'/',1),'hr.manage'));
create policy hr_document_objects_delete on storage.objects for delete to authenticated
 using(bucket_id='workspace-hr-documents' and business_access.hr_permission(split_part(name,'/',1),'hr.manage'));

create or replace function business_access.guard_hr_shift_assignment_overlap()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if new.deleted_at is null and exists(
  select 1 from public.workspace_hr_shift_assignments a
  where a.workspace_id=new.workspace_id and a.employee_id=new.employee_id
   and a.deleted_at is null and a.id<>new.id
   and daterange(a.starts_on,a.ends_on,'[]') && daterange(new.starts_on,new.ends_on,'[]')
 ) then raise exception 'overlapping_shift_assignment'; end if;
 return new;
end; $$;
revoke all on function business_access.guard_hr_shift_assignment_overlap() from public,anon,authenticated;
create trigger hr_shift_assignment_no_overlap before insert or update on public.workspace_hr_shift_assignments
 for each row execute function business_access.guard_hr_shift_assignment_overlap();

create or replace function business_access.guard_hr_leave_overlap()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if new.deleted_at is null and new.status in ('requested','approved') and not exists(
  select 1 from public.workspace_hr_employees e where e.workspace_id=new.workspace_id and e.id=new.employee_id
   and e.deleted_at is null and e.employment_status<>'terminated'
 ) then raise exception 'hr_employee_not_active'; end if;
 if new.deleted_at is null and new.status in ('requested','approved') and exists(
  select 1 from public.workspace_hr_leave_requests r
  where r.workspace_id=new.workspace_id and r.employee_id=new.employee_id
   and r.deleted_at is null and r.status in ('requested','approved') and r.id<>new.id
   and daterange(r.starts_on,r.ends_on,'[]') && daterange(new.starts_on,new.ends_on,'[]')
 ) then raise exception 'overlapping_leave_request'; end if;
 return new;
end; $$;
revoke all on function business_access.guard_hr_leave_overlap() from public,anon,authenticated;
create trigger hr_leave_request_no_overlap before insert or update on public.workspace_hr_leave_requests
 for each row execute function business_access.guard_hr_leave_overlap();

create function public.main_workspace_hr_lifecycle_command(w text,cmd text,k uuid,v jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 actor uuid:=auth.uid(); cc text; old jsonb; fingerprint text; emp uuid; dept uuid;
 linked_user uuid; storage_key text; result jsonb; term_date date;
begin
 if actor is null or not exists(select 1 from public.workspace_members m
  where m.workspace_id=w and m.user_id=actor and m.status='active')
  or not business_access.hr_permission(w,'hr.manage') then
  raise exception using errcode='42501',message='hr_access_denied';
 end if;
 if k is null or jsonb_typeof(v) is distinct from 'object' then raise exception 'invalid_hr_lifecycle_command'; end if;
 select country_code into strict cc from public.workspace_settings
  where workspace_id=w and business_os_hr_enabled;
 perform pg_advisory_xact_lock(hashtextextended(w||':hr-lifecycle',0));
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(cmd,v)::text,'UTF8')),'hex');
 select metadata into old from public.workspace_audit_events
  where workspace_id=w and actor_id=actor and correlation_id=k and entity_type='hr_lifecycle_command';
 if found then
  if old->>'hash' is distinct from fingerprint then raise exception 'retry_payload_changed'; end if;
  return jsonb_build_object('ok',true,'id',old->>'id','duplicate',true);
 end if;
 emp:=nullif(v->>'employee_id','')::uuid;
 dept:=nullif(v->>'department_id','')::uuid;
 linked_user:=nullif(v->>'user_id','')::uuid;
 result:=jsonb_build_object('ok',true,'id',k);
 case cmd
 when 'department' then
  insert into public.workspace_hr_departments(id,workspace_id,name,code,created_by)
  values(k,w,btrim(v->>'name'),nullif(upper(btrim(v->>'code')),''),actor);
 when 'employee_profile' then
  if coalesce(nullif(v->>'employment_status',''),'active') not in ('active','probation') then
   raise exception 'invalid_initial_employment_status';
  end if;
  if linked_user is not null and not exists(select 1 from public.workspace_members m
   where m.workspace_id=w and m.user_id=linked_user and m.status='active') then raise exception 'active_member_required'; end if;
  insert into public.workspace_hr_employees(
   id,workspace_id,country_code,user_id,name,state_code,employee_code,employment_type,
   employment_status,hire_date,job_title,work_email,work_phone,department_id,manager_employee_id,created_by
  ) values(k,w,cc,linked_user,btrim(v->>'name'),coalesce(nullif(upper(btrim(v->>'state_code')),''),'*'),
   nullif(upper(btrim(v->>'employee_code')),''),coalesce(nullif(v->>'employment_type',''),'employee'),
   coalesce(nullif(v->>'employment_status',''),'active'),nullif(v->>'hire_date','')::date,
   nullif(btrim(v->>'job_title'),''),nullif(lower(btrim(v->>'work_email')),''),
   nullif(btrim(v->>'work_phone'),''),dept,nullif(v->>'manager_employee_id','')::uuid,actor);
 when 'employee_update' then
  if emp is null then raise exception 'employee_required'; end if;
  if v->>'employment_status'='terminated' then raise exception 'use_employee_terminate_command'; end if;
  if linked_user is not null and not exists(select 1 from public.workspace_members m
   where m.workspace_id=w and m.user_id=linked_user and m.status='active') then raise exception 'active_member_required'; end if;
  update public.workspace_hr_employees e set
   user_id=case when v ? 'user_id' then linked_user else e.user_id end,
   name=coalesce(nullif(btrim(v->>'name'),''),e.name),
   state_code=coalesce(nullif(upper(btrim(v->>'state_code')),''),e.state_code),
   employee_code=case when v ? 'employee_code' then nullif(upper(btrim(v->>'employee_code')),'') else e.employee_code end,
   employment_type=coalesce(nullif(v->>'employment_type',''),e.employment_type),
   employment_status=coalesce(nullif(v->>'employment_status',''),e.employment_status),
   hire_date=case when v ? 'hire_date' then nullif(v->>'hire_date','')::date else e.hire_date end,
   termination_date=case when v ? 'termination_date' then nullif(v->>'termination_date','')::date else e.termination_date end,
   job_title=case when v ? 'job_title' then nullif(btrim(v->>'job_title'),'') else e.job_title end,
   work_email=case when v ? 'work_email' then nullif(lower(btrim(v->>'work_email')),'') else e.work_email end,
   work_phone=case when v ? 'work_phone' then nullif(btrim(v->>'work_phone'),'') else e.work_phone end,
   department_id=case when v ? 'department_id' then dept else e.department_id end,
   manager_employee_id=case when v ? 'manager_employee_id' then nullif(v->>'manager_employee_id','')::uuid else e.manager_employee_id end,
   updated_at=now()
  where e.workspace_id=w and e.id=emp and e.deleted_at is null and e.employment_status<>'terminated';
  if not found then raise exception 'employee_unavailable'; end if;
 when 'employee_terminate' then
  if emp is null then raise exception 'employee_required'; end if;
  update public.workspace_hr_employees set employment_status='terminated',
   termination_date=coalesce(nullif(v->>'termination_date','')::date,current_date),updated_at=now()
   where workspace_id=w and id=emp and deleted_at is null and employment_status<>'terminated'
   returning termination_date into term_date;
  if not found then raise exception 'employee_unavailable_or_terminated'; end if;
  update public.workspace_hr_employment_contracts set ends_on=term_date,updated_at=now()
   where workspace_id=w and employee_id=emp and deleted_at is null and starts_on<=term_date
    and (ends_on is null or ends_on>term_date);
  update public.workspace_hr_employment_contracts set deleted_at=now(),updated_at=now()
   where workspace_id=w and employee_id=emp and deleted_at is null and starts_on>term_date;
  update public.workspace_hr_shift_assignments set ends_on=term_date,updated_at=now()
   where workspace_id=w and employee_id=emp and deleted_at is null and starts_on<=term_date
    and (ends_on is null or ends_on>term_date);
  update public.workspace_hr_shift_assignments set deleted_at=now(),updated_at=now()
   where workspace_id=w and employee_id=emp and deleted_at is null and starts_on>term_date;
 when 'document' then
  if emp is null then raise exception 'employee_required'; end if;
  storage_key:=v->>'storage_path';
  if storage_key is null or left(storage_key,length(w||'/'||emp::text||'/'))<>(w||'/'||emp::text||'/') or position('..' in storage_key)>0 then
   raise exception 'invalid_document_storage_path';
  end if;
  if not exists(select 1 from storage.objects o where o.bucket_id='workspace-hr-documents' and o.name=storage_key) then
   raise exception 'document_upload_missing';
  end if;
  insert into public.workspace_hr_employee_documents(
   id,workspace_id,employee_id,document_type,title,storage_path,issued_on,expires_on,created_by
  ) values(k,w,emp,v->>'document_type',btrim(v->>'title'),storage_key,
   nullif(v->>'issued_on','')::date,nullif(v->>'expires_on','')::date,actor);
 when 'shift' then
  if not exists(select 1 from pg_timezone_names where name=coalesce(nullif(v->>'timezone',''),'UTC')) then
   raise exception 'invalid_shift_timezone';
  end if;
  insert into public.workspace_hr_shifts(id,workspace_id,name,starts_at,ends_at,timezone,break_minutes,days_of_week,created_by)
  values(k,w,btrim(v->>'name'),(v->>'starts_at')::time,(v->>'ends_at')::time,
   coalesce(nullif(v->>'timezone',''),'UTC'),
   coalesce(nullif(v->>'break_minutes','')::smallint,0),
   coalesce(string_to_array(v->>'days_of_week',',')::smallint[],array[1,2,3,4,5]::smallint[]),actor);
 when 'shift_assign' then
  if emp is null or not exists(select 1 from public.workspace_hr_employees e
   where e.workspace_id=w and e.id=emp and e.deleted_at is null and e.employment_status<>'terminated')
   or not exists(select 1 from public.workspace_hr_shifts s
   where s.workspace_id=w and s.id=nullif(v->>'shift_id','')::uuid and s.active) then raise exception 'employee_or_active_shift_required'; end if;
  insert into public.workspace_hr_shift_assignments(id,workspace_id,employee_id,shift_id,starts_on,ends_on,created_by)
  values(k,w,emp,(v->>'shift_id')::uuid,(v->>'starts_on')::date,nullif(v->>'ends_on','')::date,actor);
 when 'leave_request' then
  if emp is null or not exists(select 1 from public.workspace_hr_employees e
   where e.workspace_id=w and e.id=emp and e.deleted_at is null and e.employment_status<>'terminated')
   or not exists(select 1 from public.workspace_hr_leave_types t
   where t.workspace_id=w and t.id=nullif(v->>'leave_type_id','')::uuid and t.deleted_at is null) then
   raise exception 'employee_or_leave_type_required';
  end if;
  insert into public.workspace_hr_leave_requests(id,workspace_id,country_code,employee_id,leave_type_id,starts_on,ends_on,created_by)
  values(k,w,cc,emp,(v->>'leave_type_id')::uuid,(v->>'starts_on')::date,(v->>'ends_on')::date,actor);
 when 'attendance_record' then
  if emp is null then raise exception 'employee_required'; end if;
  insert into public.workspace_hr_attendance(id,workspace_id,country_code,employee_id,checked_in,checked_out,created_by)
  values(k,w,cc,emp,(v->>'checked_in')::timestamptz,nullif(v->>'checked_out','')::timestamptz,actor);
 when 'attendance_adjust' then
  update public.workspace_hr_attendance set
   checked_in=(v->>'checked_in')::timestamptz,
   checked_out=nullif(v->>'checked_out','')::timestamptz,
   updated_at=now()
  where workspace_id=w and id=nullif(v->>'attendance_id','')::uuid and deleted_at is null
   and (nullif(v->>'checked_out','') is null or (v->>'checked_out')::timestamptz>=(v->>'checked_in')::timestamptz);
  if not found then raise exception 'attendance_record_unavailable'; end if;
 else raise exception 'unknown_hr_lifecycle_command';
 end case;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.lifecycle.'||cmd,'hr_lifecycle_command',k::text,k,jsonb_build_object('hash',fingerprint,'id',k));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation or datetime_field_overflow then
 raise exception using errcode='22023',message='invalid_or_duplicate_hr_details';
end; $$;
revoke all on function public.main_workspace_hr_lifecycle_command(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_lifecycle_command(text,text,uuid,jsonb) to authenticated;

create function public.main_workspace_hr_can_manage(w text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $hr_can_manage$
 select business_access.hr_permission(w,'hr.manage');
$hr_can_manage$;
revoke all on function public.main_workspace_hr_can_manage(text) from public,anon,authenticated;
grant execute on function public.main_workspace_hr_can_manage(text) to authenticated;

commit;
