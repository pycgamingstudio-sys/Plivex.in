import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129120000_stage2_crm_followup_reminders.sql", import.meta.url), "utf8");
const edge = await readFile(new URL("../../../supabase/functions/sweep-crm-followups/index.ts", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceCRMPanel.jsx", import.meta.url), "utf8");

test("CRM reminders are versioned, workspace-scoped, opt-out aware and idempotently queued", () => {
  assert.match(migration, /unique\(activity_id,schedule_version\)/);
  assert.match(migration, /reminder_opt_out/);
  assert.match(migration, /reminder_schedule_version/);
  assert.match(migration, /status='cancelled'/);
  assert.match(migration, /has_ws_role/);
  assert.match(migration, /crm\.follow_up_reminder_preference_updated/);
});

test("CRM reminder scheduler authenticates cron requests and claims each event once", () => {
  assert.match(edge, /x-cron-secret/);
  assert.match(edge, /status","scheduled"/);
  assert.match(edge, /attempt_count:1/);
  assert.match(edge, /reminder_schedule_version/);
  assert.match(edge, /activity\.reminder_opt_out/);
  assert.match(edge, /status:"sent"/);
  assert.match(edge, /status:"failed"/);
});

test("CRM interface lets staff opt out of reminder email per activity", () => {
  assert.match(panel, /main_workspace_set_lead_activity_reminder_opt_out/);
  assert.match(panel, /Do not email me a reminder/);
  assert.match(panel, /Email reminder/);
});
