const clean = (value, fallback = "unknown") => {
  const text = String(value ?? "").trim();
  return /^[a-z0-9._-]{1,80}$/i.test(text) ? text : fallback;
};

export function buildNovaMetricPersistenceRow(metric = {}) {
  const timestamp = typeof metric.timestamp === "string" && Number.isFinite(Date.parse(metric.timestamp))
    ? new Date(metric.timestamp).toISOString()
    : new Date().toISOString();
  const status = Number.isInteger(metric.status) && metric.status >= 100 && metric.status <= 599 ? metric.status : 500;
  const duration = Number.isInteger(metric.duration_ms) ? Math.max(0, Math.min(600000, metric.duration_ms)) : 0;
  const ttft = Number.isInteger(metric.ttft_ms) ? Math.max(0, Math.min(600000, metric.ttft_ms)) : null;
  const requestClass = clean(metric.request_class);
  return {
    request_id: clean(metric.request_id),
    request_class: ["simple","business","multi_step","unknown"].includes(requestClass) ? requestClass : "unknown",
    provider: clean(metric.provider),
    model: clean(metric.model),
    status,
    duration_ms: duration,
    ttft_ms: ttft,
    created_at: timestamp,
  };
}

export function persistNovaRequestMetric(client, metric) {
  const row = buildNovaMetricPersistenceRow(metric);
  return client.from("nova_request_metrics").upsert(row, { onConflict: "request_id", ignoreDuplicates: true });
}
