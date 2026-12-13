-- Verified-customer portal access for the Main Workspace global data model.
-- Access is explicitly mapped by a workspace administrator to an already verified auth identity.
begin;

create table if not exists global.customer_portal_access (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 client_id uuid not null,
 user_id uuid not null references auth.users(id) on delete cascade,
 granted_by uuid not null references auth.users(id) on delete restrict,
 granted_at timestamptz not null default now(),
 revoked_at timestamptz,
 unique(workspace_id,id),
 foreign key(workspace_id,client_id) references global.clients(workspace_id,id) on delete restrict
);
create unique index if not exists global_customer_portal_active_identity_uidx
 on global.customer_portal_access(workspace_id,client_id,user_id) where revoked_at is null;
create index if not exists global_customer_portal_user_idx
 on global.customer_portal_access(user_id,workspace_id) where revoked_at is null;

create table if not exists global.customer_portal_events (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 client_id uuid not null,
 quotation_id uuid not null,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 event_type text not null check(event_type in ('quotation_accepted','quotation_rejected')),
 message text check(message is null or length(message)<=2000),
 created_at timestamptz not null default now(),
 foreign key(workspace_id,client_id) references global.clients(workspace_id,id) on delete restrict,
 foreign key(quotation_id,workspace_id) references global.quotations(id,workspace_id) on delete restrict
);
create index if not exists global_customer_portal_events_quote_idx
 on global.customer_portal_events(workspace_id,quotation_id,created_at desc);

alter table global.customer_portal_access enable row level security;
alter table global.customer_portal_events enable row level security;
revoke all on global.customer_portal_access,global.customer_portal_events from public,anon,authenticated;
grant all on global.customer_portal_access,global.customer_portal_events to service_role;

create or replace function public.global_customer_portal_grant(
 p_workspace_id uuid,p_client_id uuid,p_customer_user_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global,auth
as $$
declare v_actor uuid:=auth.uid(); v_role text; v_client global.clients%rowtype; v_email text; v_confirmed timestamptz; v_id uuid;
begin
 if v_actor is null or p_workspace_id is null or p_client_id is null or p_customer_user_id is null then
  return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select role into v_role from global.workspace_members
  where workspace_id=p_workspace_id and user_id=v_actor and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into v_client from global.clients where workspace_id=p_workspace_id and id=p_client_id and status='active';
 if not found or nullif(trim(v_client.email),'') is null then return jsonb_build_object('ok',false,'reason','client_email_missing'); end if;
 select lower(email),email_confirmed_at into v_email,v_confirmed from auth.users where id=p_customer_user_id;
 if v_email is null or v_confirmed is null or v_email<>lower(trim(v_client.email)) then
  return jsonb_build_object('ok',false,'reason','verified_customer_identity_mismatch');
 end if;
 insert into global.customer_portal_access(workspace_id,client_id,user_id,granted_by)
 values(p_workspace_id,p_client_id,p_customer_user_id,v_actor)
 on conflict (workspace_id,client_id,user_id) where revoked_at is null do nothing
 returning id into v_id;
 if v_id is null then
  select id into v_id from global.customer_portal_access where workspace_id=p_workspace_id and client_id=p_client_id
   and user_id=p_customer_user_id and revoked_at is null;
 end if;
 return jsonb_build_object('ok',true,'access_id',v_id);
end;
$$;

create or replace function public.global_customer_portal_revoke(
 p_workspace_id uuid,p_access_id uuid
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_actor uuid:=auth.uid(); v_role text; v_id uuid;
begin
 if v_actor is null or p_workspace_id is null or p_access_id is null then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 select role into v_role from global.workspace_members where workspace_id=p_workspace_id and user_id=v_actor and status='active' limit 1;
 if v_role is null then return jsonb_build_object('ok',false,'reason','access_denied'); end if;
 if v_role not in ('owner','admin') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 update global.customer_portal_access set revoked_at=now()
 where workspace_id=p_workspace_id and id=p_access_id and revoked_at is null returning id into v_id;
 if v_id is null then return jsonb_build_object('ok',false,'reason','access_not_found'); end if;
 return jsonb_build_object('ok',true,'revoked',true);
end;
$$;

create or replace function public.global_customer_portal_list(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid(); v_client_id uuid; v_invoices jsonb; v_quotations jsonb;
begin
 if v_user is null or p_workspace_id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select client_id into v_client_id from global.customer_portal_access
 where workspace_id=p_workspace_id and user_id=v_user and revoked_at is null
 order by granted_at desc limit 1;
 if v_client_id is null then return jsonb_build_object('ok',false,'reason','customer_access_not_granted'); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',i.id,'invoice_number',i.invoice_number,'status',i.status,'currency_code',i.currency_code,
   'issue_date',i.issue_date,'due_date',i.due_date,'subtotal_minor',i.subtotal_minor,
   'discount_minor',i.discount_minor,'tax_minor',i.tax_minor,'total_minor',i.total_minor,
   'amount_paid_minor',i.amount_paid_minor,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('description',ii.description,'quantity',ii.quantity,
     'unit_price_minor',ii.unit_price_minor,'discount_minor',ii.discount_minor,'tax_minor',ii.tax_minor,
     'line_total_minor',ii.line_total_minor) order by ii.sort_order),'[]'::jsonb)
     from global.invoice_items ii where ii.workspace_id=i.workspace_id and ii.invoice_id=i.id)
 ) order by i.issue_date desc),'[]'::jsonb)
 into v_invoices from global.invoices i
 where i.workspace_id=p_workspace_id and i.client_id=v_client_id and i.status in ('issued','partially_paid','paid','overdue');
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id,'quotation_number',q.quotation_number,'status',q.status,'currency_code',q.currency_code,
   'issue_date',q.issue_date,'valid_until',q.valid_until,'subtotal_minor',q.subtotal_minor,
   'discount_minor',q.discount_minor,'total_minor',q.total_minor,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('description',qi.description,'quantity',qi.quantity,
     'unit_price_minor',qi.unit_price_minor,'discount_minor',qi.discount_minor,'line_total_minor',qi.line_total_minor)
     order by qi.sort_order),'[]'::jsonb) from global.quotation_items qi
     where qi.workspace_id=q.workspace_id and qi.quotation_id=q.id)
 ) order by q.issue_date desc),'[]'::jsonb)
 into v_quotations from global.quotations q
 where q.workspace_id=p_workspace_id and q.client_id=v_client_id and q.status in ('sent','accepted','rejected','expired');
 return jsonb_build_object('ok',true,'invoices',v_invoices,'quotations',v_quotations);
end;
$$;

create or replace function public.global_customer_portal_respond_to_quotation(
 p_workspace_id uuid,p_quotation_id uuid,p_response text,p_message text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid(); v_client_id uuid; v_quote global.quotations%rowtype;
 v_new_status text;
begin
 if v_user is null or p_workspace_id is null or p_quotation_id is null
   or p_response not in ('accept','reject') or length(coalesce(p_message,''))>2000 then
  return jsonb_build_object('ok',false,'reason','invalid_response');
 end if;
 select client_id into v_client_id from global.customer_portal_access
 where workspace_id=p_workspace_id and user_id=v_user and revoked_at is null limit 1;
 if v_client_id is null then return jsonb_build_object('ok',false,'reason','customer_access_not_granted'); end if;
 select * into v_quote from global.quotations where workspace_id=p_workspace_id and id=p_quotation_id
  and client_id=v_client_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','quotation_not_found'); end if;
 if v_quote.status<>'sent' then return jsonb_build_object('ok',false,'reason','quotation_not_open'); end if;
 if v_quote.valid_until is not null and v_quote.valid_until<current_date then
  update global.quotations set status='expired',updated_at=now() where workspace_id=p_workspace_id and id=p_quotation_id;
  return jsonb_build_object('ok',false,'reason','quotation_expired');
 end if;
 v_new_status:=case when p_response='accept' then 'accepted' else 'rejected' end;
 update global.quotations set status=v_new_status,updated_at=now()
 where workspace_id=p_workspace_id and id=p_quotation_id and status='sent';
 if not found then return jsonb_build_object('ok',false,'reason','quotation_not_open'); end if;
 insert into global.customer_portal_events(workspace_id,client_id,quotation_id,actor_user_id,event_type,message)
 values(p_workspace_id,v_client_id,p_quotation_id,v_user,
  case when p_response='accept' then 'quotation_accepted' else 'quotation_rejected' end,nullif(trim(p_message),''));
 return jsonb_build_object('ok',true,'status',v_new_status,'responded_at',now());
end;
$$;

revoke all on function public.global_customer_portal_grant(uuid,uuid,uuid) from public,anon;
revoke all on function public.global_customer_portal_revoke(uuid,uuid) from public,anon;
revoke all on function public.global_customer_portal_list(uuid) from public,anon;
revoke all on function public.global_customer_portal_respond_to_quotation(uuid,uuid,text,text) from public,anon;
grant execute on function public.global_customer_portal_grant(uuid,uuid,uuid) to authenticated;
grant execute on function public.global_customer_portal_revoke(uuid,uuid) to authenticated;
grant execute on function public.global_customer_portal_list(uuid) to authenticated;
grant execute on function public.global_customer_portal_respond_to_quotation(uuid,uuid,text,text) to authenticated;

comment on table global.customer_portal_access is 'Workspace-scoped mapping from verified auth identities to exactly one client record; revocable by owner/admin.';
comment on table global.customer_portal_events is 'Append-only customer acceptance/rejection events for quotations with actor identity and response message.';

commit;
