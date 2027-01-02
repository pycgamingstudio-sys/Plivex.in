do $test$
declare
  target regprocedure;
  distributor regprocedure := 'public.main_workspace_upsert_distributor(text,uuid,text,uuid,numeric,text,text)'::regprocedure;
begin
  foreach target in array array[
    'public.publish_main_workspace_sales_automation_event()'::regprocedure,
    'public.main_workspace_fill_credit_debit_note_tax()'::regprocedure,
    'public.main_workspace_marketing_on_lead_created()'::regprocedure,
    'public.main_workspace_marketing_on_deal_won()'::regprocedure,
    'public.guard_invoice_items_after_payment()'::regprocedure,
    'public.guard_main_workspace_invoice_payment_integrity()'::regprocedure
  ] loop
    if has_function_privilege('anon', target, 'EXECUTE')
       or has_function_privilege('authenticated', target, 'EXECUTE')
       or not has_function_privilege('service_role', target, 'EXECUTE')
       or not exists (select 1 from pg_trigger where tgfoid = target and tgenabled <> 'D') then
      raise exception 'Unexpected access or missing trigger on %', target;
    end if;
  end loop;
  if has_function_privilege('anon', distributor, 'EXECUTE')
     or not has_function_privilege('authenticated', distributor, 'EXECUTE')
     or not has_function_privilege('service_role', distributor, 'EXECUTE') then
    raise exception 'Distributor access mismatch';
  end if;
end
$test$;
