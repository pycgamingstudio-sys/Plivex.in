const clean = (value, fallback = "unknown") => {
  const text = String(value ?? "").trim();
  return /^[a-z0-9._-]{1,80}$/i.test(text) ? text : fallback;
};

export function createAssistantRequestMetric({ requestId, startedAt, finishedAt, status, requestClass, provider, model, ttftMs }) {
  const end = Number.isFinite(finishedAt) ? finishedAt : Date.now();
  const start = Number.isFinite(startedAt) ? startedAt : end;
  return {
    event: "nova_request_metric",
    request_id: clean(requestId),
    request_class: clean(requestClass),
    provider: clean(provider),
    model: clean(model),
    duration_ms: Math.max(0, Math.round(end - start)),
    ttft_ms: Number.isFinite(ttftMs) ? Math.max(0, Math.round(ttftMs)) : null,
    status: Number.isInteger(status) ? status : 500,
    timestamp: new Date(end).toISOString(),
  };
}

export function summarizeAssistantLatency(samples) {
  const values = (Array.isArray(samples) ? samples : []).map(Number).filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const percentile = (p) => values.length ? values[Math.max(0, Math.ceil(p * values.length) - 1)] : null;
  return { sample_count: values.length, p50_ms: percentile(0.5), p95_ms: percentile(0.95), max_ms: values.length ? values[values.length - 1] : null };
}

export const NOVA_SLO_THRESHOLDS = Object.freeze({ durationMs: 15000, ttftMs: 5000 });

export function createAssistantSloAlert(metric, thresholds = NOVA_SLO_THRESHOLDS) {
  if (!metric || typeof metric !== "object") return null;
  const durationLimit = Number.isFinite(thresholds.durationMs) && thresholds.durationMs > 0
    ? thresholds.durationMs : NOVA_SLO_THRESHOLDS.durationMs;
  const ttftLimit = Number.isFinite(thresholds.ttftMs) && thresholds.ttftMs > 0
    ? thresholds.ttftMs : NOVA_SLO_THRESHOLDS.ttftMs;
  const breaches = [];
  if (Number.isInteger(metric.status) && metric.status >= 500) breaches.push("server_error");
  if (Number.isFinite(metric.duration_ms) && metric.duration_ms > durationLimit) breaches.push("duration_slo");
  if (Number.isFinite(metric.ttft_ms) && metric.ttft_ms > ttftLimit) breaches.push("ttft_slo");
  if (!breaches.length) return null;
  return {
    event: "nova_slo_breach",
    request_id: clean(metric.request_id),
    request_class: clean(metric.request_class),
    provider: clean(metric.provider),
    model: clean(metric.model),
    status: Number.isInteger(metric.status) ? metric.status : 500,
    duration_ms: Number.isFinite(metric.duration_ms) ? Math.max(0, Math.round(metric.duration_ms)) : null,
    ttft_ms: Number.isFinite(metric.ttft_ms) ? Math.max(0, Math.round(metric.ttft_ms)) : null,
    duration_threshold_ms: durationLimit,
    ttft_threshold_ms: ttftLimit,
    breaches,
    timestamp: typeof metric.timestamp === "string" ? metric.timestamp : new Date().toISOString(),
  };
}
