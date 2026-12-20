export const FREE_ACCESS = Object.freeze({ plan: "free", limits: {}, usage: {}, features: {} });

export function getWorkspaceAccessScope(userId, workspaceId) {
  return userId && workspaceId ? JSON.stringify([userId, workspaceId]) : "";
}

export function normalizeAccessStatus(data, profileCreatedAt) {
  const tier = String(data.plan || data.tier || "").toLowerCase();
  return {
    ...data,
    plan: data.planVersion === 2 && ["plus","business"].includes(tier) ? tier : ["basic", "pro", "enterprise"].includes(tier) ? tier : "free",
    limits: data.limits || {},
    usage: data.usage || {},
    features: data.features || {},
    startedAt: data.startedAt || data.started_at || profileCreatedAt || "",
    expiresAt: data.expiresAt || data.expires_at || "",
  };
}

export function accessForScope(snapshot, scope, now = Date.now()) {
  if (!scope || snapshot?.scope !== scope || !snapshot.status) return FREE_ACCESS;
  const { status } = snapshot;
  const expiresAt = Date.parse(status.expiresAt);
  return status.plan === "free" || (Number.isFinite(expiresAt) && expiresAt > now) ? status : FREE_ACCESS;
}

// All reasons for refreshing use the same request slot. A payment callback can
// supersede a poll that started before verification, and a scope change closes the slot.
export function createAccessRequestSlot() {
  let current = null;
  let closed = false;
  return {
    get current() { return closed ? null : current; },
    begin() {
      if (closed) return null;
      current?.controller.abort();
      current = { controller: new AbortController(), promise: null };
      return current;
    },
    isCurrent(request) { return !closed && current === request; },
    finish(request) { if (current === request) current = null; },
    close() {
      closed = true;
      current?.controller.abort();
      current = null;
    },
  };
}

// Retain a separate, short-lived presentation snapshot only for transient failures.
// Entitlements continue to fail closed; a confirmed server response replaces this snapshot.
export function brandingAccessForScope(snapshot, scope, now = Date.now()) {
  if (!snapshot || snapshot.scope !== scope || !snapshot.brandingStatus || now >= snapshot.brandingUntil) return FREE_ACCESS;
  return accessForScope({ scope, status: snapshot.brandingStatus }, scope, now);
}
