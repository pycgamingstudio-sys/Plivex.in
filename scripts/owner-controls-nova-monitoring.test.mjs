import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261207120000_owner_controls_nova_monitoring.sql", import.meta.url), "utf8");
const handler = await readFile(new URL("../supabase/functions/owner-controls/index.ts", import.meta.url), "utf8");
const controls = await readFile(new URL("../src/pages/Controls.jsx", import.meta.url), "utf8");

test("Nova monitoring uses aggregate telemetry and excludes private prompts, messages and scheduler secrets", () => {
  assert.match(migration, /public\.nova_request_metrics/);
  assert.match(migration, /public\.nova_slo_alert_events/);
  assert.match(migration, /public\.nova_scheduled_tasks/);
  assert.match(migration, /public\.nova_task_runs/);
  assert.doesNotMatch(migration, /nova_scheduler_config\.secret|nova_scheduled_tasks\.prompt|nova_messages\.content|nova_memories\.content/);
  assert.match(migration, /providerBreakdown7d/);
  assert.match(migration, /sloBreakdown7d/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.owner_controls_nova_monitoring_overview\(\) TO service_role/);
});

test("Nova monitoring action is behind verified owner authorization and reads only the private RPC", () => {
  const ownerCheck = handler.indexOf("const access = evaluateOwnerControlsAccess");
  const dispatch = handler.indexOf('body.action === "nova_monitoring_overview"');
  const rpc = handler.indexOf('admin.rpc("owner_controls_nova_monitoring_overview")');
  assert.ok(ownerCheck >= 0 && dispatch > ownerCheck && rpc > dispatch);
});

test("Nova dashboard labels telemetry scope and exposes request, SLO and scheduler metrics", () => {
  for (const phrase of ["Nova AI Monitoring", "Requests · 24 hours", "SLO alerts · 24 hours", "Scheduled tasks", "Prompts and message content are excluded"]) {
    assert.ok(controls.includes(phrase), `missing UI phrase: ${phrase}`);
  }
});
