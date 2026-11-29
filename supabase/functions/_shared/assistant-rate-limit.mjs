export const NOVA_REQUEST_LIMITS = Object.freeze({
  hour: Object.freeze({ limit: 120, windowSeconds: 3600 }),
  minute: Object.freeze({ limit: 15, windowSeconds: 60 }),
});

/** @param {unknown} workspaceId @param {unknown} userId @param {Crypto} [cryptoApi] */
export async function buildNovaRateLimitKey(workspaceId, userId, cryptoApi = globalThis.crypto) {
  const workspace = String(workspaceId || "").trim();
  const user = String(userId || "").trim();
  if (!workspace || !user || !cryptoApi?.subtle?.digest) return null;
  const bytes = new TextEncoder().encode("plivex-nova:" + workspace + ":" + user);
  const digest = await cryptoApi.subtle.digest("SHA-256", bytes);
  return "nova:" + [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {any} admin @param {{ workspaceId?: unknown; userId?: unknown; cryptoApi?: Crypto }} [options] */
export async function consumeNovaRequestQuota(admin, { workspaceId, userId, cryptoApi = globalThis.crypto } = {}) {
  if (!admin || typeof admin.rpc !== "function") return { ok: false, reason: "rate_limit_unavailable" };
  const key = await buildNovaRateLimitKey(workspaceId, userId, cryptoApi);
  if (!key) return { ok: false, reason: "rate_limit_unavailable" };

  // Consume the hourly budget first so requests rejected by the burst window
  // still count toward the user's hourly spend ceiling.
  for (const windowName of ["hour", "minute"]) {
    const policy = NOVA_REQUEST_LIMITS[windowName];
    let result;
    try {
      result = await admin.rpc("global_consume_enterprise_rate_limit", {
        p_key: key + ":" + windowName,
        p_limit: policy.limit,
        p_window_seconds: policy.windowSeconds,
      });
    } catch {
      return { ok: false, reason: "rate_limit_unavailable" };
    }
    if (result?.error) return { ok: false, reason: "rate_limit_unavailable" };
    if (result?.data !== true) {
      return { ok: false, reason: "rate_limited", retryAfterSeconds: policy.windowSeconds };
    }
  }
  return { ok: true };
}
