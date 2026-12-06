begin;

create function public.main_workspace_linked_ledger_id(p_workspace_id text,p_actor uuid)
returns uuid language sql stable security invoker set search_path=pg_catalog,public
as $$
  select w.id from public.workspace_settings s
  join global.workspaces w on w.id=coalesce(s.legacy_global_workspace_id,
    case when s.workspace_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then s.workspace_id::uuid end)
  join global.workspace_members m on m.workspace_id=w.id and m.user_id=p_actor and m.status='active'
  where s.workspace_id=p_workspace_id;
$$;
revoke all on function public.main_workspace_linked_ledger_id(text,uuid) from public,anon,authenticated;

create table public.workspace_interentity_eliminations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspace_settings(workspace_id) on delete restrict,
  left_journal_id uuid not null references global.journal_entries(id) on delete restrict,
  right_journal_id uuid not null references global.journal_entries(id) on delete restrict,
  reference text not null,
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  check (left_journal_id < right_journal_id),
  unique(workspace_id,left_journal_id,right_journal_id)
);
alter table public.workspace_interentity_eliminations enable row level security;
revoke all on public.workspace_interentity_eliminations from public,anon,authenticated;
grant select on public.workspace_interentity_eliminations to service_role;
create policy workspace_interentity_eliminations_deny_client on public.workspace_interentity_eliminations
  for all to anon,authenticated using(false) with check(false);

create function public.main_workspace_approve_interentity_elimination(
  p_workspace_id text,p_first_journal_id uuid,p_second_journal_id uuid,p_reference text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_ledger_id uuid;
  v_left uuid:=least(p_first_journal_id,p_second_journal_id);
  v_right uuid:=greatest(p_first_journal_id,p_second_journal_id);
  v_existing public.workspace_interentity_eliminations%rowtype;
  v_count integer;
  v_id uuid;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role])
    or not public.main_workspace_user_has_permission(p_workspace_id,v_actor,'ledger.post')
    or not public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'workspace','*') then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_first_journal_id is null or p_second_journal_id is null or v_left=v_right
    or coalesce(length(btrim(p_reference)),0) not between 5 and 250 then
    return jsonb_build_object('ok',false,'reason','invalid_elimination_pair');
  end if;
  v_ledger_id:=public.main_workspace_linked_ledger_id(p_workspace_id,v_actor);
  if not exists(select 1 from global.workspace_members
    where workspace_id=v_ledger_id and user_id=v_actor and status='active' and role in ('owner','admin')) then
    return jsonb_build_object('ok',false,'reason','linked_ledger_admin_required');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':elimination:'||v_left,0));
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id||':elimination:'||v_right,0));
  select * into v_existing from public.workspace_interentity_eliminations
    where workspace_id=p_workspace_id
      and (left_journal_id in (v_left,v_right) or right_journal_id in (v_left,v_right)) limit 1;
  if found then
    if v_existing.left_journal_id=v_left and v_existing.right_journal_id=v_right and v_existing.reference=btrim(p_reference) then
      return jsonb_build_object('ok',true,'duplicate',true,'elimination_id',v_existing.id);
    end if;
    return jsonb_build_object('ok',false,'reason','journal_already_mapped');
  end if;

  with entries as (
    select j.id,j.legal_entity_id,j.functional_currency_code as currency,
      sum(l.debit_minor) as debits,sum(l.credit_minor) as credits
    from global.journal_entries j join global.journal_entry_lines l
      on l.workspace_id=j.workspace_id and l.journal_entry_id=j.id
    where j.workspace_id=v_ledger_id and j.id in (v_left,v_right) and j.status='posted'
      and j.currency_code=j.functional_currency_code
    group by j.id
  )
  select count(*) into v_count from entries a join entries b on a.id=v_left and b.id=v_right
    and a.legal_entity_id<>b.legal_entity_id and a.currency=b.currency and a.debits=b.debits
    and a.debits=a.credits and b.debits=b.credits and a.debits>0;
  if v_count<>1 then
    return jsonb_build_object('ok',false,'reason','elimination_requires_balanced_peer_journals_in_same_currency');
  end if;
  insert into public.workspace_interentity_eliminations(workspace_id,left_journal_id,right_journal_id,reference,approved_by)
    values(p_workspace_id,v_left,v_right,btrim(p_reference),v_actor) returning id into v_id;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata)
    values(p_workspace_id,v_actor,'accounting.interentity_elimination_approved','interentity_elimination',v_id::text,
      jsonb_build_object('left_journal_id',v_left,'right_journal_id',v_right,'reference',btrim(p_reference)));
  return jsonb_build_object('ok',true,'elimination_id',v_id);
end;
$$;

create function public.main_workspace_entity_trial_balance(
  p_workspace_id text,p_from date,p_through date
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare
  v_actor uuid:=auth.uid();
  v_ledger_id uuid;
  v_currency text;
  v_full_access boolean;
  v_result jsonb;
begin
  if v_actor is null or not public.has_ws_role(p_workspace_id,array['admin'::app_role,'accountant'::app_role,'manager'::app_role]) then
    return jsonb_build_object('ok',false,'reason','forbidden');
  end if;
  if p_from is null or p_through is null or not isfinite(p_from) or not isfinite(p_through)
    or p_through<p_from or p_through-p_from>3660 then
    return jsonb_build_object('ok',false,'reason','invalid_reporting_period');
  end if;
  v_ledger_id:=public.main_workspace_linked_ledger_id(p_workspace_id,v_actor);
  select currency_code into v_currency from public.workspace_settings where workspace_id=p_workspace_id;
  if v_ledger_id is null then return jsonb_build_object('ok',true,'available',false); end if;
  v_full_access:=public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'workspace','*');
  with visible_journals as materialized (
    select j.id,j.legal_entity_id,le.legal_name,j.branch_id,b.name as branch_name,j.entry_date,j.memo,
      j.currency_code,j.functional_currency_code
    from global.journal_entries j
    join global.legal_entities le on le.workspace_id=j.workspace_id and le.id=j.legal_entity_id
    left join global.workspace_branches b on b.workspace_id=j.workspace_id and b.id=j.branch_id
    where j.workspace_id=v_ledger_id and j.status='posted' and j.entry_date between p_from and p_through
      and (v_full_access or public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'entity',j.legal_entity_id::text)
        or (j.branch_id is not null and public.main_workspace_user_can_access_scope(p_workspace_id,v_actor,'branch',j.branch_id::text)))
  ), eliminations as (
    select e.id,e.reference,e.left_journal_id,e.right_journal_id
    from public.workspace_interentity_eliminations e
    join visible_journals a on a.id=e.left_journal_id
    join visible_journals b on b.id=e.right_journal_id
    where v_full_access and e.workspace_id=p_workspace_id
  ), excluded as (
    select left_journal_id as id from eliminations union all select right_journal_id from eliminations
  ), entries as (
    select j.*,a.code,a.name as account_name,l.debit_minor,l.credit_minor,x.id is not null as eliminated
    from visible_journals j
    join global.journal_entry_lines l on l.workspace_id=v_ledger_id and l.journal_entry_id=j.id
    join global.accounting_accounts a on a.workspace_id=l.workspace_id and a.id=l.account_id
    left join excluded x on x.id=j.id
    where j.currency_code=j.functional_currency_code
  ), scoped as (
    select legal_entity_id,legal_name,branch_id,branch_name,currency_code,code,account_name,
      sum(debit_minor)::text as debit_minor,sum(credit_minor)::text as credit_minor
    from entries group by legal_entity_id,legal_name,branch_id,branch_name,currency_code,code,account_name
  ), consolidated as (
    select currency_code,code,account_name,
      sum(debit_minor)::text as gross_debit_minor,sum(credit_minor)::text as gross_credit_minor,
      coalesce(sum(debit_minor) filter (where not eliminated),0)::text as debit_minor,
      coalesce(sum(credit_minor) filter (where not eliminated),0)::text as credit_minor
    from entries group by currency_code,code,account_name
  ), translation_rates as (
    select c.currency_code,
      case when c.currency_code=v_currency then 1 else r.rate end as rate,
      case when c.currency_code=v_currency then p_through else r.effective_date end as effective_date
    from (select distinct currency_code from entries) c
    left join lateral (
      select case when f.from_currency=c.currency_code then f.rate else 1::numeric/f.rate end as rate,f.effective_date
      from public.workspace_fx_rates f
      where f.workspace_id=p_workspace_id and f.effective_date<=p_through and f.rate>0
        and ((f.from_currency=c.currency_code and f.to_currency=v_currency)
          or (f.to_currency=c.currency_code and f.from_currency=v_currency))
      order by f.effective_date desc,(f.from_currency=c.currency_code) desc
      limit 1
    ) r on c.currency_code<>v_currency
    where v_full_access
  ), translation_status as (
    select not exists(select 1 from translation_rates where rate is null
      or currency_code not in ('INR','USD','GBP','AED','CAD','AUD','SGD'))
      and v_currency in ('INR','USD','GBP','AED','CAD','AUD','SGD')
      and not exists(select 1 from visible_journals where currency_code<>functional_currency_code) as complete
  ), translated as (
    -- Management view using closing spot rates throughout. Leave full precision
    -- until presentation, so currency rounding does not create ledger entries.
    select v_currency as currency_code,c.code,c.account_name,
      sum(c.debit_minor::numeric*r.rate)::text as debit_minor,
      sum(c.credit_minor::numeric*r.rate)::text as credit_minor
    from consolidated c join translation_rates r using(currency_code), translation_status t
    where t.complete group by c.code,c.account_name
  ), candidates as (
    select j.id,j.legal_name,j.entry_date,j.memo,j.currency_code
    from visible_journals j
    where v_full_access and j.currency_code=j.functional_currency_code
    order by j.entry_date desc,j.id limit 150
  )
  select jsonb_build_object('ok',true,'available',true,'can_consolidate',v_full_access,
    'scope_balances',coalesce((select jsonb_agg(to_jsonb(s) order by legal_name,branch_name,currency_code,code) from scoped s),'[]'),
    'consolidated_balances',coalesce((select jsonb_agg(to_jsonb(c) order by currency_code,code) from consolidated c where v_full_access),'[]'),
    'presentation_currency',case when v_full_access then v_currency end,
    'translation_ready',v_full_access and (select complete from translation_status),
    'translation_rates',coalesce((select jsonb_agg(to_jsonb(r) order by currency_code) from translation_rates r),'[]'),
    'translated_balances',coalesce((select jsonb_agg(to_jsonb(t) order by code) from translated t),'[]'),
    'eliminations',coalesce((select jsonb_agg(to_jsonb(e) order by e.id) from eliminations e),'[]'),
    'journal_candidates',coalesce((select jsonb_agg(to_jsonb(j) order by entry_date desc,id) from candidates j),'[]'),
    'unconverted_count',(select count(*) from visible_journals where currency_code<>functional_currency_code))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.main_workspace_approve_interentity_elimination(text,uuid,uuid,text),
  public.main_workspace_entity_trial_balance(text,date,date) from public,anon;
grant execute on function public.main_workspace_approve_interentity_elimination(text,uuid,uuid,text),
  public.main_workspace_entity_trial_balance(text,date,date) to authenticated;

commit;
