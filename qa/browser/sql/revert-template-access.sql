begin;
alter policy workspace_invoice_templates_read
  on public.workspace_invoice_templates
  using (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.read')
  );
alter policy workspace_invoice_templates_insert
  on public.workspace_invoice_templates
  with check (
    created_by=auth.uid()
    and public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  );
alter policy workspace_invoice_templates_update
  on public.workspace_invoice_templates
  using (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  )
  with check (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  );
alter policy workspace_invoice_templates_delete
  on public.workspace_invoice_templates
  using (
    public.main_workspace_user_has_permission(workspace_id,auth.uid(),'invoice.write')
  );
drop function public.own_invoice_template_access(text,boolean);
commit;
