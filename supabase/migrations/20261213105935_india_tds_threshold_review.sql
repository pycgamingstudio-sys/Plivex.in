begin;

create table public.workspace_tds_threshold_rules (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 rule_key text not null check (rule_key ~ '^[a-z][a-z0-9_]{1,49}$'),
 effective_from date not null,
 effective_until date not null check (effective_until>=effective_from),
 official_source text not null check (length(official_source) between 3 and 500),
 rate_bps integer not null check (rate_bps between 0 and 10000),
 single_threshold_minor bigint check (single_threshold_minor>=0),
 annual_threshold_minor bigint check (annual_threshold_minor>=0),
 threshold_is_inclusive boolean not null,
 calculation_basis text not null check(calculation_basis in ('transaction','annual_total','annual_excess')),
 alert_bps integer not null check(alert_bps between 1 and 10000),
 created_by uuid not null references auth.users(id),
 verified_by uuid references auth.users(id),
 verified_at timestamptz,
 unique(workspace_id,rule_key,effective_from),
 check (single_threshold_minor is not null or annual_threshold_minor is not null),
 check (calculation_basis='transaction' or (annual_threshold_minor is not null and single_threshold_minor is null)),
 check ((verified_at is null and verified_by is null) or (verified_at is not null and verified_by is not null and verified_by<>created_by))
);
create table public.workspace_tds_threshold_reviews (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 journal_id uuid not null,
 journal_date date not null,
 deductee_pan text not null check (deductee_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
 rule_id uuid not null references public.workspace_tds_threshold_rules(id),
 result jsonb not null check (jsonb_typeof(result)='object'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key (workspace_id,journal_id) references public.journal_entries(workspace_id,id),
 unique(workspace_id,journal_id)
);
create index workspace_tds_review_party_period on public.workspace_tds_threshold_reviews(workspace_id,deductee_pan,journal_date,rule_id);
alter table public.workspace_tds_threshold_rules enable row level security;
alter table public.workspace_tds_threshold_reviews enable row level security;
create policy tds_rules_service_only on public.workspace_tds_threshold_rules as restrictive for all to anon, authenticated using(false) with check(false);
create policy tds_reviews_service_only on public.workspace_tds_threshold_reviews as restrictive for all to anon, authenticated using(false) with check(false);
revoke all on public.workspace_tds_threshold_rules,public.workspace_tds_threshold_reviews from public,anon,authenticated;
grant select,insert,update on public.workspace_tds_threshold_rules to service_role;
grant select,insert on public.workspace_tds_threshold_reviews to service_role;

create function public.main_workspace_tds_threshold(w text,actor uuid,operation text,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare r public.workspace_tds_threshold_rules%rowtype; j public.journal_entries%rowtype; saved public.workspace_tds_threshold_reviews%rowtype;
 key text:=p->>'rule_key'; holder text:=p->>'pan'; fy date; gross numeric; prior numeric; prior_deduction numeric;
 due numeric:=0; after_total numeric; reached boolean; near_limit boolean; result jsonb; lines jsonb; prior_ids jsonb;
begin
 if not exists(select 1 from public.workspace_settings s join public.workspace_members m using(workspace_id)
  where s.workspace_id=w and s.country_code='IN' and s.currency_code='INR' and m.user_id=actor and m.status='active'
  and m.role in ('admin','manager','accountant')) or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*')
 then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if operation='list' then
  return jsonb_build_object('ok',true,'rules',(select coalesce(jsonb_agg(to_jsonb(v)),'[]') from
   (select * from public.workspace_tds_threshold_rules x where x.workspace_id=w order by effective_from desc,rule_key limit 150) v),
  'reviews',(select coalesce(jsonb_agg(to_jsonb(v)-'deductee_pan'),'[]') from
   (select * from public.workspace_tds_threshold_reviews x where x.workspace_id=w order by created_at desc limit 150) v));
 end if;
 if operation in ('draft','verify') then
  if operation='draft' then
   perform pg_advisory_xact_lock(hashtextextended(w||':'||key,291));
   insert into public.workspace_tds_threshold_rules(workspace_id,rule_key,effective_from,effective_until,official_source,rate_bps,
    single_threshold_minor,annual_threshold_minor,threshold_is_inclusive,calculation_basis,alert_bps,created_by)
   values(w,key,(p->>'effective_from')::date,(p->>'effective_until')::date,p->>'official_source',(p->>'rate_bps')::int,
    (p->>'single_threshold_minor')::bigint,(p->>'annual_threshold_minor')::bigint,(p->>'threshold_is_inclusive')::boolean,p->>'calculation_basis',(p->>'alert_bps')::int,actor)
   returning * into r;
  else
   select * into r from public.workspace_tds_threshold_rules x where x.workspace_id=w and x.id=(p->>'rule_id')::uuid;
   if r.id is null or r.verified_at is not null or r.created_by=actor or not exists(select 1 from public.workspace_members m
    where m.workspace_id=w and m.user_id=actor and m.status='active' and m.role in ('admin','accountant'))
    then return jsonb_build_object('ok',false,'reason','independent_accountant_required'); end if;
   perform pg_advisory_xact_lock(hashtextextended(w||':'||r.rule_key,291));
   if exists(select 1 from public.workspace_tds_threshold_rules x where x.workspace_id=w and x.rule_key=r.rule_key
     and x.verified_at is not null and x.effective_from<=r.effective_until and x.effective_until>=r.effective_from)
    then return jsonb_build_object('ok',false,'reason','overlapping_verified_rule'); end if;
   update public.workspace_tds_threshold_rules x set verified_by=actor,verified_at=now() where x.id=r.id and x.verified_at is null returning * into r;
  end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id)
   values(w,actor,'tds.rule.'||operation,'tds_threshold_rule',r.id::text,gen_random_uuid());
  return jsonb_build_object('ok',true,'rule',to_jsonb(r));
 end if;
 if operation not in ('preview','record') or holder is null or holder !~ '^[A-Z]{5}[0-9]{4}[A-Z]$'
  or key is null or key !~ '^[a-z][a-z0-9_]{1,49}$' then return jsonb_build_object('ok',false,'reason','provide_rule_and_valid_pan'); end if;
 select * into j from public.journal_entries x where x.workspace_id=w and x.id=(p->>'journal_id')::uuid and x.status='posted' and x.currency_code='INR';
 if not found then return jsonb_build_object('ok',false,'reason','posted_inr_journal_required'); end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':'||holder||':'||key,292));
 select * into saved from public.workspace_tds_threshold_reviews x where x.workspace_id=w and x.journal_id=j.id;
 if found then
  if saved.deductee_pan is distinct from holder or not exists(select 1 from public.workspace_tds_threshold_rules x where x.id=saved.rule_id and x.rule_key=key)
   then return jsonb_build_object('ok',false,'reason','journal_already_classified'); end if;
  return saved.result||jsonb_build_object('ok',true,'review_id',saved.id,'duplicate',true);
 end if;
 select * into r from public.workspace_tds_threshold_rules x where x.workspace_id=w and x.rule_key=key
  and j.entry_date between x.effective_from and x.effective_until order by (x.verified_at is not null) desc,x.effective_from desc limit 1;
 if not found then return jsonb_build_object('ok',false,'reason','no_effective_tds_rule'); end if;
 if operation='record' and r.verified_at is null then return jsonb_build_object('ok',false,'reason','accountant_verification_required'); end if;
 select sum((l.debit-l.credit)*100),jsonb_agg(jsonb_build_object('line_id',l.id,'account_id',a.id,'debit',l.debit,'credit',l.credit) order by l.id)
  into gross,lines from public.journal_entry_lines l join public.accounting_accounts a on a.id=l.account_id and a.workspace_id=w
  where l.entry_id=j.id and l.workspace_id=w and a.account_type='expense';
 if gross is null or gross<=0 or gross<>trunc(gross) then return jsonb_build_object('ok',false,'reason','whole_paise_expense_lines_required'); end if;
 fy:=make_date(extract(year from j.entry_date)::int - case when extract(month from j.entry_date)<4 then 1 else 0 end,4,1);
 if exists(select 1 from public.workspace_tds_threshold_reviews x join public.workspace_tds_threshold_rules v on v.id=x.rule_id
  where x.workspace_id=w and x.deductee_pan=holder and v.rule_key=key and x.journal_date>=fy
   and x.journal_date<fy+interval '1 year' and x.journal_date>j.entry_date) then
  return jsonb_build_object('ok',false,'reason','historical_review_would_change_later_results'); end if;
 select coalesce(sum((x.result->>'gross_minor')::numeric),0),coalesce(sum((x.result->>'deduction_minor')::numeric),0),
  coalesce(jsonb_agg(x.journal_id order by x.journal_date,x.id),'[]') into prior,prior_deduction,prior_ids
 from public.workspace_tds_threshold_reviews x join public.workspace_tds_threshold_rules v on v.id=x.rule_id
 where x.workspace_id=w and x.deductee_pan=holder and v.rule_key=key and x.journal_date between fy and j.entry_date;
 after_total:=prior+gross;
 reached:=coalesce(case when r.threshold_is_inclusive then gross>=r.single_threshold_minor else gross>r.single_threshold_minor end,false)
  or coalesce(case when r.threshold_is_inclusive then after_total>=r.annual_threshold_minor else after_total>r.annual_threshold_minor end,false);
 near_limit:=not reached and (coalesce(gross*10000>=r.single_threshold_minor::numeric*r.alert_bps,false)
  or coalesce(after_total*10000>=r.annual_threshold_minor::numeric*r.alert_bps,false));
 if reached then
  due:=case r.calculation_basis when 'transaction' then round(gross*r.rate_bps/10000)
   when 'annual_total' then greatest(0,round(after_total*r.rate_bps/10000)-prior_deduction)
   else greatest(0,round((after_total-r.annual_threshold_minor)*r.rate_bps/10000)-prior_deduction) end;
 end if;
 result:=jsonb_build_object('ok',true,'journal_id',j.id,'journal_number',j.entry_number,'journal_date',j.entry_date,
  'gross_minor',gross::text,'prior_minor',prior::text,'aggregate_minor',after_total::text,'previous_deduction_minor',prior_deduction::text,
  'deduction_minor',due::text,'alert',case when reached then 'threshold_reached' when near_limit then 'approaching_threshold' else 'below_threshold' end,
  'prior_journal_ids',prior_ids,'journal_lines',lines,'rule_id',r.id,'rule_key',r.rule_key,'status',case when r.verified_at is null then 'draft' else 'verified' end,
  'rate_bps',r.rate_bps,'calculation_basis',r.calculation_basis,'financial_year_start',fy,'annual_threshold_minor',r.annual_threshold_minor,
  'single_threshold_minor',r.single_threshold_minor,'official_source',r.official_source);
 if operation='record' then
  insert into public.workspace_tds_threshold_reviews(workspace_id,journal_id,journal_date,deductee_pan,rule_id,result,created_by)
  values(w,j.id,j.entry_date,holder,r.id,result,actor) on conflict(workspace_id,journal_id) do nothing returning * into saved;
  if saved.id is null then return jsonb_build_object('ok',false,'reason','journal_already_classified'); end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
   values(w,actor,'tds.threshold.reviewed','tds_threshold_review',saved.id::text,jsonb_build_object('journal_id',j.id,'rule_id',r.id,'alert',result->'alert'),gen_random_uuid());
  result:=result||jsonb_build_object('review_id',saved.id);
 end if;
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or datetime_field_overflow then
 return jsonb_build_object('ok',false,'reason','invalid_or_duplicate_threshold_details');
end $$;
revoke all on function public.main_workspace_tds_threshold(text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_tds_threshold(text,uuid,text,jsonb) to service_role;
commit;
