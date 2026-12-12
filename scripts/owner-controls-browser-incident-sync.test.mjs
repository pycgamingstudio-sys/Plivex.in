import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261207130000_owner_controls_browser_incident_sync.sql", import.meta.url), "utf8");
const browserMigration = await readFile(new URL("../supabase/migrations/20261207100000_owner_controls_browser_evidence.sql", import.meta.url), "utf8");

test("browser rendering failures become deduplicated incidents and recoveries resolve them", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION owner_controls\.sync_browser_check_incident/);
  assert.match(migration, /ON CONFLICT \(check_key\) WHERE status IN \('open','acknowledged'\)/);
  assert.match(migration, /status='resolved'/);
  assert.match(migration, /CREATE TRIGGER owner_controls_browser_check_incident_sync/);
  assert.match(migration, /owner_controls\.sync_incident_notification/);
  assert.match(browserMigration, /CREATE TABLE IF NOT EXISTS owner_controls\.browser_scan_checks/);
});

test("repeated incidents reopen notification urgency without exposing page contents", () => {
  assert.match(migration, /EXCLUDED\.occurrences > owner_controls\.notifications\.occurrences/);
  assert.match(migration, /jsonb_build_object\([\s\S]*'httpStatus'[\s\S]*'pageErrors'/);
  assert.doesNotMatch(migration, /document\.body\.innerText|innerHTML|localStorage|sessionStorage/);
});
