export const OWNER_PUBLIC_SCAN_PATHS = Object.freeze([
  "/", "/pricing", "/features", "/about", "/login", "/register",
  "/privacy-policy", "/terms-of-service", "/contact-us"
]);

export function validateOwnerPublicScanReport(report, now = Date.now()) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return { valid: false, reason: "invalid_report" };
  if (report.scope !== "public HTTP availability only" || !Array.isArray(report.results)) return { valid: false, reason: "invalid_scope_or_results" };
  const checkedAt = Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now + 5 * 60 * 1000 || checkedAt < now - 7 * 24 * 60 * 60 * 1000) return { valid: false, reason: "invalid_timestamp" };
  if (report.results.length !== OWNER_PUBLIC_SCAN_PATHS.length) return { valid: false, reason: "incomplete_route_set" };

  const seen = new Set();
  const results = [];
  for (const item of report.results) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !OWNER_PUBLIC_SCAN_PATHS.includes(item.path) || seen.has(item.path)
      || !["passed", "failed"].includes(item.status)
      || !Number.isInteger(item.durationMs) || item.durationMs < 0 || item.durationMs > 60000) {
      return { valid: false, reason: "invalid_check" };
    }
    if (item.httpStatus !== undefined && item.httpStatus !== null
      && (!Number.isInteger(item.httpStatus) || item.httpStatus < 100 || item.httpStatus > 599)) return { valid: false, reason: "invalid_http_status" };
    if (item.reason !== undefined && item.reason !== "network_or_timeout") return { valid: false, reason: "invalid_failure_reason" };
    seen.add(item.path);
    results.push({ path: item.path, status: item.status, httpStatus: item.httpStatus ?? null, durationMs: item.durationMs, reason: item.reason ?? null });
  }
  return { valid: true, report: { checkedAt: new Date(checkedAt).toISOString(), scope: "public HTTP availability only", results } };
}

export function matchesIngestToken(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string" || !provided || !expected) return false;
  let difference = provided.length ^ expected.length;
  const length = Math.max(provided.length, expected.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (provided.charCodeAt(index) || 0) ^ (expected.charCodeAt(index) || 0);
  }
  return difference === 0;
}
