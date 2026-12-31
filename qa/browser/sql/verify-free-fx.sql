begin;
do $$begin if current_database() <> 'plivex_migration_replay' then raise exception 'isolated only'; end if; end$$;
create temporary table probe as select workspace_id,currency,is_draft,invoice_snapshot,issue_date,functional_currency_code,fx_rate_used,fx_rate_source,fx_rate_type,fx_rate_effective_date,fx_rate_observed_at,fx_snapshot_status from public.invoices with no data;
create trigger verify_fx before insert on probe for each row execute function public.capture_main_workspace_invoice_fx_snapshot();
select set_config('qa.tier', :'qa_level',true);
do $$
declare w text; uid uuid; c text; tier text; denied boolean:=false;
begin
 select p.workspace_id,u.id into strict w,uid from public.profiles p join auth.users u on u.id=p.id where u.email='shop-in-01@example.test';
 perform set_config('request.jwt.claim.sub',uid::text,true);
 tier:=public.get_access_status(w)->>'plan';
 if tier is distinct from current_setting('qa.tier') then raise exception 'wrong plan %',tier;end if;
 foreach c in array array['INR','USD','USD','EUR','SGD','AED','GBP','AUD','CAD'] loop
 begin
 insert into probe(workspace_id,currency,is_draft,invoice_snapshot,issue_date) values(w,c,false,jsonb_build_object('currency',c,'invoiceFxBase','INR','invoiceFxRate','83.57'),current_date);
 if tier='free' and c not in ('USD','INR') then raise exception 'extra accepted';end if;
 exception when others then
 if tier<>'free' or c in ('USD','INR') or sqlerrm not like 'Free includes one extra invoice currency (USD)%' then raise; end if;
 denied:=true;
 end;
 end loop;
 if (tier='free')<>denied or exists(select from probe where fx_rate_used is distinct from case when currency='INR' then 1 else 83.57 end) then raise exception 'rate or tier mismatch';end if;
 raise notice 'FX VERIFIED %',tier;
end$$;
-- Persist only the fixture choice for the paid upgrade and downgrade checks.
commit;
