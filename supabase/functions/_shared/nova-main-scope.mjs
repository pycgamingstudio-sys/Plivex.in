// IDs come from the caller's authenticated profile and regional membership.
// The request is only a consistency check. A distinct ID needs an exact RLS-visible bridge.
export async function novaMainScope(client, profileId, regionalId) {
  if (!profileId || !regionalId || regionalId === profileId) return profileId || regionalId || null;
  const {data,error} = await client.from("workspace_settings")
    .select("workspace_id,legacy_global_workspace_id")
    .eq("workspace_id",profileId).maybeSingle();
  return !error && data?.workspace_id === profileId && data.legacy_global_workspace_id === regionalId
    ? profileId : null;
}
