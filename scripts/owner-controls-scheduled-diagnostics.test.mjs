import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ingest = await readFile(new URL("../supabase/functions/owner-controls-ingest/index.ts", import.meta.url), "utf8");
const oidc = await readFile(new URL("../supabase/functions/_shared/owner-controls-oidc.mjs", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261207142850_owner_controls_scheduled_diagnostics.sql", import.meta.url), "utf8");
const productionVersionMigration = await readFile(new URL("../supabase/migrations/20261207144749_owner_controls_scheduled_diagnostics.sql", import.meta.url), "utf8");
const forwardMigration = await readFile(new URL("../supabase/migrations/20261207200000_owner_controls_scheduled_diagnostics_forward.sql", import.meta.url), "utf8");
const workflow = await readFile(new URL("../.github/workflows/owner-diagnostics-scan.yml", import.meta.url), "utf8");

test("scheduled diagnostics are accepted only after exact GitHub OIDC workflow verification", () => {
  const identityCheck = ingest.indexOf("if (!await verifyWorkflowIdentity(token))");
  const scopeDispatch = ingest.indexOf('reportScope === "scheduled owner diagnostics"');
  assert.ok(identityCheck >= 0 && scopeDispatch > identityCheck);
  assert.match(oidc, /owner-diagnostics-scan\.yml@refs\/heads\/main/);
  assert.match(oidc, /claims\.ref === OWNER_CONTROLS_OIDC_REF/);
});

test("scheduled runner records API, database and security evidence as a system actor", () => {
  for (const rpc of [
    "owner_controls_record_api_diagnostics",
    "owner_controls_run_database_diagnostics",
    "owner_controls_run_security_diagnostics"
  ]) assert.ok(ingest.includes(rpc));
  assert.equal((migration.match(/CASE WHEN p_actor_user_id IS NULL THEN 'github_actions'/g) || []).length, 3);
  assert.equal((productionVersionMigration.match(/CASE WHEN p_actor_user_id IS NULL THEN 'github_actions'/g) || []).length, 3);
  assert.equal((forwardMigration.match(/CASE WHEN p_actor_user_id IS NULL THEN 'github_actions'/g) || []).length, 3);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.owner_controls_run_database_diagnostics\(uuid\) FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.owner_controls_run_security_diagnostics\(uuid\) FROM PUBLIC, anon, authenticated/);
});

test("GitHub workflow uses short-lived OIDC identity and does not store service credentials", () => {
  assert.match(workflow, /id-token: write/);
  assert.match(workflow, /cron: "41 \* \* \* \*"/);
  assert.match(workflow, /scheduled owner diagnostics/);
  assert.doesNotMatch(workflow, /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|OWNER_AUTH_USER_ID/);
  assert.doesNotMatch(workflow, /process\.exit\(0\)/);
  assert.match(workflow, /result\.accepted !== true/);
  assert.match(workflow, /result\.source !== "github_actions"/);
  assert.match(workflow, /no successful run can be claimed/);
});
