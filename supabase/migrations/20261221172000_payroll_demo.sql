create or replace function business_access.pay_components(cc text) returns jsonb
 language sql immutable set search_path='' as $$
 select case cc
 when 'DEMO_IN' then '{"currency":"INR","employee":["TDS","PF","ESI","Professional tax","Other deductions"],"employer":["PF","ESI","Other employer contributions"]}'
 when 'DEMO_AE' then '{"currency":"AED","employee":["Pension","Other deductions"],"employer":["Pension","Other employer contributions"]}'
 when 'US' then '{"currency":"USD","employee":["Federal withholding","State and local","Social Security","Medicare","Additional Medicare","Other deductions"],"employer":["Social Security","Medicare","FUTA","State unemployment","Other employer contributions"]}'
 when 'GB' then '{"currency":"GBP","employee":["PAYE","National Insurance","Pension","Student loans","Other deductions"],"employer":["National Insurance","Pension","Other employer contributions"]}'
 when 'CA' then '{"currency":"CAD","employee":["Federal withholding","Provincial withholding","CPP or QPP","CPP2 or QPP2","EI","QPIP","Other deductions"],"employer":["CPP or QPP","CPP2 or QPP2","EI","QPIP","Other employer contributions"]}'
 when 'AU' then '{"currency":"AUD","employee":["PAYG withholding","Study loan withholding","Other deductions"],"employer":["Superannuation","Other employer contributions"]}'
 when 'SG' then '{"currency":"SGD","employee":["CPF","Community funds","Other deductions"],"employer":["CPF","Skills Development Levy","Foreign worker levy","Other employer contributions"]}'
 end::jsonb
$$;

-- Separate from the Pro trial and all paid payroll permissions.
create table plivex_billing.payroll_demo (
 workspace_id text primary key, activated_by uuid not null,
 starts_at timestamptz not null, ends_at timestamptz not null,
 check (ends_at=starts_at+interval '240 hours')
);
alter table plivex_billing.payroll_demo enable row level security;
revoke all on plivex_billing.payroll_demo from public, anon, authenticated;

create function public.workspace_payroll_demo(w text, operation text, inputs jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); cc text; curr text; spec jsonb; expiry timestamptz;
 t timestamptz:=clock_timestamp(); state text; totals jsonb;
begin
 if actor is null or not exists(select 1 from public.profiles p where p.id=actor and p.workspace_id=w
  and p.role::text in ('owner','admin') and exists(select 1 from public.workspace_members m
   where m.workspace_id=w and m.user_id=actor and m.status='active' and m.role::text in ('admin','owner')))
 then raise exception 'WORKSPACE_ADMIN_REQUIRED' using errcode='42501'; end if;
 if not public.plivex_plans_v2_enabled() or public.plan_feature_allowed(w,'payroll') then raise exception 'DEMO_NOT_REQUIRED'; end if;
 select country_code,currency_code into strict cc,curr from public.workspace_settings where workspace_id=w;
 if cc in ('IN','AE') then cc:='DEMO_'||cc; end if;
 spec:=business_access.pay_components(cc);
 if spec is null or spec->>'currency' is distinct from curr then raise exception 'PAYROLL_MARKET_MISMATCH'; end if;
 if operation='activate' then
  insert into plivex_billing.payroll_demo values(w,actor,t,t+interval '240 hours') on conflict do nothing;
  if found then
   insert into plivex_billing.events(workspace_id,kind,detail,actor)
   values(w,'payroll_demo_started',jsonb_build_object('expires',t+interval '240 hours'),actor);
  end if;
 elsif operation is null or operation not in ('status','preview') then raise exception 'INVALID_DEMO_ACTION'; end if;
 select ends_at into expiry from plivex_billing.payroll_demo where workspace_id=w;
 state:=case when expiry is null then 'eligible' when expiry>clock_timestamp() then 'active' else 'expired' end;
 if operation='preview' then
  if state<>'active' then raise exception 'DEMO_INACTIVE'; end if;
  totals:=business_access.assess_pay(cc,inputs||jsonb_build_object('country',cc)||jsonb_build_object('basis','Illustrative demo'));
 end if;
 return spec||jsonb_build_object('country',replace(cc,'DEMO_',''),'state',state,'expiresAt',expiry,'totals',totals);
end $$;
revoke all on function public.workspace_payroll_demo(text,text,jsonb) from public,anon;
grant execute on function public.workspace_payroll_demo(text,text,jsonb) to authenticated;
