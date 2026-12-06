import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261206190000_owner_controls_module_registry_agti_review.sql", import.meta.url),
  "utf8"
);
const handler = await readFile(
  new URL("../supabase/functions/owner-controls/index.ts", import.meta.url),
  "utf8"
);
const controlsPage = await readFile(
  new URL("../src/pages/Controls.jsx", import.meta.url),
  "utf8"
);

const expectedModules = [
  "executive-overview", "live-system-health", "deep-website-scanner",
  "button-workflow-verification", "invoice-financial-verification",
  "ai-root-cause-detective", "ai-repair-engineer", "security-operations-center",
  "database-inspector", "api-diagnostics", "customer-management",
  "revenue-subscription-intelligence", "global-country-operations", "agti",
  "nova-ai-monitoring", "github-deployment-center", "incident-management",
  "performance-intelligence", "audit-logs", "notification-center",
  "system-configuration"
];

test("owner module registry covers all 21 Command Center departments", () => {
  const inserted = [...migration.matchAll(/^\s*\('([a-z0-9-]+)','[^']+','[^']+'/gm)]
    .map((match) => match[1]);
  assert.equal(inserted.length, 21);
  assert.deepEqual(new Set(inserted), new Set(expectedModules));
});

test("module statuses are restricted to evidence-based states", () => {
  for (const state of [
    "Verified healthy", "Degraded", "Failed", "Untested",
    "Stale", "Unavailable", "Not configured"
  ]) assert.ok(migration.includes(state));
  assert.match(migration, /status text NOT NULL DEFAULT 'Untested'/);
});

test("AGTI review queue exposes pending source candidates without publishing tax rules", () => {
  assert.match(migration, /WHERE status='pending_review'/);
  assert.match(migration, /owner_controls_agti_review_queue/);
  assert.match(migration, /owner_controls_review_agti_candidate/);
  assert.match(migration, /'approved_for_analysis','rejected'/);
  assert.match(migration, /does not approve or publish a tax rule/i);
  assert.doesNotMatch(migration, /UPDATE\s+global\.(tax_rules|tax_rule_registry|invoice_tax_snapshots)/i);
});

test("AGTI review RPCs are not callable by browser roles", () => {
  for (const fn of [
    "owner_controls_modules_overview()",
    "owner_controls_agti_review_queue()",
    "owner_controls_review_agti_candidate(uuid,text,text,uuid)"
  ]) {
    assert.ok(migration.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`));
    assert.ok(migration.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role;`));
  }
});

test("owner identity and AAL2 verification happen before any Controls action", () => {
  const ownerCheck = handler.indexOf("const access = evaluateOwnerControlsAccess");
  const actionDispatch = handler.indexOf('body.action === "agti_review_queue"');
  assert.ok(ownerCheck >= 0 && actionDispatch > ownerCheck);
  assert.match(handler, /owner_controls_review_agti_candidate/);
  assert.match(handler, /p_actor_user_id: user\.id/);
  assert.match(handler, /agti_review_candidate/);
});

test("dashboard clearly distinguishes source page changes from tax-law approval", () => {
  assert.match(controlsPage, /not proof that a tax law, rate, jurisdiction or effective date changed/i);
  assert.match(controlsPage, /This does not approve or publish a tax rule/i);
  assert.match(controlsPage, /Acknowledge for legal analysis/);
  assert.match(controlsPage, /Dismiss candidate/);
});
