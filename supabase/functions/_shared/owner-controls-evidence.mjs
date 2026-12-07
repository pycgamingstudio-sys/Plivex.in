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

export const OWNER_BROWSER_SCAN_PATHS = OWNER_PUBLIC_SCAN_PATHS;
export const OWNER_BROWSER_SCAN_VIEWPORTS = Object.freeze(["desktop", "mobile"]);

export function validateOwnerBrowserScanReport(report, now = Date.now()) {
  if (!report || typeof report !== "object" || Array.isArray(report)
    || report.scope !== "public browser rendering and asset checks"
    || report.browser !== "chromium" || !Array.isArray(report.results)) {
    return { valid: false, reason: "invalid_browser_report" };
  }
  const checkedAt = Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now + 5 * 60 * 1000
    || checkedAt < now - 7 * 24 * 60 * 60 * 1000) {
    return { valid: false, reason: "invalid_timestamp" };
  }
  if (report.results.length !== OWNER_BROWSER_SCAN_PATHS.length * OWNER_BROWSER_SCAN_VIEWPORTS.length) {
    return { valid: false, reason: "incomplete_browser_matrix" };
  }
  const seen = new Set();
  const results = [];
  for (const item of report.results) {
    const key = item && typeof item === "object" ? `${item.path}:${item.viewport}` : "";
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !OWNER_BROWSER_SCAN_PATHS.includes(item.path)
      || !OWNER_BROWSER_SCAN_VIEWPORTS.includes(item.viewport)
      || seen.has(key) || !["passed", "failed"].includes(item.status)
      || !Number.isInteger(item.httpStatus) || item.httpStatus < 100 || item.httpStatus > 599
      || !Number.isInteger(item.durationMs) || item.durationMs < 0 || item.durationMs > 60000
      || typeof item.titlePresent !== "boolean" || typeof item.bodyVisible !== "boolean"
      || !Number.isInteger(item.pageErrors) || item.pageErrors < 0 || item.pageErrors > 1000
      || !Number.isInteger(item.failedAssets) || item.failedAssets < 0 || item.failedAssets > 1000
      || typeof item.horizontalOverflow !== "boolean"
      || (item.reason !== null && item.reason !== undefined && item.reason !== "navigation_or_render_timeout")) {
      return { valid: false, reason: "invalid_browser_check" };
    }
    const passed = item.httpStatus >= 200 && item.httpStatus < 400
      && item.titlePresent && item.bodyVisible && item.pageErrors === 0
      && item.failedAssets === 0 && !item.horizontalOverflow && !item.reason;
    if ((item.status === "passed") !== passed) return { valid: false, reason: "inconsistent_browser_status" };
    seen.add(key);
    results.push({
      path: item.path, viewport: item.viewport, status: item.status,
      httpStatus: item.httpStatus, durationMs: item.durationMs,
      titlePresent: item.titlePresent, bodyVisible: item.bodyVisible,
      pageErrors: item.pageErrors, failedAssets: item.failedAssets,
      horizontalOverflow: item.horizontalOverflow, reason: item.reason ?? null
    });
  }
  if (seen.size !== OWNER_BROWSER_SCAN_PATHS.length * OWNER_BROWSER_SCAN_VIEWPORTS.length) {
    return { valid: false, reason: "incomplete_browser_matrix" };
  }
  return {
    valid: true,
    report: {
      checkedAt: new Date(checkedAt).toISOString(),
      scope: "public browser rendering and asset checks",
      browser: "chromium",
      results
    }
  };
}
