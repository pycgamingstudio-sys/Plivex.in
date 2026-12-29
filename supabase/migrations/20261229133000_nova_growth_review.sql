begin;
-- Only two completed months, with the same role and workspace currency as the
-- WhatsApp overview. No customer or employee identifiers in the response.
create function public.main_workspace_wa_growth(link_key uuid,event_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  scope jsonb;
  w text;
  monthly jsonb;
  cutoff date := date_trunc('month',current_date)::date;
begin
  scope := public.main_workspace_wa_overview(link_key,event_key);
  if scope is null or scope->>'currency' is null then return null; end if;
  select workspace_id into w from public.nova_wa_links where id=link_key;
  select jsonb_agg(jsonb_build_object('month',r.period,'currency',scope->>'currency',
    'invoice_count',r.n,'sales_minor',r.amount) order by r.period)
    into monthly from (
      select date_trunc('month',issue_date)::date as period,count(*) as n,
        case when count(total)=count(*) then round(sum(total)::numeric*100) end as amount
      from public.invoices where workspace_id=w and issue_date>=cutoff-interval '2 months'
        and issue_date<cutoff and not coalesce(is_draft,false)
        and lower(coalesce(status,'')) not in ('draft','cancelled','canceled','void','written_off')
        and (currency is null or currency=(scope->>'currency'))
      group by 1
    ) r;
  return jsonb_build_object('ok',true,'verified',true,'role',scope->>'role','as_of_date',current_date,
    'sales',jsonb_build_object('monthly',coalesce(monthly,'[]'::jsonb)));
end $$;
revoke all on function public.main_workspace_wa_growth(uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_workspace_wa_growth(uuid,uuid) to service_role;
commit;
