-- A free workspace chooses once, atomically with its first foreign issue.
create table plivex_billing.invoice_extra_currency (
 workspace_id text primary key references public.workspace_settings(workspace_id) on delete cascade,
 currency text not null check(currency in ('INR','USD','GBP','EUR','SGD','CAD','AUD','AED'))
);
alter table plivex_billing.invoice_extra_currency enable row level security;
revoke all on plivex_billing.invoice_extra_currency from public,anon,authenticated;
create function public.invoice_currency_choice(p_workspace_id text) returns text
language sql stable security definer set search_path='' as $$
 select currency from plivex_billing.invoice_extra_currency
 where workspace_id=p_workspace_id and public.has_ws_role(p_workspace_id,array['admin','manager','employee','accountant']::public.app_role[])
$$;
revoke all on function public.invoice_currency_choice(text) from public,anon;
grant execute on function public.invoice_currency_choice(text) to authenticated;
CREATE OR REPLACE FUNCTION public.enforce_workspace_invoice_currency()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_country text;
  v_currency text;
  v_access jsonb;
  v_multi_currency boolean := false;
  v_issuance boolean := current_user IN ('postgres','supabase_admin') and coalesce(current_setting('plivex.invoice_issuance', true), '') = 'on';
begin
  if new.currency is null then return new; end if;
  select country_code, currency_code into v_country, v_currency
  from public.workspace_settings where workspace_id = new.workspace_id;
  if v_country is null or v_currency is null then
    raise exception 'workspace_country_currency_unconfigured';
  end if;
  if upper(trim(new.currency)) not in ('INR','USD','EUR','GBP','AED','CAD','AUD','SGD') then
    raise exception 'unsupported_invoice_currency';
  end if;
  new.currency := upper(trim(new.currency));
  if tg_op='UPDATE' and old.is_draft=false and new.currency is distinct from old.currency then
    raise exception 'issued_invoice_currency_locked';
  end if;
  if v_country <> 'IN' then
    if new.is_draft is distinct from true and not v_issuance then
      raise exception 'non_india_invoices_must_be_issued_through_verified_rpc';
    end if;
    if not v_issuance and (coalesce(new.tax_rate, 0) <> 0 or coalesce(new.tax_value, 0) <> 0
      or coalesce(new.cgst, 0) <> 0 or coalesce(new.sgst, 0) <> 0 or coalesce(new.igst, 0) <> 0) then
      raise exception 'unverified_non_india_tax_components_not_allowed';
    end if;
    if exists (select 1 from public.invoice_items
      where invoice_id = new.id and coalesce(gst_rate, 0) <> 0) then
      raise exception 'india_gst_item_rates_not_allowed_for_non_india_workspace';
    end if;
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.capture_main_workspace_invoice_fx_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_saved text; v_plan text;
  v_functional_currency text;v_rate numeric(20,10);v_source text;
  v_rate_date date;v_rate_type text;v_observed_at timestamptz;
begin
  if new.is_draft is distinct from false then return new; end if;
  if tg_op='UPDATE' and old.is_draft=false then return new; end if;
  select currency_code into v_functional_currency from public.workspace_settings
  where workspace_id=new.workspace_id;
  if v_functional_currency is null or v_functional_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode='23514',message='workspace_functional_currency_missing';
  end if;
  if upper(new.currency)=v_functional_currency then
    v_rate:=1;v_source:='identity';v_rate_date:=new.issue_date;
    v_rate_type:='identity';v_observed_at:=now();
  else
    v_plan := lower(public.get_access_status(new.workspace_id)->>'plan');
    if v_plan='free' then
      insert into plivex_billing.invoice_extra_currency(workspace_id,currency)
      values(new.workspace_id,new.currency) on conflict do nothing;
      select currency into strict v_saved from plivex_billing.invoice_extra_currency where workspace_id=new.workspace_id;
      if new.currency <> v_saved then raise exception 'Free includes one extra invoice currency (%)',v_saved; end if;
    elsif v_plan is null or v_plan not in ('plus','basic','pro','business','enterprise') then
      raise exception 'invoice_plan_unavailable';
    end if;
    if new.invoice_snapshot->>'invoiceFxBase'=v_functional_currency and new.invoice_snapshot->>'currency'=new.currency
       and coalesce(new.invoice_snapshot->>'invoiceFxRate','') ~ '^[0-9]{1,9}([.][0-9]{1,10})?,r.effective_date,r.rate_type,r.observed_at
      into v_rate,v_source,v_rate_date,v_rate_type,v_observed_at
    from public.workspace_fx_rates r
    where r.workspace_id=new.workspace_id and r.from_currency=upper(new.currency)
      and r.to_currency=v_functional_currency and r.effective_date<=new.issue_date
    order by r.effective_date desc limit 1;
    if not found then raise exception using errcode='23514',message='invoice_fx_rate_missing_for_issuance'; end if;
    end if;
  end if;
  new.functional_currency_code:=v_functional_currency;
  new.fx_rate_used:=v_rate;
  new.fx_rate_source:=v_source;
  new.fx_rate_effective_date:=v_rate_date;
  new.fx_rate_type:=v_rate_type;
  new.fx_rate_observed_at:=v_observed_at;
  new.fx_snapshot_status:='captured';
  return new;
end;
$function$
 then
      v_rate:=(new.invoice_snapshot->>'invoiceFxRate')::numeric;
      if v_rate<=0 then raise exception 'invoice_fx_rate_invalid'; end if;
      v_source:='manual'; v_rate_type:='manual'; v_observed_at:=now(); v_rate_date:=new.issue_date;
    else
    select r.rate,r.source,r.effective_date,r.rate_type,r.observed_at
      into v_rate,v_source,v_rate_date,v_rate_type,v_observed_at
    from public.workspace_fx_rates r
    where r.workspace_id=new.workspace_id and r.from_currency=upper(new.currency)
      and r.to_currency=v_functional_currency and r.effective_date<=new.issue_date
    order by r.effective_date desc limit 1;
    if not found then raise exception using errcode='23514',message='invoice_fx_rate_missing_for_issuance'; end if;
  end if;
  new.functional_currency_code:=v_functional_currency;
  new.fx_rate_used:=v_rate;
  new.fx_rate_source:=v_source;
  new.fx_rate_effective_date:=v_rate_date;
  new.fx_rate_type:=v_rate_type;
  new.fx_rate_observed_at:=v_observed_at;
  new.fx_snapshot_status:='captured';
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.save_and_issue_commercial_invoice(_data jsonb, _items jsonb, _idempotency_key uuid, _invoice_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid := auth.uid();
  v_workspace text;
  v_role public.app_role;
  v_settings public.workspace_settings%rowtype;
  v_profile public.business_profile%rowtype;
  v_invoice public.invoices%rowtype;
  v_saved public.invoices%rowtype;
  v_client_id uuid;
  v_existing public.invoices%rowtype;
  v_snapshot jsonb;
  v_items jsonb;
  v_year integer;
  v_sequence bigint;
  v_number text;
  v_issue_date date;
  v_request_hash text;
begin
  if v_user is null then raise exception using errcode='42501', message='Please sign in'; end if;
  if _idempotency_key is null then raise exception using errcode='22023', message='An invoice issue request key is required'; end if;
  v_request_hash := md5(coalesce(_data,'{}'::jsonb)::text || '|' || coalesce(_items,'[]'::jsonb)::text);
  select workspace_id, role into v_workspace, v_role from public.profiles where id=v_user;
  if v_workspace is null or v_role not in ('admin','manager') then
    raise exception using errcode='42501', message='Only workspace admins or managers can issue invoices';
  end if;
  select * into v_settings from public.workspace_settings where workspace_id=v_workspace;
  select * into v_profile from public.business_profile where workspace_id=v_workspace;
  perform pg_advisory_xact_lock(hashtextextended(v_workspace || ':commercial-invoice:' || _idempotency_key::text,0));
  select * into v_existing from public.invoices
  where workspace_id=v_workspace and issue_request_key=_idempotency_key
  for update;
  if found then
    if _invoice_id is not null and _invoice_id <> v_existing.id then
      raise exception using errcode='23505', message='Invoice issue request key is already assigned to another invoice';
    end if;
    if v_existing.is_draft then
      raise exception using errcode='55000', message='The previous invoice issue request is incomplete; keep this invoice as a draft and retry with a new request';
    end if;
    if v_existing.issue_request_hash is distinct from v_request_hash then
      raise exception using errcode='55000', message='Issued invoice content is immutable; create a correction document';
    end if;
    return jsonb_build_object('invoice',to_jsonb(v_existing),'issued',true,'duplicate',true);
  end if;

  if v_settings.country_code not in ('GB','US','AE','CA','AU','SG') then
    raise exception using errcode='22023', message='Commercial issuance is not enabled for this workspace country';
  end if;
  if (v_settings.country_code='GB' and v_settings.currency_code<>'GBP')
    or (v_settings.country_code='US' and v_settings.currency_code<>'USD')
    or (v_settings.country_code='AE' and v_settings.currency_code<>'AED')
    or (v_settings.country_code='CA' and v_settings.currency_code<>'CAD')
    or (v_settings.country_code='AU' and v_settings.currency_code<>'AUD')
    or (v_settings.country_code='SG' and v_settings.currency_code<>'SGD') then
    raise exception using errcode='22023', message='Workspace base currency does not match its country';
  end if;
  if nullif(btrim(v_profile.name),'') is null or nullif(btrim(v_profile.address),'') is null then
    raise exception using errcode='22023', message='Complete your legal business name and address in Workspace settings before issuing';
  end if;
  if nullif(btrim(coalesce(_data->>'client_name','')),'') is null then
    raise exception using errcode='22023', message='Customer name is required';
  end if;
  v_issue_date := coalesce(nullif(_data->>'issue_date','')::date, current_date);
  if nullif(_data->>'due_date','') is not null and (_data->>'due_date')::date < v_issue_date then
    raise exception using errcode='22023', message='Due date cannot be earlier than the issue date';
  end if;
  if jsonb_typeof(coalesce(_data->'invoice_snapshot'->'globalTax','null')) <> 'object'
    or coalesce(_data->'invoice_snapshot'->'globalTax'->>'taxMode','') <> 'no_tax'
    or coalesce((_data->'invoice_snapshot'->'globalTax'->>'noTaxConfirmed')::boolean,false) is not true then
    raise exception using errcode='22023', message='Confirm the applicable tax treatment before issuing a commercial invoice';
  end if;
  if jsonb_typeof(coalesce(_items,'null')) <> 'array' or jsonb_array_length(_items)<1 then
    raise exception using errcode='22023', message='At least one invoice item is required';
  end if;
  if exists(select 1 from jsonb_array_elements(_items) e
    where coalesce(nullif(e->>'quantity','')::numeric,0)<=0
      or coalesce(nullif(e->>'rate','')::numeric,-1)<0
      or coalesce(nullif(e->>'gst_rate','')::numeric,0)<>0
      or length(btrim(coalesce(e->>'description','')))=0) then
    raise exception using errcode='22023', message='Commercial invoice items contain invalid values';
  end if;

  -- Resolve or create the canonical CRM customer in the same transaction.
  if nullif(btrim(coalesce(_data->>'client_email','')),'') is not null then
    select id into v_client_id from public.clients
    where workspace_id=v_workspace and lower(email)=lower(btrim(_data->>'client_email'))
    order by created_at asc limit 1;
  end if;
  if v_client_id is null then
    insert into public.clients(workspace_id,name,company,email,phone,address)
    values(
      v_workspace,
      left(btrim(_data->>'client_name'),160),
      nullif(left(btrim(coalesce(_data->'invoice_snapshot'->'client'->>'company','')),160),''),
      nullif(lower(left(btrim(coalesce(_data->>'client_email','')),254)),''),
      nullif(left(btrim(coalesce(_data->'invoice_snapshot'->'client'->>'phone','')),40),''),
      nullif(left(btrim(coalesce(_data->'invoice_snapshot'->'client'->>'address','')),1000),'')
    ) returning id into v_client_id;
  end if;

  -- Create/update only a draft in the existing canonical public invoice ledger.
  v_saved := public.save_invoice(
    coalesce(_data,'{}'::jsonb) || jsonb_build_object(
      'is_draft',true,'tax_rate',0,'tax_mode','split','status','Pending',
      'currency',coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code)
    ),
    _items,
    _invoice_id
  );
  if v_saved.id is null then raise exception 'Invoice draft could not be saved'; end if;
  select * into v_invoice from public.invoices where id=v_saved.id and workspace_id=v_workspace for update;
  if v_invoice.is_draft is distinct from true then
    raise exception using errcode='55000', message='Only a draft can be issued';
  end if;
  update public.invoices set client_id=v_client_id
  where id=v_invoice.id and workspace_id=v_workspace
  returning * into v_invoice;

  v_year := extract(year from v_issue_date)::integer;
  insert into public.workspace_invoice_number_sequences(workspace_id,invoice_year,last_number)
  values(v_workspace,v_year,1)
  on conflict(workspace_id,invoice_year) do update
    set last_number=public.workspace_invoice_number_sequences.last_number+1,updated_at=now()
  returning last_number into v_sequence;
  v_number := 'INV-'||v_settings.country_code||'-'||v_year::text||'-'||lpad(v_sequence::text,6,'0');

  select coalesce(jsonb_agg(jsonb_build_object(
    'description',ii.description,'quantity',ii.quantity,'rate',ii.rate,
    'line_total',round(ii.quantity*ii.rate,2)
  ) order by ii.id),'[]'::jsonb) into v_items
  from public.invoice_items ii where ii.invoice_id=v_invoice.id;

  v_snapshot := coalesce(_data->'invoice_snapshot','{}'::jsonb) || jsonb_build_object(
    'schemaVersion',1,
    'documentType','commercial_invoice',
    'documentStatus','issued',
    'document_type','commercial_invoice',
    'document_status','issued',
    'workspaceCountryCode',v_settings.country_code,
    'country_code',v_settings.country_code,
    'currency',coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code),
    'currency_code',coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code),
    'locale_code',v_settings.locale_code,
    'invoice_number',v_number,
    'issue_date',v_issue_date,
    'due_date',v_invoice.due_date,
    'taxStatus','not_assessed',
    'tax_status','not_assessed',
    'taxDisclosure','No tax has been calculated or validated by Plivex. The seller has confirmed that no tax is being charged on this commercial invoice and remains responsible for the applicable tax treatment.',
    'tax_disclosure','No tax has been calculated or validated by Plivex. The seller has confirmed that no tax is being charged on this commercial invoice and remains responsible for the applicable tax treatment.',
    'subtotal_minor',round(v_invoice.subtotal*100)::bigint,
    'discount_minor',round(v_invoice.discount*100)::bigint,
    'tax_minor',0,
    'total_minor',round(v_invoice.total*100)::bigint,
    'seller',jsonb_build_object(
      'legalName',v_profile.name,'legal_name',v_profile.name,'address',v_profile.address,
      'email',v_profile.email,'phone',v_profile.phone,
      'taxRegistrationNumber',v_profile.tax_registration_number,
      'tax_registration_number',v_profile.tax_registration_number,
      'taxRegistrationType',v_profile.tax_registration_type,
      'tax_registration_type',v_profile.tax_registration_type
    ),
    'buyer',coalesce(_data->'invoice_snapshot'->'client','{}'::jsonb),
    'items',v_items,
    'subtotal',v_invoice.subtotal,
    'discount',v_invoice.discount,
    'discountType',v_invoice.discount_type,
    'total',v_invoice.total,
    'invoiceNumber',v_number,
    'issueDate',v_issue_date,
    'finalizedAt',now(),
    'issuedBy',v_user
  );

  perform set_config('plivex.invoice_issuance','on',true);
  update public.invoices set
    number=v_number,is_draft=false,status='Pending',issue_request_key=_idempotency_key,issue_request_hash=v_request_hash,
    tax_rate=0,tax_value=0,cgst=0,sgst=0,igst=0,
    total=v_invoice.total,
    invoice_snapshot=v_snapshot,
    updated_at=now()
  where id=v_invoice.id and workspace_id=v_workspace
  returning * into v_invoice;

  -- Match the existing India invoice stock behavior: deduct only matching
  -- workspace stock names, once, after the invoice has been issued.
  if not v_invoice.stock_applied then
    update public.stock s set quantity = greatest(0, s.quantity - q.qty)
    from (
      select lower(trim(description)) d, sum(greatest(0, quantity)) qty
      from public.invoice_items where invoice_id = v_invoice.id group by 1
    ) q
    where s.workspace_id = v_workspace and lower(trim(s.name)) = q.d;
    update public.invoices set stock_applied = true
    where id = v_invoice.id and workspace_id = v_workspace
    returning * into v_invoice;
  end if;

  return jsonb_build_object('invoice',to_jsonb(v_invoice),'issued',true);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.save_and_issue_tax_invoice(_data jsonb, _items jsonb, _idempotency_key uuid, _invoice_id uuid, _actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid := _actor_id;
  v_workspace text;
  v_role public.app_role;
  v_settings public.workspace_settings%rowtype;
  v_profile public.business_profile%rowtype;
  v_invoice public.invoices%rowtype;
  v_saved public.invoices%rowtype;
  v_client_id uuid;
  v_existing public.invoices%rowtype;
  v_snapshot jsonb;
  v_items jsonb;
  v_year integer;
  v_sequence bigint;
  v_number text;
  v_issue_date date;
  v_request_hash text;
  v_tax_calculation jsonb;
  v_tax_minor bigint := 0;
  v_total_minor bigint;
  v_subtotal_minor bigint;
  v_discount_minor bigint;
  v_tax_disclosure text;
begin
  if v_user is null then raise exception using errcode='42501', message='Please sign in'; end if;
  if _idempotency_key is null then raise exception using errcode='22023', message='A tax invoice issue request key is required'; end if;
  v_request_hash := md5(coalesce(_data,'{}'::jsonb)::text || '|' || coalesce(_items,'[]'::jsonb)::text);
  select workspace_id, role into v_workspace, v_role from public.profiles where id=v_user;
  if v_workspace is null or coalesce(v_role::text,'') not in ('admin','manager') then
    raise exception using errcode='42501', message='Only workspace admins or managers can issue invoices';
  end if;
  select * into v_settings from public.workspace_settings where workspace_id=v_workspace;
  if v_settings.workspace_id is null or nullif(v_settings.country_code,'') is null or nullif(v_settings.currency_code,'') is null then
    raise exception using errcode='22023', message='Complete the canonical workspace country and currency before issuing';
  end if;
  select * into v_profile from public.business_profile where workspace_id=v_workspace;
  perform pg_advisory_xact_lock(hashtextextended(v_workspace || ':commercial-invoice:' || _idempotency_key::text,0));
  select * into v_existing from public.invoices
  where workspace_id=v_workspace and issue_request_key=_idempotency_key
  for update;
  if found then
    if _invoice_id is not null and _invoice_id <> v_existing.id then
      raise exception using errcode='23505', message='Invoice issue request key is already assigned to another invoice';
    end if;
    if v_existing.is_draft then
      raise exception using errcode='55000', message='The previous invoice issue request is incomplete; keep this invoice as a draft and retry with a new request';
    end if;
    if v_existing.issue_request_hash is distinct from v_request_hash then
      raise exception using errcode='55000', message='Issued invoice content is immutable; create a correction document';
    end if;
    return jsonb_build_object('invoice',to_jsonb(v_existing),'issued',true,'duplicate',true);
  end if;

  if v_settings.country_code not in ('GB','US','AE','CA','AU','SG') then
    raise exception using errcode='22023', message='Commercial issuance is not enabled for this workspace country';
  end if;
  if (v_settings.country_code='GB' and v_settings.currency_code<>'GBP')
    or (v_settings.country_code='US' and v_settings.currency_code<>'USD')
    or (v_settings.country_code='AE' and v_settings.currency_code<>'AED')
    or (v_settings.country_code='CA' and v_settings.currency_code<>'CAD')
    or (v_settings.country_code='AU' and v_settings.currency_code<>'AUD')
    or (v_settings.country_code='SG' and v_settings.currency_code<>'SGD') then
    raise exception using errcode='22023', message='Workspace base currency does not match its country';
  end if;
  if nullif(btrim(v_profile.name),'') is null or nullif(btrim(v_profile.address),'') is null then
    raise exception using errcode='22023', message='Complete your legal business name and address in Workspace settings before issuing';
  end if;
  if nullif(btrim(coalesce(_data->>'client_name','')),'') is null then
    raise exception using errcode='22023', message='Customer name is required';
  end if;
  v_issue_date := coalesce(nullif(_data->>'issue_date','')::date, current_date);
  if nullif(_data->>'due_date','') is not null and (_data->>'due_date')::date < v_issue_date then
    raise exception using errcode='22023', message='Due date cannot be earlier than the issue date';
  end if;
  if jsonb_typeof(coalesce(_data->'invoice_snapshot'->'globalTax','null')) <> 'object'
    or coalesce(_data->'invoice_snapshot'->'globalTax'->>'taxMode','') <> 'taxable' then
    raise exception using errcode='22023', message='A taxable invoice context is required';
  end if;
  v_tax_calculation := _data->'invoice_snapshot'->'globalTaxCalculation';
  if coalesce(v_tax_calculation->>'ok','false') <> 'true'
    or coalesce(v_tax_calculation->>'status','') <> 'calculated'
    or coalesce(v_tax_calculation->>'countryCode','') <> v_settings.country_code
    or coalesce(v_tax_calculation->>'currencyCode','') <> coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code)
    or nullif(v_tax_calculation->>'invoiceDate','') is null
    or coalesce(v_tax_calculation->>'invoiceDate','') <> v_issue_date::text
    or nullif(v_tax_calculation->'ruleSnapshot'->>'effectiveFrom','') is null
    or (v_tax_calculation->'ruleSnapshot'->>'effectiveFrom')::date > v_issue_date
    or (nullif(v_tax_calculation->'ruleSnapshot'->>'effectiveTo','') is not null
      and (v_tax_calculation->'ruleSnapshot'->>'effectiveTo')::date < v_issue_date)
    or coalesce(v_tax_calculation->'ruleSnapshot'->>'ruleMode','') <> 'verified'
    or coalesce(v_tax_calculation->'ruleSnapshot'->>'status','') <> 'verified' then
    raise exception using errcode='22023', message='A verified, current server tax calculation is required before issuing a tax invoice';
  end if;
  if jsonb_typeof(v_tax_calculation->'taxMinor') <> 'number'
    or jsonb_typeof(v_tax_calculation->'totalMinor') <> 'number'
    or jsonb_typeof(v_tax_calculation->'taxableMinor') <> 'number'
    or (v_tax_calculation->>'taxMinor')::numeric <> trunc((v_tax_calculation->>'taxMinor')::numeric)
    or (v_tax_calculation->>'totalMinor')::numeric <> trunc((v_tax_calculation->>'totalMinor')::numeric)
    or (v_tax_calculation->>'taxableMinor')::numeric <> trunc((v_tax_calculation->>'taxableMinor')::numeric)
    or (v_tax_calculation->>'taxMinor')::numeric > 9000000000000000
    or (v_tax_calculation->>'totalMinor')::numeric > 9000000000000000
    or (v_tax_calculation->>'taxableMinor')::numeric > 9000000000000000 then
    raise exception using errcode='22023', message='Tax calculation totals are invalid';
  end if;
  v_tax_minor := (v_tax_calculation->>'taxMinor')::bigint;
  v_total_minor := (v_tax_calculation->>'totalMinor')::bigint;
  if v_tax_minor < 0 or v_total_minor < 0 or v_tax_minor > v_total_minor then
    raise exception using errcode='22023', message='Tax calculation totals cannot be negative';
  end if;
  if jsonb_typeof(coalesce(_items,'null')) <> 'array' or jsonb_array_length(_items)<1 then
    raise exception using errcode='22023', message='At least one invoice item is required';
  end if;
  if exists(select 1 from jsonb_array_elements(_items) e
    where coalesce(nullif(e->>'quantity','')::numeric,0)<=0
      or coalesce(nullif(e->>'rate','')::numeric,-1)<0
      or coalesce(nullif(e->>'gst_rate','')::numeric,0)<>0
      or length(btrim(coalesce(e->>'description','')))=0) then
    raise exception using errcode='22023', message='Commercial invoice items contain invalid values';
  end if;

  -- Resolve or create the canonical CRM customer in the same transaction.
  if nullif(btrim(coalesce(_data->>'client_email','')),'') is not null then
    select id into v_client_id from public.clients
    where workspace_id=v_workspace and lower(email)=lower(btrim(_data->>'client_email'))
    order by created_at asc limit 1;
  end if;
  if v_client_id is null then
    insert into public.clients(workspace_id,name,company,email,phone,address)
    values(
      v_workspace,
      left(btrim(_data->>'client_name'),160),
      nullif(left(btrim(coalesce(_data->'invoice_snapshot'->'client'->>'company','')),160),''),
      nullif(lower(left(btrim(coalesce(_data->>'client_email','')),254)),''),
      nullif(left(btrim(coalesce(_data->'invoice_snapshot'->'client'->>'phone','')),40),''),
      nullif(left(btrim(coalesce(_data->'invoice_snapshot'->'client'->>'address','')),1000),'')
    ) returning id into v_client_id;
  end if;

  -- The RPC is service-role-only. Re-establish the authenticated actor claims
  -- inside this transaction so the existing workspace-scoped save_invoice RPC
  -- continues to bind all writes to the actor verified by the Edge Function.
  perform set_config('request.jwt.claim.sub', _actor_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',_actor_id::text,'role','authenticated')::text, true);

  -- Create/update only a draft in the existing canonical public invoice ledger.
  v_saved := public.save_invoice(
    coalesce(_data,'{}'::jsonb) || jsonb_build_object(
      'is_draft',true,'tax_rate',0,'tax_mode','split','status','Pending',
      'currency',coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code)
    ),
    _items,
    _invoice_id
  );
  if v_saved.id is null then raise exception 'Invoice draft could not be saved'; end if;
  select * into v_invoice from public.invoices where id=v_saved.id and workspace_id=v_workspace for update;
  v_subtotal_minor := round(v_invoice.subtotal*100)::bigint;
  v_discount_minor := case when v_invoice.discount_type = 'percent'
    then round(v_subtotal_minor * greatest(0, v_invoice.discount) / 100)::bigint
    else round(greatest(0, v_invoice.discount) * 100)::bigint end;
  if v_discount_minor > v_subtotal_minor then
    raise exception using errcode='22023', message='Invoice discount exceeds the saved subtotal';
  end if;
  if coalesce(v_tax_calculation->>'priceMode','exclusive') = 'inclusive' then
    if v_total_minor <> v_subtotal_minor - v_discount_minor
      or (v_tax_calculation->>'taxableMinor')::bigint <> v_subtotal_minor - v_discount_minor - v_tax_minor then
      raise exception using errcode='22023', message='Inclusive tax calculation does not reconcile with the saved invoice subtotal and discount';
    end if;
  elsif coalesce(v_tax_calculation->>'priceMode','exclusive') = 'exclusive' then
    if v_total_minor <> v_subtotal_minor - v_discount_minor + v_tax_minor
      or (v_tax_calculation->>'taxableMinor')::bigint <> v_subtotal_minor - v_discount_minor then
      raise exception using errcode='22023', message='Exclusive tax calculation does not reconcile with the saved invoice subtotal and discount';
    end if;
  else
    raise exception using errcode='22023', message='Invoice tax price mode is invalid';
  end if;
  v_tax_disclosure := coalesce(nullif(v_tax_calculation->>'taxDisclosure',''), 'Tax calculated from the verified country rule and recorded in this invoice snapshot.');
  if v_invoice.is_draft is distinct from true then
    raise exception using errcode='55000', message='Only a draft can be issued';
  end if;
  update public.invoices set client_id=v_client_id
  where id=v_invoice.id and workspace_id=v_workspace
  returning * into v_invoice;

  v_year := extract(year from v_issue_date)::integer;
  insert into public.workspace_invoice_number_sequences(workspace_id,invoice_year,last_number)
  values(v_workspace,v_year,1)
  on conflict(workspace_id,invoice_year) do update
    set last_number=public.workspace_invoice_number_sequences.last_number+1,updated_at=now()
  returning last_number into v_sequence;
  v_number := 'INV-'||v_settings.country_code||'-'||v_year::text||'-'||lpad(v_sequence::text,6,'0');

  select coalesce(jsonb_agg(jsonb_build_object(
    'description',ii.description,'quantity',ii.quantity,'rate',ii.rate,
    'line_total',round(ii.quantity*ii.rate,2)
  ) order by ii.id),'[]'::jsonb) into v_items
  from public.invoice_items ii where ii.invoice_id=v_invoice.id;

  v_snapshot := coalesce(_data->'invoice_snapshot','{}'::jsonb) || jsonb_build_object(
    'schemaVersion',1,
    'documentType','tax_invoice',
    'documentStatus','issued',
    'document_type','tax_invoice',
    'document_status','issued',
    'workspaceCountryCode',v_settings.country_code,
    'country_code',v_settings.country_code,
    'currency',coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code),
    'currency_code',coalesce(nullif(upper(trim(_data->>'currency')),''),v_settings.currency_code),
    'locale_code',v_settings.locale_code,
    'invoice_number',v_number,
    'issue_date',v_issue_date,
    'due_date',v_invoice.due_date,
    'taxStatus','calculated',
    'tax_status','calculated',
    'taxDisclosure',v_tax_disclosure,
    'tax_disclosure',v_tax_disclosure,
    'subtotal_minor',v_subtotal_minor,
    'discount_minor',v_discount_minor,
    'tax_minor',v_tax_minor,
    'taxValue',v_tax_minor::numeric/100,
    'tax_value',v_tax_minor::numeric/100,
    'total_minor',v_total_minor,
    'seller',jsonb_build_object(
      'legalName',v_profile.name,'legal_name',v_profile.name,'address',v_profile.address,
      'email',v_profile.email,'phone',v_profile.phone,
      'taxRegistrationNumber',v_profile.tax_registration_number,
      'tax_registration_number',v_profile.tax_registration_number,
      'taxRegistrationType',v_profile.tax_registration_type,
      'tax_registration_type',v_profile.tax_registration_type
    ),
    'buyer',coalesce(_data->'invoice_snapshot'->'client','{}'::jsonb),
    'items',v_items,
    'subtotal',v_invoice.subtotal,
    'discount',v_invoice.discount,
    'discountType',v_invoice.discount_type,
    'total',v_total_minor::numeric/100,
    'invoiceNumber',v_number,
    'issueDate',v_issue_date,
    'finalizedAt',now(),
    'issuedBy',v_user
  );

  perform set_config('plivex.invoice_issuance','on',true);
  update public.invoices set
    number=v_number,is_draft=false,status='Pending',issue_request_key=_idempotency_key,issue_request_hash=v_request_hash,
    tax_rate=0,tax_value=v_tax_minor::numeric/100,cgst=0,sgst=0,igst=0,
    total=v_total_minor::numeric/100,
    invoice_snapshot=v_snapshot,
    updated_at=now()
  where id=v_invoice.id and workspace_id=v_workspace
  returning * into v_invoice;

  -- Match the existing India invoice stock behavior: deduct only matching
  -- workspace stock names, once, after the invoice has been issued.
  if not v_invoice.stock_applied then
    update public.stock s set quantity = greatest(0, s.quantity - q.qty)
    from (
      select lower(trim(description)) d, sum(greatest(0, quantity)) qty
      from public.invoice_items where invoice_id = v_invoice.id group by 1
    ) q
    where s.workspace_id = v_workspace and lower(trim(s.name)) = q.d;
    update public.invoices set stock_applied = true
    where id = v_invoice.id and workspace_id = v_workspace
    returning * into v_invoice;
  end if;

  return jsonb_build_object('invoice',to_jsonb(v_invoice),'issued',true);
end;
$function$
;
