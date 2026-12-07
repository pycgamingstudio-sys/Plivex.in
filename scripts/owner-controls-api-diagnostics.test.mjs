import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261207150000_owner_controls_api_diagnostics.sql", import.meta.url),
  "utf8"
);
const handler = await readFile(
  new URL("../supabase/functions/owner-controls/index.ts", import.meta.url),
  "utf8"
);
const controls = await readFile(
  new URL("../src/pages/Controls.jsx", import.meta.url),
  "utf8"
);

const protectedFunctions = [
  "save-invoice", "global-invoices", "global-quotations",
  "workspace-records", "assistant-chat", "owner-controls"
];

test("API diagnostics probe the six known JWT-protected production functions", () => {
  for (const name of protectedFunctions) assert.ok(handler.includes(`"${name}"`));
  assert.match(handler, /method: "POST"/);
  assert.match(handler, /body: "\{\}"/);
  assert.match(handler, /headers: \{ apikey: anonKey, "content-type": "application\/json" \}/);
  assert.match(handler, /httpStatus === 401 \|\| httpStatus === 403/);
  assert.match(handler, /AbortSignal\.timeout\(8000\)/);
});

test("API probes contain no customer bearer token and execute only after owner AAL2 authorization", () => {
  const ownerCheck = handler.indexOf("const access = evaluateOwnerControlsAccess");
  const actionDispatch = handler.indexOf('body.action === "api_diagnostics"');
  const probe = handler.indexOf("runProtectedApiDiagnostics(supabaseUrl, anonKey)");
  assert.ok(ownerCheck >= 0 && actionDispatch > ownerCheck && probe > actionDispatch);
  assert.match(handler, /if \(!access\.allowed\)/);
  assert.doesNotMatch(handler.slice(handler.indexOf("async function runProtectedApiDiagnostics"), handler.indexOf("Deno.serve")), /Authorization|Bearer/);
});

test("API diagnostic reports persist only the exact protected-function set", () => {
  assert.match(migration, /result_count integer NOT NULL CHECK \(result_count = 6\)/);
  assert.match(migration, /function_name text NOT NULL CHECK/);
  for (const name of protectedFunctions) assert.ok(migration.includes(`'${name}'`));
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.owner_controls_record_api_diagnostics/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.owner_controls_record_api_diagnostics.*TO service_role/);
  assert.match(migration, /owner_controls_api_diagnostics_overview/);
  assert.match(migration, /owner_controls_run_database_diagnostics/);
  assert.match(migration, /owner_controls_database_diagnostics_overview/);
  assert.match(migration, /tenant-table-rls/);
  assert.match(migration, /pg_stat_activity/);
  assert.match(migration, /pg_database_size/);
});

test("dashboard exposes a real run action and reports the scope limitation", () => {
  assert.match(controls, /action: "api_diagnostics"/);
  assert.match(controls, /action: "api_diagnostics_overview"/);
  assert.match(controls, /Run API diagnostics/);
  assert.match(controls, /does not prove that valid customer sessions can complete invoice, payment or other business operations/);
  assert.match(controls, /action: "database_diagnostics"/);
  assert.match(controls, /action: "database_diagnostics_overview"/);
  assert.match(controls, /Run DB diagnostics/);
  assert.match(controls, /RLS being enabled is only a configuration check/);
});
