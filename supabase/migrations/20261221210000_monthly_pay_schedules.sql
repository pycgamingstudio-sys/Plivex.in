-- Effective-dated, workspace-specific schedules. No default tax assumptions.
create table business_access.pay_schedules(
 id uuid primary key default gen_random_uuid(), workspace_id text not null, employee_id uuid not null,
 country text not null, state_code text not null, currency text not null, starts date not null, ends date not null,
 rules jsonb not null, author uuid not null, reviewer uuid, reviewed_at timestamptz, stopped_at timestamptz,
 foreign key(workspace_id,employee_id) references public.workspace_hr_employees(workspace_id,id),
 check(starts<=ends and ends<starts+interval '12 months' and extract(day from starts)=1 and extract(day from ends)=1),
 check(author is distinct from reviewer)
);
create index current_schedules on business_access.pay_schedules(workspace_id,employee_id,starts) where stopped_at is null;
alter table business_access.pay_schedules enable row level security;
revoke all on business_access.pay_schedules from public,anon,authenticated;

create function business_access.schedule_inputs(cc text, rules jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare spec jsonb:=business_access.pay_components(cc); side text; component text; line jsonb; band jsonb;
 gross numeric; amount numeric; low numeric; high numeric; pct numeric; result jsonb;
begin
 if cc not in ('US','GB','AU','SG','CA') or spec is null or pg_column_size(rules)>65536
 or coalesce(rules->>'gross','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
 or coalesce(length(trim(rules->>'basis')),0) not between 8 and 200 then raise exception 'INVALID_SCHEDULE'; end if;
 gross:=(rules->>'gross')::numeric;
 result:=jsonb_build_object('gross',gross,'country',cc,'currency',spec->>'currency','basis',rules->>'basis','employee','{}'::jsonb,'employer','{}'::jsonb);
 foreach side in array array['employee','employer'] loop
  if jsonb_typeof(rules->side) is distinct from 'object' or (rules->side)-array(select jsonb_array_elements_text(spec->side)) <> '{}'::jsonb then raise exception 'UNKNOWN_COMPONENT'; end if;
  for component in select jsonb_array_elements_text(spec->side) loop
   line:=rules->side->component;
   if jsonb_typeof(line) is distinct from 'object' or coalesce(line->>'fixed','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
   or jsonb_typeof(line->'bands') is distinct from 'array' or jsonb_array_length(line->'bands')>30 then raise exception 'INVALID_COMPONENT %',component; end if;
   amount:=(line->>'fixed')::numeric; low:=0;
   for band in select value from jsonb_array_elements(line->'bands') loop
    if coalesce(band->>'rate','') !~ '^[0-9]{1,3}([.][0-9]{1,6})?$' or coalesce(band->>'to','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
    then raise exception 'INVALID_BAND'; end if;
    high:=(band->>'to')::numeric; pct:=(band->>'rate')::numeric;
    if high<=low or pct>100 then raise exception 'INVALID_BAND_ORDER_OR_RATE'; end if;
    amount:=amount+greatest(0,least(high,gross)-low)*pct/100; low:=high;
   end loop;
   result:=jsonb_set(result,array[side,component],jsonb_build_object('base',0,'percent',0,'amount',round(amount,2)));
  end loop;
 end loop;
 perform business_access.assess_pay(cc,result);
 return result;
end $$;
revoke all on function business_access.schedule_inputs(text,jsonb) from public,anon,authenticated;

create function public.workspace_pay_schedule(w text, op text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare access_info jsonb; actor uuid:=auth.uid(); cc text; curr text; manager boolean; accountant boolean;
 p business_access.pay_schedules%rowtype; inputs jsonb; n integer:=0; period_start date; target uuid:=(args->>'run')::uuid;
begin
 access_info:=public.workspace_monthly_pay(w,'list');
 manager:=(access_info->>'manage')::boolean; accountant:=(access_info->>'review')::boolean;
 select country_code,currency_code into strict cc,curr from public.workspace_settings where workspace_id=w;
 if op='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',e.name,'region',s.state_code,'starts',s.starts,'ends',s.ends,
    'rules',s.rules,'verified',s.reviewed_at,'canVerify',accountant and actor<>s.author,
    'totals',business_access.assess_pay(cc,business_access.schedule_inputs(cc,s.rules))) order by s.starts desc)
   from business_access.pay_schedules s join public.workspace_hr_employees e on e.workspace_id=w and e.id=s.employee_id
   where s.workspace_id=w and s.country=cc and s.currency=curr and s.stopped_at is null and e.deleted_at is null),'[]'::jsonb);
 end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':hr',0));
 if op='propose' and manager then
  inputs:=business_access.schedule_inputs(cc,args->'rules');
  insert into business_access.pay_schedules(workspace_id,employee_id,country,state_code,currency,starts,ends,rules,author)
   select w,e.id,cc,e.state_code,curr,(args->>'starts')::date,(args->>'ends')::date,args->'rules',actor
   from public.workspace_hr_employees e where e.workspace_id=w and e.country_code=cc and e.id=(args->>'employee')::uuid
    and e.deleted_at is null and e.employment_type<>'contractor' returning * into strict p;
 elsif (op='approve' and accountant) or (op='stop' and (manager or accountant)) then
  select * into strict p from business_access.pay_schedules where workspace_id=w and id=(args->>'id')::uuid
   and country=cc and currency=curr and stopped_at is null for update;
  if op='approve' then
   if p.author=actor or p.reviewer is not null then raise exception 'INDEPENDENT_REVIEW_REQUIRED'; end if;
   if exists(select from business_access.pay_schedules s where s.workspace_id=w and s.employee_id=p.employee_id
    and s.stopped_at is null and s.reviewed_at is not null and s.starts<=p.ends and s.ends>=p.starts)
   then raise exception 'OVERLAPPING_SCHEDULE'; end if;
   update business_access.pay_schedules set reviewer=actor,reviewed_at=now() where id=p.id;
  else
   update business_access.pay_schedules set stopped_at=now() where id=p.id;
  end if;
 elsif op='generate' and manager then
  select period into strict period_start from public.workspace_hr_payroll_runs where workspace_id=w and country_code=cc
   and id=target and status='draft' and deleted_at is null for update;
  for p in select s.* from business_access.pay_schedules s join public.workspace_hr_employees e on e.workspace_id=w and e.id=s.employee_id
   where s.workspace_id=w and s.country=cc and s.currency=curr and s.stopped_at is null and s.reviewed_at is not null
    and period_start between s.starts and s.ends and e.state_code=s.state_code and e.country_code=cc and e.deleted_at is null
    and e.employment_status='active' and e.employment_type<>'contractor' and (e.hire_date is null or e.hire_date<=period_start)
    and (e.termination_date is null or e.termination_date>=period_start+interval '1 month'-interval '1 day')
    and not exists(select from business_access.monthly_assessments a where a.workspace_id=w and a.run_id=target and a.employee_id=e.id)
   for share of e loop
   inputs:=business_access.schedule_inputs(cc,p.rules);
   inputs:=jsonb_set(inputs,'{basis}',to_jsonb((inputs->>'basis')||' · schedule '||p.id::text||' · '||period_start::text));
   perform public.workspace_monthly_pay(w,'save',jsonb_build_object('employee',p.employee_id,'run',target,'details',inputs));
   n:=n+1;
  end loop;
 else raise exception 'SCHEDULE_PERMISSION_REQUIRED'; end if;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'hr.schedule.'||op,'hr_command',coalesce(target,p.id)::text,gen_random_uuid(),jsonb_build_object('country',cc,'count',n));
 return jsonb_build_object('id',p.id,'count',n);
end $$;
revoke all on function public.workspace_pay_schedule(text,text,jsonb) from public,anon;
grant execute on function public.workspace_pay_schedule(text,text,jsonb) to authenticated;
