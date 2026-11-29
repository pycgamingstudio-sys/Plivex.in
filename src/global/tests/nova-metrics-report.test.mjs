import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaMetricsReport } from "../../../scripts/report-nova-metrics.mjs";

test("reports p50 and p95 latency separately by request class", () => {
  const report = buildNovaMetricsReport([
    { event: "nova_request_metric", request_class: "simple", duration_ms: 10, ttft_ms: 2, provider: "gemini", model: "flash", status: 200, timestamp: "2026-11-29T01:00:00.000Z" },
    { event: "nova_request_metric", request_class: "simple", duration_ms: 20, ttft_ms: 4, provider: "gemini", model: "flash", status: 200, timestamp: "2026-11-29T01:01:00.000Z" },
    { event: "nova_request_metric", request_class: "simple", duration_ms: 30, ttft_ms: 6, provider: "openrouter", model: "free", status: 200, timestamp: "2026-11-29T01:02:00.000Z" },
    { event: "nova_request_metric", request_class: "business", duration_ms: 40, ttft_ms: 8, provider: "gemini", model: "flash", status: 200, timestamp: "2026-11-29T01:03:00.000Z" },
    { event: "nova_request_metric", request_class: "business", duration_ms: 50, ttft_ms: null, provider: "groq", model: "oss", status: 503, timestamp: "2026-11-29T01:04:00.000Z" },
  ]);
  assert.equal(report.total_requests, 5);
  assert.equal(report.by_request_class.simple.duration.p50_ms, 20);
  assert.equal(report.by_request_class.simple.duration.p95_ms, 30);
  assert.equal(report.by_request_class.business.duration.p50_ms, 40);
  assert.equal(report.by_request_class.business.ttft.sample_count, 1);
  assert.equal(report.sample_window.start, "2026-11-29T01:00:00.000Z");
  assert.equal(report.sample_window.end, "2026-11-29T01:04:00.000Z");
});

test("ignores unrelated and malformed logs without leaking request payloads", () => {
  const report = buildNovaMetricsReport([
    { event: "other", prompt: "private" },
    { event_message: JSON.stringify({ event: "nova_request_metric", request_class: "simple", duration_ms: 12, ttft_ms: 3, timestamp: "2026-11-29T01:00:00.000Z" }) },
    null,
  ]);
  assert.equal(report.total_requests, 1);
  assert.equal(report.by_request_class.simple.duration.p50_ms, 12);
  assert.equal(JSON.stringify(report).includes("private"), false);
});
