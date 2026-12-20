import { authenticate, corsHeaders, getAdminScope, isAllowedOrigin, jsonResponse } from "../_shared/team.ts";

const STAFF_ROLES = ["manager", "employee", "storekeeper", "accountant"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin)) return jsonResponse({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, origin);

  try {
    const auth = await authenticate(req);
    if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status, origin);
    const body = await req.json().catch(() => ({}));
    // The actor comes exclusively from the authenticated session.
    if (body?.action === "self_leave") {
      const workspace = typeof body.expectedWorkspace === "string" ? body.expectedWorkspace.trim() : "";
      if (!workspace) return jsonResponse({ error: "Workspace required" }, 400, origin);
      const { data, error } = await auth.admin.rpc("leave_own_workspace", {
        actor: auth.user.id, expected_workspace: workspace,
      });
      if (error || data !== true) return jsonResponse({ error: "Departure not confirmed" }, 403, origin);
      return jsonResponse({ ok: true }, 200, origin);
    }
    const scope = await getAdminScope(auth.admin, auth.user.id);
    if (!scope) return jsonResponse({ error: "Admin only", operation: "manage-workspace-member" }, 403, origin);

    const memberId = typeof body?.memberId === "string" ? body.memberId : "";
    const action = body?.action;
    const role = body?.role;
    if (!UUID_RE.test(memberId)) return jsonResponse({ error: "Invalid memberId" }, 400, origin);
    if (action !== "changeRole" && action !== "remove") return jsonResponse({ error: "Invalid action" }, 400, origin);
    if (action === "changeRole" && !STAFF_ROLES.includes(role)) return jsonResponse({ error: "Invalid role" }, 400, origin);

    // Membership, profile authorization state, and audit event are committed by
    // one database transaction. A profile-sync or audit failure rolls everything back.
    const { data: result, error } = await auth.admin.rpc("manage_main_workspace_member_atomic", {
      p_actor_id: auth.user.id,
      p_workspace_id: scope.workspaceId,
      p_owner_id: scope.ownerId,
      p_member_id: memberId,
      p_action: action,
      p_role: action === "changeRole" ? role : null,
      p_event_key: crypto.randomUUID(),
    });

    if (error) {
      console.error("manage-workspace-member transaction failed", { code: error.code, userId: auth.user.id });
      return jsonResponse({ error: "Member change failed. No changes were committed." }, 500, origin);
    }
    if (!result?.ok) {
      const reason = typeof result?.reason === "string" ? result.reason : "member_change_rejected";
      const status = reason === "member_not_found" ? 404
        : ["owner_locked", "forbidden", "workspace_owner_not_found"].includes(reason) ? 403
        : ["member_already_removed"].includes(reason) ? 409
        : 400;
      return jsonResponse({ error: reason }, status, origin);
    }

    return jsonResponse(result, 200, origin);
  } catch (error) {
    console.error("manage-workspace-member failed", error);
    return jsonResponse({ error: "Something went wrong while managing the workspace member." }, 500, origin);
  }
});
