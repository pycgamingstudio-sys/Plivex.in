begin;

alter table public.nova_wa_drafts add column if not exists action_type text
 check (action_type in ('create_lead','add_lead_note','create_global_expense','request_receipt_approval','create_purchase_bill_draft'));
alter table public.nova_wa_drafts add column if not exists preview_digest text;

-- Use the verified WhatsApp event or authenticated workspace-platform actor. Browser roles cannot call this RPC.
create function public.main_workspace_wa_business(
 w text, actor uuid, link_key uuid, event_key uuid, operation text, payload jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 l public.nova_wa_links%rowtype; d public.nova_wa_drafts%rowtype;
 settings public.workspace_settings%rowtype; member_role public.app_role;
 action text; fields jsonb; outcome jsonb; record_id uuid; target_lead uuid; matches int;
 invoice global.invoices%rowtype; product global.products%rowtype;
 bill_reference text; v_subtotal_minor bigint; v_tax_minor bigint; v_recoverable_minor bigint; quantity numeric;
 amount numeric; currency text; expense_day date; v_vendor text; reference_code text; previous_claim text;
 from_app boolean := event_key is null;
begin
 if not from_app then
  select x.* into l from public.nova_wa_links x
   join public.nova_wa_events e on e.id=event_key and e.sender_hash=x.sender_hash
    and e.created_by=x.created_by and e.workspace_id=x.workspace_id and e.counted and e.created_at>now()-interval '5 min'
   where x.id=link_key and x.state='linked' and x.expires_at>now() for share of x;
  if not found then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
  w:=l.workspace_id; actor:=l.created_by;
 end if;
 select m.role into member_role from public.workspace_members m
  where m.workspace_id=w and m.user_id=actor and m.status='active' for share;
 if member_role is null or not public.main_workspace_wa_entitled(w)
  or not public.main_workspace_user_can_access_scope(w,actor,'workspace','*')
  or not exists(select 1 from public.profiles p where p.id=actor and p.workspace_id=w)
 then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
 select * into settings from public.workspace_settings s where s.workspace_id=w;
 currency:=settings.currency_code;

 if operation='preview' and not from_app then
  action:=payload->>'action'; fields:=payload->'details';
 elsif operation='confirm' then
  select * into d from public.nova_wa_drafts x
   where x.id=(payload->>'id')::uuid and x.workspace_id=w and x.created_by=actor and x.state='review'
    and x.deleted_at is null and x.expires_at>now() and (from_app or x.link_id=link_key) for update;
  if not found then return jsonb_build_object('ok',false,'error','DRAFT_UNAVAILABLE'); end if;
  if from_app and d.kind='document' then
   action:=d.action_type;
   if action='create_lead' then
    fields:=jsonb_build_object('name',d.details->>'party','phone',d.details->>'phone','requirement',d.details->>'requirement');
   elsif action='create_purchase_bill_draft' then
    fields:=d.details;
   elsif action in ('create_global_expense','request_receipt_approval') then
    fields:=jsonb_build_object('vendor',d.details->>'party','amount',d.details->>'amount','currency',d.details->>'currency',
     'date',d.details->>'date','reference',d.details->>'reference','invoice_number',d.details->>'invoice_number');
   end if;
  elsif d.kind='business_request' then
   if not from_app and (d.preview_digest is distinct from md5(d.details::text) or d.whatsapp_edit_requested_at is not null) then
    return jsonb_build_object('ok',false,'error','DRAFT_CHANGED');
   end if;
   action:=d.action_type; fields:=d.details;
  end if;
 elsif operation='document' and not from_app then
  if payload->>'confidence' not in ('high','medium') or payload->>'confidence' is null
   then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
  if payload->>'kind'='payment' and payload->>'direction'='received' then
   payload:=payload||jsonb_build_object('invoice_number',null);
  elsif payload->>'kind'='supplier_bill' then
   payload:=payload||jsonb_build_object('supplier_invoice_number',payload->>'reference',
    'product_sku',null,'quantity',null,'subtotal',null,'tax',null,'recoverable_tax',null);
  end if;
  outcome:=public.main_workspace_wa_tool(link_key,event_key,'document_preview',payload);
  if outcome->>'ok'='true' then
   update public.nova_wa_drafts set action_type=case
    when payload->>'kind'='business_card' then 'create_lead'
    when payload->>'kind'='supplier_bill' then 'create_purchase_bill_draft'
    when payload->>'kind'='payment' and payload->>'direction'='paid' then 'create_global_expense'
    when payload->>'kind'='payment' and payload->>'direction'='received' then 'request_receipt_approval'
    else null end where id=(outcome->>'id')::uuid and workspace_id=w and created_by=actor;
  end if;
  return outcome;
 else
  return jsonb_build_object('ok',false,'error','INVALID_REQUEST');
 end if;

 if action is null or fields is null then return jsonb_build_object('ok',false,'error','OPEN_IN_APP'); end if;
 if action in ('create_lead','add_lead_note') and member_role not in ('admin','manager','employee')
  or action in ('create_global_expense','request_receipt_approval','create_purchase_bill_draft') and member_role not in ('admin','manager','accountant')
 then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;

 if action='create_lead' then
  if coalesce(length(btrim(fields->>'name')),0) not between 2 and 120
    or coalesce(length(fields->>'requirement'),0)>500
    or coalesce(fields->>'phone','') !~ '^(\+?[1-9][0-9]{7,14})?$'
   then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
 elsif action='add_lead_note' then
  if coalesce(length(btrim(fields->>'lead')),0) not between 2 and 120
    or coalesce(length(btrim(fields->>'body')),0) not between 2 and 500
   then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
  -- Ambiguous names never select a record. Employees only resolve their own leads.
  select count(*),min(id::text)::uuid into matches,target_lead from public.leads
   where workspace_id=w and lower(btrim(name))=lower(btrim(fields->>'lead'))
    and (member_role in ('admin','manager') or owner_id=actor);
  if matches<>1 or (operation='confirm' and d.kind='business_request' and
   not from_app and d.details->>'lead_id' is distinct from target_lead::text)
  then return jsonb_build_object('ok',false,'error','LEAD_NOT_UNIQUE'); end if;
  fields:=fields||jsonb_build_object('lead_id',target_lead);
 elsif action='create_purchase_bill_draft' then
  if not from_app or d.kind is distinct from 'document' or settings.legacy_global_workspace_id is null
   or currency not in ('INR','USD','GBP','AED','CAD','AUD','SGD') or currency is null
   then return jsonb_build_object('ok',false,'error','OPEN_IN_APP'); end if;
  v_vendor:=btrim(fields->>'party'); bill_reference:=btrim(fields->>'supplier_invoice_number');
  if fields->>'currency' is distinct from currency or coalesce(length(v_vendor),0) not between 2 and 120
    or coalesce(length(bill_reference),0) not between 1 and 80 or fields->>'date' is null
    or coalesce(fields->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
    or coalesce(fields->>'subtotal','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$'
    or coalesce(fields->>'tax','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$'
    or coalesce(fields->>'recoverable_tax','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$'
    or coalesce(fields->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
  then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
  expense_day:=(fields->>'date')::date; quantity:=(fields->>'quantity')::numeric;
  v_subtotal_minor:=((fields->>'subtotal')::numeric*100)::bigint;
  v_tax_minor:=((fields->>'tax')::numeric*100)::bigint;
  v_recoverable_minor:=((fields->>'recoverable_tax')::numeric*100)::bigint;
  if v_subtotal_minor<=0 or v_subtotal_minor%quantity<>0 or v_recoverable_minor>v_tax_minor
    or (fields->>'amount')::numeric*100<>v_subtotal_minor+v_tax_minor
   then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
  select * into product from global.products p where p.workspace_id=settings.legacy_global_workspace_id
    and p.sku=btrim(fields->>'product_sku') and p.currency_code=currency and p.is_active;
  if not found then return jsonb_build_object('ok',false,'error','PRODUCT_MISMATCH'); end if;
 elsif action in ('create_global_expense','request_receipt_approval') then
  if action='request_receipt_approval' and (not from_app or d.kind is distinct from 'document'
    or not public.main_workspace_user_has_permission(w,actor,'approval.request'))
   then return jsonb_build_object('ok',false,'error','ACCESS_DENIED'); end if;
  if currency not in ('INR','USD','GBP','AED','CAD','AUD','SGD') or currency is null
   or settings.legacy_global_workspace_id is null
   or not exists(select 1 from global.workspace_members gm where gm.workspace_id=settings.legacy_global_workspace_id
    and gm.user_id=actor and gm.status='active' and gm.role in ('owner','admin','accountant'))
  then return jsonb_build_object('ok',false,'error','OPEN_IN_APP'); end if;
  if coalesce(fields->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
    or (fields->>'amount')::numeric<=0 or (action='create_global_expense' and coalesce(length(btrim(fields->>'vendor')),0) not between 2 and 120)
    or (d.kind='document' and (fields->>'currency' is distinct from currency or fields->>'date' is null))
    or (fields ? 'currency' and fields->>'currency' is distinct from currency)
    or coalesce(fields->>'reference','') !~ '^([A-Z0-9-]{6,50})?$'
  then return jsonb_build_object('ok',false,'error','INVALID_DETAILS'); end if;
  amount:=(fields->>'amount')::numeric; v_vendor:=btrim(fields->>'vendor');
  expense_day:=coalesce((fields->>'date')::date,(now() at time zone 'UTC')::date);
  reference_code:=nullif(fields->>'reference','');
  fields:=fields||jsonb_build_object('amount',amount,'currency',currency,'date',expense_day,'vendor',v_vendor);
 else return jsonb_build_object('ok',false,'error','INVALID_REQUEST');
 end if;

 if operation='preview' then
  fields:=fields||jsonb_build_object('category',case action when 'create_lead' then 'Lead'
    when 'add_lead_note' then 'CRM note' else 'Expense' end);
  outcome:=public.main_workspace_wa_tool(link_key,event_key,'business_preview',fields);
  if outcome->>'ok'='true' then
   update public.nova_wa_drafts set action_type=action,preview_digest=md5(fields::text)
    where id=(outcome->>'id')::uuid and workspace_id=w and created_by=actor;
  end if;
  return outcome||jsonb_build_object('currency',currency,'fields',fields-'lead_id');
 end if;

 previous_claim:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if action='create_lead' then
  insert into public.leads(workspace_id,owner_id,name,phone,requirement,source,currency_code)
   values(w,actor,btrim(fields->>'name'),nullif(fields->>'phone',''),nullif(fields->>'requirement',''),'WhatsApp',currency)
   returning id into record_id;
  if not exists(select 1 from public.leads where id=record_id and workspace_id=w and owner_id=actor)
   then raise exception 'NOVA_WA_VERIFICATION_FAILED'; end if;
 elsif action='add_lead_note' then
  -- Lock the target to prevent ownership changing between permission check and write.
  perform 1 from public.leads where id=target_lead and workspace_id=w and
    (member_role in ('admin','manager') or owner_id=actor) for share;
  if not found then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','ACCESS_DENIED');
  end if;
  insert into public.lead_activities(workspace_id,lead_id,activity_type,body,created_by)
   values(w,target_lead,'note',btrim(fields->>'body'),actor) returning id into record_id;
  if not exists(select 1 from public.lead_activities where id=record_id and workspace_id=w and lead_id=target_lead and created_by=actor)
   then raise exception 'NOVA_WA_VERIFICATION_FAILED'; end if;
 elsif action='create_purchase_bill_draft' then
  perform pg_advisory_xact_lock(hashtextextended(w,147));
  if exists(select 1 from global.purchase_bills b join global.suppliers s
    on s.workspace_id=b.workspace_id and s.id=b.supplier_id
    where b.workspace_id=settings.legacy_global_workspace_id and lower(s.name)=lower(v_vendor)
      and lower(b.supplier_invoice_number)=lower(bill_reference))
  then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','POSSIBLE_DUPLICATE');
  end if;
  outcome:=public.global_create_purchase_bill(actor,settings.legacy_global_workspace_id,v_vendor,null,null,
   bill_reference,expense_day,null,currency,v_subtotal_minor,v_tax_minor,v_recoverable_minor,v_subtotal_minor,v_tax_minor,
   v_recoverable_minor,1,1,expense_day,'Same currency',jsonb_build_array(jsonb_build_object('product_id',product.id,
    'quantity',quantity,'unit_cost_minor',(v_subtotal_minor/quantity)::bigint,'line_total_minor',v_subtotal_minor,
    'base_line_total_minor',v_subtotal_minor)),'Reviewed WhatsApp supplier bill',d.id);
  if outcome->>'ok' is distinct from 'true' then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','OPEN_IN_APP');
  end if;
  record_id:=(outcome#>>'{purchase_bill,id}')::uuid;
  if not exists(select 1 from global.purchase_bills b where b.id=record_id and b.workspace_id=settings.legacy_global_workspace_id
   and b.status='draft' and b.total_minor=v_subtotal_minor+v_tax_minor)
  then raise exception 'NOVA_WA_VERIFICATION_FAILED'; end if;
 elsif action='request_receipt_approval' then
  select * into invoice from global.invoices i where i.workspace_id=settings.legacy_global_workspace_id
   and i.invoice_number=btrim(fields->>'invoice_number') and i.currency_code=currency
   and i.status in ('issued','partially_paid','overdue') and i.total_minor-i.amount_paid_minor>=amount*100 for share;
  if not found then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','INVOICE_MISMATCH');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(w,146));
  if exists(select 1 from global.invoice_payments p where p.workspace_id=settings.legacy_global_workspace_id and
    ((reference_code is not null and upper(p.reference)=reference_code)
     or (p.invoice_id=invoice.id and p.currency_code=currency and p.amount_minor=amount*100 and p.payment_date=expense_day)))
   or exists(select 1 from global.approval_requests r where r.workspace_id=settings.legacy_global_workspace_id
     and r.action_type='invoice.payment.record' and r.status in ('pending','approved')
     and ((reference_code is not null and r.payload->>'reference'=reference_code)
       or (r.resource_id=invoice.id::text and r.payload->>'currencyCode'=currency
         and r.payload->>'eventDate'=expense_day::text and r.payload->>'amountMinor'=((amount*100)::bigint)::text)))
  then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','POSSIBLE_DUPLICATE');
  end if;
  fields:=jsonb_build_object('actionType','invoice.payment.record','resourceType','invoice','resourceId',invoice.id,
   'payload',jsonb_build_object('amountMinor',(amount*100)::bigint,'currencyCode',currency,'eventDate',expense_day,
    'reference',reference_code,'source','whatsapp'));
  outcome:=public.assistant_create_global_approval_request_idempotent(actor,settings.legacy_global_workspace_id,
   d.id,md5(fields::text),fields);
  if outcome->>'ok' is distinct from 'true' then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','APPROVAL_UNAVAILABLE');
  end if;
  record_id:=(outcome->>'requestId')::uuid;
  if not exists(select 1 from global.approval_requests r where r.id=record_id and
    r.workspace_id=settings.legacy_global_workspace_id and r.requester_id=actor
    and r.status='pending' and r.action_type='invoice.payment.record' and r.resource_id=invoice.id::text)
   then raise exception 'NOVA_WA_VERIFICATION_FAILED'; end if;
 else
  if exists(select 1 from public.workspace_approval_policies p where p.workspace_id=w and p.action_type='expense.create'
    and p.enabled and p.currency_code=currency and p.minimum_amount<=amount)
   or exists(select 1 from global.approval_policies p where p.workspace_id=settings.legacy_global_workspace_id
    and p.action_type='expense.create' and p.enabled and p.minimum_amount_minor<=amount*100) then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','APPROVAL_REQUIRED');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(w,145));
  if d.kind='document' and exists(select 1 from global.expenses e
   where e.workspace_id=settings.legacy_global_workspace_id and
    ((reference_code is not null and upper(e.reference)=reference_code)
     or (e.amount_minor=amount*100 and e.currency_code=currency and e.expense_date=expense_day
         and lower(btrim(e.vendor))=lower(v_vendor)))) then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','POSSIBLE_DUPLICATE');
  end if;
  fields:=jsonb_build_object('category','Other','vendor',v_vendor,'amount_minor',(amount*100)::bigint,
   'currency_code',currency,'expense_date',expense_day,'reference',reference_code);
  outcome:=public.assistant_create_global_expense_idempotent(settings.legacy_global_workspace_id,
   'whatsapp-'||d.id::text,md5(fields::text),fields);
  if outcome->>'ok' is distinct from 'true' then
   perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
   return jsonb_build_object('ok',false,'error','OPEN_IN_APP');
  end if;
  record_id:=(outcome->>'expense_id')::uuid;
  if not exists(select 1 from global.expenses e where e.id=record_id and e.workspace_id=settings.legacy_global_workspace_id
    and e.amount_minor=amount*100 and e.currency_code=currency)
   then raise exception 'NOVA_WA_VERIFICATION_FAILED'; end if;
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(previous_claim,''),true);
 update public.nova_wa_drafts set state='saved',updated_at=now() where id=d.id;
 insert into public.workspace_audit_events(workspace_id,actor_id,action,entity_type,entity_id,correlation_id,metadata)
 values(w,actor,'nova.whatsapp_confirmed','whatsapp_draft',d.id::text,coalesce(event_key,d.id),
  jsonb_build_object('tool',action,'record_id',record_id,'channel',case when from_app then 'app' else 'whatsapp' end));
 return jsonb_build_object('ok',true,'action',action);
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
 return jsonb_build_object('ok',false,'error','INVALID_DETAILS');
end $$;
revoke all on function public.main_workspace_wa_business(text,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_business(text,uuid,uuid,uuid,text,jsonb) to service_role;

commit;
