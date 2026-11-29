import { readFileSync } from "node:fs";
import { summarizeAssistantLatency } from "../supabase/functions/_shared/assistant-observability.mjs";

function parseMetricRecord(value) {
  if (!value || typeof value !== "object") return null;
  if (value.event === "nova_request_metric") return value;
  for (const candidate of [value.event_message, value.message, value.metadata]) {
    if (candidate && typeof candidate === "object" && candidate.event === "nova_request_metric") return candidate;
    if (typeof candidate === "string") {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed?.event === "nova_request_metric") return parsed;
      } catch {
        // Ignore non-JSON log message text.
      }
    }
  }
  return null;
}

function validThreshold(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

/**
 * Build a privacy-safe operational report from exported Nova metric events.
 * Thresholds are diagnostic defaults, not a published SLO.
 */
export function buildNovaMetricsReport(records = [], options = {}) {
  const thresholds = {
    minimumRequests: Math.max(1, Math.floor(validThreshold(options.minimumRequests, 20))),
    durationP95Ms: validThreshold(options.durationP95Ms, 10000),
    ttftP95Ms: validThreshold(options.ttftP95Ms, 3000),
    errorRatePercent: validThreshold(options.errorRatePercent, 5),
  };
  const metrics = (Array.isArray(records) ? records : []).map(parseMetricRecord).filter(Boolean);
  const groups = new Map();
  for (const metric of metrics) {
    const requestClass = String(metric.request_class || "unknown").slice(0, 40);
    const group = groups.get(requestClass) || { requests: 0, duration: [], ttft: [], providers: {}, models: {}, statuses: {} };
    group.requests += 1;
    const duration = Number(metric.duration_ms);
    const ttft = metric.ttft_ms === null || metric.ttft_ms === undefined ? null : Number(metric.ttft_ms);
    if (Number.isFinite(duration) && duration >= 0) group.duration.push(duration);
    if (Number.isFinite(ttft) && ttft >= 0) group.ttft.push(ttft);
    const provider = String(metric.provider || "unknown").slice(0, 80);
    const model = String(metric.model || "unknown").slice(0, 80);
    const numericStatus = metric.status === null || metric.status === undefined || String(metric.status).trim() === "" ? NaN : Number(metric.status);
    const status = String(Number.isInteger(numericStatus) && numericStatus >= 100 && numericStatus <= 599 ? numericStatus : 500);
    group.providers[provider] = (group.providers[provider] || 0) + 1;
    group.models[model] = (group.models[model] || 0) + 1;
    group.statuses[status] = (group.statuses[status] || 0) + 1;
    groups.set(requestClass, group);
  }
  const timestamps = metrics.map((item) => Date.parse(String(item.timestamp || ""))).filter(Number.isFinite).sort((a, b) => a - b);
  const byRequestClass = {};
  const alerts = [];
  for (const [requestClass, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const duration = summarizeAssistantLatency(group.duration);
    const ttft = summarizeAssistantLatency(group.ttft);
    const failures = Object.entries(group.statuses)
      .filter(([status]) => Number(status) >= 500)
      .reduce((sum, [, count]) => sum + count, 0);
    const errorRatePercent = group.requests ? Number((failures / group.requests * 100).toFixed(2)) : 0;
    const classAlerts = [];
    if (group.requests < thresholds.minimumRequests) {
      classAlerts.push({ code: "insufficient_sample", severity: "info", observed: group.requests, threshold: thresholds.minimumRequests });
    } else {
      if (duration.p95_ms !== null && duration.p95_ms > thresholds.durationP95Ms) {
        classAlerts.push({ code: "duration_p95_high", severity: "warning", observed: duration.p95_ms, threshold: thresholds.durationP95Ms });
      }
      if (ttft.p95_ms !== null && ttft.p95_ms > thresholds.ttftP95Ms) {
        classAlerts.push({ code: "ttft_p95_high", severity: "warning", observed: ttft.p95_ms, threshold: thresholds.ttftP95Ms });
      }
      if (errorRatePercent > thresholds.errorRatePercent) {
        classAlerts.push({ code: "http_5xx_rate_high", severity: "warning", observed: errorRatePercent, threshold: thresholds.errorRatePercent });
      }
    }
    alerts.push(...classAlerts.map((alert) => ({ request_class: requestClass, ...alert })));
    byRequestClass[requestClass] = {
      requests: group.requests,
      duration,
      ttft,
      providers: group.providers,
      models: group.models,
      statuses: group.statuses,
      error_rate_percent: errorRatePercent,
      alerts: classAlerts,
    };
  }
  return {
    event: "nova_metrics_report",
    total_requests: metrics.length,
    sample_window: {
      start: timestamps.length ? new Date(timestamps[0]).toISOString() : null,
      end: timestamps.length ? new Date(timestamps[timestamps.length - 1]).toISOString() : null,
    },
    thresholds,
    by_request_class: byRequestClass,
    alerts,
    evaluation: metrics.length === 0 ? "no_data" : alerts.some((alert) => alert.severity === "warning") ? "warning" :
      [...groups.values()].some((group) => group.requests < thresholds.minimumRequests) ? "insufficient_data" : "healthy",
    caveat: "Thresholds are configurable diagnostic defaults, not a published SLO. Percentiles describe only the exported log sample and do not prove production acceptance.",
  };
}

if (process.argv[1]?.endsWith("report-nova-metrics.mjs")) {
  const input = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
  const records = input.split(/\r?\n/).filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  });
  process.stdout.write(JSON.stringify(buildNovaMetricsReport(records), null, 2) + "\n");
}
