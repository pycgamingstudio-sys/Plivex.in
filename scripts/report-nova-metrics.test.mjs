import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaMetricsReport } from "./report-nova-metrics.mjs";

const metric = (overrides = {}) => ({
  event: "nova_request_metric",
  request_id: "req-1",
  request_class: "simple",
  provider: "gemini",
  model: "gemini-3.8-flash",
  duration_ms: 100,
  ttft_ms: 20,
  status: 200,
  timestamp: "2026-11-29T10:00:00.000Z",
  ...overrides,
});

test("metrics report groups valid duration and TTFT samples by request class", () => {
  const report = buildNovaMetricsReport([
    metric(),
    metric({ request_id: "req-2", duration_ms: 300, ttft_ms: 40, timestamp: "2026-11-29T10:02:00.000Z" }),
    metric({ request_id: "req-3", request_class: "business", duration_ms: 900, ttft_ms: null, provider: "openrouter" }),
  ]);

  assert.equal(report.total_requests, 3);
  assert.equal(report.sample_window.start, "2026-11-29T10:00:00.000Z");
  assert.equal(report.sample_window.end, "2026-11-29T10:02:00.000Z");
  assert.deepEqual(report.by_request_class.simple.duration, {
    sample_count: 2, p50_ms: 100, p95_ms: 300, max_ms: 300,
  });
  assert.deepEqual(report.by_request_class.simple.ttft, {
    sample_count: 2, p50_ms: 20, p95_ms: 40, max_ms: 40,
  });
  assert.equal(report.by_request_class.business.ttft.sample_count, 0);
  assert.deepEqual(report.by_request_class.business.providers, { openrouter: 1 });
});

test("metrics report reads nested structured log messages and ignores unrelated lines", () => {
  const report = buildNovaMetricsReport([
    { event_message: JSON.stringify(metric({ request_class: "multi_step" })) },
    { message: "not-json" },
    { metadata: metric({ request_class: "business" }) },
    null,
    "not-a-record",
  ]);

  assert.equal(report.total_requests, 2);
  assert.equal(report.by_request_class.multi_step.duration.p50_ms, 100);
  assert.equal(report.by_request_class.business.duration.p50_ms, 100);
});

test("metrics report excludes invalid latency values and normalizes invalid status codes", () => {
  const report = buildNovaMetricsReport([
    metric({ duration_ms: -1, ttft_ms: -5, status: null, timestamp: "invalid" }),
    metric({ duration_ms: "bad", ttft_ms: "bad", status: 99, timestamp: "invalid" }),
  ]);

  assert.equal(report.total_requests, 2);
  assert.deepEqual(report.by_request_class.simple.duration, {
    sample_count: 0, p50_ms: null, p95_ms: null, max_ms: null,
  });
  assert.deepEqual(report.by_request_class.simple.ttft, {
    sample_count: 0, p50_ms: null, p95_ms: null, max_ms: null,
  });
  assert.deepEqual(report.by_request_class.simple.statuses, { "500": 2 });
  assert.deepEqual(report.sample_window, { start: null, end: null });
});

test("metrics report handles an empty or non-array input without inventing samples", () => {
  const empty = buildNovaMetricsReport([]);
  const invalid = buildNovaMetricsReport(null);

  for (const report of [empty, invalid]) {
    assert.equal(report.total_requests, 0);
    assert.deepEqual(report.by_request_class, {});
    assert.deepEqual(report.sample_window, { start: null, end: null });
  }
});


test("metrics report warns when a sufficiently large request class exceeds diagnostic thresholds", () => {
  const records = Array.from({ length: 20 }, (_, index) => metric({
    request_id: `req-${index}`,
    duration_ms: 12000,
    ttft_ms: 4000,
    status: index < 2 ? 503 : 200,
  }));
  const report = buildNovaMetricsReport(records);

  assert.equal(report.evaluation, "warning");
  assert.equal(report.by_request_class.simple.error_rate_percent, 10);
  assert.deepEqual(report.by_request_class.simple.alerts.map((alert) => alert.code), [
    "duration_p95_high",
    "ttft_p95_high",
    "http_5xx_rate_high",
  ]);
  assert.equal(report.alerts.length, 3);
});

test("metrics report does not raise latency or error alerts below minimum sample size", () => {
  const report = buildNovaMetricsReport([
    metric({ duration_ms: 90000, ttft_ms: 30000, status: 503 }),
  ]);

  assert.equal(report.evaluation, "insufficient_data");
  assert.deepEqual(report.by_request_class.simple.alerts, [{
    code: "insufficient_sample",
    severity: "info",
    observed: 1,
    threshold: 20,
  }]);
});

test("metrics report supports explicit diagnostic thresholds and handles no data", () => {
  const report = buildNovaMetricsReport(
    Array.from({ length: 2 }, (_, index) => metric({ request_id: `r-${index}`, duration_ms: 500, ttft_ms: 50 })),
    { minimumRequests: 2, durationP95Ms: 1000, ttftP95Ms: 100, errorRatePercent: 0 },
  );
  assert.equal(report.evaluation, "healthy");
  assert.equal(report.thresholds.minimumRequests, 2);
  assert.equal(buildNovaMetricsReport([]).evaluation, "no_data");
});
