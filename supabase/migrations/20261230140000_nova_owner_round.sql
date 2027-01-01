begin;
-- Both transports share the due-window authorization check, currency and period.
create function public.nova_owner_round(p_workspace_id text,p_link uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 scope jsonb;
 w text;
 monthly jsonb;
 low_items bigint;
 cutoff date:=date_trunc('month',current_date)::date;
begin
 scope:=public.nova_due_windows(p_workspace_id,p_link,p_event);
 if scope is null or scope->>'currency' is null then return null; end if;
 w:=p_workspace_id;
 if w is null then
   select workspace_id into w from public.nova_wa_links where id=p_link and state='linked' and deleted_at is null;
 end if;
 if w is null then return null; end if;
 select jsonb_agg(jsonb_build_object('month',r.period,'currency',scope->>'currency',
        'invoice_count',r.n,'sales_minor',r.amount) order by r.period)
 into monthly from (
   select date_trunc('month',issue_date)::date as period,count(*) as n,
    case when count(total)=count(*) then round(sum(total)::numeric*100) end as amount
   from public.invoices
   where workspace_id=w and currency=(scope->>'currency') and issue_date>=cutoff-interval '2 months'
    and issue_date<cutoff and not coalesce(is_draft,false)
    and lower(status) not in ('draft','cancelled','canceled','void','written_off')
   group by 1
 ) r;
 if scope->>'role' in ('admin','manager') then
   select count(*) into low_items from public.stock
    where workspace_id=w and coalesce(low_stock,5)>0 and quantity<=coalesce(low_stock,5);
 end if;
 return scope || jsonb_build_object('lowStock',low_items,'monthly',coalesce(monthly,'[]'::jsonb));
end $$;
revoke all on function public.nova_owner_round(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.nova_owner_round(text,uuid,uuid) to authenticated,service_role;
commit;
