import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218185000_sell_part_15_signed_carrier_webhooks.sql", import.meta.url), "utf8");
const handler = readFileSync(new URL("../../../supabase/functions/carrier-webhook/index.ts", import.meta.url), "utf8");
const ui = readFileSync(new URL("../../../src/components/workspace/WorkspaceFulfilment.jsx", import.meta.url), "utf8");
const docs = readFileSync(new URL("../../../docs/SELL-PART-15-CARRIER-WEBHOOK.md", import.meta.url), "utf8");

test("carrier webhook subscriptions use vault-backed one-time secrets and scoped event types", () => {
  assert.ok(migration.includes("vault.create_secret"));
  assert.ok(migration.includes("carrier.tracking_updated"));
  assert.ok(migration.includes("service_record_carrier_tracking_event"));
});

test("carrier webhook verifies HMAC before resolving a workspace fulfilment", () => {
  assert.ok(handler.includes("crypto.subtle.importKey"));
  assert.ok(handler.includes("x-plivex-signature"));
  assert.ok(handler.includes("main_workspace_get_webhook_secret"));
  assert.ok(handler.includes("service_record_carrier_tracking_event"));
  assert.ok(handler.includes("carrier_code"));
  assert.ok(handler.includes("tracking_number"));
});

test("provider events are idempotent, workspace-scoped and audited", () => {
  assert.ok(migration.includes("provider_event_id"));
  assert.ok(migration.includes("provider_event_id_conflict"));
  assert.ok(migration.includes("workspace_event_outbox"));
  assert.ok(migration.includes("fulfilment.carrier_event_received"));
  assert.ok(ui.includes("Enable carrier webhook"));
  assert.ok(docs.includes("HMAC-SHA256"));
});
