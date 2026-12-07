import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261207160000_owner_controls_security_diagnostics.sql", import.meta.url),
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
const registry = await readFile(
  new URL("../supabase/migrations/20261206190000_owner_controls_module_registry_agti_review.sql", import.meta.url),
  "utf8"
);

test("security diagnostics inspect exposed tables and SECURITY DEFINER functions without mutating them", () => {
  assert.match(migration, /NOT c\.relrowsecurity/);
  assert.match(migration, /has_table_privilege\('anon'/);
  assert.match(migration, /has_table_privilege\('authenticated'/);
  assert.match(migration, /p\.prosecdef/);
  assert.match(migration, /search_path=%/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.owner_controls_run_security_diagnostics\(p_actor_user_id uuid\)/);
  assert.match(migration, /security_diagnostics_recorded/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.owner_controls_run_security_diagnostics/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.owner_controls_run_security_diagnostics.*TO service_role/);
});

test("security diagnostics run only behind the verified owner AAL2 gate", () => {
  const ownerCheck = handler.indexOf("const access = evaluateOwnerControlsAccess");
  const dispatch = handler.indexOf('body.action === "security_diagnostics"');
  const rpc = handler.indexOf('owner_controls_run_security_diagnostics", { p_actor_user_id: user.id }');
  assert.ok(ownerCheck >= 0 && dispatch > ownerCheck && rpc > dispatch);
  assert.match(handler, /body\.action === "security_diagnostics_overview"/);
  assert.match(handler, /moduleStatuses\["Security Operations Center"\] = securityDiagnosticsOverview\.status/);
});

test("Security Operations UI reports evidence and explicitly avoids automatic changes", () => {
  assert.match(controls, /Run security audit/);
  assert.match(controls, /action: "security_diagnostics"/);
  assert.match(controls, /action: "security_diagnostics_overview"/);
  assert.match(controls, /no automatic security changes are made/i);
  assert.match(registry, /'security-operations-center','Security Operations Center'/);
  assert.match(migration, /module_key='security-operations-center'/);
});
