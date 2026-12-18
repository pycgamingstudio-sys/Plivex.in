import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../../supabase/migrations/20261218160000_sell_part_17_einvoice_provider_lifecycle.sql", import.meta.url), "utf8");

test("e-invoice records retain country, network, submission and signed archive metadata", () => {
  for (const column of ["country_code","network_code","provider_submission_id","submitted_at","rejected_at","retry_after","signed_archive_path","content_sha256","submission_attempts"]) {
    assert.ok(migration.includes("add column if not exists " + column), "missing " + column);
  }
  assert.ok(migration.includes("workspace_einvoice_submission_events"));
});

test("provider configurations store secret references, never raw credentials", () => {
  assert.ok(migration.includes("credential_secret_reference"));
  assert.ok(migration.includes("endpoint_url ~ '^https://'"));
  assert.ok(!migration.includes("api_secret text"));
  assert.ok(migration.includes("main_workspace_set_einvoice_provider_config"));
});

test("provider acknowledgements require IRN and acknowledgement metadata", () => {
  assert.ok(migration.includes("p_status='acknowledged'"));
  assert.ok(migration.includes("p_irn"));
  assert.ok(migration.includes("p_acknowledgement_number"));
  assert.ok(migration.includes("p_acknowledgement_date"));
  assert.ok(migration.includes("signed_invoice=coalesce"));
});

test("provider result writer is service-role only and e-invoicing does not recalculate tax", () => {
  assert.ok(migration.includes("service_record_workspace_einvoice_provider_result"));
  assert.ok(migration.includes("to service_role"));
  assert.ok(migration.includes("from public,anon,authenticated"));
  assert.doesNotMatch(migration, /tax_rate\s*=/i);
  assert.doesNotMatch(migration, /alter table public\.(invoices|invoice_items|tax_rules)/i);
});
