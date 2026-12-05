export function evaluateOwnerControlsAccess({ claims, ownerId, userId }) {
  if (!ownerId || !userId) {
    return { allowed: false, reason: "not_configured" };
  }
  if (claims?.aal !== "aal2") {
    return { allowed: false, reason: "mfa_required" };
  }
  if (userId !== ownerId) {
    return { allowed: false, reason: "owner_mismatch" };
  }
  return { allowed: true, reason: "verified" };
}
