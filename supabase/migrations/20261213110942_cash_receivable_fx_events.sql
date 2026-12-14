begin;
create table public.workspace_fx_asset_positions (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 source_journal_id uuid not null,
 asset_account_id uuid not null references public.accounting_accounts(id),
 asset_type text not null check(asset_type in ('cash','receivable')),
 reference text not null check(length(reference) between 3 and 200),
 foreign_currency text not null check(foreign_currency in ('INR','USD','GBP','AED','CAD','AUD','SGD')),
 functional_currency text not null check(functional_currency in ('INR','USD','GBP','AED','CAD','AUD','SGD') and functional_currency<>foreign_currency),
 opened_on date not null,
 opening_foreign_minor bigint not null check(opening_foreign_minor>0),
 opening_carrying_minor bigint not null check(opening_carrying_minor>0),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(workspace_id,id), unique(workspace_id,source_journal_id,asset_account_id),
 foreign key(workspace_id,source_journal_id) references public.journal_entries(workspace_id,id)
);
create table public.workspace_fx_asset_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id text not null references public.workspace_settings(workspace_id),
 position_id uuid not null,
 event_type text not null check(event_type in ('close','settle')),
 event_date date not null,
 settlement_journal_id uuid,
 adjustment_journal_id uuid,
 approval_request_id uuid references public.workspace_approval_requests(id),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(workspace_id,position_id) references public.workspace_fx_asset_positions(workspace_id,id),
 foreign key(workspace_id,settlement_journal_id) references public.journal_entries(workspace_id,id),
 foreign key(workspace_id,adjustment_journal_id) references public.journal_entries(workspace_id,id),
 check ((event_type='close' and settlement_journal_id is null) or (event_type='settle' and settlement_journal_id is not null))
);
create unique index fx_asset_event_one_close on public.workspace_fx_asset_events(workspace_id,position_id,event_date) where event_type='close';
create unique index fx_asset_event_one_settlement on public.workspace_fx_asset_events(workspace_id,settlement_journal_id) where event_type='settle';
create unique index fx_asset_event_adjustment_journal on public.workspace_fx_asset_events(workspace_id,adjustment_journal_id) where adjustment_journal_id is not null;
create index fx_asset_event_position on public.workspace_fx_asset_events(workspace_id,position_id,event_date,created_at);
alter table public.workspace_fx_asset_positions enable row level security;
alter table public.workspace_fx_asset_events enable row level security;
create policy fx_asset_position_service_only on public.workspace_fx_asset_positions as restrictive for all to anon,authenticated using(false) with check(false);
create policy fx_asset_event_service_only on public.workspace_fx_asset_events as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on public.workspace_fx_asset_positions,public.workspace_fx_asset_events from public,anon,authenticated;
grant select,insert on public.workspace_fx_asset_positions,public.workspace_fx_asset_events to service_role;

grant execute on function public.main_workspace_create_journal_entry(text,date,text,text,jsonb,uuid) to service_role;

create function public.main_workspace_fx_asset(w text,actor uuid,operation text,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare position public.workspace_fx_asset_positions%rowtype; previous public.workspace_fx_asset_events%rowtype;
 journal public.journal_entries%rowtype; base text; asset uuid; offset_account uuid; event_kind text:=p->>'event_type';
 foreign_minor numeric; carry numeric; historical numeric; settlement numeric; released numeric; historic_released numeric;
 open_minor numeric; statement_minor numeric; event_day date; rate record; adjustment numeric; result jsonb;
 lines jsonb; adjustment_id uuid; approval_id uuid; event_id uuid:=gen_random_uuid(); claim text; source_lines jsonb; approval_result jsonb;
begin
 if not public.main_workspace_user_can_access_scope(w,actor,'workspace','*') or not public.main_workspace_user_has_permission(w,actor,'ledger.post')
 or not exists(select 1 from public.workspace_members m where m.workspace_id=w and m.user_id=actor and m.status='active' and m.role in ('admin','accountant'))
 then return jsonb_build_object('ok',false,'reason','accountant_ledger_permission_required'); end if;
 select currency_code into base from public.workspace_settings where workspace_id=w;
 if operation='list' then
  return jsonb_build_object('ok',true,'base_currency',base,
   'positions',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select * from public.workspace_fx_asset_positions v where v.workspace_id=w order by created_at desc limit 150)x),
   'events',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select e.*,coalesce(j.status,'no_adjustment') as journal_status
    from public.workspace_fx_asset_events e left join public.journal_entries j on j.workspace_id=w and j.id=e.adjustment_journal_id
    where e.workspace_id=w order by e.created_at desc limit 150)x),
   'accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name,'type',account_type) order by code),'[]')
    from public.accounting_accounts where workspace_id=w and is_active and account_type in ('revenue','expense','asset')));
 end if;
 if operation='open' then
  asset:=(p->>'asset_account_id')::uuid; open_minor:=(p->>'foreign_minor')::numeric;
  select * into journal from public.journal_entries j where j.id=(p->>'journal_id')::uuid and j.workspace_id=w and j.status='posted' and j.currency_code=base
   and not exists(select 1 from public.workspace_fx_asset_events x where x.workspace_id=w and x.adjustment_journal_id=j.id);
  if journal.id is null or open_minor is null or open_minor<=0 or open_minor>90000000000000 or open_minor<>trunc(open_minor) then
   return jsonb_build_object('ok',false,'reason','posted_functional_journal_and_foreign_amount_required'); end if;
  select sum(l.debit-l.credit)*100 into carry from public.journal_entry_lines l join public.accounting_accounts a on a.workspace_id=w and a.id=l.account_id
   where l.workspace_id=w and l.entry_id=journal.id and a.id=asset and a.account_type='asset' and a.is_active;
  if carry is null or carry<=0 or carry<>trunc(carry) or not exists(select 1 from public.main_workspace_closing_rate(w,p->>'foreign_currency',base,journal.entry_date)) then
   return jsonb_build_object('ok',false,'reason','asset_debit_and_opening_fx_rate_required'); end if;
  insert into public.workspace_fx_asset_positions(workspace_id,source_journal_id,asset_account_id,asset_type,reference,foreign_currency,functional_currency,
   opened_on,opening_foreign_minor,opening_carrying_minor,created_by)
  values(w,journal.id,asset,p->>'asset_type',trim(p->>'reference'),p->>'foreign_currency',base,journal.entry_date,open_minor,carry,actor)
  on conflict(workspace_id,source_journal_id,asset_account_id) do nothing returning * into position;
  if position.id is null then return jsonb_build_object('ok',false,'reason','source_journal_already_in_fx_register'); end if;
  insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
   values(w,actor,'finance.fx_position_opened','fx_position',position.id::text,jsonb_build_object('source_journal_id',journal.id),gen_random_uuid());
  return jsonb_build_object('ok',true,'id',position.id);
 end if;
 if operation not in ('preview','record') or event_kind is null or event_kind not in ('close','settle') then
  return jsonb_build_object('ok',false,'reason','invalid_fx_event'); end if;
 select * into position from public.workspace_fx_asset_positions x where x.workspace_id=w and x.id=(p->>'position_id')::uuid;
 if position.id is null or position.functional_currency is distinct from base then return jsonb_build_object('ok',false,'reason','fx_position_not_found'); end if;
 perform pg_advisory_xact_lock(hashtextextended(w||':fx-position:'||position.id,0));
 event_day:=(p->>'event_date')::date;
 if event_kind='settle' then
  select * into journal from public.journal_entries j where j.id=(p->>'journal_id')::uuid and j.workspace_id=w and j.status='posted'
   and j.currency_code=base and j.id<>position.source_journal_id and not exists(select 1 from public.workspace_fx_asset_events x where x.workspace_id=w and x.adjustment_journal_id=j.id);
  if journal.id is null then return jsonb_build_object('ok',false,'reason','posted_settlement_journal_required'); end if;
  event_day:=journal.entry_date;
  select (sum(l.credit)-sum(l.debit))*100,jsonb_agg(l.id order by l.id) into statement_minor,source_lines
   from public.journal_entry_lines l where l.workspace_id=w and l.entry_id=journal.id and l.account_id=position.asset_account_id;
  if statement_minor is null or statement_minor<=0 or statement_minor<>trunc(statement_minor) then return jsonb_build_object('ok',false,'reason','settlement_requires_posted_asset_credit'); end if;
  settlement:=(p->>'foreign_minor')::numeric;
 end if;
 if event_day is null or not isfinite(event_day) or event_day<position.opened_on or event_day>current_date then
  return jsonb_build_object('ok',false,'reason','invalid_valuation_date'); end if;
 select * into previous from public.workspace_fx_asset_events e where e.workspace_id=w and e.position_id=position.id
  and ((event_kind='close' and e.event_type='close' and e.event_date=event_day) or (event_kind='settle' and e.settlement_journal_id=journal.id));
 if found then
  if event_kind='settle' and (previous.snapshot->>'settled_minor')::numeric is distinct from settlement then
   return jsonb_build_object('ok',false,'reason','settlement_already_recorded_with_different_amount'); end if;
  return previous.snapshot||jsonb_build_object('ok',true,'id',previous.id,'adjustment_journal_id',previous.adjustment_journal_id,
   'approval_request_id',previous.approval_request_id,'duplicate',true);
 end if;
 select * into previous from public.workspace_fx_asset_events e where e.workspace_id=w and e.position_id=position.id order by e.event_date desc,e.created_at desc limit 1;
 if previous.id is not null and (previous.event_date>event_day or (previous.adjustment_journal_id is not null and not exists(
  select 1 from public.journal_entries j where j.workspace_id=w and j.id=previous.adjustment_journal_id and j.status='posted'))) then
  return jsonb_build_object('ok',false,'reason','resolve_previous_adjustment_or_date_first'); end if;
 foreign_minor:=coalesce((previous.snapshot->>'remaining_foreign_minor')::numeric,position.opening_foreign_minor);
 carry:=coalesce((previous.snapshot->>'remaining_carrying_minor')::numeric,position.opening_carrying_minor);
 historical:=coalesce((previous.snapshot->>'remaining_historical_minor')::numeric,position.opening_carrying_minor);
 if foreign_minor<=0 then return jsonb_build_object('ok',false,'reason','position_already_settled'); end if;
 if event_kind='settle' then
  if settlement is null or settlement<=0 or settlement>foreign_minor or settlement<>trunc(settlement) then return jsonb_build_object('ok',false,'reason','invalid_foreign_settlement_amount'); end if;
  released:=round(carry*settlement/foreign_minor);
  historic_released:=round(historical*settlement/foreign_minor);
  adjustment:=statement_minor-released;
  result:=jsonb_build_object('realized_since_last_carrying_minor',adjustment::text,'realized_vs_historical_minor',(statement_minor-historic_released)::text,
   'settled_minor',settlement::text,'settlement_journal_id',journal.id,'settlement_line_ids',source_lines,'booked_asset_credit_minor',statement_minor::text,
   'implied_settlement_rate',(statement_minor/settlement)::text,'carrying_released_minor',released::text,'remaining_foreign_minor',(foreign_minor-settlement)::text,
   'remaining_carrying_minor',(carry-released)::text,'remaining_historical_minor',(historical-historic_released)::text,
   'formula','Posted settlement credit minus proportional pre-settlement carrying amount');
 else
  select * into rate from public.main_workspace_closing_rate(w,position.foreign_currency,base,event_day);
  if rate.rate is null then return jsonb_build_object('ok',false,'reason','dated_closing_rate_missing'); end if;
  adjustment:=round(foreign_minor*rate.rate)-carry;
  result:=jsonb_build_object('unrealized_change_minor',adjustment::text,'rate',rate.rate::text,'rate_id',rate.rate_id,'rate_date',rate.rate_date,
   'rate_source',rate.rate_source,'rate_direction',rate.direction,'remaining_foreign_minor',foreign_minor::text,
   'remaining_carrying_minor',(carry+adjustment)::text,'remaining_historical_minor',historical::text,
   'formula','Round open foreign minor units multiplied by dated closing rate, then subtract carrying amount');
 end if;
 result:=result||jsonb_build_object('ok',true,'event_type',event_kind,'event_date',event_day,'position_id',position.id,'source_journal_id',position.source_journal_id,
  'base_currency',base,'foreign_currency',position.foreign_currency,'prior_carrying_minor',carry::text,'adjustment_minor',adjustment::text);
 if operation='preview' then return result; end if;
 if adjustment<>0 then
  if not public.main_workspace_user_has_permission(w,actor,'approval.request') then return jsonb_build_object('ok',false,'reason','approval_request_permission_required'); end if;
  if not exists(select 1 from public.workspace_approval_policies x where x.workspace_id=w and x.action_type='journal.post'
   and x.enabled and x.currency_code=base and x.minimum_amount<=abs(adjustment)/100) then
   return jsonb_build_object('ok',false,'reason','configure_journal_post_approval_policy_for_adjustment'); end if;
  offset_account:=(case when adjustment>0 then p->>'gain_account_id' else p->>'loss_account_id' end)::uuid;
  if not exists(select 1 from public.accounting_accounts a where a.workspace_id=w and a.id=offset_account and a.is_active
    and a.account_type=case when adjustment>0 then 'revenue' else 'expense' end) then
   return jsonb_build_object('ok',false,'reason','select_appropriate_fx_gain_or_loss_account'); end if;
  lines:=jsonb_build_array(
   jsonb_build_object('account_id',position.asset_account_id,'debit',greatest(adjustment,0)/100,'credit',greatest(-adjustment,0)/100),
   jsonb_build_object('account_id',offset_account,'debit',greatest(-adjustment,0)/100,'credit',greatest(adjustment,0)/100));
  claim:=current_setting('request.jwt.claim.sub',true);
  perform set_config('request.jwt.claim.sub',actor::text,true);
  select (p_result->>'entry_id')::uuid into adjustment_id from
   public.main_workspace_create_journal_entry(w,event_day,'FX '||event_kind||' · '||position.reference,base,lines,event_id) p_result;
  perform set_config('request.jwt.claim.sub',coalesce(claim,''),true);
  if adjustment_id is null then raise exception using errcode='23514',message='fx_journal_draft_failed'; end if;
  approval_result:=public.main_workspace_request_approval_v2(w,actor,'journal.post','journal_entry',adjustment_id::text,abs(adjustment)/100,base,
   jsonb_build_object('entry_date',event_day,'lines',lines,'fx_snapshot',result),jsonb_build_object('document_type','journal_entry'));
  approval_id:=(approval_result->>'request_id')::uuid;
  if approval_id is null then raise exception using errcode='23514',message='fx_approval_policy_did_not_accept_adjustment'; end if;
 end if;
 insert into public.workspace_fx_asset_events(id,workspace_id,position_id,event_type,event_date,settlement_journal_id,adjustment_journal_id,
    approval_request_id,snapshot,created_by)
 values(event_id,w,position.id,event_kind,event_day,journal.id,adjustment_id,approval_id,result,actor);
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,metadata,correlation_id)
  values(w,actor,'finance.fx_asset_reviewed','fx_asset_event',event_id::text,jsonb_build_object('journal_id',adjustment_id,'event_type',event_kind,'position_id',position.id),gen_random_uuid());
 return result||jsonb_build_object('id',event_id,'adjustment_journal_id',adjustment_id,'approval_request_id',approval_id,'requires_journal_posting',adjustment_id is not null);
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation then
 return jsonb_build_object('ok',false,'reason','invalid_duplicate_or_unbalanced_fx_event');
end $$;
revoke all on function public.main_workspace_fx_asset(text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_fx_asset(text,uuid,text,jsonb) to service_role;
-- The existing journal trigger consumes the approval first, in the same transaction.
-- This guard keeps FX postings gated even if the workspace later changes its policy.
create function business_access.require_posted_fx_asset_approval() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 if old.status='draft' and new.status='posted' and exists(
  select 1 from public.workspace_fx_asset_events e where e.workspace_id=new.workspace_id and e.adjustment_journal_id=new.id
  and not exists(select 1 from public.workspace_approval_requests r where r.workspace_id=e.workspace_id
   and r.id=e.approval_request_id and r.entity_id=new.id::text and r.status='approved' and r.consumed_by=auth.uid()
   and r.consumed_at is not null and (r.expires_at is null or r.expires_at>now()) and r.stale_at is null
   and (select jsonb_agg(jsonb_build_object('account_id',l.account_id,'debit',trim_scale(l.debit),'credit',trim_scale(l.credit)) order by l.account_id,l.debit,l.credit)
    from public.journal_entry_lines l where l.workspace_id=new.workspace_id and l.entry_id=new.id)
   =(select jsonb_agg(jsonb_build_object('account_id',x.account_id,'debit',trim_scale(x.debit),'credit',trim_scale(x.credit)) order by x.account_id,x.debit,x.credit)
    from jsonb_to_recordset(r.approval_snapshot->'lines') x(account_id uuid,debit numeric,credit numeric)))
 ) then raise exception using errcode='42501',message='fx_journal_approval_required'; end if;
 return new;
end $$;
revoke all on function business_access.require_posted_fx_asset_approval() from public,anon,authenticated;
create trigger fx_asset_posting_requires_approval before update of status on public.journal_entries
 for each row execute function business_access.require_posted_fx_asset_approval();
commit;
