import test from "node:test";
import assert from "node:assert/strict";
import { applyCashflowScenario } from "./forecast-scenarios.js";

const rows = [
  { month: "2026-12-01", currency: "INR", expected_receivables: 1000, expected_payables: 200, projected_expenses: 300, projected_net: 500 },
  { month: "2026-12-01", currency: "USD", expected_receivables: 100, expected_payables: 20, projected_expenses: null, projected_net: null },
];

test("scenario applies independent receivable, payable and expense assumptions", () => {
  const [row] = applyCashflowScenario(rows.slice(0, 1), {
    receivables_adjustment_pct: -10,
    payables_adjustment_pct: 25,
    expenses_adjustment_pct: 20,
  });
  assert.equal(row.scenario_expected_receivables, 900);
  assert.equal(row.scenario_expected_payables, 250);
  assert.equal(row.scenario_projected_expenses, 360);
  assert.equal(row.scenario_projected_net, 290);
});

test("targets compare only matching month and currency without FX mixing", () => {
  const result = applyCashflowScenario(rows, null, [
    { month: "2026-12-01", currency_code: "INR", target_net: 450 },
    { month: "2026-12-01", currency_code: "EUR", target_net: 80 },
  ]);
  assert.equal(result[0].target_variance, 50);
  assert.equal(result[1].target_net, null);
  assert.equal(result[1].scenario_projected_net, null);
  assert.equal(result[1].target_variance, null);
});

test("missing scenario uses baseline and null expense history stays unknown", () => {
  const result = applyCashflowScenario(rows);
  assert.equal(result[0].scenario_projected_net, 500);
  assert.equal(result[1].scenario_projected_net, null);
});

test("invalid percentages are neutralized and extreme values are clamped", () => {
  const [row] = applyCashflowScenario(rows.slice(0, 1), {
    receivables_adjustment_pct: "not-a-number",
    payables_adjustment_pct: 500,
    expenses_adjustment_pct: -200,
  });
  assert.equal(row.scenario_expected_receivables, 1000);
  assert.equal(row.scenario_expected_payables, 800);
  assert.equal(row.scenario_projected_expenses, 0);
  assert.equal(row.scenario_projected_net, 200);
});
