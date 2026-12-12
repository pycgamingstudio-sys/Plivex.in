begin;

do $$
declare
  actor constant uuid := '12104300-0000-4000-8000-000000000001';
  tenant constant text := 'qa-api-key-rotation';
  source_key uuid;
  foreign_key_id uuid;
  replacement jsonb;
  scope_seed constant text[] := array['workspace.read','invoices.read'];
begin
  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,aud,role,email) values(actor,'authenticated','authenticated','key-rotation@example.test');
  perform set_config('session_replication_role','origin',true);
  perform set_config('request.jwt.claim.role','service_role',true);
  insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
  values(tenant,'IN','en-IN','INR',actor),(tenant||'-other','IN','en-IN','INR',actor);
  insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,name,email,role,status)
  values(tenant||':'||actor,tenant,actor,actor,'Rotation admin','key-rotation@example.test','admin','active');
  insert into public.public_api_keys(workspace_id,label,created_by,key_hash,key_prefix,scopes,expires_at)
  values(tenant,'Source key',actor,repeat('a',64),'plx_aaaaaa',scope_seed,now()+interval '2 days') returning id into source_key;
  insert into public.public_api_keys(workspace_id,label,created_by,key_hash,key_prefix,scopes,expires_at)
  values(tenant||'-other','Foreign key',actor,repeat('b',64),'plx_bbbbbb',scope_seed,now()+interval '2 days') returning id into foreign_key_id;

  if has_function_privilege('authenticated','public.main_workspace_rotate_api_key(text,uuid,uuid,text,text)','execute') then
    raise exception 'Authenticated clients can supply a custom API-key hash';
  end if;
  if public.main_workspace_rotate_api_key(tenant,actor,foreign_key_id,'plx_cccccc',repeat('c',64))->>'error' is distinct from 'API_KEY_NOT_ACTIVE' then
    raise exception 'Cross-workspace key rotation succeeded';
  end if;
  update public.workspace_members set scope_mode='restricted' where workspace_id=tenant;
  if public.main_workspace_rotate_api_key(tenant,actor,source_key,'plx_cccccc',repeat('c',64))->>'error' is distinct from 'ACCESS_DENIED' then
    raise exception 'Restricted member can create a workspace-wide successor';
  end if;
  update public.workspace_members set scope_mode='all' where workspace_id=tenant;
  replacement:=public.main_workspace_rotate_api_key(tenant,actor,source_key,'plx_cccccc',repeat('c',64));
  if replacement->>'ok' is distinct from 'true'
   or (replacement->>'previous_expires_at')::timestamptz is distinct from now()+interval '24 hours'
   or not exists(select 1 from public.public_api_keys where workspace_id=tenant and id=(replacement->>'key_id')::uuid and scopes=scope_seed and rotated_from=source_key) then
    raise exception 'Replacement did not preserve the permissions and overlap: %',replacement;
  end if;
  if public.main_workspace_rotate_api_key(tenant,actor,source_key,'plx_dddddd',repeat('d',64))->>'error' is distinct from 'API_KEY_REPLACEMENT_ALREADY_ACTIVE'
   or (select count(*) from public.workspace_audit_events where workspace_id=tenant and action='api_key.rotated')<>1 then
    raise exception 'Repeated rotation generated a second successor or audit event';
  end if;
end $$;

rollback;
