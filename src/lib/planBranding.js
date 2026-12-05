// Presentation only. Never grants feature access.
export function resolveBrandingPlan({ plan, expiresAt, verified = false, now = Date.now() } = {}) {
  if (!verified) return "free";
  const expiry = Date.parse(expiresAt || "");
  if (!Number.isFinite(expiry) || expiry <= now) return "free";
  if (plan === "basic") return "basic";
  if (plan === "pro" || plan === "enterprise") return "pro";
  return "free";
}
