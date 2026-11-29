import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261129000100_main_workspace_nova_followup_idempotency.sql", import.meta.url), "utf8");
const confirm = readFileSync(new URL("../../../supabase/functions/assistant-confirm/index.ts", import.meta.url), "utf8");

test("Nova CRM follow-up idempotency is unique per workspace and non-destructive", () => {
  assert.ok(migration.includes("add column if not exists assistant_idempotency_key uuid"));
  assert.ok(migration.includes("add column if not exists assistant_request_hash text"));
  assert.ok(migration.includes("create unique index if not exists lead_activities_assistant_idempotency_uidx"));
  assert.ok(migration.includes("where assistant_idempotency_key is not null"));
});

test("RPC rejects mismatched idempotency payloads and safely reconciles concurrent retries", () => {
  assert.ok(migration.includes("v_existing_hash is distinct from p_request_hash"));
  assert.ok(migration.includes("on conflict (workspace_id, assistant_idempotency_key)"));
  assert.ok(migration.includes("do nothing"));
  assert.ok(migration.includes("'duplicate', true"));
  assert.ok(migration.includes("'idempotency_conflict'"));
});

test("RPC enforces workspace role, future due date and bounded activity body", () => {
  assert.ok(migration.includes("has_ws_role(p_workspace_id, array['admin'::app_role, 'manager'::app_role])"));
  assert.ok(migration.includes("p_due_at <= now()"));
  assert.ok(migration.includes("length(p_body) > 5000"));
  assert.ok(migration.includes("revoke all on function public.main_workspace_schedule_lead_follow_up_idempotent"));
});

test("Nova confirmation sends the request hash and verifies the exact idempotent activity", () => {
  assert.ok(confirm.includes('rpc("main_workspace_schedule_lead_follow_up_idempotent"'));
  assert.ok(confirm.includes("p_idempotency_key: idempotencyKey"));
  assert.ok(confirm.includes("p_request_hash: requestHash"));
  assert.ok(confirm.includes("assistant_idempotency_key"));
  assert.ok(confirm.includes('verifiedActivity?.activity_type === "follow_up"'));
});
