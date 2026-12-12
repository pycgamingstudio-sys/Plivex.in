begin;

create function public.global_customer_portal_list_customer(p_workspace_id uuid,p_client_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid(); v_invoices jsonb; v_quotations jsonb; v_contracts jsonb;
begin
 if v_user is null or p_workspace_id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if not exists (
   select 1 from global.customer_portal_access a
   join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
   join auth.users u on u.id=a.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(c.email)
   where a.workspace_id=p_workspace_id and a.client_id=p_client_id and a.user_id=v_user
     and a.revoked_at is null and c.status='active'
 ) then
   return jsonb_build_object('ok',false,'reason','customer_access_not_granted');
 end if;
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
 where i.workspace_id=p_workspace_id and i.client_id=p_client_id and i.status in ('issued','partially_paid','paid','overdue');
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
 where q.workspace_id=p_workspace_id and q.client_id=p_client_id and q.status in ('sent','accepted','rejected','expired');
 -- Portal visibility follows the same shared invoice or quotation and a
 -- signature request sent to the currently verified portal identity.
 select coalesce(jsonb_agg(to_jsonb(matches) order by matches.expires_at desc),'[]'::jsonb)
 into v_contracts from (
   select r.id,v.title,v.revision,r.signed_at,r.expires_at,
     case when r.status='pending' and r.expires_at<=now() then 'expired' else r.status end as status
   from public.workspace_contract_signature_requests r
   join public.workspace_contract_versions v on (v.workspace_id,v.contract_id,v.id)=(r.workspace_id,r.contract_id,r.version_id)
   join public.workspace_contracts c on (c.workspace_id,c.id)=(r.workspace_id,r.contract_id)
   join public.workspace_settings w on w.workspace_id=r.workspace_id
   join auth.users u on u.id=v_user and u.email_confirmed_at is not null and lower(u.email)=lower(r.signer_email)
   where (w.legacy_global_workspace_id=p_workspace_id or (w.legacy_global_workspace_id is null and w.workspace_id=p_workspace_id::text))
     and w.business_os_contracts_enabled and r.status in ('pending','signed')
     and r.deleted_at is null and v.deleted_at is null and c.deleted_at is null
     and ((c.source_type='invoice' and v_invoices @> jsonb_build_array(jsonb_build_object('id',c.source_id)))
       or (c.source_type='quotation' and v_quotations @> jsonb_build_array(jsonb_build_object('id',c.source_id))))
   order by r.expires_at desc,r.id
   limit 100
 ) matches;
 return jsonb_build_object('ok',true,'invoices',v_invoices,'quotations',v_quotations)
   || case when v_contracts='[]'::jsonb then '{}'::jsonb else jsonb_build_object('contracts',v_contracts) end;
end;
$$;

revoke all on function public.global_customer_portal_list_customer(uuid,uuid) from public,anon,authenticated;

-- Preserve the original single-workspace API. New portal listings use the exact client.
create or replace function public.global_customer_portal_list(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,global
as $$
declare v_client_id uuid;
begin
 if auth.uid() is null or p_workspace_id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select a.client_id into v_client_id from global.customer_portal_access a
 join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
 join auth.users u on u.id=a.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(c.email)
 where a.workspace_id=p_workspace_id and a.user_id=auth.uid() and a.revoked_at is null and c.status='active'
 order by a.granted_at desc,a.client_id limit 1;
 return public.global_customer_portal_list_customer(p_workspace_id,v_client_id);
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
   or p_response is null or p_response not in ('accept','reject') or length(coalesce(p_message,''))>2000 then
  return jsonb_build_object('ok',false,'reason','invalid_response');
 end if;
 select q.* into v_quote from global.quotations q
 join global.customer_portal_access a on a.workspace_id=q.workspace_id and a.client_id=q.client_id
 join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
 join auth.users u on u.id=a.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(c.email)
 where q.workspace_id=p_workspace_id and q.id=p_quotation_id and a.user_id=v_user
   and a.revoked_at is null and c.status='active'
 for update of q for share of a,c,u;
 if not found then return jsonb_build_object('ok',false,'reason','customer_access_not_granted'); end if;
 v_client_id:=v_quote.client_id;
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

create or replace function public.global_customer_portal_list_all()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,global
as $$
declare v_user uuid:=auth.uid();v_workspaces jsonb;
begin
 if v_user is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'workspace_id',a.workspace_id,'client_id',a.client_id,
   'workspace_name',coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name),
   'documents',public.global_customer_portal_list_customer(a.workspace_id,a.client_id)
 ) order by coalesce(nullif(bp.display_name,''),nullif(bp.legal_name,''),w.name)),'[]'::jsonb)
 into v_workspaces
 from (select distinct a.workspace_id,a.client_id from global.customer_portal_access a
   join global.clients c on c.workspace_id=a.workspace_id and c.id=a.client_id
   join auth.users u on u.id=a.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(c.email)
   where a.user_id=v_user and a.revoked_at is null and c.status='active') a
 join global.workspaces w on w.id=a.workspace_id
 left join global.business_profiles bp on bp.workspace_id=w.id;
 return jsonb_build_object('ok',true,'workspaces',v_workspaces);
end;
$$;
revoke all on function public.global_customer_portal_list_all() from public,anon;
grant execute on function public.global_customer_portal_list_all() to authenticated;

-- Supplier onboarding approval and a current verified contact are both
-- required. Purchase orders are joined by IDs, never supplier names.
create function public.main_workspace_supplier_portal_orders() returns jsonb
language sql stable security definer set search_path=pg_catalog,global
as $$
 select coalesce(jsonb_agg(to_jsonb(rows) order by rows.order_date desc,rows.id),'[]'::jsonb)
 from (
   select po.id,w.name as workspace_name,s.name as supplier_name,
     po.supplier_reference,po.order_date,po.expected_date,po.status,po.currency_code,
     po.subtotal_minor::text as subtotal_minor,
     (select count(*) from global.purchase_receipts r where r.workspace_id=po.workspace_id and r.purchase_order_id=po.id) as receipts
   from global.purchase_orders po
   join global.suppliers s on (s.workspace_id,s.id)=(po.workspace_id,po.supplier_id)
   join global.supplier_onboarding_profiles p on (p.workspace_id,p.supplier_id)=(s.workspace_id,s.id)
   join global.workspaces w on w.id=po.workspace_id
   join auth.users u on u.id=auth.uid() and u.email_confirmed_at is not null
     and lower(u.email)=lower(p.email) and lower(u.email)=lower(s.email)
   where p.status='approved' and po.status<>'draft'
   order by po.order_date desc,po.id
   limit 100
 ) rows;
$$;
revoke all on function public.main_workspace_supplier_portal_orders() from public,anon,authenticated;
grant execute on function public.main_workspace_supplier_portal_orders() to authenticated;

commit;
