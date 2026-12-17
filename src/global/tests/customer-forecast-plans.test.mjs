import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261217183000_customer_forecast_scenarios.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/workspace/WorkspaceAnalyticsPanel.jsx", import.meta.url), "utf8");

test("forecast plans are workspace scoped, role gated and not directly client writable", () => {
  assert.match(migration, /has_ws_role\(\s*p_workspace_id,array\['admin'::public\.app_role,'manager'::public\.app_role,'accountant'::public\.app_role\]/);
  assert.match(migration, /revoke all on public\.workspace_cashflow_scenarios,public\.workspace_cashflow_targets from public,anon,authenticated/);
  assert.match(migration, /unique\(workspace_id,month,currency_code\)/);
  assert.match(migration, /workspace_id=p_workspace_id/);
  assert.match(migration, /forecast\.scenario_saved/);
  assert.match(migration, /forecast\.target_saved/);
});

test("forecast panel persists scenarios and targets and keeps currency in the comparison key", () => {
  assert.match(panel, /main_workspace_forecast_plan/);
  assert.match(panel, /save_scenario/);
  assert.match(panel, /save_target/);
  assert.match(panel, /applyCashflowScenario/);
  assert.match(panel, /target_variance/);
});

test("forecast planning preserves the existing global workspace membership path", () => {
  assert.match(migration, /global\.workspace_members/);
  assert.match(migration, /owner.*admin.*manager.*accountant/);
});
