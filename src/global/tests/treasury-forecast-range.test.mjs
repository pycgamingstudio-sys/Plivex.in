import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261218310000_main_workspace_treasury_forecast_range.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../../components/workspace/WorkspaceAnalyticsPanel.jsx", import.meta.url), "utf8");

test("treasury forecast validates monthly ranges and supports preview plus auditable run", () => {
  assert.match(migration, /main_workspace_run_treasury_forecast/);
  assert.match(migration, /p_mode not in \('preview','run'\)/);
  assert.match(migration, /workspace_treasury_forecast_runs/);
  assert.match(migration, /finance\.treasury_forecast_run/);
  assert.match(migration, /current_bank_position/);
  assert.match(migration, /projected_closing_position/);
});

test("treasury UI shows period range, positions, source events and preview/run actions", () => {
  assert.match(page, /From month/);
  assert.match(page, /To month/);
  assert.match(page, /Current source positions/);
  assert.match(page, /Foreign-currency positions/);
  assert.match(page, /Source events/);
  assert.match(page, /runTreasuryForecast\("preview"\)/);
  assert.match(page, /runTreasuryForecast\("run"\)/);
});
