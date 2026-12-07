function validDuration(value) {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value <= 60000;
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

/**
 * @param {{
 *   apiChecks?: Array<{durationMs?: number}>,
 *   browserChecks?: Array<{durationMs?: number}>,
 *   publicChecks?: Array<{durationMs?: number}>,
 *   apiCheckedAt?: string | null,
 *   browserCheckedAt?: string | null,
 *   publicCheckedAt?: string | null,
 *   checkedAt?: string,
 *   staleAfterMs?: number
 * }} [input]
 */
export function summarizePerformanceEvidence({
  apiChecks = [],
  browserChecks = [],
  publicChecks = [],
  apiCheckedAt = null,
  browserCheckedAt = null,
  publicCheckedAt = null,
  checkedAt = new Date().toISOString(),
  staleAfterMs = 60 * 60 * 1000
} = {}) {
  const groups = [
    { name: "API auth-boundary probes", checks: apiChecks },
    { name: "public browser routes", checks: browserChecks },
    { name: "public HTTP routes", checks: publicChecks }
  ];
  const counts = Object.fromEntries(groups.map(({ name, checks }) => [
    name,
    Array.isArray(checks) ? checks.filter((item) => validDuration(item?.durationMs)).length : 0
  ]));
  const samples = groups.flatMap(({ checks }) => Array.isArray(checks)
    ? checks.map((item) => item?.durationMs).filter(validDuration)
    : []);
  if (!samples.length) {
    return {
      status: "Untested",
      sampleCount: 0,
      counts,
      summary: "No persisted API or public-route timing samples are available."
    };
  }

  const now = Date.parse(checkedAt);
  const timestamps = [apiCheckedAt, browserCheckedAt, publicCheckedAt]
    .map((value) => Date.parse(value || ""))
    .filter(Number.isFinite);
  const freshCount = timestamps.filter((value) => Number.isFinite(now) && now - value <= staleAfterMs && value <= now + 5 * 60 * 1000).length;
  const status = freshCount === 0 ? "Stale" : "Degraded";
  const p50 = percentile(samples, 0.5);
  const p95 = percentile(samples, 0.95);
  const summary = `Observed ${samples.length} timing samples (p50 ${p50} ms, p95 ${p95} ms): ${counts["API auth-boundary probes"]} API auth probes, ${counts["public browser routes"]} browser routes and ${counts["public HTTP routes"]} HTTP routes. Partial public-route/auth-boundary timing only; no authenticated business or database performance telemetry is included.`;
  return { status, sampleCount: samples.length, p50Ms: p50, p95Ms: p95, counts, summary };
}

/**
 * @param {{moduleStatuses?: Record<string, string>, openIncidents?: number}} [input]
 */
export function summarizeExecutiveOverview({ moduleStatuses = {}, openIncidents = 0 } = {}) {
  const values = Object.entries(moduleStatuses)
    .filter(([name]) => name !== "Executive Overview")
    .map(([, value]) => value);
  const total = values.length;
  const count = (status) => values.filter((value) => value === status).length;
  const verified = count("Verified healthy");
  const failed = count("Failed");
  const untested = count("Untested");
  const stale = count("Stale");
  const unavailable = count("Unavailable");
  const notConfigured = count("Not configured");
  const degraded = count("Degraded");
  const status = failed > 0 ? "Failed"
    : total > 0 && verified === total && openIncidents === 0 ? "Verified healthy"
      : total === 0 ? "Untested" : "Degraded";
  const summary = `Verified ${verified} of ${total} other departments; ${failed} failed, ${degraded} degraded, ${untested} untested, ${stale} stale, ${unavailable} unavailable and ${notConfigured} not configured; ${Math.max(0, Number(openIncidents) || 0)} open incidents. This is an evidence coverage summary, not a revenue or financial forecast.`;
  return { status, summary, counts: { total, verified, failed, degraded, untested, stale, unavailable, notConfigured }, openIncidents: Math.max(0, Number(openIncidents) || 0) };
}
