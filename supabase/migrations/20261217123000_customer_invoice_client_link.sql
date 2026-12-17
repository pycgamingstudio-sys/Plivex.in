begin;

create or replace function public.main_workspace_link_invoice_client(
  p_workspace_id text,
  p_invoice_id uuid,
  p_client jsonb,
  p_create_if_missing boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_user_workspace text;
  v_role public.app_role;
  v_invoice public.invoices;
  v_client_id uuid;
  v_matches uuid[];
  v_name text := left(btrim(coalesce(p_client->>'name', '')), 160);
  v_company text := left(btrim(coalesce(p_client->>'company', '')), 160);
  v_email text := lower(left(btrim(coalesce(p_client->>'email', '')), 254));
  v_phone text := left(btrim(coalesce(p_client->>'phone', '')), 40);
  v_phone_digits text;
  v_created boolean := false;
begin
  if v_user is null or p_workspace_id is null or p_invoice_id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select workspace_id, role into v_user_workspace, v_role
  from public.profiles where id = v_user;

  if v_user_workspace is distinct from p_workspace_id
    or v_role not in ('admin', 'manager', 'employee')
    or not public.has_ws_role(p_workspace_id, array['admin'::public.app_role, 'manager'::public.app_role, 'employee'::public.app_role]) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id and workspace_id = p_workspace_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invoice_not_found');
  end if;
  if v_role = 'employee' and v_invoice.created_by is distinct from v_user then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if v_name = '' then
    return jsonb_build_object('ok', true, 'linked', false, 'reason', 'client_identity_missing');
  end if;

  v_phone_digits := regexp_replace(v_phone, '\D', '', 'g');
  perform pg_advisory_xact_lock(hashtextextended(
    p_workspace_id || ':invoice-client:' || coalesce(nullif(v_email, ''), nullif(v_phone_digits, ''), v_name || ':' || v_company),
    0
  ));

  select array_agg(matched_client.id order by matched_client.created_at desc) into v_matches
  from (
    select c.id, c.created_at
    from public.clients c
    where c.workspace_id = p_workspace_id
      and (
        (v_email <> '' and lower(btrim(coalesce(c.email, ''))) = v_email)
        or (length(v_phone_digits) >= 7 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = v_phone_digits)
        or (v_company <> '' and lower(btrim(coalesce(c.name, ''))) = lower(v_name)
          and lower(btrim(coalesce(c.company, ''))) = lower(v_company))
      )
    order by c.created_at desc
    limit 2
  ) matched_client;

  if coalesce(array_length(v_matches, 1), 0) > 1 then
    return jsonb_build_object('ok', false, 'reason', 'duplicate_client_conflict');
  end if;

  if coalesce(array_length(v_matches, 1), 0) = 1 then
    v_client_id := v_matches[1];
  elsif p_create_if_missing and v_role in ('admin', 'manager') then
    insert into public.clients (workspace_id, name, company, email, phone, gstin, address)
    values (
      p_workspace_id,
      v_name,
      nullif(v_company, ''),
      nullif(v_email, ''),
      nullif(v_phone, ''),
      nullif(left(btrim(coalesce(p_client->>'gstin', '')), 80), ''),
      nullif(left(btrim(coalesce(p_client->>'address', '')), 1000), '')
    )
    returning id into v_client_id;
    v_created := true;
  else
    return jsonb_build_object('ok', true, 'linked', false, 'reason', 'client_not_found');
  end if;

  update public.invoices
  set client_id = v_client_id, updated_at = now()
  where id = p_invoice_id and workspace_id = p_workspace_id;

  return jsonb_build_object('ok', true, 'linked', true, 'client_id', v_client_id, 'created', v_created);
end;
$function$;

revoke all on function public.main_workspace_link_invoice_client(text, uuid, jsonb, boolean) from public;
grant execute on function public.main_workspace_link_invoice_client(text, uuid, jsonb, boolean) to authenticated;

commit;
