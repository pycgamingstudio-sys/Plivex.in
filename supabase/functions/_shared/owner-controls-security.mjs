export function evaluateOwnerControlsAccess({ claims, ownerId, userId }) {
  if (!ownerId || !userId) {
    return { allowed: false, reason: "not_configured" };
  }
  // Verify the immutable Auth identity before revealing whether MFA is needed.
  if (userId !== ownerId) {
    return { allowed: false, reason: "owner_mismatch" };
  }
  if (claims?.aal !== "aal2") {
    return { allowed: false, reason: "mfa_required" };
  }
  return { allowed: true, reason: "verified" };
}
