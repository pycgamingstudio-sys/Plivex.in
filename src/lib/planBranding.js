const PAID_PLANS = new Set(["basic", "pro", "enterprise", "plus", "business"]);
const PUBLIC_PATHS = new Set([
  "/login", "/register", "/forgot-password", "/reset-password", "/about",
  "/features", "/pricing", "/contact-us", "/privacy-policy", "/terms-of-service",
  "/terms-and-conditions", "/cancellation-and-refund", "/refund-and-cancellation",
  "/supplier-portal", "/payment-result", "/customer-portal", "/sign-in",
]);

export function isWorkspaceBrandingPath(pathname) {
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  return !PUBLIC_PATHS.has(path) && !/^\/(i|sign|supplier-onboarding|unsubscribe|lead-form|sign-contract)(\/|$)/.test(path);
}

export function resolveBrandingPlan({ plan, expiresAt, verified = false, now = Date.now() } = {}) {
  if (!verified || !PAID_PLANS.has(plan)) return "free";
  const expiry = Date.parse(expiresAt || "");
  if (!Number.isFinite(expiry) || expiry <= now) return "free";
  return plan;
}

export function planArtwork(plan, variant, size, fallback) {
  if (plan === "enterprise" || plan === "business") return `/plan-branding/${plan}-transparent-192.webp`;
  if (!PAID_PLANS.has(plan)) return fallback;
  const asset = plan === "plus" ? "basic" : plan;
  return `/plan-branding/${asset}-${variant}-${size}.webp`;
}

export const FEATURE_ALIASES = Object.freeze({ gstr1: "gstr1_export", team_management: "team" });

export function getPlanFeatureKey(feature) {
  return Object.hasOwn(FEATURE_ALIASES, feature) ? FEATURE_ALIASES[feature] : feature;
}

// The catalog is the existing authenticated, read-only Supabase plan_features table.
export function getFeatureBranding(rows, feature) {
  const key = getPlanFeatureKey(feature);
  const allowedPlans = new Set(rows.filter((row) => row.feature === key && row.allowed === true).map((row) => row.plan));
  if (allowedPlans.has("free")) return null;
  if (allowedPlans.has("basic")) return "basic";
  if (allowedPlans.has("pro")) return "pro";
  return null;
}
