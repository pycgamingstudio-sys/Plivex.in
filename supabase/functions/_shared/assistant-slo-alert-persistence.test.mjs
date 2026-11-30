import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildNovaSloAlertRow, persistNovaSloAlert } from "./assistant-slo-alert-persistence.mjs";

test("SLO persistence keeps only sanitized request routing and timing metadata", () => {
  const row = buildNovaSloAlertRow({
    request_id: "req-123", request_class: "business", provider: "gemini", model: "gemini-3.8-flash",
    status: 503, duration_ms: 18000, ttft_ms: 6200, duration_threshold_ms: 15000,
    ttft_threshold_ms: 5000, breaches: ["server_error", "duration_slo", "ttft_slo"],
    timestamp: "2026-11-30T06:00:00.000Z", prompt: "private prompt", workspace_id: "private-workspace",
  });
  assert.equal(row.request_id, "req-123");
  assert.deepEqual(row.breaches, ["server_error", "duration_slo", "ttft_slo"]);
  assert.equal("prompt" in row, false);
  assert.equal("workspace_id" in row, false);
});

test("SLO persistence rejects unknown breach labels and clamps invalid fields", () => {
  const row = buildNovaSloAlertRow({ request_id: "bad id", breaches: ["unknown"], status: 999 });
  assert.equal(row, null);
  const valid = buildNovaSloAlertRow({ request_id: "safe-id", breaches: ["server_error"], duration_ms: -1, ttft_ms: 900000 });
  assert.equal(valid.request_id, "unknown");
  assert.equal(valid.duration_ms, 0);
  assert.equal(valid.ttft_ms, 600000);
});

test("SLO persistence upserts once by request ID and ignores non-alert metrics", async () => {
  let call;
  const client = { from(table) { return { upsert(row, options) { call = { table, row, options }; return Promise.resolve({ data: null, error: null }); } }; } };
  await persistNovaSloAlert(client, { request_id: "req-1", breaches: ["server_error"] });
  assert.equal(call.table, "nova_slo_alert_events");
  assert.equal(call.options.onConflict, "request_id");
  const empty = await persistNovaSloAlert(client, { request_id: "req-2", breaches: [] });
  assert.equal(empty.data, null);
  assert.equal(call.row.request_id, "req-1");
});

test("both streaming and non-streaming assistant paths persist SLO breach events", () => {
  const entrypoint = readFileSync(new URL("../assistant-chat/index.ts", import.meta.url), "utf8");
  assert.equal((entrypoint.match(/persistNovaMetricInBackground\\(metric, alert\\)/g) || []).length, 2);
  assert.match(entrypoint, /persistNovaSloAlert\(admin, alert\)/);
});
