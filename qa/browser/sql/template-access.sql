begin;
-- Bind the subject to the caller. Keep the three-argument helper restricted.
create function public.own_invoice_template_access(p_workspace text, p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and public.main_workspace_user_has_permission(
    p_workspace,auth.uid(),case when p_write then 'invoice.write' else 'invoice.read' end
  )
$$;
revoke all on function public.own_invoice_template_access(text,boolean) from public,anon,service_role;
grant execute on function public.own_invoice_template_access(text,boolean) to authenticated;
alter policy workspace_invoice_templates_read
  on public.workspace_invoice_templates
  using (
    public.own_invoice_template_access(workspace_id,false)
  );
alter policy workspace_invoice_templates_insert
  on public.workspace_invoice_templates
  with check (
    created_by=auth.uid()
    and public.own_invoice_template_access(workspace_id,true)
  );
alter policy workspace_invoice_templates_update
  on public.workspace_invoice_templates
  using (
    public.own_invoice_template_access(workspace_id,true)
  )
  with check (
    public.own_invoice_template_access(workspace_id,true)
  );
alter policy workspace_invoice_templates_delete
  on public.workspace_invoice_templates
  using (
    public.own_invoice_template_access(workspace_id,true)
  );
commit;
