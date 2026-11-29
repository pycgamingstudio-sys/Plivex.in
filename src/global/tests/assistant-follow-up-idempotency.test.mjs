import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261129000100_main_workspace_nova_followup_idempotency.sql", import.meta.url), "utf8");
const confirm = readFileSync(new URL("../../../supabase/functions/assistant-confirm/index.ts", import.meta.url), "utf8");

test("Nova CRM follow-up idempotency is unique per workspace and non-destructive", () => {
  assert.match(migration, /add column if not exists assistant_idempotency_key uuid/);
  assert.match(migration, /add column if not exists assistant_request_hash text/);
  assert.match(migration, /create unique index if not exists lead_activities_assistant_idempotency_uidx/);
  assert.match(migration, /where assistant_idempotency_key is not null/);
});

test("RPC rejects mismatched idempotency payloads and safely reconciles concurrent retries", () => {
  assert.match(migration, /v_existing_hash is distinct from p_request_hash/);
  assert.match(migration, /on conflict \\(workspace_id, assistant_idempotency_key\\)/);
  assert.match(migration, /do nothing/);
  assert.match(migration, /duplicate', true/);
  assert.match(migration, /idempotency_conflict/);
});

test("RPC enforces workspace role, future due date and bounded activity body", () => {
  assert.match(migration, /has_ws_role\\(p_workspace_id, array\\['admin'::app_role, 'manager'::app_role\\]\\)/);
  assert.match(migration, /p_due_at <= now\\(\\)/);
  assert.match(migration, /length\\(p_body\\) > 5000/);
  assert.match(migration, /revoke all on function public\\.main_workspace_schedule_lead_follow_up_idempotent/);
});

test("Nova confirmation sends the request hash and verifies the exact idempotent activity", () => {
  assert.match(confirm, /rpc\\("main_workspace_schedule_lead_follow_up_idempotent"/);
  assert.match(confirm, /p_idempotency_key: idempotencyKey/);
  assert.match(confirm, /p_request_hash: requestHash/);
  assert.match(confirm, /assistant_idempotency_key/);
  assert.match(confirm, /verifiedActivity\\?\\.activity_type === "follow_up"/);
});
