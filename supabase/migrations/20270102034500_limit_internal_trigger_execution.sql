-- Trigger functions run through existing triggers, never as client RPCs.
-- Leave the public plan flag and authenticated distributor workflow intact.
revoke execute on function public.publish_main_workspace_sales_automation_event() from public, anon, authenticated;
revoke execute on function public.main_workspace_fill_credit_debit_note_tax() from public, anon, authenticated;
revoke execute on function public.main_workspace_marketing_on_lead_created() from public, anon, authenticated;
revoke execute on function public.main_workspace_marketing_on_deal_won() from public, anon, authenticated;
revoke execute on function public.guard_invoice_items_after_payment() from public, anon, authenticated;
revoke execute on function public.guard_main_workspace_invoice_payment_integrity() from public, anon, authenticated;
revoke execute on function public.main_workspace_upsert_distributor(text,uuid,text,uuid,numeric,text,text) from public, anon;
