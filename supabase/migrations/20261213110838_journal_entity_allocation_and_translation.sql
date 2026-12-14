begin;
create table public.workspace_journal_entity_allocations (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 journal_id uuid not null,
 legal_entity_id uuid not null references global.legal_entities(id),
 reason text not null check(length(reason) between 5 and 500),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 replaces_id uuid unique references public.workspace_journal_entity_allocations(id),
 foreign key (workspace_id,journal_id) references public.journal_entries(workspace_id,id)
);
create index journal_entity_allocation_latest on public.workspace_journal_entity_allocations(workspace_id,journal_id,created_at desc);
alter table public.workspace_journal_entity_allocations enable row level security;
create policy journal_entity_allocation_service_only on public.workspace_journal_entity_allocations as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on public.workspace_journal_entity_allocations from public,anon,authenticated;
grant select,insert on public.workspace_journal_entity_allocations to service_role;
grant execute on function public.main_workspace_linked_ledger_id(text,uuid) to service_role;

create table public.workspace_translation_eliminations (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 left_journal_id uuid not null,
 right_journal_id uuid not null,
 left_allocation_id uuid not null references public.workspace_journal_entity_allocations(id),
 right_allocation_id uuid not null references public.workspace_journal_entity_allocations(id),
 presentation_currency text not null check(presentation_currency in ('INR','USD','GBP','AED','CAD','AUD','SGD')),
 close_date date not null,
 left_rate numeric not null check(left_rate>0),right_rate numeric not null check(right_rate>0),
 reference text not null check(length(reference) between 5 and 250),
 evidence jsonb not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(workspace_id,left_journal_id,right_journal_id,presentation_currency,close_date),
 foreign key(workspace_id,left_journal_id) references public.journal_entries(workspace_id,id),
 foreign key(workspace_id,right_journal_id) references public.journal_entries(workspace_id,id),
 check(left_journal_id<right_journal_id)
);
alter table public.workspace_translation_eliminations enable row level security;
create policy translated_eliminations_service_only on public.workspace_translation_eliminations as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on public.workspace_translation_eliminations from public,anon,authenticated;
grant select,insert on public.workspace_translation_eliminations to service_role;

-- A closing rate is explicit per workspace and purpose. There is no fiat-parity fallback.
create function public.main_workspace_closing_rate(w text,p_from_currency text,p_to_currency text,valuation_date date)
returns table(rate numeric,rate_date date,rate_id uuid,rate_source text,direction text)
language sql stable security invoker set search_path=pg_catalog,public as $$
 select 1::numeric,valuation_date,null::uuid,'same_currency','identity' where p_from_currency=p_to_currency
 union all
 select x.rate,x.rate_date,x.rate_id,x.rate_source,x.direction from (
  select case when r.from_currency=p_from_currency then r.rate else 1::numeric/r.rate end as rate,r.effective_date as rate_date,
   r.id as rate_id,r.source as rate_source,case when r.from_currency=p_from_currency then 'direct' else 'inverse' end direction
  from public.workspace_fx_rates r where r.workspace_id=w and r.rate>0 and r.effective_date<=valuation_date and p_from_currency<>p_to_currency
   and ((r.from_currency=p_from_currency and r.to_currency=p_to_currency) or (r.to_currency=p_from_currency and r.from_currency=p_to_currency))
  order by r.effective_date desc,(r.from_currency=p_from_currency) desc limit 1
 ) x;
$$;
revoke all on function public.main_workspace_closing_rate(text,text,text,date) from public,anon,authenticated;
grant execute on function public.main_workspace_closing_rate(text,text,text,date) to service_role;

create function public.main_workspace_entity_allocation(w text,actor uuid,operation text,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare ledger uuid; chosen public.workspace_journal_entity_allocations%rowtype; selected_journal public.journal_entries%rowtype;
 requested uuid; left_key uuid; right_key uuid; left_line uuid; right_line uuid;
 left_source record; right_source record; elimination_id uuid; from_day date; to_day date; presentation text; listing jsonb; orgs jsonb; result jsonb; count_rows int;
begin
 if not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') or not exists(select 1
  from public.workspace_members m where m.workspace_id=w and m.user_id=actor and m.status='active' and m.role in ('admin','manager','accountant'))
 then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 ledger:=public.main_workspace_linked_ledger_id(w,actor);
 if ledger is null then return jsonb_build_object('ok',false,'reason','linked_legal_entity_access_required'); end if;
 if operation in ('allocate','reallocate') then
  if not public.main_workspace_user_has_permission(w,actor,'ledger.post') then return jsonb_build_object('ok',false,'reason','ledger_permission_required'); end if;
  requested:=(p->>'entity_id')::uuid;
  select * into selected_journal from public.journal_entries x where x.workspace_id=w and x.id=(p->>'journal_id')::uuid and x.status='posted' for share;
  if selected_journal.id is null or not exists(select 1 from global.legal_entities e where e.workspace_id=ledger and e.id=requested and e.status='active')
   or length(trim(coalesce(p->>'reason',''))) not between 5 and 500 then return jsonb_build_object('ok',false,'reason','active_entity_posted_journal_and_reason_required'); end if;
  perform pg_advisory_xact_lock(hashtextextended(w||':'||selected_journal.id,293));
  select * into chosen from public.workspace_journal_entity_allocations x where x.workspace_id=w and x.journal_id=selected_journal.id order by x.created_at desc,x.id desc limit 1;
  if chosen.id is not null and chosen.legal_entity_id=requested and chosen.reason=trim(p->>'reason') then
   return jsonb_build_object('ok',true,'id',chosen.id,'duplicate',true); end if;
  if operation='allocate' and chosen.id is not null then return jsonb_build_object('ok',false,'reason','journal_already_allocated'); end if;
  if operation='reallocate' and (chosen.id is null or chosen.id is distinct from (p->>'prior_allocation_id')::uuid) then
   return jsonb_build_object('ok',false,'reason','allocation_changed_reload_report'); end if;
  insert into public.workspace_journal_entity_allocations(workspace_id,journal_id,legal_entity_id,reason,created_by,replaces_id)
  values(w,selected_journal.id,requested,trim(p->>'reason'),actor,chosen.id) returning * into chosen;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
   values(w,actor,'finance.journal_'||operation,'journal_entry',selected_journal.id::text,jsonb_build_object('allocation_id',chosen.id,'legal_entity_id',requested,'replaces_id',chosen.replaces_id),gen_random_uuid());
  return jsonb_build_object('ok',true,'id',chosen.id);
 end if;
 if operation not in ('report','eliminate') then return jsonb_build_object('ok',false,'reason','invalid_operation'); end if;
 from_day:=(p->>'from')::date; to_day:=(p->>'to')::date; presentation:=p->>'presentation';
 if from_day is null or to_day is null or not isfinite(from_day) or not isfinite(to_day) or to_day<from_day or to_day-from_day>366
  or presentation is null or presentation not in ('INR','USD','GBP','AED','CAD','AUD','SGD') then
  return jsonb_build_object('ok',false,'reason','choose_supported_currency_and_period_up_to_one_year'); end if;
 if operation='eliminate' then
  if not public.main_workspace_user_has_permission(w,actor,'ledger.post') or not exists(select 1 from public.workspace_members m
    where m.workspace_id=w and m.user_id=actor and m.status='active' and m.role='admin') then
   return jsonb_build_object('ok',false,'reason','admin_approval_required'); end if;
  left_key:=least((p->>'first_journal')::uuid,(p->>'second_journal')::uuid);
  right_key:=greatest((p->>'first_journal')::uuid,(p->>'second_journal')::uuid);
  if left_key is null or right_key is null or left_key=right_key or length(trim(coalesce(p->>'reference',''))) not between 5 and 250 then
   return jsonb_build_object('ok',false,'reason','two_dedicated_journals_and_reference_required'); end if;
  left_line:=(case when left_key=(p->>'first_journal')::uuid then p->>'first_line' else p->>'second_line' end)::uuid;
  right_line:=(case when left_key=(p->>'first_journal')::uuid then p->>'second_line' else p->>'first_line' end)::uuid;
  perform pg_advisory_xact_lock(hashtextextended(w||':'||left_key,293));
  perform pg_advisory_xact_lock(hashtextextended(w||':'||right_key,293));
  select e.id into elimination_id from public.workspace_translation_eliminations e where e.workspace_id=w and e.left_journal_id=left_key and e.right_journal_id=right_key
   and e.presentation_currency=presentation and e.close_date=to_day and e.evidence->>'left_line_id'=left_line::text and e.evidence->>'right_line_id'=right_line::text;
  if found then return jsonb_build_object('ok',true,'id',elimination_id,'duplicate',true); end if;
  if exists(select 1 from public.workspace_translation_eliminations e where e.workspace_id=w and e.presentation_currency=presentation and e.close_date=to_day
   and (e.left_journal_id in (left_key,right_key) or e.right_journal_id in (left_key,right_key))) then
   return jsonb_build_object('ok',false,'reason','journal_already_paired_for_close'); end if;
  with pair as (
   select j.id,j.currency_code,l.id line_id,l.debit-l.credit signed_amount,a.id allocation_id,a.legal_entity_id,r.*
   from public.journal_entries j join public.journal_entry_lines l on l.workspace_id=w and l.entry_id=j.id
    and (j.id=left_key and l.id=left_line or j.id=right_key and l.id=right_line)
   join lateral (select x.id,x.legal_entity_id from public.workspace_journal_entity_allocations x
     where x.workspace_id=w and x.journal_id=j.id order by x.created_at desc,x.id desc limit 1) a on true
   join global.legal_entities e on e.workspace_id=ledger and e.id=a.legal_entity_id
   join lateral public.main_workspace_closing_rate(w,j.currency_code,presentation,to_day) r on true
   where j.workspace_id=w and j.status='posted' and j.currency_code in ('INR','USD','GBP','AED','CAD','AUD','SGD')
    and j.entry_date between from_day and to_day
    and (select count(*) from public.journal_entry_lines other where other.workspace_id=w and other.entry_id=j.id)=2
  ) select jsonb_agg(to_jsonb(pair) order by id) into result from pair;
  if coalesce(jsonb_array_length(result),0)<>2 then return jsonb_build_object('ok',false,'reason','dedicated_two_line_posted_journals_and_dated_rates_required'); end if;
  select * into left_source from jsonb_to_record(result->0) as x(legal_entity_id uuid,allocation_id uuid,signed_amount numeric,rate numeric);
  select * into right_source from jsonb_to_record(result->1) as x(legal_entity_id uuid,allocation_id uuid,signed_amount numeric,rate numeric);
  if left_source.legal_entity_id=right_source.legal_entity_id or sign(left_source.signed_amount)=sign(right_source.signed_amount)
    or round(left_source.signed_amount*left_source.rate,2)+round(right_source.signed_amount*right_source.rate,2)<>0 then
   return jsonb_build_object('ok',false,'reason','translated_legs_do_not_offset_review_difference','pair',result); end if;
  insert into public.workspace_translation_eliminations(workspace_id,left_journal_id,right_journal_id,left_allocation_id,right_allocation_id,presentation_currency,
   close_date,left_rate,right_rate,reference,evidence,created_by)
  values(w,left_key,right_key,left_source.allocation_id,right_source.allocation_id,presentation,to_day,left_source.rate,right_source.rate,trim(p->>'reference'),
   jsonb_build_object('left_line_id',left_line,'right_line_id',right_line,'pair',result,'formula','Round each opposing leg at the evidenced closing rate. The translated sum must be zero.'),actor)
  returning id into elimination_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
   values(w,actor,'finance.translation_elimination_approved','translation_elimination',elimination_id::text,jsonb_build_object('left_journal',left_key,'right_journal',right_key,'close_date',to_day),gen_random_uuid());
  return jsonb_build_object('ok',true,'id',elimination_id);
 end if;
 select count(*) into count_rows from (select 1 from public.journal_entries x where x.workspace_id=w and x.status='posted'
  and x.entry_date between from_day and to_day limit 1501) window_limit;
 if count_rows>1500 then return jsonb_build_object('ok',false,'reason','shorten_period_over_1500_posted_journals'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.legal_name,'currency',e.base_currency_code) order by e.legal_name),'[]')
  into orgs from global.legal_entities e where e.workspace_id=ledger and e.status='active';
 with journals as materialized (
  select j.id,j.entry_number,j.entry_date,j.currency_code,a.legal_entity_id,e.legal_name,a.id allocation_id, r.*
  from public.journal_entries j
  left join lateral (select x.id,x.legal_entity_id from public.workspace_journal_entity_allocations x
    where x.workspace_id=w and x.journal_id=j.id order by x.created_at desc,x.id desc limit 1) a on true
  left join global.legal_entities e on e.workspace_id=ledger and e.id=a.legal_entity_id
  left join lateral public.main_workspace_closing_rate(w,j.currency_code,presentation,to_day) r on true
  where j.workspace_id=w and j.status='posted' and j.entry_date between from_day and to_day
 ), stats as (
  select count(*) filter(where legal_name is null) as missing_allocations,count(*) filter(where rate is null or
   currency_code not in ('INR','USD','GBP','AED','CAD','AUD','SGD')) as missing_rates from journals
 ), eliminations as (
  select e.id,e.left_journal_id,e.right_journal_id,e.reference,e.evidence,
   l.rate is not distinct from e.left_rate and r.rate is not distinct from e.right_rate
    and l.allocation_id is not distinct from e.left_allocation_id and r.allocation_id is not distinct from e.right_allocation_id as current_pair
  from public.workspace_translation_eliminations e join journals l on l.id=e.left_journal_id join journals r on r.id=e.right_journal_id
  where e.workspace_id=w and e.presentation_currency=presentation and e.close_date=to_day
 ), excluded as (
  select left_journal_id as id from eliminations where current_pair union all select right_journal_id from eliminations where current_pair
 ), contributions as (
  select j.id journal_id,j.legal_entity_id,j.legal_name,l.id line_id,a.code,a.name account_name,l.debit,l.credit,j.rate,
   l.debit*j.rate as translated_debit,l.credit*j.rate as translated_credit, x.id is not null as eliminated
  from journals j join public.journal_entry_lines l on l.workspace_id=w and l.entry_id=j.id
  join public.accounting_accounts a on a.workspace_id=w and a.id=l.account_id
  left join excluded x on x.id=j.id
 ), aggregates as (
  select c.code,c.account_name,coalesce(sum(c.translated_debit) filter(where not c.eliminated),0)::text debit,
   coalesce(sum(c.translated_credit) filter(where not c.eliminated),0)::text credit
  from contributions c group by c.code,c.account_name
 ), entity_aggregates as (
  select c.legal_entity_id,c.legal_name,c.code,c.account_name,sum(c.translated_debit)::text debit,sum(c.translated_credit)::text credit
  from contributions c group by c.legal_entity_id,c.legal_name,c.code,c.account_name
 )
 select (select coalesce(jsonb_agg(to_jsonb(j) order by entry_date,entry_number),'[]') from journals j),
  (select to_jsonb(s)||jsonb_build_object('complete',s.missing_allocations=0 and s.missing_rates=0,
   'accounts',case when s.missing_allocations=0 and s.missing_rates=0 then
    (select coalesce(jsonb_agg(to_jsonb(a) order by code,account_name),'[]') from aggregates a) else '[]'::jsonb end,
   'entities_accounts',case when s.missing_allocations=0 and s.missing_rates=0 then
    (select coalesce(jsonb_agg(to_jsonb(a) order by legal_name,code),'[]') from entity_aggregates a) else '[]'::jsonb end,
   'eliminations',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]') from eliminations e),
   'contributions',(select coalesce(jsonb_agg(to_jsonb(c) order by journal_id,line_id),'[]') from contributions c)) from stats s)
 into listing,result;
 return result||jsonb_build_object('ok',true,'journals',listing,'entities',orgs,'currency',presentation,
  'formula','For each posted journal line, multiply source amount by dated closing rate; sum translated debits and credits separately.');
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
 return jsonb_build_object('ok',false,'reason','invalid_journal_entity_or_period');
end $$;
revoke all on function public.main_workspace_entity_allocation(text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_entity_allocation(text,uuid,text,jsonb) to service_role;
commit;
