import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

export const ORIGINS = new Set(["https://plivex.in", "https://www.plivex.in", "https://plivex.netlify.app"]);
export const isAllowedOrigin = (o: string | null) => !o || ORIGINS.has(o) || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.workers\.dev$/.test(o) || /^https:\/\/(?:[a-z0-9-]+\.)?[a-z0-9-]+\.pages\.dev$/.test(o);
export const corsHeaders = (o: string | null) => ({ "Access-Control-Allow-Origin": o && isAllowedOrigin(o) ? o : "https://plivex.in", "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" });
export const jsonResponse = (body: unknown, status: number, origin: string | null) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

export async function authenticate(req: Request): Promise<{ user: any; admin: any } | { error: string; status: number }> {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return { error: "Please sign in.", status: 401 as const };
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return { error: "Workspace service is not configured.", status: 503 as const };
  const authClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await authClient.auth.getUser();
  if (error || !user) return { error: "Your session expired. Please sign in again.", status: 401 as const };
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  return { user, admin };
}

export async function getAdminScope(admin: any, userId: string) {
  const { data: profile } = await admin.from("profiles").select("role,workspace_id").eq("id", userId).maybeSingle();
  if (!profile || profile.role !== "admin" || !profile.workspace_id) return null;
  const { data: ownerRow } = await admin.from("workspace_members").select("id,owner_id").eq("workspace_id", profile.workspace_id).eq("role", "admin").not("owner_id", "is", null).order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (!ownerRow?.owner_id) return null;
  return { workspaceId: profile.workspace_id as string, ownerId: ownerRow.owner_id as string, ownerRowId: ownerRow.id as string };
}



Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin)) return jsonResponse({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, origin);
  try {
    const auth = await authenticate(req);
    if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status, origin);
    const body = await req.json().catch(() => ({}));
    const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!/^(MNG|S|SHOP|A)-WS-[0-9A-F-]{36}-[A-Z0-9]{6}$/.test(code)) return jsonResponse({ error: "Invalid code" }, 400, origin);
    const allowRebind = body?.allowRebind === true;

    const { data: invite, error: inviteError } = await auth.admin.from("invite_codes").select("*").eq("code", code).maybeSingle();
    if (inviteError) return jsonResponse({ error: "Could not verify invite" }, 500, origin);
    if (!invite || !invite.owner_id || !invite.membership_id) return jsonResponse({ error: "Invite not found" }, 404, origin);
    if (invite.expires_at && new Date(invite.expires_at).getTime() < Date.now()) return jsonResponse({ error: "Invite expired" }, 409, origin);
    if (!auth.user.email || auth.user.email.toLowerCase() !== String(invite.email || "").toLowerCase()) return jsonResponse({ error: "Invite email does not match" }, 403, origin);
    if (invite.used_by || invite.used === true) return jsonResponse({ error: "Invite already used" }, 409, origin);
    if (!["manager", "employee", "storekeeper", "accountant"].includes(invite.role)) return jsonResponse({ error: "Invalid invite role" }, 403, origin);

    const { data: profile, error: profileError } = await auth.admin.from("profiles").select("role,workspace_id").eq("id", auth.user.id).maybeSingle();
    if (profileError) return jsonResponse({ error: "Could not load profile" }, 500, origin);
    if (profile?.workspace_id && profile.workspace_id !== invite.workspace_id) {
      const ownWorkspace = `WS-${auth.user.id.toUpperCase()}`;
      // Registration creates a personal placeholder before the invite can be applied.
      // Only a new account created for this invitation may join from an unset country.
      let blocked = !allowRebind;
      if (blocked && profile.workspace_id === ownWorkspace && profile.role === "admin"
          && Date.parse(auth.user.created_at) >= Date.parse(invite.created_at)
          && Date.now() - Date.parse(auth.user.created_at) < 24 * 60 * 60 * 1000) {
        const {data: settings, error: settingsError} = await auth.admin.from("workspace_settings")
          .select("country_code").eq("workspace_id", ownWorkspace).maybeSingle();
        if (settingsError) return jsonResponse({ error: "Cannot confirm workspace setup" }, 500, origin);
        blocked = !!settings?.country_code;
      }
      if (!blocked && profile.workspace_id === ownWorkspace) {
        const { count, error } = await auth.admin.from("workspace_members").select("id", { count: "exact", head: true })
          .eq("workspace_id", ownWorkspace).eq("owner_id", auth.user.id).neq("user_id", auth.user.id).neq("status", "removed");
        if (error) return jsonResponse({ error: "Could not check existing workspace members" }, 500, origin);
        blocked = (count || 0) > 0;
      }
      if (blocked) return jsonResponse({ error: "User already bound to another workspace" }, 409, origin);
    }

    // Check before claiming the invitation. Database guards still apply to writes.
    // Re-check feature and quota at acceptance time to close the invite race.
    const { data: teamAllowed, error: featureError } = await auth.admin.rpc("plan_feature_allowed", {
      p_workspace_id: invite.workspace_id,
      p_feature: "team",
    });
    if (featureError) return jsonResponse({ error: "Could not verify team access" }, 500, origin);
    if (!teamAllowed) return jsonResponse({ error: "PLAN_FEATURE_LOCKED|team|pro" }, 403, origin);
    const { data: plan, error: planError } = await auth.admin.rpc("current_plan", { p_workspace_id: invite.workspace_id });
    if (planError || !plan) return jsonResponse({ error: "Could not verify workspace plan" }, 500, origin);
    // V2 has independent accountant seats. The database reserves pending seats on insert.
    const { data: access, error: accessError } = await auth.admin.rpc("get_access_status", { p_workspace_id: invite.workspace_id });
    if (accessError || !access) return jsonResponse({ error: "Could not verify team access" }, 500, origin);
    const v2 = access.planVersion === 2;
    const resource = v2 && invite.role === "accountant" ? "accountants" : "team_members";
    let limit = access.limits?.[resource];
    if (!v2) {
      const { data: quota, error: quotaError } = await auth.admin.from("plan_limits")
        .select("max_count").eq("plan", plan).eq("resource", "team_members").maybeSingle();
      if (quotaError || !quota) return jsonResponse({ error: "Could not verify team quota" }, 500, origin);
      limit = quota.max_count;
    }
    if (!Number.isSafeInteger(limit) || limit < -1) return jsonResponse({ error: "Could not verify team quota" }, 500, origin);
    let members = auth.admin.from("workspace_members").select("id", { count: "exact", head: true })
      .eq("workspace_id", invite.workspace_id).in("status", ["accepted", "active"]).neq("user_id", invite.owner_id);
    if (v2) members = resource === "accountants" ? members.eq("role","accountant") : members.neq("role","accountant");
    const { count: activeCount, error: countError } = await members;
    if (countError || activeCount == null) return jsonResponse({ error: "Could not verify active team members" }, 500, origin);
    const occupied = activeCount + (v2 && resource === "team_members" ? 1 : 0);
    if (!(v2 && limit === -1) && occupied >= limit) {
      return jsonResponse({ error: `PLAN_LIMIT_REACHED|${resource}|${limit}|${plan}` }, 409, origin);
    }

    const now = new Date().toISOString();
    const { data: claimed, error: claimError } = await auth.admin.from("invite_codes")
      .update({ used: true, used_by: auth.user.id, used_at: now, updated_at: now })
      .eq("id", invite.id).eq("workspace_id", invite.workspace_id).eq("owner_id", invite.owner_id)
      .is("used_by", null).eq("used", false).select("id");
    if (claimError) return jsonResponse({ error: "Could not claim invite" }, 500, origin);
    if (!claimed?.length) return jsonResponse({ error: "Invite already used" }, 409, origin);

    const { data: member, error: memberError } = await auth.admin.from("workspace_members").select("id,revision")
      .eq("id", invite.membership_id).eq("workspace_id", invite.workspace_id).eq("owner_id", invite.owner_id).maybeSingle();
    if (memberError || !member) return jsonResponse({ error: "Membership not found" }, 404, origin);
    const { error: memberUpdateError } = await auth.admin.from("workspace_members").update({
      user_id: auth.user.id, status: "active", role: invite.role, revision: Number(member.revision || 0) + 1,
      accepted_at: now, activated_at: now, updated_at: now,
    }).eq("id", member.id).eq("workspace_id", invite.workspace_id).eq("owner_id", invite.owner_id);
    if (memberUpdateError) {
      // Do not burn a one-time invite when the database rejects activation
      // (for example, if another invite used the final team slot concurrently).
      await auth.admin.from("invite_codes").update({ used: false, used_by: null, used_at: null, updated_at: new Date().toISOString() })
        .eq("id", invite.id).eq("used_by", auth.user.id);
      const message = String(memberUpdateError.message || "");
      if (message.startsWith("PLAN_LIMIT_REACHED|") || message.startsWith("PLAN_FEATURE_LOCKED|")) {
        return jsonResponse({ error: message }, 409, origin);
      }
      return jsonResponse({ error: "Could not activate membership" }, 500, origin);
    }

    const { error: profileUpdateError } = await auth.admin.from("profiles").update({ role: invite.role, workspace_id: invite.workspace_id }).eq("id", auth.user.id);
    if (profileUpdateError) return jsonResponse({ error: "Membership activated, but profile update failed" }, 500, origin);
    const { error: logError } = await auth.admin.from("activity_logs").insert({
      event_key: crypto.randomUUID(), workspace_id: invite.workspace_id, owner_id: invite.owner_id,
      member_id: member.id, actor_id: auth.user.id, action: "applied", outcome: "applied", source: "verify-invite-code",
      metadata: { code, membershipId: member.id, role: invite.role },
    });
    if (logError) console.error("invite application log failed", { code: logError.code });
    return jsonResponse({ ok: true, role: invite.role, workspaceId: invite.workspace_id, membershipId: member.id, status: "active" }, 200, origin);
  } catch (error) {
    console.error("verify-invite-code failed", error);
    return jsonResponse({ error: "Something went wrong while verifying the invite." }, 500, origin);
  }
});
