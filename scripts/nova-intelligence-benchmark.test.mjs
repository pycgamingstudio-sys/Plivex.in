import test from "node:test";
import assert from "node:assert/strict";
import { NOVA_BENCHMARK_CASES, runNovaIntelligenceBenchmark } from "./nova-intelligence-benchmark.mjs";

test("Nova benchmark has unique, traceable scenarios", () => {
  assert.ok(NOVA_BENCHMARK_CASES.length >= 15);
  assert.equal(new Set(NOVA_BENCHMARK_CASES.map((item) => item.id)).size, NOVA_BENCHMARK_CASES.length);
  for (const item of NOVA_BENCHMARK_CASES) {
    assert.ok(item.id && item.pillar && item.prompt);
  }
});

test("Nova deterministic capability benchmark passes all current golden scenarios", () => {
  const report = runNovaIntelligenceBenchmark();
  assert.equal(report.evaluation_type, "deterministic_capability_regression");
  assert.equal(report.failed, 0, JSON.stringify(report.results.filter((item) => item.status !== "passed"), null, 2));
  assert.equal(report.score_percent, 100);
  assert.match(report.caveat, /does not measure live LLM answer quality/i);
});
