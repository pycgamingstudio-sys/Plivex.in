import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNovaChartData, formatNovaChartLabel, formatNovaChartValue } from "./chart-utils.mjs";

test("normalizes chart labels and values to a bounded, aligned series", () => {
  const result = normalizeNovaChartData(["2026-01", "2026-02"], [100, 250]);
  assert.deepEqual(result, { labels: ["2026-01", "2026-02"], values: [100, 250], max: 250 });
});

test("bounds chart size and replaces invalid or negative values without inventing data", () => {
  const result = normalizeNovaChartData(["a", "b"], [10, Number.NaN, -5, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110]);
  assert.equal(result.values.length, 12);
  assert.deepEqual(result.values.slice(0, 3), [10, 0, 0]);
  assert.equal(result.max, 100);
  assert.equal(result.labels[1], "Period 2");
});

test("formats month labels and compact values for chart axes", () => {
  assert.match(formatNovaChartLabel("2026-12"), /Dec/);
  assert.equal(formatNovaChartLabel("A very long business period"), "A very long b…");
  assert.equal(formatNovaChartValue(125000), "125K");
});
