import test from "node:test";
import assert from "node:assert/strict";
import { buildNovaMetricPersistenceRow, persistNovaRequestMetric } from "./assistant-metric-persistence.mjs";

test("persists only the privacy-minimized allow-listed metric fields", () => {
  const row = buildNovaMetricPersistenceRow({
    request_id: "abc-123", request_class: "business", provider: "gemini", model: "gemini-3.8-flash",
    status: 200, duration_ms: 1234, ttft_ms: 456, timestamp: "2026-11-29T05:00:00.000Z",
    prompt: "private prompt", response: "private answer", workspace_id: "secret", customer_email: "private@example.com",
  });
  assert.deepEqual(Object.keys(row).sort(), ["created_at","duration_ms","model","provider","request_class","request_id","status","ttft_ms"].sort());
  assert.equal("prompt" in row, false);
  assert.equal("workspace_id" in row, false);
  assert.equal("customer_email" in row, false);
  assert.equal(row.duration_ms, 1234);
});

test("bounds malformed labels, statuses and timing values", () => {
  const row = buildNovaMetricPersistenceRow({
    request_id: "invalid id with spaces", request_class: "secret", provider: "bad provider", model: "x".repeat(100),
    status: 9999, duration_ms: -4, ttft_ms: 9000000, timestamp: "not-a-date",
  });
  assert.equal(row.request_id, "unknown");
  assert.equal(row.request_class, "unknown");
  assert.equal(row.provider, "unknown");
  assert.equal(row.model, "unknown");
  assert.equal(row.status, 500);
  assert.equal(row.duration_ms, 0);
  assert.equal(row.ttft_ms, 600000);
  assert.ok(Number.isFinite(Date.parse(row.created_at)));
});

test("writes metrics through an idempotent request ID upsert", async () => {
  let received;
  const client = { from(table) { assert.equal(table, "nova_request_metrics"); return { upsert(row, options) { received = { row, options }; return Promise.resolve({ data: null, error: null }); } }; } };
  await persistNovaRequestMetric(client, { request_id: "req-1", status: 200, duration_ms: 5 });
  assert.equal(received.options.onConflict, "request_id");
  assert.equal(received.options.ignoreDuplicates, true);
});
