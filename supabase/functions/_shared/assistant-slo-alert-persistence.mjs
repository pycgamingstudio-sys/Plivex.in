const clean = (value, fallback = "unknown") => {
  const text = String(value ?? "").trim();
  return /^[a-z0-9._-]{1,80}$/i.test(text) ? text : fallback;
};

export function buildNovaSloAlertRow(alert = {}) {
  const timestamp = typeof alert.timestamp === "string" && Number.isFinite(Date.parse(alert.timestamp))
    ? new Date(alert.timestamp).toISOString()
    : new Date().toISOString();
  const breaches = [...new Set(Array.isArray(alert.breaches) ? alert.breaches : [])]
    .filter((item) => ["server_error", "duration_slo", "ttft_slo"].includes(item));
  if (!breaches.length) return null;
  const integer = (value, fallback = null) => Number.isInteger(value) ? Math.max(0, Math.min(600000, value)) : fallback;
  return {
    request_id: clean(alert.request_id),
    request_class: ["simple", "business", "multi_step", "unknown"].includes(clean(alert.request_class)) ? clean(alert.request_class) : "unknown",
    provider: clean(alert.provider),
    model: clean(alert.model),
    status: Number.isInteger(alert.status) && alert.status >= 100 && alert.status <= 599 ? alert.status : 500,
    duration_ms: integer(alert.duration_ms),
    ttft_ms: integer(alert.ttft_ms),
    duration_threshold_ms: integer(alert.duration_threshold_ms, 15000) || 15000,
    ttft_threshold_ms: integer(alert.ttft_threshold_ms, 5000) || 5000,
    breaches,
    created_at: timestamp,
  };
}

export function persistNovaSloAlert(client, alert) {
  const row = buildNovaSloAlertRow(alert);
  if (!row) return Promise.resolve({ data: null, error: null });
  return client.from("nova_slo_alert_events").upsert(row, { onConflict: "request_id", ignoreDuplicates: true });
}
