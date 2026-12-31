create or replace function public.record_invoice_pdf_download(p_invoice_id uuid,p_request_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare ws text; b date; used_now bigint;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'DOWNLOAD_NOT_ALLOWED'; end if;
 select i.workspace_id into ws from public.invoices i
 where i.id=p_invoice_id and plivex_billing.issued(to_jsonb(i))
 and public.has_ws_role(i.workspace_id,array['admin','manager','employee','accountant']::public.app_role[]);
 if ws is null then raise exception 'DOWNLOAD_NOT_ALLOWED'; end if;
 if not public.plivex_plans_v2_enabled() then return true; end if;
 perform pg_advisory_xact_lock(hashtextextended(ws,842));
 b:=plivex_billing.document_month(ws);
 insert into plivex_billing.receipts(workspace_id,resource,request_key,units,bucket)
 values(ws,'documents','invoice-pdf:'||p_invoice_id||':'||p_request_id,1,b) on conflict do nothing;
 if not found then return true; end if;
 insert into plivex_billing.meters(workspace_id,resource,bucket,used) values(ws,'documents',b,1)
 on conflict(workspace_id,resource,bucket) do update set used=plivex_billing.meters.used+1 returning used into used_now;
 perform plivex_billing.check_capacity(ws,'documents',1,used_now-1);
 return true;
end $$;
revoke all on function public.record_invoice_pdf_download(uuid,uuid) from public,anon;
grant execute on function public.record_invoice_pdf_download(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
