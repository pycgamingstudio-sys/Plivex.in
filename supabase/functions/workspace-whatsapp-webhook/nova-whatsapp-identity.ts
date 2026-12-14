const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IDENTITY_TTL_MS = 120_000;
type IdentityRpcResponse = { data: unknown; error?: unknown };
type IdentityRpcClient = { rpc(name: string, args: Record<string, string>): Promise<IdentityRpcResponse> };

/**
 * Resolve a short-lived, server-trusted WhatsApp actor.
 * The database RPC rechecks the signed event, link, membership, entitlement,
 * workspace scope and revocation state on every message.
 */
export async function resolveWhatsAppActor(admin: IdentityRpcClient, linkId: string, eventId: string, now = Date.now()) {
  if (!admin || typeof admin.rpc !== "function" || !UUID.test(String(linkId || "")) || !UUID.test(String(eventId || ""))) {
    return null;
  }

  let response;
  try {
    response = await admin.rpc("main_workspace_wa_identity", {
      link_key: linkId,
      event_key: eventId,
    });
  } catch {
    return null;
  }

  const payload = response?.data as { ok?: boolean; actor?: Record<string, unknown> } | null;
  const actor = payload?.ok === true ? payload.actor : null;
  if (response?.error || !actor || actor.verified !== true
    || typeof actor.user_id !== "string" || !UUID.test(actor.user_id)
    || typeof actor.workspace_id !== "string" || !actor.workspace_id.trim()
    || typeof actor.role !== "string" || !actor.role.trim()
    || actor.provenance !== "meta_hmac+linked_sender_event"
    || !Array.isArray(actor.permissions) || actor.permissions.length !== 0
    || !Array.isArray(actor.entitlements) || !actor.entitlements.includes("nova.whatsapp")) {
    return null;
  }

  if (typeof actor.expires_at !== "string") return null;
  const expiresAt = Date.parse(actor.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > now + MAX_IDENTITY_TTL_MS) return null;

  return Object.freeze({
    verified: true,
    userId: actor.user_id,
    workspaceId: actor.workspace_id,
    role: actor.role as string,
    permissions: Object.freeze([]),
    entitlements: Object.freeze(["nova.whatsapp"]),
    provenance: actor.provenance,
    expiresAt: new Date(expiresAt).toISOString(),
    channel: "whatsapp",
  });
}
