begin;

do $$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.workspace_support_tickets'::regclass
    and conname='workspace_support_tickets_status_check') then
    raise exception 'support lifecycle constraint missing';
  end if;
  if not exists(select 1 from pg_attribute where attrelid='public.workspace_support_tickets'::regclass and attname='linked_invoice_id' and not attisdropped)
    or not exists(select 1 from pg_attribute where attrelid='public.workspace_support_tickets'::regclass and attname='linked_order_id' and not attisdropped) then
    raise exception 'support linked-record fields missing';
  end if;
  if not exists(select 1 from pg_class where oid='public.workspace_sales_deal_history'::regclass) then
    raise exception 'pipeline history table missing';
  end if;
  if not exists(select 1 from pg_trigger where tgname='workspace_sales_deal_stage_gate' and not tgisinternal)
    or not exists(select 1 from pg_trigger where tgname='workspace_sales_deal_history_capture' and not tgisinternal) then
    raise exception 'pipeline gate/history triggers missing';
  end if;
  if has_function_privilege('anon','public.main_workspace_support_escalate_due()','execute')
    or has_function_privilege('authenticated','public.main_workspace_support_escalate_due()','execute') then
    raise exception 'support escalation worker must be service-role only';
  end if;
  if has_function_privilege('anon','public.main_workspace_pipeline_history(text,uuid,integer)','execute') then
    raise exception 'pipeline history RPC must not be public';
  end if;
end;
$$;

rollback;
