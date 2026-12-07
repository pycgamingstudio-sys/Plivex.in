import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261207110000_owner_controls_incident_notification_audit.sql", import.meta.url), "utf8");
const handler = await readFile(new URL("../supabase/functions/owner-controls/index.ts", import.meta.url), "utf8");
const controls = await readFile(new URL("../src/pages/Controls.jsx", import.meta.url), "utf8");

test("incident, notification and audit RPCs are service-role only and use fixed search paths", () => {
  for (const signature of [
    "owner_controls_update_incident(uuid,text,uuid)",
    "owner_controls_incidents_overview()",
    "owner_controls_notifications_overview()",
    "owner_controls_mark_notification(uuid,text,uuid)",
    "owner_controls_audit_overview()"
  ]) {
    assert.match(migration, new RegExp("REVOKE ALL ON FUNCTION public\\." + signature.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&") + " FROM PUBLIC,anon,authenticated"));
    assert.match(migration, new RegExp("GRANT EXECUTE ON FUNCTION public\\." + signature.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&") + " TO service_role"));
  }
  assert.match(migration, /SET search_path = pg_catalog,owner_controls/);
  assert.match(migration, /owner_controls_incident_notification_sync/);
});

test("mutating incident and notification actions use the authenticated owner ID after access verification", () => {
  const ownerCheck = handler.indexOf("const access = evaluateOwnerControlsAccess");
  for (const action of ["update_incident", "mark_notification"]) {
    const dispatch = handler.indexOf(`body.action === "${action}"`);
    assert.ok(ownerCheck >= 0 && dispatch > ownerCheck);
  }
  assert.match(handler, /p_actor_user_id: user\.id/);
  assert.match(handler, /owner_controls_update_incident/);
  assert.match(handler, /owner_controls_mark_notification/);
});

test("dashboard exposes incident actions, in-app notification state and audit history", () => {
  for (const phrase of [
    "Incident Management", "Acknowledge", "Resolve incident",
    "Owner Notification Center", "Mark read", "Audit Logs",
    "actorUserId", "External email/SMS delivery is not configured"
  ]) assert.ok(controls.includes(phrase), `missing UI phrase: ${phrase}`);
});
