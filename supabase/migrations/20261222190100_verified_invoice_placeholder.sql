-- Start the transient invoice row as draft until issuance validates the completed document.
do $patch$
declare
  fn text := pg_get_functiondef('public.save_invoice(jsonb,jsonb,uuid)'::regprocedure);
  old_sql text := $old$insert into public.invoices (workspace_id, created_by, number)
      values (_ws, auth.uid(), 'INV-' || lpad(_n::text, 3, '0')) returning * into _inv;$old$;
  new_sql text := $new$insert into public.invoices (workspace_id, created_by, number, is_draft)
      values (_ws, auth.uid(), 'INV-' || lpad(_n::text, 3, '0'), true) returning * into _inv;$new$;
begin
  if cardinality(string_to_array(fn,old_sql)) <> 2 then
    raise exception 'Unexpected save_invoice body. Review before proceeding.';
  end if;
  execute replace(fn, old_sql, new_sql);
end
$patch$;
