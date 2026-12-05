export const OWNER_PUBLIC_ROUTES = Object.freeze([
  "/", "/pricing", "/features", "/about", "/login", "/register",
  "/privacy-policy", "/terms-of-service", "/contact-us"
]);

export async function runOwnerPublicAvailabilityScan({
  origin,
  fetchImpl = fetch,
  paths = OWNER_PUBLIC_ROUTES,
  timeoutMs = 10000,
  checkedAt = new Date().toISOString()
} = {}) {
  if (!origin) throw new Error("A scan origin is required.");

  const results = await Promise.all(paths.map(async (path) => {
    const startedAt = performance.now();
    try {
      const response = await fetchImpl(new URL(path, origin), {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs)
      });
      const contentType = response.headers.get("content-type") || "";
      const passed = response.ok && contentType.toLowerCase().includes("text/html");
      return {
        path,
        status: passed ? "passed" : "failed",
        httpStatus: response.status,
        durationMs: Math.round(performance.now() - startedAt)
      };
    } catch {
      return {
        path,
        status: "failed",
        reason: "network_or_timeout",
        durationMs: Math.round(performance.now() - startedAt)
      };
    }
  }));

  return {
    checkedAt,
    scope: "browser-triggered public HTTP availability only",
    results,
    unverified: [
      "browser rendering",
      "buttons and form interactions",
      "authenticated workflows",
      "invoice calculations and lifecycle",
      "payments and subscriptions",
      "database integrity",
      "tenant isolation",
      "Nova AI"
    ]
  };
}
